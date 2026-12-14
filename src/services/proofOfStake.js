// ============================================================
// PROOF OF STAKE SYSTEM
// Post creation locks a stake into post_stakes table.
// Community flags suspicious posts.
// Moderation resolves: stake returned (verified) or appeal_pending (fake).
// Appeal window: 48 hours. Cron finalises slash after deadline.
// Score updated on both outcomes.
// ============================================================
import { FinancialService } from './financialService.js';
import { addScoreEvent } from './aurumScore.js';

const POST_ELIGIBILITY_SQL = `
  p.deleted_at IS NULL
  AND p.moderation_status = 'active'
  AND u.account_deleted = 0
  AND u.deleted_at IS NULL
  AND u.is_suspended = 0
  AND (ps.status IS NULL OR ps.status != 'slashed')
  AND (
    p.visibility = 'public'
    OR (p.visibility = 'members_only' AND ? IS NOT NULL)
    OR (p.visibility = 'league_only' AND ? IS NOT NULL AND u.league = ?)
  )
`;

export async function canViewPost(postId, db, viewer = null) {
  const viewerId = viewer?.id ?? null;
  const viewerLeague = viewer?.league ?? null;
  const row = await db.prepare(`
    SELECT p.id
    FROM posts p
    JOIN users u ON u.id = p.user_id
    LEFT JOIN post_stakes ps ON ps.post_id = p.id
    WHERE p.id = ? AND ${POST_ELIGIBILITY_SQL}
      AND (
  COALESCE(u.profile_visibility, 'members') != 'private'
  OR u.id = ?
)
AND (
  u.stealth_mode = 0
  OR u.id = ?
)
AND (
  COALESCE(u.profile_visibility, 'members') != 'members'
  OR ? IS NOT NULL
  OR u.id = ?
)
`).bind(
  postId,
  viewerId,
  viewerId,
  viewerLeague,
  viewerId,
  viewerId,
  viewerId,
  viewerId
  ).first();

  return !!row;
}

// Stake tiers — minimum stake based on claim size
export const STAKE_TIERS = {
  micro:    { min: 5,    max: 49,   label: 'Micro Claim'   },
  standard: { min: 50,   max: 299,  label: 'Standard Claim' },
  major:    { min: 300,  max: 999,  label: 'Major Claim'   },
  elite:    { min: 1000, max: null, label: 'Elite Claim'   },
};

// How many flags before a post is auto-suspended pending moderation
const AUTO_SUSPEND_FLAG_COUNT = 5;

// Valid flag reasons
const VALID_FLAG_REASONS = ['fake_claim', 'no_evidence', 'misleading', 'spam'];

// ── POST CREATION ────────────────────────────────────────────

/**
 * Create a new Ledger post with stake locked in post_stakes.
 * Deducts stake from wallet balance before locking.
 * Returns post in the exact shape the frontend expects.
 */
export async function createPost(clerkId, body, db) {
  const {
    content,
    media_urls,
    title,
    achievement_category,
  } = body;

  if (typeof content !== 'string' || !content.trim()) {
    return { error: 'Post content is required.' };
  }

  const dbUser = await db.prepare(`
    SELECT id
    FROM users
    WHERE clerk_id = ?
      AND account_deleted = 0
      AND deleted_at IS NULL
      AND is_suspended = 0
  `).bind(clerkId).first();

  if (!dbUser) {
    return { error: 'User not found. Please complete registration.' };
  }

  const userId = dbUser.id;

  const currencyCode = typeof body.currency_code === 'string'
    ? body.currency_code.trim().toUpperCase()
    : typeof body.tip_currency_code === 'string'
      ? body.tip_currency_code.trim().toUpperCase()
      : '';

  if (!/^[A-Z]{3}$/.test(currencyCode)) {
    return { error: 'Choose a supported currency for this post.' };
  }

  if (
    body.tip_currency_code &&
    body.tip_currency_code.trim().toUpperCase() !== currencyCode
  ) {
    return {
      error: 'The proof stake and post tips must use the same currency.',
    };
  }

  const currency = await db.prepare(`
    SELECT currency_code, minor_unit_exponent
    FROM financial_currencies
    WHERE currency_code = ?
      AND is_enabled = 1
  `).bind(currencyCode).first();

  if (!currency) {
    return { error: 'This currency is not currently supported.' };
  }

  const exponent = Number(currency.minor_unit_exponent);
  const amountMinor = Number(body.amount_minor);

  if (
    !Number.isInteger(exponent) ||
    exponent < 0 ||
    exponent > 3
  ) {
    return { error: 'Invalid currency configuration.' };
  }

  const minimumMinor = 5 * (10 ** exponent);

  if (
    !Number.isSafeInteger(amountMinor) ||
    amountMinor < minimumMinor
  ) {
    return {
      error: `The minimum proof stake is 5 ${currencyCode}.`,
    };
  }

  const user = await db.prepare(`
    SELECT username, league, aurum_score
    FROM users
    WHERE id = ?
  `).bind(userId).first();

  if (!user) return { error: 'User not found.' };

  const badge = await db.prepare(`
    SELECT badge_type
    FROM badges
    WHERE user_id = ?
    LIMIT 1
  `).bind(userId).first();

  const now = new Date().toISOString();
  const postId = crypto.randomUUID();
  const stakeId = crypto.randomUUID();
  const fundingTransactionId = crypto.randomUUID();

  const financial = new FinancialService(db);

  await financial.fundEscrow({
    ownerType: 'user',
    ownerId: userId,
    escrowType: 'POST_STAKE',
    escrowId: postId,
    currencyCode,
    amountMinor,
    transactionId: fundingTransactionId,
    idempotencyKey: `post-stake-funding:${postId}`,
    actorType: 'member',
    actorId: userId,
    reference: postId,
    metadata: {
      post_id: postId,
      stake_id: stakeId,
      purpose: 'proof_post_stake',
    },
    atomicStatements: [
      db.prepare(`
        INSERT INTO posts (
          id,
          user_id,
          content,
          media_urls,
          title,
          achievement_category,
          stake_amount_cents,
          tips_received_cents,
          tip_currency_code,
          stake_currency_code,
          moderation_status,
          created_at,
          updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?, 'active', ?, ?)
      `).bind(
        postId,
        userId,
        content.trim(),
        media_urls ?? null,
        title?.trim() || null,
        achievement_category ?? null,
        currencyCode,
        currencyCode,
        now,
        now
      ),

      db.prepare(`
        INSERT INTO post_stakes (
          id,
          post_id,
          user_id,
          amount_usd,
          status,
          created_at,
          updated_at,
          currency_code,
          amount_minor,
          funding_transaction_id,
          legacy_usd_record
        )
        VALUES (?, ?, ?, 0, 'locked', ?, ?, ?, ?, ?, 0)
      `).bind(
        stakeId,
        postId,
        userId,
        now,
        now,
        currencyCode,
        amountMinor,
        fundingTransactionId
      ),
    ],
  });

  return {
    post: {
      id: postId,
      username: user.username,
      league: user.league,
      verified: !!badge,
      title: title?.trim() || null,
      achievement_category: achievement_category ?? null,
      content: content.trim(),
      media_urls: media_urls ?? null,
      tip_currency_code: currencyCode,
      stake_currency_code: currencyCode,
      stake_amount_minor: amountMinor,
      stake_currency_exponent: exponent,
      stake_amount: amountMinor / (10 ** exponent),
      stake_status: 'locked',
      tips_received: 0,
      created_at: now,
    },
  };
}
// ── COMMUNITY FLAGGING ───────────────────────────────────────

/**
 * Flag a post as potentially fake.
 * Reason is required — must be one of VALID_FLAG_REASONS.
 * Any authenticated member can flag once per post.
 * After AUTO_SUSPEND_FLAG_COUNT flags → post suspended pending moderation.
 */
export async function flagPost(postId, flaggedByUserId, reason, db) {
  if (!reason) {
    return { error: 'Flag reason is required.' };
  }
  if (!VALID_FLAG_REASONS.includes(reason)) {
    return {
      error: `Invalid reason. Must be one of: ${VALID_FLAG_REASONS.join(', ')}.`,
    };
  }

  // Check post exists — use moderation_status not stake_status
  const post = await db
    .prepare(`SELECT id, user_id, moderation_status FROM posts WHERE id = ?`)
    .bind(postId)
    .first();

  if (!post) return { error: 'Post not found' };

  // Check stake status from post_stakes table
  const stake = await db
    .prepare(`SELECT status FROM post_stakes WHERE post_id = ?`)
    .bind(postId)
    .first();

  if (stake?.status === 'slashed')  return { error: 'Post already resolved as fake' };
  if (stake?.status === 'returned') return { error: 'Post already verified' };

  // Prevent self-flagging
  if (post.user_id === flaggedByUserId) {
    return { error: 'You cannot flag your own post' };
  }

  // Prevent duplicate flags from same user
  const existing = await db
    .prepare(`SELECT id FROM post_flags WHERE post_id = ? AND flagged_by = ?`)
    .bind(postId, flaggedByUserId)
    .first();

  if (existing) return { error: 'You have already flagged this post' };

  const now = new Date().toISOString();

  // Insert flag
  await db
    .prepare(`
      INSERT INTO post_flags (id, post_id, flagged_by, reason, created_at)
      VALUES (?, ?, ?, ?, ?)
    `)
    .bind(crypto.randomUUID(), postId, flaggedByUserId, reason, now)
    .run();

  // Count total flags
  const { results } = await db
    .prepare(`SELECT COUNT(*) as count FROM post_flags WHERE post_id = ?`)
    .bind(postId)
    .all();

  const flagCount = results[0]?.count ?? 0;

  // Auto-suspend if threshold reached — sets moderation_status on posts table
  if (flagCount >= AUTO_SUSPEND_FLAG_COUNT && stake?.status === 'locked') {
    await db
      .prepare(`UPDATE posts SET moderation_status = 'suspended', updated_at = ? WHERE id = ?`)
      .bind(now, postId)
      .run();
  }

  return {
    flagged:    true,
    flag_count: flagCount,
    suspended:  flagCount >= AUTO_SUSPEND_FLAG_COUNT,
  };
}

// ── DELETE POST ───────────────────────────────────────────────

/**
 * Soft-delete a post. Only the post's owner can delete their own post.
 * If the stake is still 'locked' (never resolved), it's returned to
 * the owner's wallet first — a deleted post shouldn't leave money stuck.
 * Posts already in appeal_pending or slashed are blocked from self-delete
 * since they have an active/resolved moderation case tied to other users
 * (flaggers already paid out, etc.) — those need admin handling instead.
 */
export async function deletePost(postId, userId, db) {
  const post = await db
    .prepare(`SELECT id, user_id, deleted_at FROM posts WHERE id = ?`)
    .bind(postId)
    .first();

  if (!post) return { error: 'Post not found' };
  if (post.user_id !== userId) {
    return { error: 'You can only delete your own posts' };
  }
  if (post.deleted_at) {
    return { error: 'Post has already been deleted' };
  }

  const stake = await db.prepare(`
    SELECT
      status,
      amount_usd,
      amount_minor,
      currency_code,
      legacy_usd_record,
      user_id
    FROM post_stakes
    WHERE post_id = ?
  `).bind(postId).first();

  if (stake && ['appeal_pending', 'slashed'].includes(stake.status)) {
    return {
      error: 'This post has an active or resolved moderation case and cannot be deleted directly. Contact support.',
    };
  }

  const now = new Date().toISOString();

  const deleteStatement = db.prepare(`
    UPDATE posts
    SET deleted_at = ?, moderation_status = 'removed', updated_at = ?
    WHERE id = ?
  `).bind(now, now, postId);

  let stakeReturned = 0;

  if (stake?.status === 'locked') {
    if (stake.legacy_usd_record === 1) {
      await _returnStakeToWallet(
        userId,
        stake.amount_usd,
        postId,
        db,
        now
      );

      await db.prepare(`
        UPDATE post_stakes
        SET status = 'returned', updated_at = ?
        WHERE post_id = ?
      `).bind(now, postId).run();

      await deleteStatement.run();

      stakeReturned = stake.amount_usd;
    } else {
      const financial = new FinancialService(db);

      await financial.returnPostStake({
        postId,
        userId,
        currencyCode: stake.currency_code,
        amountMinor: stake.amount_minor,
        idempotencyKey: `post-stake-refund:${postId}`,
        atomicStatementsAfterPosting: [deleteStatement],
      });

      stakeReturned = stake.amount_minor;
    }
  } else {
    await deleteStatement.run();
  }

  return {
    deleted: true,
    post_id: postId,
    stake_returned: stakeReturned,
    stake_currency_code: stake?.currency_code ?? 'USD',
  };
}
// ── MODERATION RESOLUTION ────────────────────────────────────

/**
 * Resolve a flagged post — admin only.
 * verdict: 'verified' → stake returned to user + score boost
 * verdict: 'fake'     → sets appeal_pending in post_stakes (NOT slashed yet)
 *                       Slash finalised by cron after 48h deadline.
 */
export async function resolvePost(postId, verdict, moderatorId, db) {
  if (!['verified', 'fake'].includes(verdict)) {
    return { error: 'verdict must be verified or fake' };
  }

  const post = await db
    .prepare(`SELECT id, user_id FROM posts WHERE id = ?`)
    .bind(postId)
    .first();

  if (!post) return { error: 'Post not found' };

  const stake = await db.prepare(`
    SELECT
      ps.id,
      ps.amount_usd,
      ps.amount_minor,
      ps.currency_code,
      ps.legacy_usd_record,
      ps.status,
      fc.minor_unit_exponent
    FROM post_stakes ps
    LEFT JOIN financial_currencies fc
      ON fc.currency_code = ps.currency_code
    WHERE ps.post_id = ?
  `).bind(postId).first();

  if (!stake) return { error: 'Stake record not found' };

  if (['returned', 'slashed', 'appeal_pending'].includes(stake.status)) {
    return { error: 'Post has already been resolved' };
  }

  const now = new Date().toISOString();
  let appealDeadline = null;

  if (verdict === 'verified') {
    if (stake.legacy_usd_record === 1) {
      await _returnStakeToWallet(
        post.user_id,
        stake.amount_usd,
        postId,
        db,
        now
      );

      await db.prepare(`
        UPDATE post_stakes
        SET status = 'returned', updated_at = ?
        WHERE post_id = ?
      `).bind(now, postId).run();
    } else {
      await _returnLedgerStake(postId, {
        ...stake,
        user_id: post.user_id,
      }, db);
    }

    await addScoreEvent(
      post.user_id,
      'verified_achievement_post',
      null,
      { post_id: postId, note: 'Post verified by moderation' },
      db,
    );
  } else {
    appealDeadline = new Date(
      Date.now() + 48 * 60 * 60 * 1000
    ).toISOString();

    await db.prepare(`
      UPDATE post_stakes
      SET status = 'appeal_pending',
          appeal_deadline = ?,
          appeal_status = 'open',
          updated_at = ?
      WHERE post_id = ?
    `).bind(appealDeadline, now, postId).run();

    await addScoreEvent(
      post.user_id,
      'post_flagged_fake',
      null,
      {
        post_id: postId,
        note: 'Post ruled fake by moderation — appeal window open',
      },
      db,
    );
  }

  await db.prepare(`
    INSERT INTO moderation_log
      (id, post_id, moderator_id, verdict, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).bind(
    crypto.randomUUID(),
    postId,
    moderatorId,
    verdict,
    now
  ).run();

  return {
    resolved: true,
    post_id: postId,
    verdict,
    stake_amount: stake.legacy_usd_record === 1
      ? stake.amount_usd
      : stake.amount_minor,
    stake_currency_code: stake.currency_code ?? 'USD',
    stake_status: verdict === 'verified' ? 'returned' : 'appeal_pending',
    appeal_deadline: appealDeadline,
  };
}
// ── APPEAL ───────────────────────────────────────────────────

/**
 * User submits an appeal within the 48h window.
 * appeal_status moves from 'open' → 'submitted' in post_stakes.
 */
export async function appealPost(postId, userId, appealReason, db) {
  if (!appealReason || appealReason.trim().length === 0) {
    return { error: 'Appeal reason is required.' };
  }

  const post = await db
    .prepare(`SELECT id, user_id FROM posts WHERE id = ?`)
    .bind(postId)
    .first();

  if (!post) return { error: 'Post not found' };

  if (post.user_id !== userId) {
    return { error: 'You can only appeal your own posts.' };
  }

  // All appeal state read from post_stakes
  const stake = await db
    .prepare(`
      SELECT status, appeal_deadline, appeal_status
      FROM post_stakes WHERE post_id = ?
    `)
    .bind(postId)
    .first();

  if (!stake) return { error: 'Stake record not found' };

  if (stake.status !== 'appeal_pending') {
    return { error: 'This post is not in an appealable state.' };
  }

  if (stake.appeal_status !== 'open') {
    return { error: 'Appeal has already been submitted or closed.' };
  }

  if (new Date() > new Date(stake.appeal_deadline)) {
    return { error: 'Appeal window has closed.' };
  }

  const now = new Date().toISOString();

  // Write appeal_reason and appeal_status to post_stakes
  await db
    .prepare(`
      UPDATE post_stakes
      SET appeal_reason = ?, appeal_status = 'submitted', updated_at = ?
      WHERE post_id = ?
    `)
    .bind(appealReason.trim(), now, postId)
    .run();

  return {
    appealed:      true,
    post_id:       postId,
    appeal_status: 'submitted',
  };
}

/**
 * Admin resolves a submitted appeal.
 * decision: 'upheld'   → appeal succeeds, stake returned, status = 'returned'
 * decision: 'rejected' → appeal fails, slash finalised immediately
 */
export async function resolveAppeal(postId, decision, moderatorId, db) {
  if (!['upheld', 'rejected'].includes(decision)) {
    return { error: 'decision must be upheld or rejected' };
  }

  const post = await db
    .prepare(`SELECT id, user_id FROM posts WHERE id = ?`)
    .bind(postId)
    .first();

  if (!post) return { error: 'Post not found' };

  const stake = await db.prepare(`
    SELECT
      ps.id,
      ps.amount_usd,
      ps.amount_minor,
      ps.currency_code,
      ps.legacy_usd_record,
      ps.status,
      ps.appeal_status
    FROM post_stakes ps
    WHERE ps.post_id = ?
  `).bind(postId).first();

  if (!stake) return { error: 'Stake record not found' };

  if (stake.status !== 'appeal_pending') {
    return { error: 'Post is not in appeal_pending state' };
  }

  if (stake.appeal_status !== 'submitted') {
    return { error: 'There is no submitted appeal to resolve' };
  }

  const now = new Date().toISOString();

  if (decision === 'upheld') {
    if (stake.legacy_usd_record === 1) {
      await _returnStakeToWallet(
        post.user_id,
        stake.amount_usd,
        postId,
        db,
        now
      );

      await db.prepare(`
        UPDATE post_stakes
        SET status = 'returned',
            appeal_status = 'upheld',
            updated_at = ?
        WHERE post_id = ?
      `).bind(now, postId).run();
    } else {
      await _returnLedgerStake(postId, {
        ...stake,
        user_id: post.user_id,
      }, db);

      await db.prepare(`
        UPDATE post_stakes
        SET appeal_status = 'upheld',
            updated_at = ?
        WHERE post_id = ?
      `).bind(now, postId).run();
    }
  } else {
    if (stake.legacy_usd_record === 1) {
      await _finaliseSlash(
        postId,
        post.user_id,
        stake.amount_usd,
        db,
        now
      );
    } else {
      await _slashLedgerStake(postId, stake, db);
    }

    await db.prepare(`
      UPDATE post_stakes
      SET appeal_status = 'rejected',
          updated_at = ?
      WHERE post_id = ?
    `).bind(now, postId).run();
  }

  await db.prepare(`
    INSERT INTO moderation_log
      (id, post_id, moderator_id, verdict, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).bind(
    crypto.randomUUID(),
    postId,
    moderatorId,
    `appeal_${decision}`,
    now
  ).run();

  return {
    resolved: true,
    post_id: postId,
    decision,
  };
}
// ── CRON HELPER ──────────────────────────────────────────────

/**
 * Finalise any appeal_pending posts whose deadline has passed
 * and whose appeal_status is still 'open' (no appeal submitted).
 * Call this from your scheduled() cron.
 */
export async function finaliseExpiredAppeals(db) {
  const now = new Date().toISOString();

  const { results } = await db.prepare(`
    SELECT
      ps.post_id,
      ps.user_id,
      ps.amount_usd,
      ps.amount_minor,
      ps.currency_code,
      ps.legacy_usd_record
    FROM post_stakes ps
    WHERE ps.status = 'appeal_pending'
      AND ps.appeal_status = 'open'
      AND ps.appeal_deadline < ?
  `).bind(now).all();

  for (const row of results) {
    if (row.legacy_usd_record === 1) {
      await _finaliseSlash(
        row.post_id,
        row.user_id,
        row.amount_usd,
        db,
        now
      );
    } else {
      await _slashLedgerStake(row.post_id, row, db);
    }
  }

  return { finalised: results.length };
}

async function _returnLedgerStake(postId, stake, db) {
  const financial = new FinancialService(db);

  return financial.returnPostStake({
    postId,
    userId: stake.user_id,
    currencyCode: stake.currency_code,
    amountMinor: stake.amount_minor,
    idempotencyKey: `post-stake-refund:${postId}`,
  });
}

async function _slashLedgerStake(postId, stake, db) {
  const { results: flags } = await db.prepare(`
    SELECT DISTINCT flagged_by
    FROM post_flags
    WHERE post_id = ?
  `).bind(postId).all();

  const financial = new FinancialService(db);

  return financial.slashPostStake({
    postId,
    currencyCode: stake.currency_code,
    amountMinor: stake.amount_minor,
    flaggerIds: flags.map(flag => flag.flagged_by),
    idempotencyKey: `post-stake-slash:${postId}`,
  });
}

// ── INTERNAL HELPERS ─────────────────────────────────────────

/**
 * Return stake to user's wallet.
 */
async function _returnStakeToWallet(userId, stakeAmount, postId, db, now) {
  const wallet = await db
    .prepare(`SELECT id, balance_usd FROM wallets WHERE user_id = ?`)
    .bind(userId)
    .first();

  if (!wallet) return;

  const newBalance = wallet.balance_usd + stakeAmount;

  await db
    .prepare(`UPDATE wallets SET balance_usd = ?, updated_at = ? WHERE user_id = ?`)
    .bind(newBalance, now, userId)
    .run();

  await db
    .prepare(`
      INSERT INTO wallet_transactions
        (id, wallet_id, user_id, type, amount_usd,
         balance_after_usd, description, created_at)
      VALUES (?, ?, ?, 'stake_return', ?, ?, 'Stake returned — post verified', ?)
    `)
    .bind(crypto.randomUUID(), wallet.id, userId, stakeAmount, newBalance, now)
    .run();
}

/**
 * Finalise a stake slash.
 * 50% to platform revenue (wallet_transactions with user_id = 'platform').
 * 50% split equally among correct flaggers.
 * Does NOT touch treasury_ledger.
 */
async function _finaliseSlash(postId, userId, stakeAmount, db, now) {
  // Update post_stakes status to 'slashed'
  await db
    .prepare(`UPDATE post_stakes SET status = 'slashed', updated_at = ? WHERE post_id = ?`)
    .bind(now, postId)
    .run();

  // Split: 50% platform, 50% flaggers
  const platformShare = stakeAmount * 0.5;
  const flaggersPool  = stakeAmount * 0.5;

  // Record platform revenue as wallet_transaction — user_id = 'platform'
  await db
    .prepare(`
      INSERT INTO wallet_transactions
        (id, wallet_id, user_id, type, amount_usd,
         balance_after_usd, description, created_at)
      VALUES (?, NULL, 'platform', 'platform_revenue', ?, NULL, 'Platform revenue from slashed stake', ?)
    `)
    .bind(crypto.randomUUID(), platformShare, now)
    .run();

  // Get all flaggers for this post
  const { results: flaggers } = await db
    .prepare(`SELECT flagged_by FROM post_flags WHERE post_id = ?`)
    .bind(postId)
    .all();

  if (flaggers.length > 0) {
    const perFlagger = flaggersPool / flaggers.length;

    for (const flagger of flaggers) {
      const flaggerWallet = await db
        .prepare(`SELECT id, balance_usd FROM wallets WHERE user_id = ?`)
        .bind(flagger.flagged_by)
        .first();

      if (!flaggerWallet) continue;

      const newBal = flaggerWallet.balance_usd + perFlagger;

      await db
        .prepare(`UPDATE wallets SET balance_usd = ?, updated_at = ? WHERE user_id = ?`)
        .bind(newBal, now, flagger.flagged_by)
        .run();

      await db
        .prepare(`
          INSERT INTO wallet_transactions
            (id, wallet_id, user_id, type, amount_usd,
             balance_after_usd, description, created_at)
          VALUES (?, ?, ?, 'flagger_reward', ?, ?, 'Reward for correctly flagging a fake post', ?)
        `)
        .bind(
          crypto.randomUUID(), flaggerWallet.id, flagger.flagged_by,
          perFlagger, newBal, now
        )
        .run();
    }
  }
}

// ── LEDGER FEED ──────────────────────────────────────────────

/**
 * Get all posts — returns in exact shape frontend Ledger expects.
 * Joins post_stakes to get stake amount and status.
 */
export async function getLedgerPosts(limit, offset, db, viewerId = null, viewerLeague = null, mode = 'all') {
  const { results } = await db
    .prepare(`
      WITH ledger_rows AS (
        SELECT p.id, p.user_id, p.title, p.post_type, p.tip_currency_code, p.achievement_category, p.content, p.media_urls,
          p.tips_received_cents, p.created_at, p.comment_count,
           ps.status AS stake_status, ps.amount_minor AS stake_amount_minor,
ps.currency_code AS stake_currency_code,
stake_currency.minor_unit_exponent AS stake_currency_exponent,
ps.legacy_usd_record,
CASE
  WHEN ps.legacy_usd_record = 1 THEN ps.amount_usd
  ELSE NULL
END AS stake_amount_usd,
          u.username AS author_username,
u.league AS author_league,
upd.profile_photo_media_id AS author_profile_photo_media_id,
COALESCE(upd.profile_photo_visible, 1) AS author_profile_photo_visible,
u.stealth_mode,
u.hide_league,
u.is_verified,
CASE WHEN
  (u.stealth_mode = 1 AND COALESCE(u.id != ?, 1) = 1) OR
  (u.profile_visibility = 'private' AND COALESCE(u.id != ?, 1) = 1) OR
  (COALESCE(u.profile_visibility, 'members') = 'members' AND ? IS NULL)
THEN 1 ELSE 0 END AS identity_hidden
        FROM posts p
        JOIN users u ON u.id = p.user_id
		LEFT JOIN user_profile_details upd
  ON upd.user_id = u.id
        LEFT JOIN post_stakes ps ON ps.post_id = p.id
		LEFT JOIN financial_currencies stake_currency
  ON stake_currency.currency_code = ps.currency_code
        WHERE ${POST_ELIGIBILITY_SQL}
          AND (
  COALESCE(u.profile_visibility, 'members') != 'private'
  OR u.id = ?
)
AND (
  u.stealth_mode = 0
  OR u.id = ?
)
AND (
  COALESCE(u.profile_visibility, 'members') != 'members'
  OR ? IS NOT NULL
  OR u.id = ?
)
          AND (? != 'proof' OR p.post_type = 'proof')
          AND (? != 'community' OR p.post_type = 'social')
          AND (? != 'following' OR p.user_id = ? OR EXISTS (
            SELECT 1 FROM user_follows f WHERE f.follower_id = ? AND f.followed_id = p.user_id
          ))
      )
      SELECT id, CASE WHEN identity_hidden = 1 THEN NULL ELSE user_id END AS user_id,
        title, post_type, tip_currency_code, achievement_category, content, media_urls,
        tips_received_cents, created_at, stake_status, stake_amount_minor,
stake_currency_code,
stake_currency_exponent,
legacy_usd_record,
stake_amount_usd,
        CASE WHEN identity_hidden = 1 THEN 'Anonymous' ELSE author_username END AS username,
        CASE WHEN identity_hidden = 1 OR hide_league = 1 THEN NULL ELSE author_league END AS league,
        CASE
  WHEN identity_hidden = 1 OR author_profile_photo_visible = 0 THEN NULL
  WHEN author_profile_photo_media_id IS NULL THEN NULL
  ELSE '/api/profile/media/' || author_profile_photo_media_id
END AS profile_photo_url,,
        CASE WHEN identity_hidden = 1 THEN 0 ELSE stealth_mode END AS stealth_mode, comment_count,
        (SELECT COUNT(*) FROM post_cheers pc2 WHERE pc2.post_id = ledger_rows.id) AS cheers,
        is_verified AS verified
      FROM ledger_rows
      ORDER BY created_at DESC
      LIMIT ? OFFSET ?
    `).bind(
  viewerId,
  viewerId,
  viewerId,

  viewerId,
  viewerId,
  viewerLeague,

  viewerId,
  viewerId,
  viewerId,
  viewerId,

  mode,
  mode,
  mode,

  viewerId,
  viewerId,

  limit ?? 20,
  offset ?? 0
)    .all();
  // Convert cents to USD for tips
  return results.map(row => ({
    ...row,
    tips_received: (row.tips_received_cents ?? 0) / 100,
    tips_received_cents: undefined,
  }));
}

export async function getPublicLedgerPost(postId, db, viewerId = null, viewerLeague = null) {
  const row = await db.prepare(`
    WITH post_row AS (
      SELECT p.id, p.user_id, p.title, p.post_type, p.tip_currency_code, p.achievement_category, p.content, p.media_urls,
        p.tips_received_cents, p.created_at, p.comment_count,
         ps.status AS stake_status, ps.amount_minor AS stake_amount_minor,
ps.currency_code AS stake_currency_code,
stake_currency.minor_unit_exponent AS stake_currency_exponent,
ps.legacy_usd_record,
CASE
  WHEN ps.legacy_usd_record = 1 THEN ps.amount_usd
  ELSE NULL
END AS stake_amount_usd,
        u.username AS author_username,
u.league AS author_league,
upd.profile_photo_media_id AS author_profile_photo_media_id,
COALESCE(upd.profile_photo_visible, 1) AS author_profile_photo_visible,
u.hide_league,
u.stealth_mode,
u.is_verified,
        CASE WHEN
          (u.stealth_mode = 1 AND COALESCE(u.id != ?, 1) = 1) OR
          (u.profile_visibility = 'private' AND COALESCE(u.id != ?, 1) = 1) OR
          (COALESCE(u.profile_visibility, 'members') = 'members' AND ? IS NULL)
        THEN 1 ELSE 0 END AS identity_hidden
      FROM posts p JOIN users u ON u.id = p.user_id
	  LEFT JOIN user_profile_details upd
  ON upd.user_id = u.id
      LEFT JOIN post_stakes ps ON ps.post_id = p.id
	  LEFT JOIN financial_currencies stake_currency
  ON stake_currency.currency_code = ps.currency_code
      WHERE p.id = ? AND ${POST_ELIGIBILITY_SQL}
        AND (
  COALESCE(u.profile_visibility, 'members') != 'private'
  OR u.id = ?
)
AND (
  u.stealth_mode = 0
  OR u.id = ?
)
AND (
  COALESCE(u.profile_visibility, 'members') != 'members'
  OR ? IS NOT NULL
  OR u.id = ?
)
    )
    SELECT id, CASE WHEN identity_hidden = 1 THEN NULL ELSE user_id END AS user_id,
      title, post_type, tip_currency_code, achievement_category, content, media_urls,
      tips_received_cents, created_at, stake_status, stake_amount_minor,
stake_currency_code,
stake_currency_exponent,
legacy_usd_record,
stake_amount_usd,
      CASE WHEN identity_hidden = 1 THEN 'Anonymous' ELSE author_username END AS username,
      CASE WHEN identity_hidden = 1 OR hide_league = 1 THEN NULL ELSE author_league END AS league,
      CASE
  WHEN identity_hidden = 1 OR author_profile_photo_visible = 0 THEN NULL
  WHEN author_profile_photo_media_id IS NULL THEN NULL
  ELSE '/api/profile/media/' || author_profile_photo_media_id
END AS profile_photo_url,
      comment_count, (SELECT COUNT(*) FROM post_cheers pc WHERE pc.post_id = post_row.id) AS cheers,
      is_verified AS verified,
      CASE WHEN identity_hidden = 1 THEN 0 ELSE stealth_mode END AS stealth_mode
    FROM post_row
      `).bind(
  viewerId,
  viewerId,
  viewerId,

  postId,

  viewerId,
  viewerId,
  viewerLeague,

  viewerId,
  viewerId,
  viewerId,
  viewerId
  ).first();
  if (!row) return null;
  return { ...row, tips_received: (row.tips_received_cents ?? 0) / 100, tips_received_cents: undefined };
}

export async function getPublicProfilePosts(userId, db, limit = 10) {
  const { results } = await db.prepare(`
    SELECT p.id, p.title, p.post_type, p.achievement_category, p.content, p.media_urls, p.created_at
    FROM posts p
    JOIN users u ON u.id = p.user_id
    LEFT JOIN post_stakes ps ON ps.post_id = p.id
    WHERE p.user_id = ? AND p.visibility = 'public'
      AND p.moderation_status = 'active' AND p.deleted_at IS NULL
      AND u.account_deleted = 0 AND u.deleted_at IS NULL AND u.is_suspended = 0
      AND (ps.status IS NULL OR ps.status != 'slashed')
    ORDER BY p.created_at DESC LIMIT ?
  `).bind(userId, limit).all();
  return results;
}
