// ============================================================
// CREW BATTLES SERVICE — Module Chat F Feature 6
// Fix (Finding 3): all three entry points receive the CLERK id
// from the route layer (requireAuth), but wallets/crews/crew_members
// are keyed on the INTERNAL DB user id. Resolve clerk_id -> id
// before any read/write against those tables.
// ============================================================

import { addScoreEvent } from './aurumScore.js';
import { notificationEnabled } from './notifications.js';
import { publishNotification } from './notificationPublisher.js';
import { CrewBattleFinancialService } from './crewBattleFinancials.js';
import { toMinorUnits, fromMinorUnits } from './money.js';
function nowISO() {
  return new Date().toISOString();
}

const VICE_CAPTAIN_PERMISSIONS = [
  'manage_invites',
  'manage_join_requests',
  'remove_members',
  'manage_crew_lock',
  'edit_crew_rules',
  'moderate_discussions',
  'submit_work_proposals',
];

export async function hasCrewPermission(crewId, userId, permission, db) {
  const membership = await db
    .prepare(`
      SELECT role
      FROM crew_members
      WHERE crew_id = ? AND user_id = ?
    `)
    .bind(crewId, userId)
    .first();

  if (!membership) return false;
  if (membership.role === 'captain') return true;

  if (membership.role !== 'vice_captain') return false;

  const delegation = await db
    .prepare(`
      SELECT id
      FROM crew_role_delegations
      WHERE crew_id = ?
        AND vice_captain_user_id = ?
        AND permission = ?
    `)
    .bind(crewId, userId, permission)
    .first();

  return !!delegation;
}

async function getOrCreateCrewWallet(crewId, db) {
  let wallet = await db
    .prepare(`SELECT * FROM crew_wallets WHERE crew_id = ?`)
    .bind(crewId)
    .first();

  if (!wallet) {
    const now = nowISO();
    const walletId = crypto.randomUUID();
    await db
      .prepare(`
        INSERT INTO crew_wallets (id, crew_id, balance_usd, total_funded_usd, total_spent_usd, created_at, updated_at)
        VALUES (?, ?, 0, 0, 0, ?, ?)
      `)
      .bind(walletId, crewId, now, now)
      .run();
    wallet = { id: walletId, crew_id: crewId, balance_usd: 0, total_funded_usd: 0, total_spent_usd: 0, created_at: now, updated_at: now };
  }

  return wallet;
}

// ── INITIATE CREW SPEND (captain only) ───────────────────────

export async function initiateCrewSpend(crewId, clerkId, body, db) {
  const userRow = await db
    .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
    .bind(clerkId)
    .first();
  if (!userRow) return { error: 'User not found' };
  const userId = userRow.id;

  const { amount_usd, reason } = body;

  if (!amount_usd || amount_usd <= 0) return { error: 'amount_usd must be a positive number' };
  if (!reason || reason.trim().length === 0) return { error: 'A reason is required for every crew spend' };

  const membership = await db
    .prepare(`SELECT role FROM crew_members WHERE crew_id = ? AND user_id = ?`)
    .bind(crewId, userId)
    .first();

  if (!membership) return { error: 'You are not a member of this crew' };
  if (membership.role !== 'captain') return { error: 'Only the crew captain can initiate a spend' };

  const crewRow = await db.prepare(`SELECT is_frozen FROM crews WHERE id = ?`).bind(crewId).first();
  if (crewRow?.is_frozen) return { error: 'This crew\'s wallet is frozen — spends are blocked until an admin lifts the freeze' };

  const wallet = await getOrCreateCrewWallet(crewId, db);
  if (wallet.balance_usd < amount_usd) {
    return { error: `Crew wallet balance ($${wallet.balance_usd}) is less than the requested spend ($${amount_usd})` };
  }

  const { results: moderators } = await db
    .prepare(`SELECT user_id FROM crew_members WHERE crew_id = ? AND role = 'moderator'`)
    .bind(crewId)
    .all();

  const now = nowISO();
  const txnId = crypto.randomUUID();
  const requiredCosigns = moderators.length;

  if (requiredCosigns === 0) {
    // No moderators to co-sign — execute immediately
    const newBalance = wallet.balance_usd - amount_usd;

    await db.batch([
      db.prepare(`
        UPDATE crew_wallets SET balance_usd = ?, total_spent_usd = total_spent_usd + ?, updated_at = ?
        WHERE id = ?
      `).bind(newBalance, amount_usd, now, wallet.id),

      db.prepare(`
        INSERT INTO crew_wallet_transactions
          (id, crew_id, crew_wallet_id, type, amount_usd, balance_after_usd, initiated_by, reason, status, required_cosigns, created_at)
        VALUES (?, ?, ?, 'spend', ?, ?, ?, ?, 'executed', 0, ?)
      `).bind(txnId, crewId, wallet.id, amount_usd, newBalance, userId, reason.trim(), now),
    ]);

    return { spend: { id: txnId, status: 'executed', amount_usd, reason: reason.trim(), note: 'No moderators in this crew — spend executed immediately' } };
  }

  // Moderators exist — spend waits for all of them to co-sign
  await db
    .prepare(`
      INSERT INTO crew_wallet_transactions
        (id, crew_id, crew_wallet_id, type, amount_usd, balance_after_usd, initiated_by, reason, status, required_cosigns, created_at)
      VALUES (?, ?, ?, 'spend', ?, NULL, ?, ?, 'pending_cosign', ?, ?)
    `)
    .bind(txnId, crewId, wallet.id, amount_usd, userId, reason.trim(), requiredCosigns, now)
    .run();

  return {
    spend: {
      id: txnId,
      status: 'pending_cosign',
      amount_usd,
      reason: reason.trim(),
      required_cosigns: requiredCosigns,
      cosigns_received: 0,
    },
  };
}

// ── CO-SIGN CREW SPEND (moderator only) ───────────────────────

export async function cosignCrewSpend(transactionId, clerkId, db) {
  const userRow = await db
    .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
    .bind(clerkId)
    .first();
  if (!userRow) return { error: 'User not found' };
  const userId = userRow.id;

  const txn = await db
    .prepare(`SELECT * FROM crew_wallet_transactions WHERE id = ?`)
    .bind(transactionId)
    .first();

  if (!txn) return { error: 'Spend not found' };
  if (txn.status !== 'pending_cosign') return { error: `This spend is already ${txn.status}` };

  const membership = await db
    .prepare(`SELECT role FROM crew_members WHERE crew_id = ? AND user_id = ?`)
    .bind(txn.crew_id, userId)
    .first();

  if (!membership || membership.role !== 'moderator') {
    return { error: 'Only a crew moderator can co-sign a spend' };
  }

  const already = await db
    .prepare(`SELECT id FROM crew_wallet_cosigns WHERE transaction_id = ? AND moderator_id = ?`)
    .bind(transactionId, userId)
    .first();

  if (already) return { error: 'You have already co-signed this spend' };

  await db
    .prepare(`
      INSERT INTO crew_wallet_cosigns (id, transaction_id, moderator_id, signed_at)
      VALUES (?, ?, ?, ?)
    `)
    .bind(crypto.randomUUID(), transactionId, userId, nowISO())
    .run();

  const { results: signs } = await db
    .prepare(`SELECT moderator_id FROM crew_wallet_cosigns WHERE transaction_id = ?`)
    .bind(transactionId)
    .all();

  if (signs.length < txn.required_cosigns) {
    return {
      spend: {
        id: transactionId,
        status: 'pending_cosign',
        required_cosigns: txn.required_cosigns,
        cosigns_received: signs.length,
      },
    };
  }

  // All moderators have signed — execute the spend now
  // All moderators have signed — execute the spend now
  const crewRow = await db.prepare(`SELECT is_frozen FROM crews WHERE id = ?`).bind(txn.crew_id).first();
  if (crewRow?.is_frozen) {
    return { error: 'This crew\'s wallet is frozen — the spend has all required co-signs but cannot execute until an admin lifts the freeze', all_cosigns_received: true };
  }

  const wallet = await db
    .prepare(`SELECT * FROM crew_wallets WHERE id = ?`)
    .bind(txn.crew_wallet_id)
    .first();

  if (wallet.balance_usd < txn.amount_usd) {
    return { error: 'Crew wallet balance has dropped below this spend amount since it was initiated — cannot execute' };
  }

  const now = nowISO();
  const newBalance = wallet.balance_usd - txn.amount_usd;

  await db.batch([
    db.prepare(`
      UPDATE crew_wallets SET balance_usd = ?, total_spent_usd = total_spent_usd + ?, updated_at = ?
      WHERE id = ?
    `).bind(newBalance, txn.amount_usd, now, wallet.id),

    db.prepare(`
      UPDATE crew_wallet_transactions SET status = 'executed', balance_after_usd = ?
      WHERE id = ?
    `).bind(newBalance, transactionId),
  ]);

  return {
    spend: {
      id: transactionId,
      status: 'executed',
      amount_usd: txn.amount_usd,
      balance_after_usd: newBalance,
    },
  };
}

// ── VETO CREW SPEND (any single moderator) ────────────────────

export async function vetoCrewSpend(transactionId, clerkId, reasonBody, db) {
  const userRow = await db
    .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
    .bind(clerkId)
    .first();
  if (!userRow) return { error: 'User not found' };
  const userId = userRow.id;

  const txn = await db
    .prepare(`SELECT * FROM crew_wallet_transactions WHERE id = ?`)
    .bind(transactionId)
    .first();

  if (!txn) return { error: 'Spend not found' };
  if (txn.status !== 'pending_cosign') return { error: `This spend is already ${txn.status}` };

  const membership = await db
    .prepare(`SELECT role FROM crew_members WHERE crew_id = ? AND user_id = ?`)
    .bind(txn.crew_id, userId)
    .first();

  if (!membership || membership.role !== 'moderator') {
    return { error: 'Only a crew moderator can veto a spend' };
  }

  await db
    .prepare(`
      UPDATE crew_wallet_transactions
      SET status = 'vetoed', reason = reason || ' [VETOED: ' || ? || ']'
      WHERE id = ?
    `)
    .bind((reasonBody?.veto_reason ?? 'no reason given').trim(), transactionId)
    .run();

  return { spend: { id: transactionId, status: 'vetoed' } };
}

// ── INVITE TO CREW (captain only) ────────────────────────────

export async function inviteToCrew(crewId, clerkId, targetUsername, db) {
  const userRow = await db.prepare(`SELECT id FROM users WHERE clerk_id = ?`).bind(clerkId).first();
  if (!userRow) return { error: 'User not found' };
  const userId = userRow.id;

  const membership = await db
    .prepare(`SELECT role FROM crew_members WHERE crew_id = ? AND user_id = ?`)
    .bind(crewId, userId)
    .first();
  if (
  !membership ||
  !(await hasCrewPermission(crewId, userId, 'manage_invites', db))
) {
  return { error: 'You do not have permission to send crew invites' };
}

  if (!targetUsername || targetUsername.trim().length === 0) {
    return { error: 'target_username is required' };
  }

  const targetUser = await db
    .prepare(`SELECT id FROM users WHERE username = ?`)
    .bind(targetUsername.trim())
    .first();
  if (!targetUser) return { error: `User @${targetUsername} not found` };
  const targetUserId = targetUser.id;

  if (targetUserId === userId) return { error: 'You cannot invite yourself' };

    const targetMembership = await db
    .prepare(`SELECT id FROM crew_members WHERE crew_id = ? AND user_id = ?`)
    .bind(crewId, targetUserId)
    .first();

  if (targetMembership) return { error: 'That user is already a member of this crew' };

  const existing = await db
    .prepare(`SELECT id FROM crew_join_requests WHERE crew_id = ? AND user_id = ? AND status = 'pending'`)
    .bind(crewId, targetUserId)
    .first();
  if (existing) return { error: 'There is already a pending invite or request for this user' };

    const id = crypto.randomUUID();
  const now = nowISO();
  const crewRow = await db.prepare(`SELECT name FROM crews WHERE id = ?`).bind(crewId).first();

  await db.prepare(`
  INSERT INTO crew_join_requests (id, crew_id, user_id, type, status, created_at)
  VALUES (?, ?, ?, 'invite', 'pending', ?)
`).bind(id, crewId, targetUserId, now).run();

try {
  await publishNotification(db, {
    recipientUserId: targetUserId,
    type: 'crew_invite',
    title: 'Crew Invite',
    body: `You've been invited to join ${crewRow?.name || 'a crew'}.`,
    actionUrl: '/crews',
    preference: 'crew_updates',
    actorType: 'member',
    actorId: userId,
    resourceType: 'crew_join_request',
    resourceId: id,
    requestId: id,
  });
} catch (error) {
  console.error('[crew-invite-notification]', error);
}

    return { invite: { id, crew_id: crewId, target_user_id: targetUserId, status: 'pending' } };
}

// ── REQUEST TO JOIN CREW (any user) ──────────────────────────

export async function requestToJoinCrew(crewId, clerkId, body, db) {
  body = body || {};
	const userRow = await db
    .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
    .bind(clerkId)
    .first();

  if (!userRow) return { error: 'User not found' };

  const userId = userRow.id;

  const crew = await db
    .prepare(`SELECT * FROM crews WHERE id = ?`)
    .bind(crewId)
    .first();

  if (!crew) return { error: 'Crew not found' };

  if (crew.is_locked) {
    return { error: 'This crew is locked and not accepting join requests' };
  }

  const kicked = await db
    .prepare(`
      SELECT id FROM crew_kicks
      WHERE crew_id = ? AND user_id = ?
    `)
    .bind(crewId, userId)
    .first();

  if (kicked) {
    return {
      error: 'You were removed from this crew and need an invite from the captain to rejoin',
    };
  }

  const membership = await db
    .prepare(`
      SELECT id FROM crew_members
      WHERE crew_id = ? AND user_id = ?
    `)
    .bind(crewId, userId)
    .first();

  if (membership) {
    return { error: 'You are already a member of this crew' };
  }

  const existing = await db
    .prepare(`
      SELECT id FROM crew_join_requests
      WHERE crew_id = ?
        AND user_id = ?
        AND status = 'pending'
    `)
    .bind(crewId, userId)
    .first();

  if (existing) {
    return { error: 'You already have a pending invite or request for this crew' };
  }

  const mode = crew.recruitment_mode || 'request';

  if (mode === 'open') {
    const now = nowISO();

    await db.batch([
      db.prepare(`
        INSERT INTO crew_members (
          id, crew_id, user_id, role, joined_at
        )
        VALUES (?, ?, ?, 'member', ?)
      `).bind(
        crypto.randomUUID(),
        crewId,
        userId,
        now
      ),

      db.prepare(`
        UPDATE crews
        SET member_count = member_count + 1
        WHERE id = ?
      `).bind(crewId),
    ]);

    return {
      joined: true,
      crew_id: crewId,
      crew_name: crew.name,
    };
  }

    let application = null;

  if (mode === 'application') {
    const input = body.application || {};
    let recruitmentConfig = {};

    try {
      recruitmentConfig = crew.recruitment_config_json
        ? JSON.parse(crew.recruitment_config_json)
        : {};
    } catch {
      recruitmentConfig = {};
    }
	  
    const allowedFields = [
      'introduction',
      'portfolio_url',
      'work_sample_url',
      'certificate_url',
      'video_url',
    ];

    application = {};

    for (const field of allowedFields) {
      const value = input[field];

      if (value === undefined || value === null || value === '') {
        application[field] = null;
        continue;
      }

      if (typeof value !== 'string' || value.length > 1000) {
        return { error: `Invalid application field: ${field}` };
      }

      if (field.endsWith('_url')) {
        try {
          const parsed = new URL(value);

          if (!['http:', 'https:'].includes(parsed.protocol)) {
            return { error: `Invalid URL in ${field}` };
          }
        } catch {
          return { error: `Invalid URL in ${field}` };
        }
      }

      application[field] = value.trim();
    }

        const requiredEvidence = [
      ['require_portfolio', 'portfolio_url', 'A portfolio link is required'],
      ['require_work_sample', 'work_sample_url', 'A work sample link is required'],
      ['require_certificate', 'certificate_url', 'A certificate link is required'],
      ['require_video_intro', 'video_url', 'A video introduction link is required'],
    ];

    for (const [setting, field, errorMessage] of requiredEvidence) {
      if (recruitmentConfig[setting] && !application[field]) {
        return { error: errorMessage };
      }
    }

    if (
      !application.introduction &&
      !application.portfolio_url &&
      !application.work_sample_url &&
      !application.certificate_url &&
      !application.video_url
    ) {
      return {
        error: 'Your application must include an introduction or supporting evidence',
      };
    }
  }

  const id = crypto.randomUUID();
  const now = nowISO();

  const captainRow = await db
    .prepare(`
      SELECT user_id
      FROM crew_members
      WHERE crew_id = ? AND role = 'captain'
    `)
    .bind(crewId)
    .first();

  await db.prepare(`
    INSERT INTO crew_join_requests (
      id,
      crew_id,
      user_id,
      type,
      status,
      created_at,
      application_json,
      submitted_at
    )
    VALUES (?, ?, ?, 'request', 'pending', ?, ?, ?)
  `).bind(
    id,
    crewId,
    userId,
    now,
    application ? JSON.stringify(application) : null,
    now
  ).run();

  if (captainRow) {
    try {
      await publishNotification(db, {
        recipientUserId: captainRow.user_id,
        type: 'crew_join_request',
        title: mode === 'application'
          ? 'New Crew Application'
          : 'Join Request',
        body: mode === 'application'
          ? `Someone submitted an application to join ${crew.name}.`
          : `Someone requested to join ${crew.name}.`,
        actionUrl: '/crews',
        preference: 'crew_updates',
        actorType: 'member',
        actorId: userId,
        resourceType: 'crew_join_request',
        resourceId: id,
        requestId: id,
      });
    } catch (error) {
      console.error('[crew-join-request-notification]', error);
    }
  }

  return {
    request: {
      id,
      crew_id: crewId,
      status: 'pending',
      type: mode === 'application' ? 'application' : 'request',
    },
  };
}

// ── RESPOND TO JOIN REQUEST/INVITE ───────────────────────────

export async function respondToJoinRequest(requestId, clerkId, accept, db) {
  const userRow = await db.prepare(`SELECT id FROM users WHERE clerk_id = ?`).bind(clerkId).first();
  if (!userRow) return { error: 'User not found' };
  const userId = userRow.id;

  const jr = await db.prepare(`SELECT * FROM crew_join_requests WHERE id = ?`).bind(requestId).first();
  if (!jr) return { error: 'Join request not found' };
  if (jr.status !== 'pending') return { error: `This ${jr.type} is already ${jr.status}` };

  if (jr.type === 'invite') {
    if (jr.user_id !== userId) return { error: 'Only the invited user can respond to this invite' };
  } else {
    const membership = await db
      .prepare(`SELECT role FROM crew_members WHERE crew_id = ? AND user_id = ?`)
      .bind(jr.crew_id, userId)
      .first();
        if (
      !membership ||
      !(await hasCrewPermission(jr.crew_id, userId, 'manage_join_requests', db))
    ) {
      return { error: 'You do not have permission to manage join requests' };
    }
  }

  const now = nowISO();

  if (!accept) {
    await db
      .prepare(`UPDATE crew_join_requests SET status = 'declined', responded_at = ? WHERE id = ?`)
      .bind(now, requestId)
      .run();
    return { request: { id: requestId, status: 'declined' } };
  }

    const alreadyInCrew = await db
    .prepare(`SELECT id FROM crew_members WHERE crew_id = ? AND user_id = ?`)
    .bind(jr.crew_id, jr.user_id)
    .first();

  if (alreadyInCrew) return { error: 'That user is already a member of this crew' };

  await db.batch([
    db.prepare(`UPDATE crew_join_requests SET status = 'accepted', responded_at = ? WHERE id = ?`).bind(now, requestId),
    db.prepare(`
      INSERT INTO crew_members (id, crew_id, user_id, role, joined_at)
      VALUES (?, ?, ?, 'member', ?)
    `).bind(crypto.randomUUID(), jr.crew_id, jr.user_id, now),
    db.prepare(`UPDATE crews SET member_count = member_count + 1 WHERE id = ?`).bind(jr.crew_id),
  ]);

  return { request: { id: requestId, status: 'accepted', crew_id: jr.crew_id } };
}

// ── GET MY PENDING CREW INVITES (invites sent to me) ──────────

export async function getMyPendingCrewInvites(clerkId, db) {
  const userRow = await db.prepare(`SELECT id FROM users WHERE clerk_id = ?`).bind(clerkId).first();
  if (!userRow) return { error: 'User not found' };

  const { results } = await db
    .prepare(`
      SELECT jr.id, jr.crew_id, jr.created_at, c.name AS crew_name, c.description AS crew_description
      FROM crew_join_requests jr
      JOIN crews c ON c.id = jr.crew_id
      WHERE jr.user_id = ? AND jr.type = 'invite' AND jr.status = 'pending'
      ORDER BY jr.created_at DESC
    `)
    .bind(userRow.id)
    .all();

  return { invites: results };
}

// ── GET PENDING JOIN REQUESTS FOR MY CREW (captain only) ───────

export async function getPendingJoinRequestsForCrew(crewId, clerkId, db) {
  const userRow = await db
    .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
    .bind(clerkId)
    .first();

  if (!userRow) return { error: 'User not found' };

  const allowed = await hasCrewPermission(
    crewId,
    userRow.id,
    'manage_join_requests',
    db
  );

  if (!allowed) {
    return { error: 'You do not have permission to view join requests' };
  }

  const { results } = await db
    .prepare(`
      SELECT
        jr.id,
        jr.user_id,
        jr.created_at,
        jr.submitted_at,
        jr.application_json,
        u.username,
u.league,
upd.profile_photo_media_id,
CASE
  WHEN COALESCE(upd.profile_photo_visible, 1) = 0 THEN NULL
  WHEN upd.profile_photo_media_id IS NULL THEN NULL
  ELSE '/api/profile/media/' || upd.profile_photo_media_id
END AS profile_photo_url
      FROM crew_join_requests jr
      JOIN users u ON u.id = jr.user_id
	  LEFT JOIN user_profile_details upd
  ON upd.user_id = u.id
      WHERE jr.crew_id = ?
        AND jr.type = 'request'
        AND jr.status = 'pending'
      ORDER BY jr.created_at DESC
    `)
    .bind(crewId)
    .all();

  return {
    requests: results.map(request => {
      let application = null;

      if (request.application_json) {
        try {
          application = JSON.parse(request.application_json);
        } catch {
          application = null;
        }
      }

      return {
        ...request,
        application,
        application_json: undefined,
      };
    }),
  };
}

// ── LEAVE CREW (with captaincy succession) ───────────────────


export async function leaveCrew(crewId, clerkId, db) {
  const userRow = await db
    .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
    .bind(clerkId)
    .first();

  if (!userRow) return { error: 'User not found' };

  const userId = userRow.id;

    if (!crewId) return { error: 'crew_id is required' };

  const membership = await db
    .prepare(`SELECT * FROM crew_members WHERE crew_id = ? AND user_id = ?`)
    .bind(crewId, userId)
    .first();

  if (!membership) return { error: 'You are not a member of this crew' };
  const now = nowISO();

  // Non-Captain member leaves.
  if (membership.role !== 'captain') {
    const statements = [
      db.prepare(`DELETE FROM crew_members WHERE id = ?`)
        .bind(membership.id),

      db.prepare(`UPDATE crews SET member_count = member_count - 1 WHERE id = ?`)
        .bind(crewId),
    ];

    if (membership.role === 'vice_captain') {
      statements.push(
        db.prepare(`
          DELETE FROM crew_role_delegations
          WHERE crew_id = ? AND vice_captain_user_id = ?
        `).bind(crewId, userId)
      );
    }

    await db.batch(statements);

    return { left: true, crew_id: crewId };
  }

  // Captain is leaving. Apply the approved succession order.
  let successor = await db
    .prepare(`
      SELECT *
      FROM crew_members
      WHERE crew_id = ?
        AND role = 'vice_captain'
        AND user_id != ?
      ORDER BY joined_at ASC
      LIMIT 1
    `)
    .bind(crewId, userId)
    .first();

  if (!successor) {
    successor = await db
      .prepare(`
        SELECT *
        FROM crew_members
        WHERE crew_id = ?
          AND role = 'moderator'
          AND user_id != ?
        ORDER BY joined_at ASC
        LIMIT 1
      `)
      .bind(crewId, userId)
      .first();
  }

  if (!successor) {
    successor = await db
      .prepare(`
        SELECT *
        FROM crew_members
        WHERE crew_id = ?
          AND role = 'member'
          AND user_id != ?
        ORDER BY joined_at ASC
        LIMIT 1
      `)
      .bind(crewId, userId)
      .first();
  }

  // No eligible successor: crew becomes empty.
  if (!successor) {
    await db.batch([
      db.prepare(`DELETE FROM crew_role_delegations WHERE crew_id = ? AND vice_captain_user_id = ?`)
        .bind(crewId, userId),

      db.prepare(`DELETE FROM crew_members WHERE id = ?`)
        .bind(membership.id),

      db.prepare(`UPDATE crews SET member_count = 0 WHERE id = ?`)
        .bind(crewId),
    ]);

    return {
      left: true,
      crew_id: crewId,
      note: 'Crew now has no members',
    };
  }

  const historyId = crypto.randomUUID();

  const statements = [
    db.prepare(`DELETE FROM crew_role_delegations WHERE crew_id = ? AND vice_captain_user_id = ?`)
      .bind(crewId, userId),

    db.prepare(`DELETE FROM crew_members WHERE id = ?`)
      .bind(membership.id),

    db.prepare(`UPDATE crew_members SET role = 'captain' WHERE id = ?`)
      .bind(successor.id),

    db.prepare(`UPDATE crews SET member_count = member_count - 1 WHERE id = ?`)
      .bind(crewId),

    db.prepare(`
      INSERT INTO crew_governance_history
        (id, crew_id, actor_user_id, target_user_id, action,
         previous_role, new_role, created_at)
      VALUES (?, ?, ?, ?, 'role_changed', ?, 'captain', ?)
    `).bind(
      historyId,
      crewId,
      userId,
      successor.user_id,
      successor.role,
      now
    ),
  ];

  // The new Captain no longer needs Vice Captain delegations.
  if (successor.role === 'vice_captain') {
    statements.push(
      db.prepare(`
        DELETE FROM crew_role_delegations
        WHERE crew_id = ? AND vice_captain_user_id = ?
      `).bind(crewId, successor.user_id)
    );
  }

  await db.batch(statements);

  return {
    left: true,
    crew_id: crewId,
    new_captain_id: successor.user_id,
  };
}

// ── KICK MEMBER (captain only) ────────────────────────────────

export async function kickMember(crewId, clerkId, targetUserId, db) {
  const userRow = await db.prepare(`SELECT id FROM users WHERE clerk_id = ?`).bind(clerkId).first();
  if (!userRow) return { error: 'User not found' };
  const userId = userRow.id;

  const membership = await db
    .prepare(`SELECT role FROM crew_members WHERE crew_id = ? AND user_id = ?`)
    .bind(crewId, userId)
    .first();
    if (
    !membership ||
    !(await hasCrewPermission(crewId, userId, 'remove_members', db))
  ) {
    return { error: 'You do not have permission to remove crew members' };
  }
  if (targetUserId === userId) return { error: 'Use leave-crew to remove yourself' };

  const target = await db
    .prepare(`SELECT * FROM crew_members WHERE crew_id = ? AND user_id = ?`)
    .bind(crewId, targetUserId)
    .first();
  if (!target) return { error: 'That user is not a member of this crew' };
  if (target.role === 'captain') {
  return { error: 'The crew captain cannot be removed by another member' };
}

  const crewRow = await db.prepare(`SELECT name FROM crews WHERE id = ?`).bind(crewId).first();

    const kickedAt = nowISO();

    await db.batch([
    db.prepare(`DELETE FROM crew_members WHERE id = ?`).bind(target.id),
    db.prepare(`UPDATE crews SET member_count = member_count - 1 WHERE id = ?`).bind(crewId),
    db.prepare(`
      INSERT INTO crew_kicks (id, crew_id, user_id, kicked_at)
      VALUES (?, ?, ?, ?)
    `).bind(crypto.randomUUID(), crewId, targetUserId, kickedAt),
    db.prepare(`
      DELETE FROM crew_role_delegations
      WHERE crew_id = ? AND vice_captain_user_id = ?
    `).bind(crewId, targetUserId),
  ]);

  try {
  await publishNotification(db, {
    recipientUserId: targetUserId,
    type: 'crew_kicked',
    title: 'Removed from crew',
    body: `You were removed from ${crewRow?.name || 'a crew'}.`,
    actionUrl: '/crews',
    preference: 'crew_updates',
    actorType: 'member',
    actorId: userId,
    resourceType: 'crew',
    resourceId: crewId,
    requestId: `${crewId}:${targetUserId}:kicked:${kickedAt}`,
  });
} catch (error) {
  console.error('[crew-kicked-notification]', error);
}

  return { kicked: true, crew_id: crewId, target_user_id: targetUserId };
}

// ── LOCK / UNLOCK CREW (captain only) ────────────────────────
export async function setCrewLocked(crewId, clerkId, locked, db) {
  const userRow = await db.prepare(`SELECT id FROM users WHERE clerk_id = ?`).bind(clerkId).first();
  if (!userRow) return { error: 'User not found' };
  const userId = userRow.id;

  const membership = await db
    .prepare(`SELECT role FROM crew_members WHERE crew_id = ? AND user_id = ?`)
    .bind(crewId, userId)
    .first();
  if (
    !membership ||
    !(await hasCrewPermission(crewId, userId, 'manage_crew_lock', db))
  ) {
    return { error: 'You do not have permission to lock or unlock this crew' };
  }
  await db.prepare(`UPDATE crews SET is_locked = ? WHERE id = ?`).bind(locked ? 1 : 0, crewId).run();

  return { crew_id: crewId, is_locked: !!locked };
}

export async function getCrewRoleDelegations(crewId, clerkId, db) {
  const userRow = await db
    .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
    .bind(clerkId)
    .first();

  if (!userRow) return { error: 'User not found' };

  const captain = await db
    .prepare(`
      SELECT role FROM crew_members
      WHERE crew_id = ? AND user_id = ?
    `)
    .bind(crewId, userRow.id)
    .first();

  if (!captain || captain.role !== 'captain') {
    return { error: 'Only the crew captain can view role delegations' };
  }

  const { results } = await db
    .prepare(`
      SELECT d.id, d.vice_captain_user_id, d.permission,
             d.granted_by_user_id, d.created_at, u.username
      FROM crew_role_delegations d
      JOIN users u ON u.id = d.vice_captain_user_id
      WHERE d.crew_id = ?
      ORDER BY d.created_at ASC
    `)
    .bind(crewId)
    .all();

  return { delegations: results };
}

export async function grantCrewRoleDelegation(
  crewId, clerkId, targetUserId, permission, db
) {
  if (!VICE_CAPTAIN_PERMISSIONS.includes(permission)) {
    return { error: 'Invalid delegation permission' };
  }

  const userRow = await db
    .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
    .bind(clerkId)
    .first();

  if (!userRow) return { error: 'User not found' };

  const captain = await db
    .prepare(`
      SELECT role FROM crew_members
      WHERE crew_id = ? AND user_id = ?
    `)
    .bind(crewId, userRow.id)
    .first();

  if (!captain || captain.role !== 'captain') {
    return { error: 'Only the crew captain can grant permissions' };
  }

  const target = await db
    .prepare(`
      SELECT role FROM crew_members
      WHERE crew_id = ? AND user_id = ?
    `)
    .bind(crewId, targetUserId)
    .first();

  if (!target || target.role !== 'vice_captain') {
    return { error: 'Delegations can only be granted to the current Vice Captain' };
  }

  const id = crypto.randomUUID();
  const createdAt = nowISO();

    try {
    await db.batch([
      db.prepare(`
        INSERT INTO crew_role_delegations
          (id, crew_id, vice_captain_user_id, permission,
           granted_by_user_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).bind(id, crewId, targetUserId, permission, userRow.id, createdAt),

      db.prepare(`
        INSERT INTO crew_governance_events (
          id, crew_id, actor_user_id, target_user_id,
          event_type, details_json, created_at
        )
        VALUES (?, ?, ?, ?, 'vice_captain_permission_granted', ?, ?)
      `).bind(
        crypto.randomUUID(),
        crewId,
        userRow.id,
        targetUserId,
        JSON.stringify({ permission }),
        createdAt
      ),
    ]);
  } catch (error) {
    if (String(error?.message || '').includes('UNIQUE')) {
      return { error: 'This permission has already been granted' };
    }
    throw error;
  }

  return { success: true, delegation: {
    id,
    crew_id: crewId,
    vice_captain_user_id: targetUserId,
    permission,
    created_at: createdAt,
  }};
}

export async function revokeCrewRoleDelegation(
  crewId, clerkId, targetUserId, permission, db
) {
  if (!VICE_CAPTAIN_PERMISSIONS.includes(permission)) {
    return { error: 'Invalid delegation permission' };
  }

  const userRow = await db
    .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
    .bind(clerkId)
    .first();

  if (!userRow) return { error: 'User not found' };

  const captain = await db
    .prepare(`
      SELECT role FROM crew_members
      WHERE crew_id = ? AND user_id = ?
    `)
    .bind(crewId, userRow.id)
    .first();

  if (!captain || captain.role !== 'captain') {
    return { error: 'Only the crew captain can revoke permissions' };
  }

    const existing = await db.prepare(`
    SELECT id
    FROM crew_role_delegations
    WHERE crew_id = ?
      AND vice_captain_user_id = ?
      AND permission = ?
  `).bind(crewId, targetUserId, permission).first();

  if (!existing) {
    return { error: 'Delegation not found' };
  }

  const revokedAt = nowISO();

  await db.batch([
    db.prepare(`
      DELETE FROM crew_role_delegations
      WHERE crew_id = ?
        AND vice_captain_user_id = ?
        AND permission = ?
    `).bind(crewId, targetUserId, permission),

    db.prepare(`
      INSERT INTO crew_governance_events (
        id, crew_id, actor_user_id, target_user_id,
        event_type, details_json, created_at
      )
      VALUES (?, ?, ?, ?, 'vice_captain_permission_revoked', ?, ?)
    `).bind(
      crypto.randomUUID(),
      crewId,
      userRow.id,
      targetUserId,
      JSON.stringify({ permission }),
      revokedAt
    ),
  ]);

  return { success: true, revoked: true };
}

// ── PROMOTE / DEMOTE MODERATOR (captain only) ─────────────────

export async function setCrewMemberRole(crewId, clerkId, targetUserId, newRole, db) {
  const allowedRoles = ['vice_captain', 'moderator', 'treasurer', 'member'];

  if (!allowedRoles.includes(newRole)) {
    return { error: 'Invalid crew role' };
  }

  const userRow = await db
    .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
    .bind(clerkId)
    .first();

  if (!userRow) return { error: 'User not found' };

  const actorId = userRow.id;

  const actor = await db
    .prepare(`SELECT role FROM crew_members WHERE crew_id = ? AND user_id = ?`)
    .bind(crewId, actorId)
    .first();

  if (!actor || actor.role !== 'captain') {
    return { error: 'Only the crew captain can manage crew roles' };
  }

  if (actorId === targetUserId) {
    return { error: 'The captain cannot change their own role' };
  }

  const target = await db
    .prepare(`SELECT id, role FROM crew_members WHERE crew_id = ? AND user_id = ?`)
    .bind(crewId, targetUserId)
    .first();

  if (!target) {
    return { error: 'That user is not a member of this crew' };
  }

  if (target.role === 'captain') {
    return { error: 'The captain role cannot be changed through this action' };
  }

  const previousRole = target.role;

  if (previousRole === newRole) {
    return { error: `That member is already a ${newRole}` };
  }

  if (newRole !== 'member') {
    const existing = await db
      .prepare(`
        SELECT user_id
        FROM crew_members
        WHERE crew_id = ? AND role = ? AND user_id != ?
      `)
      .bind(crewId, newRole, targetUserId)
      .first();

    if (existing) {
      return { error: `This crew already has a ${newRole.replace('_', ' ')}` };
    }
  }

  const now = nowISO();
  const historyId = crypto.randomUUID();

  let action = 'role_changed';

  if (newRole === 'member') {
    action = 'role_removed';
  } else if (previousRole === 'member') {
    action = 'role_appointed';
  }

  await db.batch([
    db.prepare(`
      UPDATE crew_members
      SET role = ?
      WHERE id = ?
    `).bind(newRole, target.id),

    db.prepare(`
      INSERT INTO crew_governance_history
        (id, crew_id, actor_user_id, target_user_id, action,
         previous_role, new_role, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      historyId,
      crewId,
      actorId,
      targetUserId,
      action,
      previousRole,
      newRole,
      now
    ),
	      db.prepare(`
      INSERT INTO crew_governance_events (
        id, crew_id, actor_user_id, target_user_id,
        event_type, details_json, created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).bind(
      crypto.randomUUID(),
      crewId,
      actorId,
      targetUserId,
      newRole === 'member' && previousRole !== 'member'
        ? 'officer_role_removed'
        : 'officer_role_changed',
      JSON.stringify({
        previous_role: previousRole,
        new_role: newRole,
      }),
      now
    ),
	  ...(previousRole === 'vice_captain' && newRole !== 'vice_captain'
  ? [
      db.prepare(`
        DELETE FROM crew_role_delegations
        WHERE crew_id = ? AND vice_captain_user_id = ?
      `).bind(crewId, targetUserId),
    ]
  : []),
  ]);

  return {
    success: true,
    crew_id: crewId,
    target_user_id: targetUserId,
    previous_role: previousRole,
    role: newRole,
    history_id: historyId,
  };
}
// ── DISBAND CREW (captain only) ───────────────────────────────

export async function disbandCrew(crewId, clerkId, db) {
  const userRow = await db.prepare(`SELECT id FROM users WHERE clerk_id = ?`).bind(clerkId).first();
  if (!userRow) return { error: 'User not found' };
  const userId = userRow.id;

  const membership = await db
    .prepare(`SELECT role FROM crew_members WHERE crew_id = ? AND user_id = ?`)
    .bind(crewId, userId)
    .first();
  if (!membership || membership.role !== 'captain') return { error: 'Only the crew captain can disband the crew' };

  const crew = await db.prepare(`SELECT * FROM crews WHERE id = ?`).bind(crewId).first();
  if (!crew) return { error: 'Crew not found' };

  const wallet = await db.prepare(`SELECT * FROM crew_wallets WHERE crew_id = ?`).bind(crewId).first();

  const { results: members } = await db
    .prepare(`SELECT user_id FROM crew_members WHERE crew_id = ?`)
    .bind(crewId)
    .all();

  const now = nowISO();
  const statements = [];
  let splitAmount = 0;
  let perMember = 0;

  if (wallet && wallet.balance_usd > 0 && members.length > 0) {
    splitAmount = wallet.balance_usd;
    perMember = Math.floor((splitAmount / members.length) * 100) / 100; // round down to cents
    const distributed = perMember * members.length;
    const remainder = Math.round((splitAmount - distributed) * 100) / 100; // goes to captain

    for (const member of members) {
      const amount = member.user_id === userId ? perMember + remainder : perMember;
      if (amount <= 0) continue;

      statements.push(
        db.prepare(`
          UPDATE wallets SET balance_usd = balance_usd + ?, updated_at = ? WHERE user_id = ?
        `).bind(amount, now, member.user_id)
      );
      statements.push(
        db.prepare(`
          INSERT INTO wallet_transactions
            (id, wallet_id, user_id, type, amount_usd, balance_after_usd, reference, description, created_at)
          SELECT ?, id, ?, 'challenge_payout', ?,
                 (SELECT balance_usd FROM wallets WHERE user_id = ?), ?, ?, ?
          FROM wallets WHERE user_id = ?
        `).bind(
          crypto.randomUUID(), member.user_id, amount, member.user_id,
          crewId, `Crew disband payout from "${crew.name}"`, now, member.user_id
        )
      );
    }

    statements.push(
      db.prepare(`
        UPDATE crew_wallets SET balance_usd = 0, total_spent_usd = total_spent_usd + ?, updated_at = ?
        WHERE crew_id = ?
      `).bind(splitAmount, now, crewId)
    );
    statements.push(
      db.prepare(`
        INSERT INTO crew_wallet_transactions
          (id, crew_id, crew_wallet_id, type, amount_usd, balance_after_usd, initiated_by, reason, status, required_cosigns, created_at)
        VALUES (?, ?, ?, 'disband_split', ?, 0, ?, ?, 'executed', 0, ?)
      `).bind(crypto.randomUUID(), crewId, wallet.id, splitAmount, userId, `Crew disbanded — balance split among ${members.length} member(s)`, now)
    );
  }

  statements.push(db.prepare(`DELETE FROM crew_members WHERE crew_id = ?`).bind(crewId));
  statements.push(db.prepare(`DELETE FROM crews WHERE id = ?`).bind(crewId));

  await db.batch(statements);

  return {
    disbanded: true,
    crew_id: crewId,
    members_paid: members.length,
    total_split_usd: splitAmount,
  };
}

// ── EDIT CREW RULES (captain only) ────────────────────────────

export async function setCrewRules(crewId, clerkId, rules, db) {
  const userRow = await db.prepare(`SELECT id FROM users WHERE clerk_id = ?`).bind(clerkId).first();
  if (!userRow) return { error: 'User not found' };
  const userId = userRow.id;

  const membership = await db
    .prepare(`SELECT role FROM crew_members WHERE crew_id = ? AND user_id = ?`)
    .bind(crewId, userId)
    .first();
  if (
    !membership ||
    !(await hasCrewPermission(crewId, userId, 'edit_crew_rules', db))
  ) {
    return { error: 'You do not have permission to edit crew rules' };
  }
  if (rules && rules.length > 2000) return { error: 'Rules must be 2000 characters or less' };

  await db.prepare(`UPDATE crews SET rules = ? WHERE id = ?`).bind(rules?.trim() ?? null, crewId).run();

  return { crew_id: crewId, rules: rules?.trim() ?? null };
}

// ── MUTE MEMBER (captain or moderator) ─────────────────────────

export async function muteMember(crewId, clerkId, targetUserId, durationHours, reason, db) {
  const userRow = await db.prepare(`SELECT id FROM users WHERE clerk_id = ?`).bind(clerkId).first();
  if (!userRow) return { error: 'User not found' };
  const userId = userRow.id;

  const membership = await db
    .prepare(`SELECT role FROM crew_members WHERE crew_id = ? AND user_id = ?`)
    .bind(crewId, userId)
    .first();
  if (
    !membership ||
    (
      membership.role !== 'captain' &&
      membership.role !== 'moderator' &&
      !(await hasCrewPermission(crewId, userId, 'moderate_discussions', db))
    )
  ) {
    return { error: 'You do not have permission to mute crew members' };
  }    

  if (!durationHours || durationHours <= 0) return { error: 'durationHours must be a positive number' };
  if (!reason || reason.trim().length === 0) return { error: 'A reason is required to mute a member' };

  const target = await db
    .prepare(`SELECT role FROM crew_members WHERE crew_id = ? AND user_id = ?`)
    .bind(crewId, targetUserId)
    .first();
  if (!target) return { error: 'That user is not a member of this crew' };
  if (target.role === 'captain') return { error: 'Cannot mute the crew captain' };

  const now = nowISO();
  const mutedUntil = new Date(Date.now() + durationHours * 60 * 60 * 1000).toISOString();
  const id = crypto.randomUUID();

  await db
    .prepare(`
      INSERT INTO crew_mutes (id, crew_id, user_id, reason, muted_until, muted_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `)
    .bind(id, crewId, targetUserId, reason.trim(), mutedUntil, userId, now)
    .run();

  return { mute: { id, crew_id: crewId, target_user_id: targetUserId, muted_until: mutedUntil, reason: reason.trim() } };
}

// ── CHECK IF MUTED (helper — used elsewhere to gate posting/battles) ──

export async function isMemberMuted(crewId, userId, db) {
  const activeMute = await db
    .prepare(`
      SELECT id, muted_until, reason FROM crew_mutes
      WHERE crew_id = ? AND user_id = ? AND muted_until > ?
      ORDER BY muted_until DESC LIMIT 1
    `)
    .bind(crewId, userId, nowISO())
    .first();

return activeMute ? { muted: true, muted_until: activeMute.muted_until, reason: activeMute.reason } : { muted: false };
}

export async function deleteCrewMessage(messageId, clerkId, db) {
  const userRow = await db.prepare(`SELECT id FROM users WHERE clerk_id = ?`).bind(clerkId).first();
  if (!userRow) return { error: 'User not found' };
  const userId = userRow.id;

  const message = await db
    .prepare(`SELECT crew_id, deleted_at FROM crew_messages WHERE id = ?`)
    .bind(messageId)
    .first();

  if (!message) return { error: 'Message not found' };
  if (message.deleted_at) return { error: 'Message already deleted' };

  const member = await db
    .prepare(`SELECT role FROM crew_members WHERE crew_id = ? AND user_id = ?`)
    .bind(message.crew_id, userId)
    .first();

  if (
    !member ||
    (
      member.role !== 'captain' &&
      member.role !== 'moderator' &&
      !(await hasCrewPermission(message.crew_id, userId, 'moderate_discussions', db))
    )
  ) {
    return { error: 'You do not have permission to delete crew messages' };
  }

    await db
    .prepare(`UPDATE crew_messages SET deleted_at = ?, deleted_by = ? WHERE id = ?`)
    .bind(new Date().toISOString(), userId, messageId)
    .run();

  return { deleted: true, message_id: messageId };
}

// ── PIN CREW MESSAGE (captain only, max 3 pinned — oldest auto-unpins) ──

export async function pinCrewMessage(messageId, clerkId, db) {
  const userRow = await db.prepare(`SELECT id FROM users WHERE clerk_id = ?`).bind(clerkId).first();
  if (!userRow) return { error: 'User not found' };
  const userId = userRow.id;

  const message = await db
    .prepare(`SELECT crew_id, deleted_at, pinned_at FROM crew_messages WHERE id = ?`)
    .bind(messageId)
    .first();
  if (!message) return { error: 'Message not found' };
  if (message.deleted_at) return { error: 'Cannot pin a deleted message' };
  if (message.pinned_at) return { error: 'Message is already pinned' };

  const membership = await db
    .prepare(`SELECT role FROM crew_members WHERE crew_id = ? AND user_id = ?`)
    .bind(message.crew_id, userId)
    .first();
  if (!membership || membership.role !== 'captain') {
    return { error: 'Only the crew captain can pin messages' };
  }

  const { results: pinned } = await db
    .prepare(`SELECT id FROM crew_messages WHERE crew_id = ? AND pinned_at IS NOT NULL ORDER BY pinned_at ASC`)
    .bind(message.crew_id)
    .all();

  const now = nowISO();
  const statements = [
    db.prepare(`UPDATE crew_messages SET pinned_at = ?, pinned_by = ? WHERE id = ?`)
      .bind(now, userId, messageId),
  ];

  if (pinned.length >= 3) {
    const oldest = pinned[0];
    statements.push(
      db.prepare(`UPDATE crew_messages SET pinned_at = NULL, pinned_by = NULL WHERE id = ?`).bind(oldest.id)
    );
  }

  await db.batch(statements);

  return { pinned: true, message_id: messageId, auto_unpinned_id: pinned.length >= 3 ? pinned[0].id : null };
}

// ── UNPIN CREW MESSAGE (captain only) ─────────────────────────

export async function unpinCrewMessage(messageId, clerkId, db) {
  const userRow = await db.prepare(`SELECT id FROM users WHERE clerk_id = ?`).bind(clerkId).first();
  if (!userRow) return { error: 'User not found' };
  const userId = userRow.id;

  const message = await db
    .prepare(`SELECT crew_id, pinned_at FROM crew_messages WHERE id = ?`)
    .bind(messageId)
    .first();
  if (!message) return { error: 'Message not found' };
  if (!message.pinned_at) return { error: 'Message is not pinned' };

  const membership = await db
    .prepare(`SELECT role FROM crew_members WHERE crew_id = ? AND user_id = ?`)
    .bind(message.crew_id, userId)
    .first();
  if (!membership || membership.role !== 'captain') {
    return { error: 'Only the crew captain can unpin messages' };
  }

  await db.prepare(`UPDATE crew_messages SET pinned_at = NULL, pinned_by = NULL WHERE id = ?`).bind(messageId).run();

  return { unpinned: true, message_id: messageId };
}

// ── GET PINNED CREW MESSAGES ───────────────────────────────────

export async function getPinnedCrewMessages(crewId, db) {
  const { results } = await db
    .prepare(`
      SELECT m.id, m.content, m.created_at, m.pinned_at, m.sender_id, u.username AS sender_username
      FROM crew_messages m
      JOIN users u ON u.id = m.sender_id
      WHERE m.crew_id = ? AND m.pinned_at IS NOT NULL AND m.deleted_at IS NULL
      ORDER BY m.pinned_at DESC
    `)
    .bind(crewId)
    .all();
  return { pinned: results };
}

export async function getCrewMessages(crewId, limit, before, db) {
  const params = [crewId];
  let query = `
    SELECT
      m.id, m.sender_id, m.content, m.created_at, m.deleted_at, m.reply_to_message_id,
      r.content AS reply_content, r.deleted_at AS reply_deleted_at,
      ru.username AS reply_sender_username
    FROM crew_messages m
    LEFT JOIN crew_messages r ON r.id = m.reply_to_message_id
    LEFT JOIN users ru ON ru.id = r.sender_id
    WHERE m.crew_id = ?
  `;

  if (before) {
    query += ` AND m.created_at < ?`;
    params.push(before);
  }

  query += ` ORDER BY m.created_at DESC LIMIT ?`;
  params.push(limit || 50);

  const { results } = await db.prepare(query).bind(...params).all();

  return results.map(m => ({
    id: m.id,
    sender_id: m.sender_id,
    content: m.deleted_at ? null : m.content,
    deleted: !!m.deleted_at,
    created_at: m.created_at,
    reply_to: m.reply_to_message_id ? {
      id: m.reply_to_message_id,
      sender_username: m.reply_sender_username,
      content: m.reply_deleted_at ? null : (m.reply_content || '').slice(0, 80),
      deleted: !!m.reply_deleted_at,
    } : null,
  }));
}

// ── CAST CREW BATTLE VOTE (anyone except battle participants) ──

export async function castCrewBattleVote(battleId, clerkId, votedCrewId, db) {
  const userRow = await db.prepare(`SELECT id FROM users WHERE clerk_id = ?`).bind(clerkId).first();
  if (!userRow) return { error: 'User not found' };
  const userId = userRow.id;

  const battle = await db.prepare(`SELECT * FROM crew_battles WHERE id = ?`).bind(battleId).first();
  if (!battle) return { error: 'Crew battle not found' };
  if (battle.status !== 'active') return { error: 'This battle is not open for voting yet' };
  if (new Date(battle.ends_at) <= new Date()) return { error: 'Voting has closed for this battle' };

  if (votedCrewId !== battle.challenger_crew_id && votedCrewId !== battle.target_crew_id) {
    return { error: 'voted_crew_id must be one of the battling crews' };
  }

  const isParticipant = await db
    .prepare(`
      SELECT id FROM crew_members
      WHERE user_id = ? AND (crew_id = ? OR crew_id = ?)
    `)
    .bind(userId, battle.challenger_crew_id, battle.target_crew_id)
    .first();
  if (isParticipant) return { error: 'Members of either battling crew cannot vote on this battle' };

  const existing = await db
    .prepare(`SELECT id FROM crew_battle_votes WHERE battle_id = ? AND voter_id = ?`)
    .bind(battleId, userId)
    .first();
  if (existing) return { error: 'You have already voted on this battle' };

  await db
    .prepare(`
      INSERT INTO crew_battle_votes (id, battle_id, voter_id, voted_crew_id, created_at)
      VALUES (?, ?, ?, ?, ?)
    `)
    .bind(crypto.randomUUID(), battleId, userId, votedCrewId, nowISO())
    .run();

  return { voted: true, battle_id: battleId, voted_crew_id: votedCrewId };
}

// ── CLOSE CREW BATTLE WINDOW (tally votes, open dispute window) ──

export async function closeCrewBattleWindow(battleId, db) {
  const battle = await db.prepare(`SELECT * FROM crew_battles WHERE id = ?`).bind(battleId).first();
  if (!battle) return { error: 'Crew battle not found' };
  if (battle.status !== 'active') return { error: 'Battle is not active' };
  if (new Date(battle.ends_at) > new Date()) return { error: 'Battle voting window has not ended yet' };

  const challengerVotes = await db
    .prepare(`SELECT COUNT(*) as c FROM crew_battle_votes WHERE battle_id = ? AND voted_crew_id = ?`)
    .bind(battleId, battle.challenger_crew_id)
    .first();
  const targetVotes = await db
    .prepare(`SELECT COUNT(*) as c FROM crew_battle_votes WHERE battle_id = ? AND voted_crew_id = ?`)
    .bind(battleId, battle.target_crew_id)
    .first();

  const now = nowISO();

  if (challengerVotes.c === targetVotes.c) {
    await db
      .prepare(`UPDATE crew_battles SET status = 'active', dispute_status = 'admin_review' WHERE id = ?`)
      .bind(battleId)
      .run();
    return { battle_id: battleId, result: 'tie', dispute_status: 'admin_review' };
  }

  const winnerCrewId = challengerVotes.c > targetVotes.c ? battle.challenger_crew_id : battle.target_crew_id;
  const disputeDeadline = new Date(Date.now() + 4.5 * 60 * 60 * 1000).toISOString();

  await db
    .prepare(`
      UPDATE crew_battles
      SET status = 'active', winner_crew_id = ?, dispute_status = 'awaiting_dispute', dispute_deadline = ?
      WHERE id = ?
    `)
    .bind(winnerCrewId, disputeDeadline, battleId)
    .run();

  return { battle_id: battleId, winner_crew_id: winnerCrewId, dispute_status: 'awaiting_dispute', dispute_deadline: disputeDeadline };
}

// ── REPORT CREW BATTLE DISPUTE (losing crew's captain only) ────

export async function reportCrewBattleDispute(battleId, clerkId, reason, db) {
  const userRow = await db.prepare(`SELECT id FROM users WHERE clerk_id = ?`).bind(clerkId).first();
  if (!userRow) return { error: 'User not found' };
  const userId = userRow.id;

  const battle = await db.prepare(`SELECT * FROM crew_battles WHERE id = ?`).bind(battleId).first();
  if (!battle) return { error: 'Crew battle not found' };
  if (battle.dispute_status !== 'awaiting_dispute') return { error: 'This battle is not awaiting a dispute report' };
  if (new Date(battle.dispute_deadline) <= new Date()) return { error: 'The dispute window has closed' };

  const losingCrewId = battle.winner_crew_id === battle.challenger_crew_id
    ? battle.target_crew_id
    : battle.challenger_crew_id;

  const membership = await db
    .prepare(`SELECT role FROM crew_members WHERE crew_id = ? AND user_id = ?`)
    .bind(losingCrewId, userId)
    .first();
  if (!membership || membership.role !== 'captain') {
    return { error: 'Only the losing crew\'s captain can report a dispute' };
  }

  if (!reason || reason.trim().length === 0) return { error: 'A reason is required to report a dispute' };

    await db
    .prepare(`
      UPDATE crew_battles
      SET dispute_status = 'disputed', dispute_reported_by = ?, dispute_reason = ?
      WHERE id = ?
    `)
    .bind(userId, reason.trim(), battleId)
    .run();

  return { battle_id: battleId, dispute_status: 'disputed' };
}

// ── ADMIN: DECIDE CREW BATTLE DISPUTE ─────────────────────────
// Mirrors decideDuelDispute. Two paths: a tied battle sitting in
// dispute_status='admin_review' needs an explicit winnerCrewId
// (no 'upheld'/'rejected' applies); a reported-cheating battle
// sitting in dispute_status='disputed' takes a decision instead.

export async function decideCrewBattleDispute(battleId, decision, adminId, db, winnerCrewId = null) {
  const battle = await db.prepare(`SELECT * FROM crew_battles WHERE id = ?`).bind(battleId).first();
  if (!battle) return { error: 'Crew battle not found' };

  // Tied battle: admin must supply an explicit winner
  if (battle.dispute_status === 'admin_review') {
    if (!winnerCrewId) {
      return { error: 'winner_crew_id is required to resolve a tied battle' };
    }
    if (winnerCrewId !== battle.challenger_crew_id && winnerCrewId !== battle.target_crew_id) {
      return { error: 'winner_crew_id must be one of the two battling crews' };
    }
    const result = await resolveCrewBattle(battleId, winnerCrewId, adminId, db);
    if (result.error) return result;

    return { resolved: true, battle_id: battleId, winner_crew_id: winnerCrewId, decision: 'tie_resolved' };
  }

  // Reported-cheating dispute path (not a tie)
  if (!['upheld', 'rejected'].includes(decision)) {
    return { error: 'decision must be upheld or rejected' };
  }
  if (battle.dispute_status !== 'disputed') {
    return { error: 'This battle has no pending dispute' };
  }
  if (!battle.winner_crew_id) {
    return { error: 'Battle has no winner yet' };
  }

  let finalWinnerCrewId = battle.winner_crew_id;

  if (decision === 'upheld') {
    // Report was valid — flip winner to whichever crew was NOT the original winner
    finalWinnerCrewId = battle.winner_crew_id === battle.challenger_crew_id
      ? battle.target_crew_id
      : battle.challenger_crew_id;
  }

  const result = await resolveCrewBattle(battleId, finalWinnerCrewId, adminId, db);
  if (result.error) return result;

  return { resolved: true, battle_id: battleId, winner_crew_id: finalWinnerCrewId, decision };
}

// ── PROCESS CREW BATTLE CRON (close windows, auto-release uncontested) ──

export async function processCrewBattleCron(db) {
  const now = nowISO();

    // Job 0 — refund expired pending Crew Battles through the ledger.
  const { results: toExpire } = await db.prepare(`
    SELECT id, financial_status
    FROM crew_battles
    WHERE status = 'pending'
      AND ends_at <= ?
      AND financial_status IN ('funded', 'refunding')
  `).bind(now).all();

  const financial = new CrewBattleFinancialService(db);

  for (const row of toExpire) {
    try {
      await financial.refundContributions({
        battleId: row.id,
        moderatorId: 'system',
        reason: 'Crew Battle expired before acceptance',
      });
    } catch (error) {
      console.error(
        `[crew-battle-cron] Expiry refund failed for ${row.id}:`,
        error
      );
    }
  }

  // Job 1 — close any active battles whose voting window has ended
  const { results: toClose } = await db
    .prepare(`
      SELECT id FROM crew_battles
      WHERE status = 'active' AND dispute_status = 'none' AND ends_at <= ?
    `)
    .bind(now)
    .all();

    for (const b of toClose) {
    try {
      const result = await closeCrewBattleWindow(b.id, db);
      if (result?.error) {
        console.error('[crew-battle-cron] Close failed:', result.error);
      }
    } catch (error) {
      console.error(
        '[crew-battle-cron] Close failed:',
        error?.name || 'CrewBattleCloseError',
      );
    }
  }

  // Auto-release payouts for battles past their dispute deadline with no report
  const { results: toRelease } = await db
    .prepare(`
      SELECT * FROM crew_battles
      WHERE dispute_status = 'awaiting_dispute' AND dispute_deadline <= ?
    `)
    .bind(now)
    .all();

  const released = [];
  for (const battle of toRelease) {
    try {
      const result = await resolveCrewBattle(
        battle.id,
        battle.winner_crew_id,
        null,
        db,
      );

      if (result.error) {
        console.error('[crew-battle-cron] Payout resolution failed:', result.error);
        continue;
      }

      await db.prepare(`
        UPDATE crew_battles SET dispute_status = 'none' WHERE id = ?
      `).bind(battle.id).run();

      released.push(battle.id);
    } catch (error) {
      console.error(
        '[crew-battle-cron] Payout resolution failed:',
        error?.name || 'CrewBattlePayoutError',
      );
    }
  }

  return { closed: toClose.length, released: released.length };
  }

// ── FREEZE / UNFREEZE CREW (admin only) ───────────────────────

export async function freezeCrew(crewId, adminId, reason, db) {
  const crew = await db.prepare(`SELECT * FROM crews WHERE id = ?`).bind(crewId).first();
  if (!crew) return { error: 'Crew not found' };
  if (crew.is_frozen) return { error: 'Crew is already frozen' };
  if (!reason || reason.trim().length === 0) return { error: 'A reason is required to freeze a crew' };

  const now = nowISO();
  await db
    .prepare(`
      UPDATE crews
      SET is_frozen = 1, freeze_reason = ?, frozen_by = ?, frozen_at = ?
      WHERE id = ?
    `)
    .bind(reason.trim(), adminId, now, crewId)
    .run();

  return { crew_id: crewId, is_frozen: true, freeze_reason: reason.trim() };
}

export async function unfreezeCrew(crewId, adminId, db) {
  const crew = await db.prepare(`SELECT * FROM crews WHERE id = ?`).bind(crewId).first();
  if (!crew) return { error: 'Crew not found' };
  if (!crew.is_frozen) return { error: 'Crew is not currently frozen' };

  await db
    .prepare(`
      UPDATE crews
      SET is_frozen = 0, freeze_reason = NULL, frozen_by = NULL, frozen_at = NULL
      WHERE id = ?
    `)
    .bind(crewId)
    .run();

  return { crew_id: crewId, is_frozen: false };
}

// ── LIST CREW WALLET TRANSACTIONS ─────────────────────────────
export async function getCrewWalletTransactions(crewId, limit, db) {
  const { results } = await db
    .prepare(`
      SELECT t.id, t.type, t.amount_usd, t.balance_after_usd, t.reason, t.status,
             t.required_cosigns, t.created_at, u.username AS initiated_by_username
      FROM crew_wallet_transactions t
      LEFT JOIN users u ON u.id = t.initiated_by
      WHERE t.crew_id = ?
      ORDER BY t.created_at DESC
      LIMIT ?
    `)
    .bind(crewId, limit ?? 30)
    .all();
  return results;
}
// ── FLAG CREW SPEND (regular members only, 48hr window) ──────
export async function flagCrewSpend(transactionId, clerkId, reason, db) {
  const userRow = await db.prepare(`SELECT id FROM users WHERE clerk_id = ?`).bind(clerkId).first();
  if (!userRow) return { error: 'User not found' };
  const userId = userRow.id;

  const txn = await db.prepare(`SELECT * FROM crew_wallet_transactions WHERE id = ?`).bind(transactionId).first();
  if (!txn) return { error: 'Spend not found' };
  if (txn.status !== 'executed') return { error: 'Only an executed spend can be flagged' };

  const hoursSinceExecution = (Date.now() - new Date(txn.created_at).getTime()) / (1000 * 60 * 60);
  if (hoursSinceExecution > 48) return { error: 'The 48-hour flagging window for this spend has passed' };

  const membership = await db
    .prepare(`SELECT role FROM crew_members WHERE crew_id = ? AND user_id = ?`)
    .bind(txn.crew_id, userId)
    .first();
  if (!membership) return { error: 'You are not a member of this crew' };
  if (membership.role !== 'member') return { error: 'Only regular members can flag a spend — captains and moderators already had direct input on it' };

  if (!reason || reason.trim().length === 0) return { error: 'A reason is required to flag a spend' };

  const existing = await db
    .prepare(`SELECT id FROM crew_spend_flags WHERE transaction_id = ? AND flagged_by = ?`)
    .bind(transactionId, userId)
    .first();
  if (existing) return { error: 'You have already flagged this spend' };

  const id = crypto.randomUUID();
  await db
    .prepare(`
      INSERT INTO crew_spend_flags (id, transaction_id, flagged_by, reason, status, created_at)
      VALUES (?, ?, ?, ?, 'pending', ?)
    `)
    .bind(id, transactionId, userId, reason.trim(), nowISO())
    .run();

  return { flag: { id, transaction_id: transactionId, status: 'pending' } };
}

// ── RESOLVE CREW SPEND FLAG (admin only) ────────────────────────

export async function resolveCrewSpendFlag(flagId, adminId, decision, adminNotes, db) {
  if (!['dismissed', 'actioned'].includes(decision)) return { error: 'decision must be dismissed or actioned' };

  const flag = await db.prepare(`SELECT * FROM crew_spend_flags WHERE id = ?`).bind(flagId).first();
  if (!flag) return { error: 'Flag not found' };
  if (flag.status !== 'pending') return { error: `This flag is already ${flag.status}` };

  await db
    .prepare(`
      UPDATE crew_spend_flags
      SET status = ?, admin_notes = ?, resolved_by = ?, resolved_at = ?
      WHERE id = ?
    `)
    .bind(decision, adminNotes ?? null, adminId, nowISO(), flagId)
    .run();

  return { flag_id: flagId, status: decision };
}

// ── CREATE CREW ──────────────────────────────────────────────
      // ── CREATE CREW ──────────────────────────────────────────────
export async function createCrew(clerkId, body, db) {
  body = body || {};

  const userRow = await db
    .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
    .bind(clerkId)
    .first();

  if (!userRow) return { error: 'User not found' };

  const userId = userRow.id;

  const name = String(body.name || '').trim();
  const description = String(body.description || '').trim();

  const recruitmentMode = body.recruitment_mode || 'request';
  const recruitmentConfig = body.recruitment_config || {};

  const profile = body.professional_profile || {};

  if (!name) return { error: 'Crew name is required' };

  if (name.length > 50) {
    return { error: 'Crew name must be 50 characters or less' };
  }

  if (description.length > 2000) {
    return { error: 'Crew description must be 2000 characters or less' };
  }

  if (!['open', 'request', 'application'].includes(recruitmentMode)) {
    return { error: 'Invalid recruitment mode' };
  }

  const existing = await db
    .prepare(`SELECT id FROM crews WHERE name = ?`)
    .bind(name)
    .first();

  if (existing) {
    return { error: 'A crew with that name already exists' };
  }

  const cleanProfile = {
    tagline: String(profile.tagline || '').trim(),
    logo_url: String(profile.logo_url || '').trim(),
    banner_url: String(profile.banner_url || '').trim(),
    website_url: String(profile.website_url || '').trim(),
    location: String(profile.location || '').trim(),
  };

  const expertise = Array.isArray(profile.expertise)
    ? profile.expertise
    : [];

  const services = Array.isArray(profile.services)
    ? profile.services
    : [];

  if (cleanProfile.tagline.length > 160) {
    return { error: 'Professional tagline must be 160 characters or less' };
  }

  if (cleanProfile.location.length > 120) {
    return { error: 'Location must be 120 characters or less' };
  }

  for (const field of ['logo_url', 'banner_url', 'website_url']) {
    if (cleanProfile[field].length > 1000) {
      return { error: `${field} must be 1000 characters or less` };
    }

    if (cleanProfile[field]) {
      try {
        const parsed = new URL(cleanProfile[field]);

        if (!['http:', 'https:'].includes(parsed.protocol)) {
          return { error: `Invalid URL for ${field}` };
        }
      } catch {
        return { error: `Invalid URL for ${field}` };
      }
    }
  }

  if (expertise.length > 20 || services.length > 20) {
    return { error: 'You can add a maximum of 20 expertise areas and services each' };
  }

  const cleanList = (items, label) => {
    const result = [];

    for (const item of items) {
      if (typeof item !== 'string') {
        return { error: `Invalid ${label} entry` };
      }

      const value = item.trim();

      if (!value) continue;

      if (value.length > 80) {
        return { error: `${label} entries must be 80 characters or less` };
      }

      if (!result.includes(value)) {
        result.push(value);
      }
    }

    return { values: result };
  };

  const cleanExpertise = cleanList(expertise, 'expertise');
  if (cleanExpertise.error) return cleanExpertise;

  const cleanServices = cleanList(services, 'service');
  if (cleanServices.error) return cleanServices;

  const config = {
    require_portfolio: Boolean(recruitmentConfig.require_portfolio),
    require_work_sample: Boolean(recruitmentConfig.require_work_sample),
    require_certificate: Boolean(recruitmentConfig.require_certificate),
    require_video_intro: Boolean(recruitmentConfig.require_video_intro),
  };

  if (recruitmentMode !== 'application') {
    Object.keys(config).forEach(key => {
      config[key] = false;
    });
  }

  const now = nowISO();
  const crewId = crypto.randomUUID();
  const inviteCode = await generateUniqueCrewInviteCode(db);

  const hasProfessionalProfile = Object.values(cleanProfile).some(Boolean)
    || cleanExpertise.values.length > 0
    || cleanServices.values.length > 0;

  const statements = [
    db.prepare(`
      INSERT INTO crews (
        id,
        name,
        creator_id,
        description,
        member_count,
        created_at,
        invite_code,
        recruitment_mode,
        recruitment_config_json
      )
      VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)
    `).bind(
      crewId,
      name,
      userId,
      description || null,
      now,
      inviteCode,
      recruitmentMode,
      JSON.stringify(config)
    ),

    db.prepare(`
      INSERT INTO crew_members (
        id,
        crew_id,
        user_id,
        role,
        joined_at
      )
      VALUES (?, ?, ?, 'captain', ?)
    `).bind(
      crypto.randomUUID(),
      crewId,
      userId,
      now
    ),
  ];

  if (hasProfessionalProfile) {
    statements.push(
      db.prepare(`
        INSERT INTO crew_professional_profiles (
          crew_id,
          tagline,
          logo_url,
          banner_url,
          website_url,
          location,
          expertise_json,
          services_json,
          is_public,
          created_at,
          updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
      `).bind(
        crewId,
        cleanProfile.tagline || null,
        cleanProfile.logo_url || null,
        cleanProfile.banner_url || null,
        cleanProfile.website_url || null,
        cleanProfile.location || null,
        JSON.stringify(cleanExpertise.values),
        JSON.stringify(cleanServices.values),
        now,
        now
      )
    );
  }

  await db.batch(statements);

  return {
    crew: {
      id: crewId,
      name,
      description: description || null,
      member_count: 1,
      created_at: now,
      invite_code: inviteCode,
      recruitment_mode: recruitmentMode,
    },
  };
}

// ── GENERATE UNIQUE CREW INVITE CODE (helper) ─────────────────

async function generateUniqueCrewInviteCode(db) {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L — avoids look-alike confusion
  for (let attempt = 0; attempt < 5; attempt++) {
    let code = '';
    for (let i = 0; i < 8; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    const existing = await db.prepare(`SELECT id FROM crews WHERE invite_code = ?`).bind(code).first();
    if (!existing) return code;
  }
  // Astronomically unlikely fallback
  return crypto.randomUUID().slice(0, 8).toUpperCase();
}

// ── JOIN CREW ────────────────────────────────────────────────

export async function joinCrew(crewId, clerkId, db) {
  const userRow = await db
    .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
    .bind(clerkId)
    .first();
  if (!userRow) return { error: 'User not found' };
  const userId = userRow.id;

      const crew = await db
    .prepare(`SELECT * FROM crews WHERE id = ?`)
    .bind(crewId)
    .first();
  if (!crew) return { error: 'Crew not found' };
  if (crew.is_locked) return { error: 'This crew is locked and not accepting join requests' };

  const kicked = await db
    .prepare(`SELECT id FROM crew_kicks WHERE crew_id = ? AND user_id = ?`)
    .bind(crewId, userId)
    .first();
  if (kicked) return { error: 'You were removed from this crew and need an invite from the captain to rejoin' };

    // Check whether the user already belongs to this specific crew.
  const membership = await db
    .prepare(`SELECT id FROM crew_members WHERE crew_id = ? AND user_id = ?`)
    .bind(crewId, userId)
    .first();

  if (membership) return { error: 'You are already a member of this crew' };

  const now = nowISO();

  await db.batch([
    db.prepare(`
      INSERT INTO crew_members (id, crew_id, user_id, role, joined_at)
      VALUES (?, ?, ?, 'member', ?)
    `).bind(crypto.randomUUID(), crewId, userId, now),

    db.prepare(`
      UPDATE crews SET member_count = member_count + 1 WHERE id = ?
    `).bind(crewId),
  ]);

    return {
    joined:   true,
    crew_id:  crewId,
    crew_name: crew.name,
  };
}

// ── JOIN CREW BY INVITE CODE (instant join, bypasses lock, still blocks kicked users) ──

export async function joinCrewByCode(inviteCode, clerkId, db) {
  const userRow = await db
    .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
    .bind(clerkId)
    .first();
  if (!userRow) return { error: 'User not found' };
  const userId = userRow.id;

  if (!inviteCode || inviteCode.trim().length === 0) return { error: 'invite_code is required' };

  const crew = await db
    .prepare(`SELECT * FROM crews WHERE invite_code = ?`)
    .bind(inviteCode.trim().toUpperCase())
    .first();
  if (!crew) return { error: 'Invalid invite link' };

  const kicked = await db
    .prepare(`SELECT id FROM crew_kicks WHERE crew_id = ? AND user_id = ?`)
    .bind(crew.id, userId)
    .first();
  if (kicked) return { error: 'You were removed from this crew and need an invite from the captain to rejoin' };

    const membership = await db
    .prepare(`SELECT id FROM crew_members WHERE crew_id = ? AND user_id = ?`)
    .bind(crew.id, userId)
    .first();

  if (membership) return { error: 'You are already a member of this crew' };

  const now = nowISO();

  await db.batch([
    db.prepare(`
      INSERT INTO crew_members (id, crew_id, user_id, role, joined_at)
      VALUES (?, ?, ?, 'member', ?)
    `).bind(crypto.randomUUID(), crew.id, userId, now),

    db.prepare(`
      UPDATE crews SET member_count = member_count + 1 WHERE id = ?
    `).bind(crew.id),
  ]);

  return {
    joined:    true,
    crew_id:   crew.id,
    crew_name: crew.name,
  };
}

// ── CREATE CREW BATTLE ───────────────────────────────────────

export async function createCrewBattle(challengerCrewId, clerkId, body, db) {
  try {
    const userRow = await db.prepare(
      `SELECT id FROM users WHERE clerk_id = ?`
    ).bind(clerkId).first();

    if (!userRow) return { error: 'User not found' };

    const userId = userRow.id;
    const { target_crew_name, title, entry_contribution_usd, ends_at } = body;

    if (!target_crew_name) return { error: 'target_crew_name is required' };
    if (!title?.trim()) return { error: 'title is required' };

    const amountMinor = toMinorUnits(String(entry_contribution_usd), 2);
    if (amountMinor <= 0) return { error: 'Contribution must be positive' };

    if (!ends_at || new Date(ends_at) <= new Date()) {
      return { error: 'A future ends_at date is required' };
    }

    const membership = await db.prepare(`
      SELECT role FROM crew_members
      WHERE crew_id = ? AND user_id = ?
    `).bind(challengerCrewId, userId).first();

    if (!membership || membership.role !== 'captain') {
      return { error: 'Only the crew captain can start a battle' };
    }

    const muteStatus = await isMemberMuted(challengerCrewId, userId, db);
    if (muteStatus.muted) {
      return { error: `You are muted until ${muteStatus.muted_until}` };
    }

    const targetCrew = await db.prepare(
      `SELECT * FROM crews WHERE name = ?`
    ).bind(target_crew_name.trim()).first();

    if (!targetCrew) return { error: 'Target crew not found' };
    if (targetCrew.id === challengerCrewId) {
      return { error: 'A crew cannot battle itself' };
    }

    const existing = await db.prepare(`
      SELECT id FROM crew_battles
      WHERE (
        (challenger_crew_id = ? AND target_crew_id = ?)
        OR (challenger_crew_id = ? AND target_crew_id = ?)
      )
      AND status IN ('pending', 'active')
    `).bind(challengerCrewId, targetCrew.id, targetCrew.id, challengerCrewId).first();

    if (existing) {
      return { error: 'An active battle already exists between these crews' };
    }
    
    const now = nowISO();
    const battleId = crypto.randomUUID();
    const endsAt = new Date(ends_at).toISOString();

    await db.prepare(`
      INSERT INTO crew_battles (
        id, challenger_crew_id, target_crew_id, title,
        prize_pool_usd, entry_contribution_usd,
        status, ends_at, created_at, challenger_paid_by,
        currency_code, challenger_contribution_minor,
        target_contribution_minor, prize_pool_minor,
        financial_status
      )
      VALUES (?, ?, ?, ?, 0, ?, 'pending', ?, ?, ?, 'USD', 0, 0, 0, 'pending')
    `).bind(
      battleId,
      challengerCrewId,
      targetCrew.id,
      title.trim(),
      Number(entry_contribution_usd),
      endsAt,
      now,
      userId
    ).run();

    const financial = new CrewBattleFinancialService(db);

    await financial.fundContribution({
      battleId,
      payerId: userId,
      contributionType: 'challenger_funding',
      amountMinor,
      currencyCode: 'USD',
      idempotencyKey: `crew-battle:${battleId}:challenger-funding:v1`,
    });

    await db.prepare(`
      UPDATE crew_battles
      SET prize_pool_usd = ?, entry_contribution_usd = ?
      WHERE id = ?
    `).bind(
      Number(fromMinorUnits(amountMinor, 2)),
      Number(fromMinorUnits(amountMinor, 2)),
      battleId
    ).run();

    return {
      battle: {
        id: battleId,
        title: title.trim(),
        challenger_crew_id: challengerCrewId,
        target_crew_id: targetCrew.id,
        target_crew_name: targetCrew.name,
        entry_contribution_usd: Number(fromMinorUnits(amountMinor, 2)),
        prize_pool_usd: Number(fromMinorUnits(amountMinor, 2)),
        currency_code: 'USD',
        prize_pool_minor: amountMinor,
        status: 'pending',
        ends_at: endsAt,
        created_at: now,
      },
    };
  } catch (error) {
    console.error('[crew-battle-create]', error);
    return { error: error.message || 'Crew Battle funding failed' };
  }
}

// ── ACCEPT CREW BATTLE (target crew's captain only) ───────────
// Mirrors acceptDuel: the target crew must match the challenger's
// stake before the battle goes active. Until this is called, the
// battle sits in 'pending' with only the challenger's money at risk.

export async function acceptCrewBattle(battleId, clerkId, db) {
  try {
    const userRow = await db.prepare(
      `SELECT id FROM users WHERE clerk_id = ?`
    ).bind(clerkId).first();

    if (!userRow) return { error: 'User not found' };

    const userId = userRow.id;
    const battle = await db.prepare(
      `SELECT * FROM crew_battles WHERE id = ?`
    ).bind(battleId).first();

    if (!battle) return { error: 'Crew battle not found' };
    if (battle.status !== 'pending') return { error: `Battle is already ${battle.status}` };
    if (battle.target_accepted_at) return { error: 'Battle has already been accepted' };
    if (new Date(battle.ends_at) <= new Date()) {
      return { error: 'Battle voting window has already ended' };
    }

    const membership = await db.prepare(`
      SELECT role FROM crew_members
      WHERE crew_id = ? AND user_id = ?
    `).bind(battle.target_crew_id, userId).first();

    if (!membership || membership.role !== 'captain') {
      return { error: 'Only the target crew captain can accept this battle' };
    }

    const muteStatus = await isMemberMuted(battle.target_crew_id, userId, db);
    if (muteStatus.muted) {
      return { error: `You are muted until ${muteStatus.muted_until}` };
    }

    const amountMinor = battle.challenger_contribution_minor;
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
      return { error: 'Battle contribution requires financial reconciliation' };
    }

    
    const financial = new CrewBattleFinancialService(db);

    await financial.fundContribution({
      battleId,
      payerId: userId,
      contributionType: 'target_funding',
      amountMinor,
      currencyCode: 'USD',
      idempotencyKey: `crew-battle:${battleId}:target-funding:v1`,
    });

        const totalMinor = amountMinor * 2;

    const finalized = await db.prepare(`
      SELECT status, financial_status, prize_pool_minor
      FROM crew_battles
      WHERE id = ?
    `).bind(battleId).first();

    if (
      finalized?.status !== 'active' ||
      finalized.financial_status !== 'funded' ||
      finalized.prize_pool_minor !== totalMinor
    ) {
      return { error: 'Battle funding succeeded but acceptance needs reconciliation' };
    }

    return {
      accepted: true,
      battle_id: battleId,
      prize_pool_usd: Number(fromMinorUnits(totalMinor, 2)),
      prize_pool_minor: totalMinor,
      currency_code: 'USD',
    };
  } catch (error) {
    console.error('[crew-battle-accept]', error);
    return { error: error.message || 'Crew Battle acceptance failed' };
  }
}
// ── DECLINE CREW BATTLE (target crew's captain only) ──────────
// Refunds the challenger's escrowed stake — the battle never happened.

export async function declineCrewBattle(battleId, clerkId, db) {
  try {
    const userRow = await db.prepare(
      `SELECT id FROM users WHERE clerk_id = ?`
    ).bind(clerkId).first();

    if (!userRow) return { error: 'User not found' };

    const userId = userRow.id;
    const battle = await db.prepare(
      `SELECT * FROM crew_battles WHERE id = ?`
    ).bind(battleId).first();

    if (!battle) return { error: 'Crew battle not found' };
    if (battle.status !== 'pending') return { error: `Battle is already ${battle.status}` };

    const membership = await db.prepare(`
      SELECT role FROM crew_members
      WHERE crew_id = ? AND user_id = ?
    `).bind(battle.target_crew_id, userId).first();

    if (!membership || membership.role !== 'captain') {
      return { error: 'Only the target crew captain can decline this battle' };
    }

    const financial = new CrewBattleFinancialService(db);

    await financial.refundContributions({
      battleId,
      moderatorId: userId,
      reason: 'Target crew declined the battle',
    });

    return { declined: true, battle_id: battleId };
  } catch (error) {
    console.error('[crew-battle-decline]', error);
    return { error: error.message || 'Crew Battle refund failed' };
  }
}

// ── RESOLVE CREW BATTLE (admin — moderatorId not clerk-resolved,
//    kept as-is since it's only used for logging/attribution) ──

export async function resolveCrewBattle(battleId, winnerCrewId, moderatorId, db) {
  try {
    const battle = await db.prepare(
      `SELECT * FROM crew_battles WHERE id = ?`
    ).bind(battleId).first();

    if (!battle) return { error: 'Crew battle not found' };
        if (
      battle.status === 'resolved' &&
      battle.financial_status !== 'settled'
    ) {
      return { error: 'Resolved battle requires financial reconciliation' };
    }
    if (battle.status === 'cancelled') return { error: 'Battle was cancelled' };
        if (
      battle.payout_released &&
      !(battle.status === 'resolved' && battle.financial_status === 'settled')
    ) {
      return { error: 'Payout already released' };
    }
    if (
      winnerCrewId !== battle.challenger_crew_id &&
      winnerCrewId !== battle.target_crew_id
    ) {
      return { error: 'Winner must be one of the battling crews' };
    }

    if (battle.financial_status === 'legacy') {
      return { error: 'Legacy Crew Battle requires financial reconciliation before settlement' };
    }

    const financial = new CrewBattleFinancialService(db);

    await financial.settleWinner({
      battleId,
      winnerCrewId,
      moderatorId,
    });

    const { results: winners } = await db.prepare(`
      SELECT user_id FROM crew_members WHERE crew_id = ?
    `).bind(winnerCrewId).all();

    for (const member of winners) {
      await addScoreEvent(
        member.user_id,
        'crew_battle_win',
        null,
                {
          note: `Won crew battle: ${battle.title}`,
          event_id: `crew-battle-win:${battleId}:${winnerCrewId}:${member.user_id}`,
        },
        db
      );
    }

    const winnerCrew = await db.prepare(
      `SELECT name FROM crews WHERE id = ?`
    ).bind(winnerCrewId).first();

    return {
      resolved: true,
      battle_id: battleId,
      winner_crew_id: winnerCrewId,
      winner_crew_name: winnerCrew?.name,
      prize_pool_usd: battle.currency_code === 'USD'
        ? Number(fromMinorUnits(battle.prize_pool_minor, 2))
        : null,
      prize_pool_minor: battle.prize_pool_minor,
      currency_code: battle.currency_code,
      members_awarded: winners.length,
    };
  } catch (error) {
    console.error('[crew-battle-resolve]', error);
    return { error: error.message || 'Crew Battle settlement failed' };
  }
}
// ── GET CREW BY ID ───────────────────────────────────────────

export async function getCrewById(crewId, db) {
  const crew = await db
    .prepare(`
      SELECT crews.*, cw.balance_usd, cw.total_funded_usd, cw.total_spent_usd
      FROM crews
      LEFT JOIN crew_wallets cw ON cw.crew_id = crews.id
      WHERE crews.id = ?
    `)
    .bind(crewId)
    .first();
  if (!crew) return null;

  const { results: members } = await db
    .prepare(`
      SELECT
  cm.user_id,
  cm.role,
  cm.joined_at,
  u.username,
  u.league,
  CASE
    WHEN COALESCE(upd.profile_photo_visible, 1) = 0 THEN NULL
    WHEN upd.profile_photo_media_id IS NULL THEN NULL
    ELSE '/api/profile/media/' || upd.profile_photo_media_id
  END AS profile_photo_url
FROM crew_members cm
JOIN users u ON u.id = cm.user_id
LEFT JOIN user_profile_details upd
  ON upd.user_id = u.id
WHERE cm.crew_id = ?
ORDER BY cm.role DESC, cm.joined_at ASC
    `)
    .bind(crewId)
    .all();

  return { ...crew, members };
}

export async function updateCrewRecruitment(crewId, clerkId, body, db) {
  const userRow = await db
    .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
    .bind(clerkId)
    .first();

  if (!userRow) return { error: 'User not found' };

  const allowed = await hasCrewPermission(
    crewId,
    userRow.id,
    'manage_join_requests',
    db
  );

  if (!allowed) {
    return { error: 'You do not have permission to manage recruitment' };
  }

  const crew = await db
    .prepare(`SELECT id FROM crews WHERE id = ?`)
    .bind(crewId)
    .first();

  if (!crew) return { error: 'Crew not found' };

  const mode = body.recruitment_mode;

  if (!['open', 'request', 'application'].includes(mode)) {
    return { error: 'Invalid recruitment mode' };
  }

  const config = body.recruitment_config || {};

  const allowedConfigFields = [
    'require_portfolio',
    'require_work_sample',
    'require_certificate',
    'require_video_intro',
  ];

  const safeConfig = {};

  for (const field of allowedConfigFields) {
    if (config[field] !== undefined && typeof config[field] !== 'boolean') {
      return { error: `Invalid recruitment setting: ${field}` };
    }

    safeConfig[field] = Boolean(config[field]);
  }

  await db.prepare(`
    UPDATE crews
    SET recruitment_mode = ?,
        recruitment_config_json = ?
    WHERE id = ?
  `).bind(
    mode,
    JSON.stringify(safeConfig),
    crewId
  ).run();

  return {
    recruitment: {
      mode,
      config: safeConfig,
    },
  };
}

// ── GET ALL CREWS ────────────────────────────────────────────

export async function getCrews(limit, offset, clerkId, db) {
  let userId = null;

  if (clerkId) {
    const userRow = await db
      .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
      .bind(clerkId)
      .first();

    if (userRow) userId = userRow.id;
  }

  const { results } = await db
    .prepare(`
      SELECT
        c.id,
        c.name,
        c.description,
        c.member_count,
        c.created_at,
        c.is_locked,
        c.recruitment_mode,

        CASE
          WHEN COALESCE(p.is_public, 1) = 1
          THEN p.logo_url
          ELSE NULL
        END AS logo_url,

        CASE
          WHEN COALESCE(p.is_public, 1) = 1
          THEN p.banner_url
          ELSE NULL
        END AS banner_url,

        CASE
          WHEN ? IS NOT NULL AND EXISTS (
            SELECT 1
            FROM crew_members cm
            WHERE cm.crew_id = c.id
              AND cm.user_id = ?
          )
          THEN 1
          ELSE 0
        END AS user_member,

        CASE
          WHEN ? IS NOT NULL AND EXISTS (
            SELECT 1
            FROM crew_join_requests jr
            WHERE jr.crew_id = c.id
              AND jr.user_id = ?
              AND jr.status = 'pending'
              AND jr.type IN ('request', 'application')
          )
          THEN 1
          ELSE 0
        END AS user_pending_request

      FROM crews c

      LEFT JOIN crew_professional_profiles p
        ON p.crew_id = c.id

      ORDER BY c.member_count DESC, c.created_at DESC
      LIMIT ? OFFSET ?
    `)
    .bind(
      userId,
      userId,
      userId,
      userId,
      limit ?? 20,
      offset ?? 0
    )
    .all();

  return results.map(c => ({
    ...c,
    user_member: Boolean(c.user_member),
    user_pending_request: Boolean(c.user_pending_request)
  }));
}
// ── GET ACTIVE CREW BATTLE (with live vote tally) ─────────────

export async function getActiveCrewBattle(crewId, clerkId, db) {
  const battle = await db
    .prepare(`
      SELECT * FROM crew_battles
      WHERE (challenger_crew_id = ? OR target_crew_id = ?)
        AND status IN ('pending','active')
      ORDER BY created_at DESC LIMIT 1
    `)
    .bind(crewId, crewId)
    .first();
  if (!battle) return { battle: null };

  const [challengerCrew, targetCrew] = await Promise.all([
    db.prepare(`SELECT name FROM crews WHERE id = ?`).bind(battle.challenger_crew_id).first(),
    db.prepare(`SELECT name FROM crews WHERE id = ?`).bind(battle.target_crew_id).first(),
  ]);

  const [challengerVotes, targetVotes] = await Promise.all([
    db.prepare(`SELECT COUNT(*) as c FROM crew_battle_votes WHERE battle_id = ? AND voted_crew_id = ?`)
      .bind(battle.id, battle.challenger_crew_id).first(),
    db.prepare(`SELECT COUNT(*) as c FROM crew_battle_votes WHERE battle_id = ? AND voted_crew_id = ?`)
      .bind(battle.id, battle.target_crew_id).first(),
  ]);

  const totalVotes    = challengerVotes.c + targetVotes.c;
  const challengerPct = totalVotes ? Math.round((challengerVotes.c / totalVotes) * 100) : 50;
  const targetPct     = totalVotes ? 100 - challengerPct : 50;

  let myVote    = null;
  let canVote   = true;
  let canAccept = false;
  if (clerkId) {
    const userRow = await db.prepare(`SELECT id FROM users WHERE clerk_id = ?`).bind(clerkId).first();
    if (userRow) {
      const isParticipant = await db
        .prepare(`SELECT id FROM crew_members WHERE user_id = ? AND (crew_id = ? OR crew_id = ?)`)
        .bind(userRow.id, battle.challenger_crew_id, battle.target_crew_id)
        .first();
      canVote = !isParticipant;
      const existingVote = await db
        .prepare(`SELECT voted_crew_id FROM crew_battle_votes WHERE battle_id = ? AND voter_id = ?`)
        .bind(battle.id, userRow.id)
        .first();
      if (existingVote) myVote = existingVote.voted_crew_id;

      if (battle.status === 'pending' && !battle.target_accepted_at) {
        const targetMembership = await db
          .prepare(`SELECT role FROM crew_members WHERE crew_id = ? AND user_id = ?`)
          .bind(battle.target_crew_id, userRow.id)
          .first();
        canAccept = targetMembership?.role === 'captain';
      }
    }
  }

  return {
    battle: {
      id: battle.id,
      title: battle.title,
      status: battle.status,
      ends_at: battle.ends_at,
      challenger_crew_id:   battle.challenger_crew_id,
      challenger_crew_name: challengerCrew?.name,
      target_crew_id:       battle.target_crew_id,
      target_crew_name:     targetCrew?.name,
      challenger_votes: challengerVotes.c,
      target_votes:     targetVotes.c,
      challenger_pct:   challengerPct,
      target_pct:       targetPct,
      total_votes:      totalVotes,
      my_vote:    myVote,
      can_vote:   canVote,
      can_accept: canAccept,
    },
  };
}
