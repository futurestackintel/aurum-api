// ============================================================
// CHALLENGER DUEL SYSTEM — Final Fix Chat
// Fix 12 (Finding 9): every function below that receives a user id
// from the route layer was using the raw CLERK id directly against
// tables keyed on the INTERNAL DB user id (duels.challenger_id,
// duels.target_id, wallets.user_id, duel_watchers.user_id,
// duel_votes.voter_id). That mismatch meant:
//   - createDuel wrote the wrong id into challenger_id and its own
//     username lookup for the response always failed
//   - acceptDuel / declineDuel / submitDuelProof / announceDuel all
//     compared a Clerk id against an internal id, so a real target
//     user could never successfully act on a duel sent to them
//   - audienceTip / castDuelVote checked/debited the wrong wallet
// Fixed by resolving `SELECT id FROM users WHERE clerk_id = ?`
// at the top of every function that needs it, same pattern used
// in services/crew.js and services/dropCircle.js.
// ============================================================
import { DuelFinancialService } from './duelFinancials.js';
import { FinancialService } from './financialService.js';
import {
  assertSafeMinorUnits,
  validateCurrencyCode,
  fromMinorUnits,
} from './money.js';
import { addScoreEvent } from './aurumScore.js';
import { notificationEnabled } from './notifications.js';
import { publishNotification } from './notificationPublisher.js';
import {
  publishGeneralLedgerActivity,
} from './generalLedgerActivityPublisher.js';

const DUEL_EXPIRY_HOURS   = 48;
const DEFAULT_DUEL_DAYS   = 7;
const MIN_DUEL_TIP_AMOUNT = 5;
const DUEL_PLATFORM_FEE_RATE = 0.05; // 5%, matches regular tips/challenges

// ── HELPERS ──────────────────────────────────────────────────

function nowISO() {
  return new Date().toISOString();
}

async function publishDuelVictoryActivity(duel, winnerId, db) {
  if (!duel?.is_public_announced) {
    return {
      published: false,
      reason: 'duel_not_publicly_announced',
    };
  }

  return publishGeneralLedgerActivity(db, {
    eventId: `gl:duel:${duel.id}:${winnerId}`,
    actorId: winnerId,
    resourceType: 'duel',
    resourceId: duel.id,
    activityType: 'duel',
    title: 'Duel Victory',
    summary: `Won the publicly announced Duel "${duel.title}".`,
    metadata: {},
  });
}

async function resolveUserId(clerkId, db) {
  const row = await db
    .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
    .bind(clerkId)
    .first();
  return row?.id ?? null;
}

// ── CREATE DUEL ──────────────────────────────────────────────

 
    
export async function createDuel(clerkId, body, db) {
  const challengerId = await resolveUserId(clerkId, db);
  if (!challengerId) return { error: 'User not found' };

  const {
    target_username,
    title,
    description,
    currency_code,
    stake_amount_minor,
    duel_type,
    quick_game_type,
  } = body;

  if (!target_username || typeof target_username !== 'string') {
    return { error: 'target_username is required' };
  }

  if (typeof title !== 'string' || !title.trim()) {
    return { error: 'title is required' };
  }

  let currencyCode;

  try {
    currencyCode = validateCurrencyCode(currency_code);
    assertSafeMinorUnits(stake_amount_minor);
  } catch (err) {
    return { error: err.message };
  }

  if (stake_amount_minor === 0) {
    return { error: 'Duel stake must be greater than zero' };
  }

  const currency = await db.prepare(`
    SELECT
      c.currency_code,
      c.minor_unit_exponent,
      r.minimum_stake_minor
    FROM financial_currencies c
    JOIN duel_currency_rules r
      ON r.currency_code = c.currency_code
    WHERE c.currency_code = ?
      AND c.is_enabled = 1
      AND r.is_enabled = 1
  `).bind(currencyCode).first();

  if (!currency) {
    return { error: 'This currency is not currently enabled for Duels' };
  }

  if (stake_amount_minor < currency.minimum_stake_minor) {
    return {
      error: 'Duel stake is below the minimum for this currency',
      currency_code: currencyCode,
      minimum_stake_minor: currency.minimum_stake_minor,
    };
  }

  const duelType = duel_type === 'quick' ? 'quick' : 'proof';
  const VALID_QUICK_GAMES = ['reflex_tap', 'trivia'];

  if (
    duelType === 'quick' &&
    !VALID_QUICK_GAMES.includes(quick_game_type)
  ) {
    return {
      error: `quick_game_type must be one of: ${VALID_QUICK_GAMES.join(', ')}`,
    };
  }

  const quickGameType = duelType === 'quick'
    ? quick_game_type
    : null;

  const target = await db.prepare(`
    SELECT id, username
    FROM users
    WHERE username = ?
  `).bind(target_username.trim()).first();

  if (!target) {
    return { error: `User @${target_username} not found` };
  }

  if (target.id === challengerId) {
    return { error: 'You cannot duel yourself' };
  }

  const existing = await db.prepare(`
    SELECT id
    FROM duels
    WHERE (
      (challenger_id = ? AND target_id = ?)
      OR
      (challenger_id = ? AND target_id = ?)
    )
    AND status IN ('pending', 'active')
  `).bind(
    challengerId,
    target.id,
    target.id,
    challengerId
  ).first();

  if (existing) {
    return { error: 'You already have an active duel with this user' };
  }

  const now = new Date();
  const expiresAt = new Date(
    now.getTime() + DUEL_EXPIRY_HOURS * 60 * 60 * 1000
  );

  const duelId = crypto.randomUUID();

  // Retain the legacy major-unit field for historical UI compatibility.
  // All new financial calculations use stake_amount_minor.
  const legacyDisplayAmount = Number(
    fromMinorUnits(
      stake_amount_minor,
      currency.minor_unit_exponent
    )
  );

  await db.prepare(`
    INSERT INTO duels (
      id,
      challenger_id,
      target_id,
      title,
      description,
      duel_tip_amount,
      status,
      expires_at,
      created_at,
      duel_type,
      quick_game_type,
      currency_code,
      stake_amount_minor,
      financial_status
    )
    VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, 'pending')
  `).bind(
    duelId,
    challengerId,
    target.id,
    title.trim(),
    description ?? null,
    legacyDisplayAmount,
    expiresAt.toISOString(),
    now.toISOString(),
    duelType,
    quickGameType,
    currencyCode,
    stake_amount_minor
  ).run();

  try {
    const financials = new DuelFinancialService(db);

    const funding = await financials.fundStake({
      duelId,
      participantId: challengerId,
      participantRole: 'challenger',
    });

    const challenger = await db.prepare(`
      SELECT username
      FROM users
      WHERE id = ?
    `).bind(challengerId).first();

    return {
      duel: {
        id: duelId,
        challenger: challenger?.username ?? null,
        target: target.username,
        title: title.trim(),
        description: description ?? null,
        currency_code: currencyCode,
        stake_amount_minor,
        minimum_stake_minor: currency.minimum_stake_minor,
        duel_tip_amount: legacyDisplayAmount,
        status: 'pending',
        financial_status: 'partially_funded',
        expires_at: expiresAt.toISOString(),
        created_at: now.toISOString(),
        duel_type: duelType,
        quick_game_type: quickGameType,
      },
      funding,
    };
  } catch (err) {
    // Remove the new Duel only if no financial operation was recorded
    // and no stake was successfully funded.
    await db.prepare(`
      DELETE FROM duels
      WHERE id = ?
        AND financial_status = 'pending'
        AND challenger_stake_funded_minor = 0
        AND NOT EXISTS (
          SELECT 1
          FROM duel_financial_operations
          WHERE duel_id = ?
        )
    `).bind(duelId, duelId).run();

    console.error('Duel challenger stake funding failed:', err);

    return {
      error: 'Unable to fund the Duel stake. Please check your wallet and try again.',
    };
  }
}


// ── ACCEPT DUEL ──────────────────────────────────────────────
export async function acceptDuel(duelId, clerkId, db) {
  const userId = await resolveUserId(clerkId, db);

  if (!userId) {
    return { error: 'User not found' };
  }

  let duel = await db
    .prepare(`SELECT * FROM duels WHERE id = ?`)
    .bind(duelId)
    .first();

  if (!duel) {
    return { error: 'Duel not found' };
  }

  if (duel.target_id !== userId) {
    return { error: 'Only the challenged user can accept' };
  }

  if (duel.status === 'active' && duel.post_id) {
    return {
      accepted: true,
      already_accepted: true,
      duel_id: duelId,
      post_id: duel.post_id,
      ends_at: duel.ends_at,
    };
  }

  if (duel.status !== 'pending') {
    return { error: `Duel is already ${duel.status}` };
  }

  if (new Date(duel.expires_at) <= new Date()) {
    return { error: 'Duel invitation has expired' };
  }

  if (
    duel.challenger_stake_funded_minor !==
    duel.stake_amount_minor
  ) {
    return {
      error: 'The challenger stake has not been fully funded',
    };
  }

  // Fund the target's stake through the immutable financial ledger.
  // This operation is idempotent, so retrying acceptance cannot
  // charge the target twice.
  let funding;

  try {
    const financials = new DuelFinancialService(db);

    funding = await financials.fundStake({
      duelId,
      participantId: userId,
      participantRole: 'target',
    });
  } catch (err) {
    console.error('Duel target stake funding failed:', err);

    return {
      error: 'Unable to fund your Duel stake. Please check your wallet and try again.',
    };
  }

  // Reload after financial funding.
  duel = await db
    .prepare(`SELECT * FROM duels WHERE id = ?`)
    .bind(duelId)
    .first();

  if (!duel) {
    return {
      error: 'Duel record missing after stake funding',
      reconciliation_required: true,
    };
  }

  if (
    duel.target_stake_funded_minor !== duel.stake_amount_minor ||
    duel.challenger_stake_funded_minor !== duel.stake_amount_minor
  ) {
    return {
      error: 'Both Duel stakes must be fully funded before activation',
      reconciliation_required: true,
    };
  }

  // If another request already activated the Duel, return its result.
  if (duel.status === 'active' && duel.post_id) {
    return {
      accepted: true,
      already_accepted: true,
      duel_id: duelId,
      post_id: duel.post_id,
      ends_at: duel.ends_at,
      funding,
    };
  }

  if (duel.status !== 'pending') {
    return {
      error: `Duel cannot be activated from status: ${duel.status}`,
      reconciliation_required: true,
    };
  }

  // Recheck expiration after funding.
  // The expiration/refund process will be handled by the ledger-based
  // expiration task, not by direct wallet mutations.
  if (new Date(duel.expires_at) <= new Date()) {
    return {
      error: 'Duel invitation expired during acceptance',
      reconciliation_required: true,
    };
  }

  const now = new Date();
  const windowHrs =
    duel.window_hours ?? DEFAULT_DUEL_DAYS * 24;

  const endsAt = new Date(
    now.getTime() + windowHrs * 60 * 60 * 1000
  );

  const [challenger, target] = await Promise.all([
    db.prepare(`
      SELECT username
      FROM users
      WHERE id = ?
    `).bind(duel.challenger_id).first(),

    db.prepare(`
      SELECT username
      FROM users
      WHERE id = ?
    `).bind(duel.target_id).first(),
  ]);

  const postContent =
    `⚔️ Duel: ${duel.title}\n` +
    `@${challenger?.username ?? 'challenger'} vs ` +
    `@${target?.username ?? 'opponent'}\n` +
    (duel.description ? duel.description : '');

  // Reserve the post ID once. Concurrent acceptance retries will
  // reuse this same ID instead of creating duplicate posts.
  const proposedPostId = crypto.randomUUID();

  await db.prepare(`
    UPDATE duels
    SET post_id = ?
    WHERE id = ?
      AND status = 'pending'
      AND post_id IS NULL
  `).bind(proposedPostId, duelId).run();

  duel = await db.prepare(`
    SELECT *
    FROM duels
    WHERE id = ?
  `).bind(duelId).first();

  if (!duel) {
    return {
      error: 'Duel record missing during activation',
      reconciliation_required: true,
    };
  }

  if (duel.status === 'active' && duel.post_id) {
    return {
      accepted: true,
      already_accepted: true,
      duel_id: duelId,
      post_id: duel.post_id,
      ends_at: duel.ends_at,
      funding,
    };
  }

  if (!duel.post_id) {
    return {
      error: 'Unable to reserve Duel post ID',
      reconciliation_required: true,
    };
  }

  const postId = duel.post_id;

  // Atomic activation:
  // Atomic activation:
  // 1. Insert the post only if this reserved post ID doesn't exist.
  // 2. Activate the Duel only if the post exists and both stakes are funded.
  // Both statements execute in one atomic D1 batch.

  await db.batch([
    db.prepare(`
      INSERT OR IGNORE INTO posts (
        id,
        user_id,
        content,
        achievement_category,
        duel_id,
        created_at,
        updated_at
      )
      SELECT
        ?,
        ?,
        ?,
        'challenge_win',
        ?,
        ?,
        ?
      WHERE EXISTS (
        SELECT 1
        FROM duels
        WHERE id = ?
          AND status = 'pending'
          AND post_id = ?
          AND challenger_stake_funded_minor = stake_amount_minor
          AND target_stake_funded_minor = stake_amount_minor
      )
    `).bind(
      postId,
      duel.challenger_id,
      postContent,
      duelId,
      now.toISOString(),
      now.toISOString(),
      duelId,
      postId
    ),

    db.prepare(`
      UPDATE duels
      SET
        status = 'active',
        accepted_at = ?,
        ends_at = ?
      WHERE id = ?
        AND status = 'pending'
        AND post_id = ?
        AND challenger_stake_funded_minor = stake_amount_minor
        AND target_stake_funded_minor = stake_amount_minor
        AND EXISTS (
          SELECT 1
          FROM posts
          WHERE posts.id = ?
            AND posts.duel_id = duels.id
        )
    `).bind(
      now.toISOString(),
      endsAt.toISOString(),
      duelId,
      postId,
      postId
    ),
  ]);

  // Verify the final state instead of assuming the batch succeeded.
  const finalDuel = await db.prepare(`
    SELECT status, post_id, ends_at
    FROM duels
    WHERE id = ?
  `).bind(duelId).first();

  if (
    !finalDuel ||
    finalDuel.status !== 'active' ||
    !finalDuel.post_id
  ) {
    return {
      error: 'Duel stakes were funded but activation did not complete',
      reconciliation_required: true,
      duel_id: duelId,
      funding,
    };
  }

  return {
    accepted: true,
    duel_id: duelId,
    post_id: finalDuel.post_id,
    ends_at: finalDuel.ends_at,
    funding,
  };
}
    
// ── DECLINE DUEL ─────────────────────────────────────────────

export async function declineDuel(duelId, clerkId, db) {
  const userId = await resolveUserId(clerkId, db);

  if (!userId) {
    return { error: 'User not found' };
  }

  const duel = await db
    .prepare(`SELECT * FROM duels WHERE id = ?`)
    .bind(duelId)
    .first();

  if (!duel) {
    return { error: 'Duel not found' };
  }

  if (duel.target_id !== userId) {
    return {
      error: 'Only the challenged user can decline',
    };
  }

  if (
    duel.status === 'declined' &&
    duel.financial_status === 'refunded'
  ) {
    return {
      declined: true,
      already_declined: true,
      duel_id: duelId,
    };
  }

  if (
    duel.status !== 'pending' &&
    !(
      duel.status === 'declined' &&
      duel.financial_status === 'reconciliation_required'
    )
  ) {
    return {
      error: `Duel is already ${duel.status}`,
    };
  }

  if (
    duel.target_stake_funded_minor > 0 ||
    duel.challenger_stake_funded_minor <= 0 ||
    duel.challenger_stake_funded_minor !== duel.stake_amount_minor
  ) {
    return {
      error: 'Duel funding requires financial reconciliation before decline',
      reconciliation_required: true,
      duel_id: duelId,
    };
  }

  // Close the Duel to prevent further stake funding.
  if (duel.status === 'pending') {
    const closed = await db.prepare(`
      UPDATE duels
      SET status = 'declined'
      WHERE id = ?
        AND status = 'pending'
        AND target_stake_funded_minor = 0
        AND challenger_stake_funded_minor = stake_amount_minor
    `).bind(duelId).run();

    if (closed.meta?.changes !== 1) {
      return {
        error: 'Duel state changed during decline',
        reconciliation_required: true,
        duel_id: duelId,
      };
    }
  }

  const financial = new FinancialService(db);

  try {
    await financial.refundEscrow({
      ownerType: 'user',
      ownerId: duel.challenger_id,
      escrowType: 'DUEL',
      escrowId: duelId,
      currencyCode: duel.currency_code,
      amountMinor: duel.challenger_stake_funded_minor,
      idempotencyKey: `duel-decline-refund:${duelId}`,
      actorType: 'member',
      actorId: userId,
      reference: duelId,
      metadata: {
        duel_id: duelId,
        reason: 'target_declined',
      },
    });

    await db.prepare(`
      UPDATE duels
      SET financial_status = 'refunded'
      WHERE id = ?
        AND status = 'declined'
        AND financial_status IN (
          'pending',
          'partially_funded',
          'reconciliation_required'
        )
    `).bind(duelId).run();

    return {
      declined: true,
      refunded: true,
      duel_id: duelId,
    };
  } catch (error) {
    await db.prepare(`
      UPDATE duels
      SET financial_status = 'reconciliation_required'
      WHERE id = ?
        AND status = 'declined'
    `).bind(duelId).run();

    console.error('Duel decline refund requires reconciliation:', {
      duel_id: duelId,
      error: error.message,
    });

    return {
      declined: true,
      refunded: false,
      reconciliation_required: true,
      duel_id: duelId,
    };
  }
}

// ── SUBMIT PROOF ─────────────────────────────────────────────

export async function submitDuelProof(duelId, clerkId, body, db) {
  const userId = await resolveUserId(clerkId, db);
  if (!userId) return { error: 'User not found' };

  const { proof_url, proof_description, proof_value } = body;

  if (!proof_url && !proof_description) {
    return { error: 'proof_url or proof_description is required' };
  }

  const duel = await db
    .prepare(`SELECT * FROM duels WHERE id = ?`)
    .bind(duelId)
    .first();

  if (!duel)                    return { error: 'Duel not found' };
  if (duel.status !== 'active') return { error: 'Duel is not active' };
  if (duel.challenger_id !== userId && duel.target_id !== userId) {
    return { error: 'You are not a participant in this duel' };
  }
  if (new Date(duel.ends_at) <= new Date()) {
    return { error: 'Duel submission window has closed' };
  }

  const isChallenger = duel.challenger_id === userId;
  const proofField   = isChallenger ? 'challenger_proof'       : 'target_proof';
  const valueField   = isChallenger ? 'challenger_proof_value' : 'target_proof_value';

  const proof = JSON.stringify({
    url:          proof_url         ?? null,
    description:  proof_description ?? null,
    value:        proof_value       ?? null,
    submitted_at: nowISO(),
  });

  await db
    .prepare(`UPDATE duels SET ${proofField} = ?, ${valueField} = ? WHERE id = ?`)
    .bind(proof, proof_value ?? 0, duelId)
    .run();

  return {
    submitted:   true,
    duel_id:     duelId,
    proof_value: proof_value ?? null,
  };
}

// ── FEATURE 3: ANNOUNCE DUEL ─────────────────────────────────

export async function announceDuel(duelId, clerkId, db) {
  const userId = await resolveUserId(clerkId, db);
  if (!userId) return { error: 'User not found' };

  const duel = await db
    .prepare(`SELECT * FROM duels WHERE id = ?`)
    .bind(duelId)
    .first();

  if (!duel) return { error: 'Duel not found' };
  if (duel.challenger_id !== userId && duel.target_id !== userId) {
    return { error: 'Only duel participants can announce a duel' };
  }
  if (duel.status !== 'active') return { error: 'Duel must be active to announce' };
  if (duel.is_public_announced) return { error: 'Duel has already been announced' };

  const now = nowISO();

  await db
    .prepare(`
      UPDATE duels
      SET is_public_announced = 1, announced_at = ?
      WHERE id = ?
    `)
    .bind(now, duelId)
    .run();

  // Notify all watchers
  const { results: watchers } = await db
    .prepare(`SELECT user_id FROM duel_watchers WHERE duel_id = ?`)
    .bind(duelId)
    .all();

  for (const watcher of watchers) {
    if (!(await notificationEnabled(watcher.user_id, 'challenge_updates', db))) continue;
    await db
      .prepare(`
        INSERT INTO notifications
          (id, user_id, type, title, body, action_url, created_at)
        VALUES (?, ?, 'duel_announced', 'Duel Announced', ?, ?, ?)
      `)
      .bind(
        crypto.randomUUID(),
        watcher.user_id,
        `The duel "${duel.title}" has been publicly announced.`,
        `/duels/${duelId}`,
        now,
      )
      .run();
  }

  return {
    announced:   true,
    duel_id:     duelId,
    announced_at: now,
    watchers_notified: watchers.length,
  };
}

// ── FEATURE 3: SUBSCRIBE TO DUEL UPDATES ────────────────────

export async function watchDuel(duelId, clerkId, db) {
  const userId = await resolveUserId(clerkId, db);
  if (!userId) return { error: 'User not found' };

  const duel = await db
    .prepare(`SELECT id FROM duels WHERE id = ?`)
    .bind(duelId)
    .first();

  if (!duel) return { error: 'Duel not found' };

  const existing = await db
    .prepare(`SELECT id FROM duel_watchers WHERE duel_id = ? AND user_id = ?`)
    .bind(duelId, userId)
    .first();

  if (existing) return { error: 'You are already watching this duel' };

  await db
    .prepare(`
      INSERT INTO duel_watchers (id, duel_id, user_id, created_at)
      VALUES (?, ?, ?, ?)
    `)
    .bind(crypto.randomUUID(), duelId, userId, nowISO())
    .run();

  return { watching: true, duel_id: duelId };
}

// ── FEATURE 3: ADMIN SET STREAM READY ───────────────────────
// No user-id resolution needed — admin-only action, no user-keyed
// column touched.

export async function setStreamReady(duelId, body, db) {
  const { stream_url } = body;

  const duel = await db
    .prepare(`SELECT id FROM duels WHERE id = ?`)
    .bind(duelId)
    .first();

  if (!duel) return { error: 'Duel not found' };

  await db
    .prepare(`
      UPDATE duels SET stream_ready = 1, stream_url = ?
      WHERE id = ?
    `)
    .bind(stream_url ?? null, duelId)
    .run();

  return { stream_ready: true, duel_id: duelId, stream_url: stream_url ?? null };
}

// ── FEATURE 4: AUDIENCE TIP ──────────────────────────────────
// participantId arrives from the frontend as duel.challenger_id /
// duel.target_id (already internal ids, per duelHTML in arena.js),
// so only tipperId (the route-layer Clerk id) needs resolving.

export async function audienceTip(
  duelId,
  participantId,
  clerkId,
  body,
  db
) {
  const tipperId = await resolveUserId(clerkId, db);

  if (!tipperId) {
    return { error: 'User not found' };
  }

  const {
    currency_code,
    amount_minor,
    idempotency_key,
  } = body ?? {};

  try {
    const currencyCode = validateCurrencyCode(currency_code);
    assertSafeMinorUnits(amount_minor);

    if (amount_minor <= 0) {
      return {
        error: 'Tip amount must be greater than zero',
      };
    }

    if (
      typeof idempotency_key !== 'string' ||
      !idempotency_key.trim()
    ) {
      return {
        error: 'An idempotency_key is required',
      };
    }

    const financials = new DuelFinancialService(db);

    const result = await financials.fundAudienceTip({
      duelId,
      tipperId,
      participantId,
      currencyCode,
      amountMinor: amount_minor,
      idempotencyKey: idempotency_key.trim(),
    });

    if (!result.already_tipped) {
      try {
        await addScoreEvent(
          tipperId,
          'duel_audience_tip',
          null,
          {
            operation_id: result.operation_id,
            duel_id: duelId,
            note: 'Audience tip on Duel',
          },
          db,
        );
      } catch (scoreError) {
        console.error(
          'Duel audience tip score event failed:',
          scoreError
        );
      }
    }

    return {
      ...result,
      tipped: true,
    };
  } catch (err) {
    console.error('Duel audience tip failed:', err);

    return {
      error: err.message || 'Unable to process audience tip',
    };
  }
}
// ── FEATURE 5: COMMUNITY VOTE ────────────────────────────────
// Same as audienceTip — participantId is already an internal id
// from the frontend; only voterId (Clerk id) needs resolving.
// Auto-resolve removed — voting just records the vote now; the
// winner is only tallied once, at window close (see closeDuelWindow).

export async function castDuelVote(duelId, participantId, clerkId, db) {
  const voterId = await resolveUserId(clerkId, db);
  if (!voterId) return { error: 'User not found' };

  const duel = await db
    .prepare(`SELECT * FROM duels WHERE id = ?`)
    .bind(duelId)
    .first();

  if (!duel)                    return { error: 'Duel not found' };
  if (duel.status !== 'active') return { error: 'Duel is not active' };

  if (participantId !== duel.challenger_id && participantId !== duel.target_id) {
    return { error: 'You must vote for one of the duel participants' };
  }

  // Participants cannot vote
  if (voterId === duel.challenger_id || voterId === duel.target_id) {
    return { error: 'Duel participants cannot vote on their own duel' };
  }

  // One vote per member
  const existing = await db
    .prepare(`SELECT id FROM duel_votes WHERE duel_id = ? AND voter_id = ?`)
    .bind(duelId, voterId)
    .first();

  if (existing) return { error: 'You have already voted on this duel' };

  const now            = nowISO();
  const isChallenger   = participantId === duel.challenger_id;
  const voteColumn     = isChallenger
    ? 'community_vote_challenger'
    : 'community_vote_target';

  await db.batch([
    db.prepare(`
      INSERT INTO duel_votes (id, duel_id, voter_id, voted_for_id, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).bind(crypto.randomUUID(), duelId, voterId, participantId, now),

    db.prepare(`
      UPDATE duels SET ${voteColumn} = ${voteColumn} + 1 WHERE id = ?
    `).bind(duelId),
  ]);

  return {
    voted:     true,
    duel_id:   duelId,
    voted_for: participantId,
  };
}

// ── FEATURE: SUBMIT QUICK DUEL SCORE ─────────────────────────
// Records one participant's score for a Quick Duel (duel_type =
// 'quick'). Blind-then-reveal: scores are stored but neither
// player's score is exposed until BOTH have submitted, at which
// point the higher score wins and payout is released immediately
// via the existing releaseDuelEscrow — no vote or dispute window,
// since the game itself is the proof.

export async function submitQuickDuelScore(duelId, clerkId, score, db) {
  const userId = await resolveUserId(clerkId, db);
  if (!userId) return { error: 'User not found' };

  if (typeof score !== 'number' || score < 0) {
    return { error: 'A valid score is required' };
  }

  const duel = await db
    .prepare(`SELECT * FROM duels WHERE id = ?`)
    .bind(duelId)
    .first();

  if (!duel)                       return { error: 'Duel not found' };
  if (duel.duel_type !== 'quick')  return { error: 'This duel is not a Quick Duel' };
  if (duel.status !== 'active')    return { error: 'Duel is not active' };
  if (duel.challenger_id !== userId && duel.target_id !== userId) {
    return { error: 'You are not a participant in this duel' };
  }

  const isChallenger = duel.challenger_id === userId;
  const now          = nowISO();

  let result = await db
    .prepare(`SELECT * FROM quick_duel_results WHERE duel_id = ?`)
    .bind(duelId)
    .first();

  if (!result) {
    await db.prepare(`
      INSERT INTO quick_duel_results (id, duel_id, created_at)
      VALUES (?, ?, ?)
    `).bind(crypto.randomUUID(), duelId, now).run();

    result = await db
      .prepare(`SELECT * FROM quick_duel_results WHERE duel_id = ?`)
      .bind(duelId)
      .first();
  }

  const alreadySubmitted = isChallenger
    ? result.challenger_submitted_at
    : result.target_submitted_at;

  if (alreadySubmitted) {
    return { error: 'You have already submitted a score for this duel' };
  }

  const scoreField     = isChallenger ? 'challenger_score'          : 'target_score';
  const submittedField = isChallenger ? 'challenger_submitted_at'   : 'target_submitted_at';

  await db.prepare(`
    UPDATE quick_duel_results SET ${scoreField} = ?, ${submittedField} = ? WHERE duel_id = ?
  `).bind(score, now, duelId).run();

  const updated = await db
    .prepare(`SELECT * FROM quick_duel_results WHERE duel_id = ?`)
    .bind(duelId)
    .first();

  const bothIn = updated.challenger_submitted_at && updated.target_submitted_at;

  if (!bothIn) {
    return { submitted: true, duel_id: duelId, waiting_on_opponent: true };
  }

  // Both scores are in — resolve immediately, no vote/dispute window
  let winnerId;
  if (updated.challenger_score > updated.target_score)      winnerId = duel.challenger_id;
  else if (updated.target_score > updated.challenger_score) winnerId = duel.target_id;
  else {
    // True tie — needs admin review, same path as a tied vote duel
    await db.prepare(`
      UPDATE duels SET status = 'tied', dispute_status = 'reported', resolved_at = ? WHERE id = ?
    `).bind(now, duelId).run();
    return {
      submitted: true, duel_id: duelId, both_submitted: true, tied: true,
      needs_admin_review: true,
    };
  }

  const payout = await releaseDuelEscrow(duelId, winnerId, duel, db);
  if (payout.error) return payout;

  await db.prepare(`
    UPDATE duels
    SET winner_id = ?, status = 'resolved', resolved_at = ?
    WHERE id = ?
  `).bind(winnerId, now, duelId).run();

	  await publishDuelVictoryActivity(duel, winnerId, db);

  return {
    submitted:        true,
    duel_id:          duelId,
    both_submitted:   true,
    winner_id:        winnerId,
    challenger_score: updated.challenger_score,
    target_score:     updated.target_score,
    payout,
  };
}

// ── CLOSE DUEL WINDOW ────────────────────────────────────────
// Triggered by cron when duel.ends_at has passed and status is
// still 'active'. Winner = simple majority of duel_votes. Does
// NOT release any payout — that only happens after the dispute
// window closes uncontested (see finaliseDuelPayouts) or an admin
// resolves a report via decideDuelDispute.

export async function closeDuelWindow(duelId, db) {
  const duel = await db
    .prepare(`SELECT * FROM duels WHERE id = ?`)
    .bind(duelId)
    .first();

  if (!duel)                     return { error: 'Duel not found' };
  if (duel.status !== 'active')  return { error: `Duel is not active (status: ${duel.status})` };

  const challengerVotes = duel.community_vote_challenger ?? 0;
  const targetVotes     = duel.community_vote_target ?? 0;

  let winnerId = null;
  if (challengerVotes > targetVotes)      winnerId = duel.challenger_id;
  else if (targetVotes > challengerVotes) winnerId = duel.target_id;
  // Tie → winnerId stays null, goes to admin review instead of a dispute window

  const now             = nowISO();
  const disputeDeadline = new Date(Date.now() + 4.5 * 60 * 60 * 1000).toISOString();

  if (!winnerId) {
    await db.prepare(`
      UPDATE duels SET status = 'tied', dispute_status = 'reported', resolved_at = ? WHERE id = ?
    `).bind(now, duelId).run();

    return { duel_id: duelId, tied: true, needs_admin_review: true };
  }

  await db.prepare(`
    UPDATE duels
    SET winner_id = ?, dispute_status = 'window_open', dispute_deadline = ?
    WHERE id = ?
  `).bind(winnerId, disputeDeadline, duelId).run();

  return {
    duel_id:          duelId,
    winner_id:        winnerId,
    dispute_deadline: disputeDeadline,
  };
}

// ── REPORT DUEL CHEATING ─────────────────────────────────────
// Only the losing participant can report, only while the dispute
// window is open. Holds the payout by moving dispute_status to
// 'reported' — finaliseDuelPayouts will skip any duel in this
// state, and it becomes visible in the admin dispute queue instead.

export async function reportDuelCheating(duelId, clerkId, reason, db) {
  const userId = await resolveUserId(clerkId, db);
  if (!userId) return { error: 'User not found' };

  const duel = await db
    .prepare(`SELECT * FROM duels WHERE id = ?`)
    .bind(duelId)
    .first();

  if (!duel)                                return { error: 'Duel not found' };
  if (duel.dispute_status !== 'window_open') return { error: 'This duel is not open for reporting' };
  if (!duel.winner_id)                      return { error: 'Duel has no winner yet' };
  if (duel.winner_id === userId)            return { error: 'Only the losing participant can report' };
  if (userId !== duel.challenger_id && userId !== duel.target_id) {
    return { error: 'You are not a participant in this duel' };
  }
  if (new Date(duel.dispute_deadline) <= new Date()) {
    return { error: 'The dispute window has closed' };
  }
  if (!reason || reason.trim().length === 0) {
    return { error: 'A reason is required to report' };
  }

  await db.prepare(`
    UPDATE duels
    SET dispute_status = 'reported', dispute_reported_by = ?, dispute_reason = ?
    WHERE id = ?
  `).bind(userId, reason.trim(), duelId).run();

  return { reported: true, duel_id: duelId };
}

// ── ADMIN: DECIDE DUEL DISPUTE ────────────────────────────────
// upheld: the report is valid; the reporting loser becomes winner.
// rejected: the original winner keeps the win.
// winnerIdOverride: allows an admin to resolve a tied Duel manually.

export async function decideDuelDispute(
  duelId,
  decision,
  adminId,
  db,
  winnerIdOverride = null
) {
  const duel = await db
    .prepare(`SELECT * FROM duels WHERE id = ?`)
    .bind(duelId)
    .first();

  if (!duel) return { error: 'Duel not found' };

  if (duel.dispute_status !== 'reported') {
    return { error: 'This Duel has no pending dispute decision' };
  }

  if (duel.payout_released || duel.financial_status === 'settled') {
    return { error: 'Duel payout has already been released' };
  }

  if (duel.financial_status !== 'funded') {
    return { error: 'Duel financial state requires reconciliation' };
  }

  let winnerId = winnerIdOverride;

  if (winnerId) {
    if (winnerId !== duel.challenger_id && winnerId !== duel.target_id) {
      return { error: 'Winner must be a Duel participant' };
    }
  } else {
    if (decision !== 'upheld' && decision !== 'rejected') {
      return { error: 'Decision must be upheld or rejected' };
    }

    if (!duel.winner_id || !duel.dispute_reported_by) {
      return {
        error: 'A winner_id is required to resolve a tied Duel',
      };
    }

    winnerId = decision === 'upheld'
      ? duel.dispute_reported_by
      : duel.winner_id;
  }

  const payout = await releaseDuelEscrow(duelId, winnerId, duel, db);

  if (payout.error) return payout;

  const now = nowISO();

  await db.prepare(`
    UPDATE duels
    SET
      winner_id = ?,
      status = 'resolved',
      dispute_status = 'resolved',
      resolved_at = ?
    WHERE id = ?
      AND payout_released = 1
      AND financial_status = 'settled'
  `).bind(winnerId, now, duelId).run();

	  await publishDuelVictoryActivity(duel, winnerId, db);

  return {
    duel_id: duelId,
    decision: decision ?? 'manual',
    winner_id: winnerId,
    decided_by: adminId,
    settled: true,
    payout,
  };
}

// ── ADMIN: DECIDE DUEL DISPUTE ────────────────────────────────
// decision: 'upheld' (report was valid — flip the winner to the
// original loser and release escrow to them) or 'rejected' (report
// was invalid — release escrow to the original winner as normal).
// Mirrors the shape of decideAppeal() in disputeResolution.js.
export async function releaseDuelEscrow(duelId, winnerId, duel, db) {
  if (duel.payout_released) {
    return { error: 'Payout already released for this duel' };
  }

  if (winnerId !== duel.challenger_id && winnerId !== duel.target_id) {
    return { error: 'Winner must be a Duel participant' };
  }

  if (duel.financial_status !== 'funded') {
    return {
      error: 'Duel financial state is not ready for settlement',
    };
  }

  const stakeAmount = duel.stake_amount_minor;
  const challengerFunded = duel.challenger_stake_funded_minor;
  const targetFunded = duel.target_stake_funded_minor;

  if (
    !Number.isSafeInteger(stakeAmount) ||
    stakeAmount <= 0 ||
    challengerFunded !== stakeAmount ||
    targetFunded !== stakeAmount
  ) {
    return {
      error: 'Duel stake funding requires reconciliation',
    };
  }

  const audienceTips =
    duel.audience_tips_challenger_minor +
    duel.audience_tips_target_minor;

  const grossAmountMinor = (stakeAmount * 2) + audienceTips;
  const feeableAmountMinor = stakeAmount * 2;

  if (
    !Number.isSafeInteger(grossAmountMinor) ||
    grossAmountMinor <= 0
  ) {
    return { error: 'Invalid Duel settlement amount' };
  }

  const loserId = winnerId === duel.challenger_id
    ? duel.target_id
    : duel.challenger_id;

  const financial = new FinancialService(db);

  // Settle the complete escrow. Only the two stakes are feeable.
  const settlement = await financial.settleEscrow({
    escrowType: 'DUEL',
    escrowId: duelId,
    currencyCode: duel.currency_code,
    grossAmountMinor,
    feeableAmountMinor,
    recipientType: 'user',
    recipientId: winnerId,
    idempotencyKey: `duel-settlement:${duelId}`,
    actorType: 'system',
    reference: duelId,
    metadata: {
      duel_id: duelId,
      winner_id: winnerId,
      stake_amount_minor: stakeAmount,
      audience_tips_minor: audienceTips,
      reason: 'duel_completed',
    },
  });

  if (settlement?.error) {
    throw new Error(settlement.error);
  }

  // Mark the Duel settled only after its ledger settlement succeeds.
  const result = await db.prepare(`
    UPDATE duels
    SET
      payout_released = 1,
      financial_status = 'settled'
    WHERE id = ?
      AND payout_released = 0
      AND financial_status = 'funded'
  `).bind(duelId).run();

  if (result.meta?.changes !== 1) {
    const current = await db.prepare(`
      SELECT payout_released, financial_status
      FROM duels
      WHERE id = ?
    `).bind(duelId).first();

    if (current?.payout_released) {
      return { error: 'Payout already released for this duel' };
    }

    throw new Error(
      'Ledger settlement posted but Duel finalization requires reconciliation'
    );
  }

	  try {
    await publishNotification(db, {
      recipientUserId: winnerId,
      type: 'duel_result',
      preference: 'duel_challenges',
      title: 'Duel victory!',
      body: `You won the duel "${duel.title}". Your payout has been settled.`,
      actionUrl: `/duels/${duelId}`,
      actorType: 'system',
      resourceType: 'duel',
      resourceId: duelId,
    });
  } catch (error) {
    console.error('Duel payout notification failed:', error);
		}

  await addScoreEvent(
    winnerId,
    'challenge_win',
    null,
    {
      challenge_id: duelId,
      note: `Won duel: ${duel.title}`,
    },
    db,
  );

  return {
    winner_id: winnerId,
    loser_id: loserId,
    gross_payout_minor: grossAmountMinor,
    feeable_amount_minor: feeableAmountMinor,
    currency_code: duel.currency_code,
    settled: true,
  };
}


// ── CRON: PROCESS DUEL WINDOWS + PAYOUTS ─────────────────────
// Runs every 15 minutes (see wrangler.jsonc + index.js scheduled()).
// Two jobs: (1) close any active duel whose window has ended,
// tallying votes; (2) release escrow for any duel whose dispute
// window has closed uncontested.

export async function processDuelCron(db) {
  const now = nowISO();

    // Job 0 — safely expire pending Duels and refund the challenger's stake.
  // The conditional status update claims the Duel before any refund.
  // If acceptance wins the race, this claim cannot succeed.
  // If expiration wins, the database stake-operation guards prevent
  // a concurrent target funding operation from posting.

  const { results: toExpire } = await db
    .prepare(`
      SELECT
        id,
        currency_code,
        stake_amount_minor,
        challenger_stake_funded_minor,
        target_stake_funded_minor,
        financial_status,
        challenger_id
      FROM duels
      WHERE status = 'pending'
        AND expires_at <= ?
        AND financial_status IN ('pending', 'partially_funded')
    `)
    .bind(now)
    .all();

  const financial = new FinancialService(db);

  for (const duel of toExpire) {
    try {
      // Only the expected one-sided funding state is safe to refund.
      // Any unexpected funding state requires manual reconciliation.
      const safelyRefundable =
        duel.challenger_stake_funded_minor === duel.stake_amount_minor &&
        duel.target_stake_funded_minor === 0 &&
        duel.stake_amount_minor > 0;

      if (!safelyRefundable) {
        await db.prepare(`
          UPDATE duels
          SET
            status = 'expired',
            financial_status = 'reconciliation_required'
          WHERE id = ?
            AND status = 'pending'
            AND expires_at <= ?
        `).bind(duel.id, now).run();

        console.error(
          `Duel ${duel.id} expired with an unexpected funding state; reconciliation required`
        );

        continue;
      }

      // Claim expiration first. Only one concurrent worker can win.
      const claim = await db.prepare(`
        UPDATE duels
        SET status = 'expired'
        WHERE id = ?
          AND status = 'pending'
          AND expires_at <= ?
          AND financial_status IN ('pending', 'partially_funded')
          AND challenger_stake_funded_minor = stake_amount_minor
          AND target_stake_funded_minor = 0
      `).bind(duel.id, now).run();

      if (claim.meta?.changes !== 1) {
        // Another process accepted, declined, or expired this Duel.
        continue;
      }

      try {
        // Refund the challenger's exact funded amount.
        // Refunds never generate platform revenue.
        await financial.refundEscrow({
          ownerType: 'user',
          ownerId: duel.challenger_id,
          escrowType: 'DUEL',
          escrowId: duel.id,
          currencyCode: duel.currency_code,
          amountMinor: duel.challenger_stake_funded_minor,
          idempotencyKey: `duel-expiry-refund:${duel.id}`,
          actorType: 'system',
          reference: duel.id,
          metadata: {
            reason: 'duel_invitation_expired',
            duel_id: duel.id,
          },
        });

        await db.prepare(`
          UPDATE duels
          SET financial_status = 'refunded'
          WHERE id = ?
            AND status = 'expired'
            AND financial_status = 'partially_funded'
        `).bind(duel.id).run();

      } catch (refundError) {
        await db.prepare(`
          UPDATE duels
          SET financial_status = 'reconciliation_required'
          WHERE id = ?
            AND status = 'expired'
            AND financial_status != 'refunded'
        `).bind(duel.id).run();

        throw refundError;
      }

    } catch (err) {
      console.error(
        `processDuelCron: ledger expiry/refund failed for ${duel.id}:`,
        err
      );
    }
  }

  // Job 1 — close windows that have ended
  const { results: toClose } = await db
    .prepare(`SELECT id FROM duels WHERE status = 'active' AND ends_at <= ?`)
    .bind(now)
    .all();

  for (const row of toClose) {
    try {
      await closeDuelWindow(row.id, db);
    } catch (err) {
      console.error(`processDuelCron: closeDuelWindow failed for ${row.id}:`, err);
    }
  }

  // Job 2 — release escrow for uncontested duels past their dispute deadline
  const { results: toRelease } = await db
    .prepare(`
      SELECT * FROM duels
      WHERE dispute_status = 'window_open'
        AND dispute_deadline <= ?
        AND payout_released = 0
    `)
    .bind(now)
    .all();

  for (const duel of toRelease) {
    try {
      const payout = await releaseDuelEscrow(duel.id, duel.winner_id, duel, db);
      if (!payout.error) {
        await db.prepare(`
          UPDATE duels SET dispute_status = 'resolved', status = 'resolved', resolved_at = ? WHERE id = ?
        `).bind(nowISO(), duel.id).run();

		          await publishDuelVictoryActivity(
          duel,
          duel.winner_id,
          db
        );
      }
    } catch (err) {
      console.error(`processDuelCron: releaseDuelEscrow failed for ${duel.id}:`, err);
    }
  }

  return { closed: toClose.length, released: toRelease.length };
}

// ── GET ACTIVE DUELS ─────────────────────────────────────────

export async function getActiveDuels(limit, offset, viewerId, db) {
  const now = nowISO();
  const { results } = await db
    .prepare(`
      SELECT
        d.id, d.title, d.duel_tip_amount, d.status,
        d.ends_at, d.created_at, d.announced_at,
        d.is_public_announced, d.stream_ready, d.stream_url,
        d.audience_tips_challenger, d.audience_tips_target,
        d.community_vote_challenger, d.community_vote_target,
        d.winner_id, d.dispute_status, d.dispute_deadline,
        d.challenger_id, d.target_id, d.resolved_at,
        d.duel_type, d.quick_game_type,
        CASE
          WHEN d.winner_id = d.challenger_id THEN uc.username
          WHEN d.winner_id = d.target_id     THEN ut.username
          ELSE NULL
        END AS winner_username,
        CASE WHEN d.challenger_id = ? THEN 1 ELSE 0 END AS is_challenger,
        CASE WHEN d.target_id     = ? THEN 1 ELSE 0 END AS is_opponent,
        CASE
          WHEN d.dispute_status = 'window_open'
           AND d.winner_id IS NOT NULL
           AND ? IN (d.challenger_id, d.target_id)
           AND ? != d.winner_id
          THEN 1 ELSE 0
        END AS is_loser,
        CASE
          WHEN d.ends_at IS NOT NULL
            THEN MAX(0, CAST((julianday(d.ends_at) - julianday(?)) * 86400 AS INTEGER))
          ELSE NULL
        END AS time_remaining_seconds,
                uc.username AS challenger_username,
        uc.league AS challenger_league,
        uc.avatar_url AS challenger_avatar_url,
        uc.account_type AS challenger_account_type,
        CASE
          WHEN uc.account_type = 'organization'
            THEN CASE
              WHEN challenger_org.verification_status = 'verified'
                THEN 1
              ELSE 0
            END
          ELSE uc.is_verified
        END AS challenger_verified,

        ut.username AS target_username,
        ut.league AS target_league,
        ut.avatar_url AS target_avatar_url,
        ut.account_type AS target_account_type,
        CASE
          WHEN ut.account_type = 'organization'
            THEN CASE
              WHEN target_org.verification_status = 'verified'
                THEN 1
              ELSE 0
            END
          ELSE ut.is_verified
        END AS target_verified

      FROM duels d
      JOIN users uc ON uc.id = d.challenger_id
      JOIN users ut ON ut.id = d.target_id
      LEFT JOIN organization_profiles challenger_org
        ON challenger_org.user_id = uc.id
      LEFT JOIN organization_profiles target_org
        ON target_org.user_id = ut.id
      WHERE d.status IN ('pending', 'active', 'resolved', 'tied')
      ORDER BY d.created_at DESC
      LIMIT ? OFFSET ?
    `)
    .bind(viewerId, viewerId, viewerId, viewerId, now, limit ?? 20, offset ?? 0)
    .all();
  return results;
}

// ── GET SINGLE DUEL ──────────────────────────────────────────

export async function getDuelById(duelId, db) {
  const now = nowISO();

  return await db
    .prepare(`
      SELECT
        d.*,
        CASE
          WHEN d.ends_at IS NOT NULL
            THEN MAX(0, CAST((julianday(d.ends_at) - julianday(?)) * 86400 AS INTEGER))
          ELSE NULL
        END AS time_remaining_seconds,
                uc.username AS challenger_username,
        uc.league AS challenger_league,
        uc.avatar_url AS challenger_avatar_url,
        uc.account_type AS challenger_account_type,
        CASE
          WHEN uc.account_type = 'organization'
            THEN CASE
              WHEN challenger_org.verification_status = 'verified'
                THEN 1
              ELSE 0
            END
          ELSE uc.is_verified
        END AS challenger_verified,

        ut.username AS target_username,
        ut.league AS target_league,
        ut.avatar_url AS target_avatar_url,
        ut.account_type AS target_account_type,
        CASE
          WHEN ut.account_type = 'organization'
            THEN CASE
              WHEN target_org.verification_status = 'verified'
                THEN 1
              ELSE 0
            END
          ELSE ut.is_verified
        END AS target_verified

      FROM duels d
      JOIN users uc ON uc.id = d.challenger_id
      JOIN users ut ON ut.id = d.target_id
      LEFT JOIN organization_profiles challenger_org
        ON challenger_org.user_id = uc.id
      LEFT JOIN organization_profiles target_org
        ON target_org.user_id = ut.id
      WHERE d.id = ?
    `)
    .bind(now, duelId)
    .first();
}
