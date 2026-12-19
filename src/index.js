// ============================================================
// AURUM Worker Entry Point — Final Fix Chat
// Fix 7: expireChallenges imported and wired into scheduled cron.
// Fix 3 (confirmed, no change needed): handleUpdateNotifications
// already resolves internal DB user id from Clerk id before the
// upsert — see comment above that function.
// ============================================================

import { jsonResponse } from './http.js';
import { handleWebhookRoutes }          from './routes/webhook.js';
import { handleAuthRoutes }             from './routes/auth.js';
import { handleTipsRoutes }             from './routes/tips.js';
import { handleSubscriptionRoutes }     from './routes/subscriptions.js';
import { handleChallengePaymentRoutes } from './routes/challenges.js';
import { handleLeagueRoutes }           from './routes/league.js';
import { handleBadgeRoutes }            from './routes/badge.js';
import { handlePostRoutes }             from './routes/posts.js';
import { handleSocialRoutes }           from './routes/social.js';
import { handleChallengeRoutes }        from './routes/dropCircle.js';
import { handleDuelRoutes }             from './routes/duel.js';
import { handleLiveRoutes }			    from './routes/live.js';
import { handleSponsorMediaRoutes }     from './routes/sponsorMedia.js';
import { handleMediaRoutes } from './routes/media.js';
import { handleWorkRoutes }             from './routes/work.js';
import { handleAdminRoutes }            from './routes/admin.js';
import { handleWalletRoutes }           from './routes/wallet.js';
import { handleFoundingRoutes }         from './routes/founding.js';
import { handleMarketingRoutes }        from './routes/marketing.js';
import { handleCrewRoutes }             from './routes/crew.js';
import { handleDmRoutes }               from './routes/dm.js';
import { handleUserSearchRoutes }       from './routes/userSearch.js';
import { handleSearchRoutes }           from './routes/search.js';
import { handleProfileRoutes }          from './routes/profile.js';
import { handlePassportRoutes } from './routes/passport.js';
import { handleCommentRoutes }          from './routes/comments.js';
import { handleNotificationRoutes }     from './routes/notifications.js';
import { runLeaderboardSnapshot }       from './services/leaderboardCron.js';
import { finaliseExpiredAppeals, canViewPost } from './services/proofOfStake.js';
import { expireChallenges }             from './services/dropCircle.js';
import { processDuelCron }              from './services/duel.js';
import { processCrewBattleCron }        from './services/crew.js';
import { requireAuth, optionalAuth } from './middleware/auth.js';
import { addScoreEvent }                from './services/aurumScore.js';
import { publishNotification } from './services/notificationPublisher.js';

import './services/notificationEventConsumer.js';
import './services/pushNotificationEventConsumer.js';
import './services/generalLedgerActivity.js';

import { processRegisteredEventDeliveries } from './services/eventConsumerRegistry.js';
import { cleanupSocialMedia } from './services/socialMediaCleanup.js';
export { CrewChatRoom } from './durableObjects/CrewChatRoom.js';
export { DmRoom } from './durableObjects/DmRoom.js';

const ALLOWED_ORIGINS = [
  'https://tryaurum.store',
  'https://www.tryaurum.store',
  'https://aurum-frontend.pages.dev',
];

function getCorsHeaders(request) {
  const origin  = request.headers.get('Origin') || '';
  const allowed = ALLOWED_ORIGINS.includes(origin)
    ? origin
    : ALLOWED_ORIGINS[0];

  return {
    'Access-Control-Allow-Origin':  allowed,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers':
  'Content-Type, Authorization, X-Aurum-Judge-Session',
    'Vary': 'Origin',
  };
}

// ── Subscription expiry cron ──────────────────────────────────
async function processExpiredSubscriptions(db) {
  const now = new Date().toISOString();

  const { results: expired } = await db
    .prepare(`
      SELECT user_id FROM subscriptions
      WHERE status     = 'active'
        AND expires_at IS NOT NULL
        AND expires_at <= ?
    `)
    .bind(now)
    .all();

  if (!expired.length) return;

  for (const sub of expired) {
    const userId = sub.user_id;
    try {
      await db
        .prepare(`
          UPDATE subscriptions
          SET status = 'expired'
          WHERE user_id    = ?
            AND status     = 'active'
            AND expires_at <= ?
        `)
        .bind(userId, now)
        .run();

      await db
        .prepare(`UPDATE users SET tier = 'explorer' WHERE id = ?`)
        .bind(userId)
        .run();

      const sovereignBadge = await db
        .prepare(`
          SELECT id FROM badges
          WHERE user_id    = ?
            AND badge_type = 'sovereign'
            AND revoked_at IS NULL
          LIMIT 1
        `)
        .bind(userId)
        .first();

      if (sovereignBadge) {
        await db
          .prepare(`
            UPDATE badges
            SET revoked_at = ?
            WHERE user_id    = ?
              AND badge_type = 'sovereign'
              AND revoked_at IS NULL
          `)
          .bind(now, userId)
          .run();
      }

      console.log(`Subscription expired — user downgraded: ${userId}`);
    } catch (err) {
      console.error(`Error processing expired subscription for user ${userId}:`, err);
    }
  }
}

// ── Rate limiting via KV ──────────────────────────────────────
async function checkRateLimit(ip, route, limit, windowSeconds, env) {
  const now       = Math.floor(Date.now() / 1000);
  const windowKey = `rl:${route}:${ip}:${Math.floor(now / windowSeconds)}`;

  try {
    const current = await env.KV.get(windowKey);
    const count   = current ? parseInt(current, 10) : 0;

    if (count >= limit) {
      const windowStart = Math.floor(now / windowSeconds) * windowSeconds;
      const retryAfter  = windowStart + windowSeconds - now;
      return { limited: true, retryAfter };
    }

    await env.KV.put(windowKey, String(count + 1), { expirationTtl: windowSeconds * 2 });
    return { limited: false };
  } catch (err) {
    console.error('[rateLimit] KV error — allowing request through:', err);
    return { limited: false };
  }
}

function getClientIp(request) {
  return (
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')  ||
    'unknown'
  );
}

function rateLimitResponse(retryAfter, corsHeaders) {
  return new Response(
    JSON.stringify({ error: 'Too many requests. Please try again later.' }),
    {
      status: 429,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json',
        'Retry-After':  String(retryAfter),
      },
    },
  );
}


// ── Leaderboard snapshot helpers ──────────────────────────────

async function getLatestDailySnapshotKey(db, boardType, today) {
  const row = await db.prepare(`
    SELECT MAX(period_key) AS period_key
    FROM leaderboard_snapshots
    WHERE board_type = ?
      AND period = 'daily'
      AND period_key <= ?
  `).bind(boardType, today).first();

  return row?.period_key ?? null;
}

// ── Public leaderboard ────────────────────────────────────────

async function handlePublicLeaderboard(env) {
  const db = env.DB;
  const today = new Date().toISOString().slice(0, 10);
  const boards = ['most_generous', 'highest_earner', 'most_wins', 'aurum_score'];
  const result = {};
  const snapshotPeriods = {};

  for (const board of boards) {
    const periodKey = await getLatestDailySnapshotKey(db, board, today);

    if (!periodKey) {
      result[board] = [];
      snapshotPeriods[board] = null;
      continue;
    }

    const { results } = await db.prepare(`
      WITH eligible_rows AS (
        SELECT
          ls.user_id,
          ls.rank AS stored_rank,
          ls.display_name,
          ls.score,
          CASE
            WHEN u.hide_league = 1 THEN NULL
            ELSE ls.league_at_snapshot
          END AS league_at_snapshot
        FROM leaderboard_snapshots ls
        JOIN users u ON u.id = ls.user_id
        WHERE ls.board_type = ?
          AND ls.period = 'daily'
          AND ls.period_key = ?
          AND u.deleted_at IS NULL
          AND u.is_suspended = 0
          AND (? != 'aurum_score' OR u.hide_aurum_score = 0)
      ),
      ranked_rows AS (
        SELECT
          ROW_NUMBER() OVER (
            ORDER BY stored_rank ASC, user_id ASC
          ) AS rank,
          display_name,
          score,
          league_at_snapshot
        FROM eligible_rows
      )
      SELECT rank, display_name, score, league_at_snapshot
      FROM ranked_rows
      ORDER BY rank ASC
      LIMIT 10
    `).bind(board, periodKey, board).all();

    result[board] = results;
    snapshotPeriods[board] = periodKey;
  }

  return jsonResponse({
    leaderboard: result,
    as_of: today,
    snapshot_periods: snapshotPeriods,
  });
}

// ── Authenticated full leaderboard ────────────────────────────

async function handleAuthenticatedLeaderboard(type, env, clerkUserId) {
  const db = env.DB;

  const TYPE_MAP = {
    earners: 'highest_earner',
    generous: 'most_generous',
    champions: 'most_wins',
    score: 'aurum_score',
  };

  const boardType = TYPE_MAP[type] || 'aurum_score';
  const today = new Date().toISOString().slice(0, 10);

  // Resolve the authenticated Clerk identity to AURUM's internal user ID.
  const currentUser = await db.prepare(`
    SELECT id
    FROM users
    WHERE clerk_id = ?
      AND deleted_at IS NULL
      AND is_suspended = 0
  `).bind(clerkUserId).first();

  if (!currentUser) {
    return jsonResponse({ error: 'User not found' }, 404);
  }

  const periodKey = await getLatestDailySnapshotKey(db, boardType, today);

  if (!periodKey) {
    return jsonResponse({
      entries: [],
      user_rank: {
        rank: null,
        rank_delta: null,
        in_snapshot: false,
      },
      as_of: null,
      ranking_limit: 100,
    });
  }

  // Read the top 100 snapshot rows once. The API displays the top 20,
  // while also finding the authenticated user's actual position within
  // the available snapshot.
  const { results: rankedRows } = await db.prepare(`
    WITH current_rows AS (
      SELECT
        ls.user_id,
        ls.rank AS stored_rank,
        ls.score,
        ls.avatar_url,
        CASE
          WHEN u.hide_league = 1 THEN NULL
          ELSE ls.league_at_snapshot
        END AS league_at_snapshot,
        u.username,
        u.is_verified,
        CASE
          WHEN u.hide_aurum_score = 1 THEN NULL
          ELSE u.aurum_score
        END AS aurum_score
      FROM leaderboard_snapshots ls
      JOIN users u ON u.id = ls.user_id
      WHERE ls.board_type = ?
        AND ls.period = 'daily'
        AND ls.period_key = ?
        AND u.deleted_at IS NULL
        AND u.is_suspended = 0
        AND (? != 'aurum_score' OR u.hide_aurum_score = 0)
    ),
    ranked_rows AS (
      SELECT
        user_id,
        ROW_NUMBER() OVER (
          ORDER BY stored_rank ASC, user_id ASC
        ) AS rank,
        score,
        avatar_url,
        league_at_snapshot,
        username,
        is_verified,
        aurum_score
      FROM current_rows
    ),
    previous_rows AS (
      SELECT
        p.user_id,
        ROW_NUMBER() OVER (
          ORDER BY p.rank ASC, p.user_id ASC
        ) AS previous_rank
      FROM leaderboard_snapshots p
      JOIN users pu ON pu.id = p.user_id
      WHERE p.board_type = ?
        AND p.period = 'daily'
        AND p.period_key = (
          SELECT MAX(period_key)
          FROM leaderboard_snapshots
          WHERE board_type = ?
            AND period = 'daily'
            AND period_key < ?
        )
        AND pu.deleted_at IS NULL
        AND pu.is_suspended = 0
        AND (? != 'aurum_score' OR pu.hide_aurum_score = 0)
    )
    SELECT
      r.user_id,
      r.rank,
      r.score,
      r.avatar_url,
      r.league_at_snapshot,
      r.username,
      r.is_verified,
      r.aurum_score,
      CASE
        WHEN previous.previous_rank IS NULL THEN NULL
        ELSE previous.previous_rank - r.rank
      END AS rank_delta
    FROM ranked_rows r
    LEFT JOIN previous_rows previous
      ON previous.user_id = r.user_id
    ORDER BY r.rank ASC
    LIMIT 100
  `).bind(
    boardType,
    periodKey,
    boardType,
    boardType,
    periodKey,
    boardType,
  ).all();

  const userRankRow = rankedRows.find(
    row => row.user_id === currentUser.id
  );

  const entries = rankedRows.slice(0, 20).map(row => ({
    rank: row.rank,
    rank_delta: row.rank_delta,
    username: row.username,
    league: row.league_at_snapshot,
    value: row.score,
    aurum_score: row.aurum_score,
    verified: !!row.is_verified,
    avatar_url: row.avatar_url,
  }));

  return jsonResponse({
    entries,
    user_rank: {
      rank: userRankRow?.rank ?? null,
      rank_delta: userRankRow?.rank_delta ?? null,
      in_snapshot: !!userRankRow,
    },
    as_of: periodKey,
    ranking_limit: 100,
  });
}

// ── Wealth Passport ───────────────────────────────────────────
async function handlePassport(username, env, request) {
  const db = env.DB;

  const session = await optionalAuth(request, env);

  const viewer = session.id
    ? await db.prepare(`
        SELECT id, is_suspended
        FROM users
        WHERE clerk_id = ?
          AND account_deleted = 0
          AND deleted_at IS NULL
      `).bind(session.id).first()
    : null;

  const activeViewer = viewer && !viewer.is_suspended
    ? viewer
    : null;

  const user = await db.prepare(`
    SELECT
      id,
      username,
      league,
      aurum_score,
      streak_current,
      created_at,
      is_verified,
      total_challenges_won,
      hide_aurum_score,
      hide_league,
      avatar_url,
      is_suspended,
      profile_visibility,
      stealth_mode
    FROM users
    WHERE username = ?
      AND account_deleted = 0
      AND deleted_at IS NULL
  `).bind(username).first();

  if (!user || user.is_suspended) {
    return jsonResponse({ error: 'User not found' }, 404);
  }

  const isOwner = activeViewer?.id === user.id;
  const visibility = user.profile_visibility || 'members';

  // Stealth profiles are unavailable to everyone except their owner.
  if (user.stealth_mode && !isOwner) {
    return jsonResponse({ error: 'User not found' }, 404);
  }

  // Private profiles are owner-only.
  if (visibility === 'private' && !isOwner) {
    return jsonResponse({ error: 'User not found' }, 404);
  }

  // Members-only profiles require a valid signed-in member.
  if (visibility === 'members' && !activeViewer && !isOwner) {
    return jsonResponse({ error: 'User not found' }, 404);
  }

  const { results: badgeRows } = await db.prepare(`
    SELECT badge_type, verified_at AS awarded_at
    FROM badges
    WHERE user_id = ?
      AND is_public = 1
      AND revoked_at IS NULL
    ORDER BY awarded_at ASC
  `).bind(user.id).all();

  const today = new Date().toISOString().slice(0, 10);

  let rankRow = null;

  if (!user.hide_aurum_score) {
    rankRow = await db.prepare(`
      SELECT rank
      FROM leaderboard_snapshots
      WHERE board_type = 'aurum_score'
        AND period = 'daily'
        AND period_key = ?
        AND user_id = ?
    `).bind(today, user.id).first();

    if (!rankRow) {
      rankRow = await db.prepare(`
        SELECT rank
        FROM leaderboard_snapshots
        WHERE board_type = 'aurum_score'
          AND period = 'daily'
          AND user_id = ?
        ORDER BY period_key DESC
        LIMIT 1
      `).bind(user.id).first();
    }
  }

  return jsonResponse({
    username: user.username,
    avatar_url: user.avatar_url,
    league: user.hide_league ? null : user.league,
    aurum_score: user.hide_aurum_score ? null : user.aurum_score,
    verified: !!user.is_verified,
    badges: badgeRows,
    challenge_wins: user.total_challenges_won ?? 0,
    streak: user.streak_current ?? 0,
    member_since: user.created_at,
    rank_on_leaderboard: rankRow?.rank ?? null,
  });
}

// ── Settings: PATCH /api/users/me ────────────────────────────

async function handleUpdateProfile(request, env) {
  const db = env.DB;
  const user = await requireAuth(request, env);

  if (user.error) {
    return jsonResponse({ error: user.error }, 401);
  }

  try {
    const dbUser = await db
      .prepare(`SELECT id FROM users WHERE clerk_id = ? AND deleted_at IS NULL`)
      .bind(user.id)
      .first();

    if (!dbUser) {
      return jsonResponse({ error: 'User not found' }, 404);
    }

    const body = await request.json();

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return jsonResponse({ error: 'Invalid request body' }, 400);
    }

    const {
  username,
  display_name,
  bio,
  hide_aurum_score,
  hide_league,
  avatar_url,
  profile_visibility,
  stealth_mode,
} = body;

    if (username !== undefined) {
      if (
        typeof username !== 'string' ||
        username.trim().length < 3 ||
        username.trim().length > 30 ||
        !/^[a-zA-Z0-9_]+$/.test(username.trim())
      ) {
        return jsonResponse({
          error: 'Username must be 3–30 characters and contain only letters, numbers and underscores'
        }, 400);
      }

      const taken = await db
        .prepare(`SELECT id FROM users WHERE username = ? AND id != ?`)
        .bind(username.trim(), dbUser.id)
        .first();

      if (taken) {
        return jsonResponse({ error: 'Username is already taken' }, 409);
      }
    }

    if (
      display_name !== undefined &&
      (typeof display_name !== 'string' ||
        display_name.trim().length < 1 ||
        display_name.trim().length > 80)
    ) {
      return jsonResponse({
        error: 'Display name must be 1–80 characters'
      }, 400);
    }

    if (bio !== undefined && (typeof bio !== 'string' || bio.length > 300)) {
      return jsonResponse({
        error: 'Bio must be 300 characters or fewer'
      }, 400);
    }

    for (const [field, value] of Object.entries({
  hide_aurum_score,
  hide_league,
  stealth_mode,
})) {
  if (value !== undefined && typeof value !== 'boolean') {
    return jsonResponse({
      error: `${field} must be a boolean`
    }, 400);
  }
}

if (
  profile_visibility !== undefined &&
  !['public', 'members', 'private'].includes(profile_visibility)
) {
  return jsonResponse({
    error: 'Invalid profile visibility setting'
  }, 400);
  }

    if (
      avatar_url !== undefined &&
      avatar_url !== null &&
      (typeof avatar_url !== 'string' || avatar_url.length > 2048)
    ) {
      return jsonResponse({ error: 'Invalid avatar value' }, 400);
    }

    const fields = [];
    const values = [];

    if (username !== undefined) {
      fields.push('username = ?');
      values.push(username.trim());
    }

    if (display_name !== undefined) {
      fields.push('display_name = ?');
      values.push(display_name.trim());
    }

    if (bio !== undefined) {
      fields.push('bio = ?');
      values.push(bio.trim());
    }

    if (hide_aurum_score !== undefined) {
      fields.push('hide_aurum_score = ?');
      values.push(hide_aurum_score ? 1 : 0);
    }

    if (hide_league !== undefined) {
      fields.push('hide_league = ?');
      values.push(hide_league ? 1 : 0);
    }

	if (profile_visibility !== undefined) {
  fields.push('profile_visibility = ?');
  values.push(profile_visibility);
}

if (stealth_mode !== undefined) {
  fields.push('stealth_mode = ?');
  values.push(stealth_mode ? 1 : 0);
}

    if (avatar_url !== undefined) {
      fields.push('avatar_url = ?');
      values.push(avatar_url);
    }

    if (fields.length === 0) {
      return jsonResponse({ error: 'No valid fields provided' }, 400);
    }

    fields.push('updated_at = ?');
    values.push(new Date().toISOString());
    values.push(dbUser.id);

    await db
      .prepare(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`)
      .bind(...values)
      .run();

    const updated = await db
      .prepare(`
        SELECT
  username,
  display_name,
  bio,
  avatar_url,
  hide_aurum_score,
  hide_league,
  profile_visibility,
  stealth_mode
FROM users
WHERE id = ?
      `)
      .bind(dbUser.id)
      .first();

    return jsonResponse({ updated: true, user: updated });
  } catch (err) {
    console.error('Profile update error:', err);
    return jsonResponse({
      error: 'Unable to update profile. Please try again.'
    }, 500);
  }
}

// ── Settings: notification preferences ──────────────────────
const NOTIFICATION_PREFERENCE_FIELDS = [
  'tips_received',
  'challenge_updates',
  'messages',
  'crew_updates',
  'duel_challenges',
  'league_promotions',
  'badge_awards',
  'credential_updates',
  'achievement_awards',
  'weekly_summary',
];

async function handleUpdateNotifications(request, env) {
  const db = env.DB;
  const user = await requireAuth(request, env);

  if (user.error) {
    return jsonResponse({ error: user.error }, 401);
  }

  const dbUser = await db
    .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
    .bind(user.id)
    .first();

  if (!dbUser) {
    return jsonResponse({ error: 'User not found' }, 404);
  }

  let body;

  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return jsonResponse({ error: 'Invalid preferences payload' }, 400);
  }

  const fields = Object.keys(body);

  if (fields.length === 0) {
    return jsonResponse({ error: 'No preferences provided' }, 400);
  }

  for (const field of fields) {
    if (!NOTIFICATION_PREFERENCE_FIELDS.includes(field)) {
      return jsonResponse({ error: `Unsupported preference: ${field}` }, 400);
    }

    if (typeof body[field] !== 'boolean') {
      return jsonResponse({ error: `${field} must be a boolean` }, 400);
    }
  }

  const now = new Date().toISOString();

  const existing = await db
    .prepare(`SELECT id FROM notification_preferences WHERE user_id = ?`)
    .bind(dbUser.id)
    .first();

  if (existing) {
    const assignments = fields.map((field) => `${field} = ?`);
    const values = fields.map((field) => body[field] ? 1 : 0);

    assignments.push('updated_at = ?');
    values.push(now, dbUser.id);

    await db.prepare(`
      UPDATE notification_preferences
      SET ${assignments.join(', ')}
      WHERE user_id = ?
    `).bind(...values).run();
  } else {
    const valuesByField = Object.fromEntries(
      NOTIFICATION_PREFERENCE_FIELDS.map((field) => [
        field,
        body[field] === undefined ? 1 : (body[field] ? 1 : 0),
      ]),
    );

        await db.prepare(`
      INSERT INTO notification_preferences (
        id,
        user_id,
        tips_received,
        challenge_updates,
        messages,
        crew_updates,
        duel_challenges,
        league_promotions,
        badge_awards,
        credential_updates,
        achievement_awards,
        weekly_summary,
        created_at,
        updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      crypto.randomUUID(),
      dbUser.id,
      valuesByField.tips_received,
      valuesByField.challenge_updates,
      valuesByField.messages,
      valuesByField.crew_updates,
      valuesByField.duel_challenges,
      valuesByField.league_promotions,
      valuesByField.badge_awards,
      valuesByField.credential_updates,
      valuesByField.achievement_awards,
      valuesByField.weekly_summary,
      now,
      now,
    ).run();
  }

  const preferences = await db
    .prepare(`
            SELECT
        tips_received,
        challenge_updates,
        messages,
        crew_updates,
        duel_challenges,
        league_promotions,
        badge_awards,
        credential_updates,
        achievement_awards,
        weekly_summary
      FROM notification_preferences
      WHERE user_id = ?
    `)
    .bind(dbUser.id)
    .first();

  return jsonResponse({ updated: true, preferences });
}
// ── Settings: POST /api/users/me/delete ──────────────────────
async function handleDeleteAccount(request, env) {
  const db   = env.DB;
  const user = await requireAuth(request, env);
  if (user.error) return jsonResponse({ error: user.error }, 401);

  const dbUser = await db
    .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
    .bind(user.id)
    .first();

  if (!dbUser) return jsonResponse({ error: 'User not found' }, 404);

  const now = new Date().toISOString();

  await db
    .prepare(`
      UPDATE users
      SET account_deleted = 1, deleted_at = ?, updated_at = ?
      WHERE id = ?
    `)
    .bind(now, now, dbUser.id)
    .run();

  // Revoke Clerk session by banning the user via Clerk Backend API
  try {
    await fetch(`https://api.clerk.com/v1/users/${user.clerkId}/ban`, {
      method:  'POST',
      headers: {
        Authorization:  `Bearer ${env.CLERK_SECRET_KEY}`,
        'Content-Type': 'application/json',
      },
    });
  } catch (err) {
    // Non-fatal — account is already marked deleted in DB
    console.error('Clerk ban error:', err);
  }

  return jsonResponse({
    deleted:      true,
    grace_period: '30 days',
    message:      'Your account has been scheduled for deletion. You have 30 days to contact support to recover it.',
  });
}

// ── Feature 7b: POST /api/posts/:id/cheer ────────────────────
export async function handlePostCheer(postId, request, env) {
  const db   = env.DB;
  const user = await requireAuth(request, env);
  if (user.error) return jsonResponse({ error: user.error }, 401);

  const dbUser = await db
    .prepare(`SELECT id, league FROM users WHERE clerk_id = ? AND account_deleted = 0 AND deleted_at IS NULL AND is_suspended = 0`)
    .bind(user.id)
    .first();

  if (!dbUser) return jsonResponse({ error: 'User not found' }, 404);

  if (!(await canViewPost(postId, db, dbUser))) return jsonResponse({ error: 'Post not found' }, 404);

  const post = await db
    .prepare(`SELECT id, user_id FROM posts WHERE id = ?`)
    .bind(postId)
    .first();

  if (!post) return jsonResponse({ error: 'Post not found' }, 404);

  const existing = await db
    .prepare(`SELECT id FROM post_cheers WHERE post_id = ? AND user_id = ?`)
    .bind(postId, dbUser.id)
    .first();

  if (existing) return jsonResponse({ error: 'You have already cheered this post' }, 400);

  const now = new Date().toISOString();

  await db
    .prepare(`
      INSERT INTO post_cheers (id, post_id, user_id, created_at)
      VALUES (?, ?, ?, ?)
    `)
    .bind(crypto.randomUUID(), postId, dbUser.id, now)
    .run();

    // Notify post author through the shared event pipeline.
  if (post.user_id !== dbUser.id) {
    try {
      await publishNotification(db, {
        recipientUserId: post.user_id,
        type: 'post_reacted',
        title: 'Someone cheered your post',
        body: 'Your Wealth Journey post received a cheer!',
        actionUrl: `/posts/${postId}`,
        actorType: 'member',
        actorId: dbUser.id,
        resourceType: 'post',
        resourceId: postId,
        requestId: `post-cheer:${postId}:${dbUser.id}`,
      });
    } catch (error) {
      console.error('Post cheer notification failed:', error?.name);
    }
  }
  // Award 1 Aurum Score to the cheerer
  await addScoreEvent(
    dbUser.id,
    'tip_received_reaction',
    1,
    { post_id: postId, note: 'Cheered a Wealth Journey post' },
    db,
  );

  return jsonResponse({ cheered: true, post_id: postId });
}

// ── KYC gate helper ───────────────────────────────────────────
async function checkKycGate(userId, db) {
  const user = await db
    .prepare(`
      SELECT email, display_name, kyc_status
      FROM users WHERE id = ?
    `)
    .bind(userId)
    .first();

  if (!user) return { blocked: true, reason: 'User not found' };

  const missing = [];

  if (!user.email)        missing.push('verified email address');
  if (!user.display_name) missing.push('full name on profile');

  // Check bank account details exist
  const bankDetails = await db
    .prepare(`SELECT id FROM wallet_transactions WHERE user_id = ? AND type = 'bank_account' LIMIT 1`)
    .bind(userId)
    .first();

  if (!bankDetails) missing.push('valid bank account details');

  if (missing.length > 0) {
    return {
      blocked: true,
      reason:  `Before withdrawing you must provide: ${missing.join(', ')}.`,
    };
  }

  return { blocked: false };
}


// ── Main fetch handler ────────────────────────────────────────
export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: getCorsHeaders(request) });
    }

    const url      = new URL(request.url);
    const pathname = url.pathname;
    const ip       = getClientIp(request);
    const cors     = getCorsHeaders(request);

    try {
      // ── Rate limiting gates ─────────────────────────────
      if (pathname.startsWith('/api/auth')) {
        const rl = await checkRateLimit(ip, 'auth', 10, 60, env);
        if (rl.limited) return rateLimitResponse(rl.retryAfter, cors);
      }

      if (pathname.startsWith('/api/tips')) {
        const rl = await checkRateLimit(ip, 'tips', 20, 60, env);
        if (rl.limited) return rateLimitResponse(rl.retryAfter, cors);
      }

      if (pathname.match(/^\/api\/posts\/[^/]+\/comments$/) && request.method === 'POST') {
        const rl = await checkRateLimit(ip, 'comments', 15, 60, env);
        if (rl.limited) return rateLimitResponse(rl.retryAfter, cors);
      } else if (pathname.startsWith('/api/posts') && request.method === 'POST') {
        const rl = await checkRateLimit(ip, 'posts', 5, 60, env);
        if (rl.limited) return rateLimitResponse(rl.retryAfter, cors);
      }

      // ── KYC gate on withdrawals ─────────────────────────
      if (pathname === '/api/wallet/withdraw' && request.method === 'POST') {
        const user = await requireAuth(request, env);
        if (user.error) {
          return withCors(jsonResponse({ error: user.error }, 401), cors);
        }
        const dbUser = await env.DB
          .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
          .bind(user.id)
          .first();
        if (!dbUser) {
          return withCors(jsonResponse({ error: 'User not found' }, 404), cors);
        }
        const kyc = await checkKycGate(dbUser.id, env.DB);
        if (kyc.blocked) {
          return withCors(jsonResponse({ error: kyc.reason }, 403), cors);
        }
      }

      // ─── Public leaderboard (no auth) ──────────────
      if (pathname === '/leaderboard/public' && request.method === 'GET') {
        const res = await handlePublicLeaderboard(env);
        return withCors(res, cors);
      }
      // ─── Authenticated full leaderboard ────────────
      if (pathname === '/leaderboard' && request.method === 'GET') {
        const authUser = await requireAuth(request, env);
        if (authUser.error) return withCors(jsonResponse({ error: authUser.error }, 401), cors);
        const url  = new URL(request.url);
        const type = url.searchParams.get('type') || 'score';
        const res = await handleAuthenticatedLeaderboard(type, env, authUser.id);
        return withCors(res, cors);
      }

      // ── Wealth Passport (no auth) ───────────────────────
      const passportMatch = pathname.match(/^\/api\/passport\/([^/]+)$/);
      if (passportMatch && request.method === 'GET') {
        const username = decodeURIComponent(passportMatch[1]);
        const res      = await handlePassport(username, env, request);
        return withCors(res, cors);
      }

      // ── Settings routes ─────────────────────────────────
      if (pathname === '/api/users/me' && request.method === 'PATCH') {
        const res = await handleUpdateProfile(request, env);
        return withCors(res, cors);
      }

			if (pathname === '/api/users/me/notifications' && request.method === 'GET') {
				  const res = await handleNotificationRoutes(
			    '/api/notifications/preferences',
			    'GET',
				    request,
				    env,
				  );
		  return withCors(res, cors);
				}

      if (pathname === '/api/users/me/notifications' && request.method === 'PATCH') {
        const res = await handleUpdateNotifications(request, env);
        return withCors(res, cors);
      }

      if (pathname === '/api/users/me/delete' && request.method === 'POST') {
        const res = await handleDeleteAccount(request, env);
        return withCors(res, cors);
      }

      // ── Post cheer route ────────────────────────────────
      const cheerMatch = pathname.match(/^\/api\/posts\/([^/]+)\/cheer$/);
      if (cheerMatch && request.method === 'POST') {
        const res = await handlePostCheer(cheerMatch[1], request, env);
        return withCors(res, cors);
      }

		      // ── Public Ledger social-post sharing ───────────────
      const sharedPostMatch = pathname.match(
        /^\/share\/posts\/([^/]+)$/
      );

      if (sharedPostMatch && request.method === 'GET') {
        const postId = decodeURIComponent(sharedPostMatch[1]);

        // Reuse the existing public post visibility checks.
        const postResponse = await handlePostRoutes(
          `/api/posts/${encodeURIComponent(postId)}`,
          'GET',
          request,
          env
        );

        if (!postResponse || !postResponse.ok) {
          return new Response('Post not available', {
            status: 404,
            headers: {
              'Content-Type': 'text/plain; charset=utf-8',
              'X-Robots-Tag': 'noindex, nofollow',
            },
          });
        }

        const result = await postResponse.json();
        const post = result?.post;

        // Do not expose posts with hidden author identities.
        if (
          !post ||
          !post.user_id ||
          !post.username ||
          post.username === 'Anonymous'
        ) {
          return new Response('Post not available', {
            status: 404,
            headers: {
              'Content-Type': 'text/plain; charset=utf-8',
              'X-Robots-Tag': 'noindex, nofollow',
            },
          });
        }

        const escapeHTML = (value) =>
          String(value ?? '').replace(/[&<>"']/g, (char) => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;',
          })[char]);

        
const author = escapeHTML(post.username);

// Keep the public preview short and end at a clean word boundary.
const rawContent = String(post.content || '')
  .replace(/\s+/g, ' ')
  .trim();

let content = rawContent.slice(0, 240);

if (rawContent.length > 240) {
  const wordBoundary = content.lastIndexOf(' ');

  if (wordBoundary > 160) {
    content = content.slice(0, wordBoundary);
  }

  content = content.trimEnd() + '…';
}

const description = escapeHTML(
  content || 'View this post on AURUM.'
);

// Resolve the first available post attachment for social previews.
const safeImageURL = (value) => {
  try {
    const parsed = new URL(
  String(value || ''),
  'https://aurum-api.futurestack001.workers.dev'
);

    return parsed.protocol === 'https:'
      ? parsed.href
      : '';
  } catch {
    return '';
  }
};

let mediaItems = [];

try {
  mediaItems = Array.isArray(post.media_urls)
    ? post.media_urls
    : JSON.parse(post.media_urls || '[]');
} catch {
  mediaItems = [];
}

if (!Array.isArray(mediaItems)) {
  mediaItems = [];
}

const firstMedia = mediaItems[0];

const mediaCandidate =
  typeof firstMedia === 'string'
    ? firstMedia
    : firstMedia?.url ||
      firstMedia?.src ||
      firstMedia?.public_url ||
      '';

const originalPreviewImage = safeImageURL(mediaCandidate);

const previewImage = originalPreviewImage
  ? `https://tryaurum.store/cdn-cgi/image/width=1200,fit=scale-down,quality=70,format=jpeg/${originalPreviewImage}`
  : '';

const sharePageUrl =
  `https://tryaurum.store/share/posts/${encodeURIComponent(post.id)}`;

const openUrl =
  `https://tryaurum.store/app.html?post=${encodeURIComponent(post.id)}`;

const title = escapeHTML(
  post.title || `${post.username} on AURUM`
);

const excerpt = escapeHTML(
  content || 'Discover this post on AURUM.'
);

        const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">

<title>${title} | AURUM</title>
<meta name="description" content="${description}">

<meta property="og:type" content="article">
<meta property="og:site_name" content="AURUM">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${sharePageUrl}">


<meta property="og:image" content="${escapeHTML(previewImage || 'https://tryaurum.store/og-image.png')}">
${previewImage ? '<meta property="og:image:type" content="image/jpeg">' : ''}
<meta property="og:image:alt" content="${title}">

<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${description}">
<meta name="twitter:image" content="${escapeHTML(previewImage || 'https://tryaurum.store/og-image.png')}">
<meta name="twitter:image:alt" content="${title}">


<link rel="canonical" href="${sharePageUrl}">

<style>
* {
  box-sizing: border-box;
}

body {
  margin: 0;
  min-height: 100vh;
  background: #090909;
  color: #f5f2e9;
  font-family: Arial, sans-serif;
  display: flex;
  justify-content: center;
  padding: 35px 16px;
}

.share-page {
  width: 100%;
  max-width: 620px;
}

.brand {
  color: #d6b45c;
  font-size: 27px;
  font-weight: 800;
  letter-spacing: 3px;
  margin-bottom: 35px;
}

.brand span {
  color: #fff;
}

.preview-label {
  color: #c9a84c;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 2px;
  text-transform: uppercase;
  margin-bottom: 15px;
}

.post-card {
  background: #141414;
  border: 1px solid rgba(201,168,76,.25);
  border-radius: 18px;
  padding: 25px;
  box-shadow: 0 15px 45px rgba(0,0,0,.35);
}

.post-author {
  color: #d6b45c;
  font-size: 14px;
  font-weight: 700;
  margin-bottom: 18px;
}

.post-title {
  font-size: 25px;
  line-height: 1.3;
  margin: 0 0 16px;
  color: #fff;
}

.post-content {
  font-size: 16px;
  line-height: 1.8;
  color: #c9c9c9;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.post-footer {
  border-top: 1px solid #292929;
  margin-top: 24px;
  padding-top: 17px;
  color: #888;
  font-size: 12px;
}

.open-button {
  display: block;
  width: 100%;
  margin-top: 22px;
  padding: 16px;
  border-radius: 10px;
  background: linear-gradient(135deg,#e0c16c,#b38a32);
  color: #111;
  font-size: 14px;
  font-weight: 800;
  text-align: center;
  text-decoration: none;
}

.share-note {
  margin-top: 22px;
  text-align: center;
  color: #777;
  font-size: 12px;
  line-height: 1.7;
}

@media (max-width: 480px) {
  body {
    padding: 25px 14px;
  }

  .post-card {
    padding: 20px;
  }

  .post-title {
    font-size: 21px;
  }
}
</style>
</head>

<body>
<main class="share-page">

  <div class="brand">AURUM<span>.</span></div>

  <div class="preview-label">
    Shared from AURUM Ledger
  </div>

  <article class="post-card">

    <div class="post-author">
      ${author}
    </div>

    <h1 class="post-title">
      ${title}
    </h1>

    <div class="post-content">${excerpt}</div>

    <div class="post-footer">
      Shared from AURUM · Where ambition meets opportunity.
    </div>

  </article>

  <a class="open-button" href="${openUrl}">
    Open full post on AURUM →
  </a>

  <div class="share-note">
    Discover the conversation and interact with the original post
    on AURUM.
  </div>

</main>
</body>
</html>`;
        return new Response(html, {
          status: 200,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'public, max-age=60',
            'X-Content-Type-Options': 'nosniff',
          },
        });
	  }

		      // ── Public Crew sharing preview ─────────────────────
      const sharedCrewMatch = pathname.match(
        /^\/share\/crew\/([^/]+)$/
      );

      if (sharedCrewMatch && request.method === 'GET') {
        const crewId = decodeURIComponent(sharedCrewMatch[1]);

        // Reuse the existing public Crew preview API.
        const previewResponse = await handleCrewRoutes(
          `/api/crews/${encodeURIComponent(crewId)}/share-preview`,
          'GET',
          request,
          env
        );

        if (!previewResponse || !previewResponse.ok) {
          return new Response('Crew not available', {
            status: 404,
            headers: {
              'Content-Type': 'text/plain; charset=utf-8',
              'X-Robots-Tag': 'noindex, nofollow',
            },
          });
        }

        const result = await previewResponse.json();
        const crew = result?.preview;

        if (!crew || !crew.id || !crew.name) {
          return new Response('Crew not available', {
            status: 404,
            headers: {
              'Content-Type': 'text/plain; charset=utf-8',
              'X-Robots-Tag': 'noindex, nofollow',
            },
          });
        }

        const escapeHTML = (value) =>
          String(value ?? '').replace(/[&<>"']/g, (char) => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;',
          })[char]);

        // Only allow secure image URLs in the public preview.
        const safeImageURL = (value) => {
          try {
            const parsed = new URL(String(value || ''));
            return parsed.protocol === 'https:'
              ? parsed.href
              : '';
          } catch {
            return '';
          }
        };

        const name = escapeHTML(crew.name);
        const tagline = escapeHTML(crew.tagline || '');
        const excerpt = escapeHTML(
          crew.excerpt || 'Discover this professional Crew on AURUM.'
        );

        const creator = escapeHTML(
          crew.creator_name || 'AURUM Member'
        );

        const memberCount = Math.max(
          0,
          Number(crew.member_count) || 0
        );

        const shareURL =
          `https://tryaurum.store/share/crew/${encodeURIComponent(crew.id)}`;

        const openURL = 'https://tryaurum.store/app.html';

        const bannerURL = safeImageURL(crew.banner_url);
        const logoURL = safeImageURL(crew.logo_url);
        const previewImage = bannerURL || logoURL;

        const imageMarkup = bannerURL
          ? `<div class="crew-banner">
               <img src="${escapeHTML(bannerURL)}" alt="">
             </div>`
          : '';

        const logoMarkup = logoURL
          ? `<img class="crew-logo" src="${escapeHTML(logoURL)}" alt="">`
          : `<div class="crew-logo crew-logo-fallback">A</div>`;

        const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">

<title>${name} | AURUM Crew</title>
<meta name="description" content="${excerpt}">

<meta property="og:type" content="website">
<meta property="og:site_name" content="AURUM">
<meta property="og:title" content="${name} | AURUM Crew">
<meta property="og:description" content="${excerpt}">
<meta property="og:url" content="${shareURL}">
${previewImage ? `<meta property="og:image" content="${escapeHTML(previewImage)}">` : ''}

<meta name="twitter:card" content="${previewImage ? 'summary_large_image' : 'summary'}">
<meta name="twitter:title" content="${name} | AURUM Crew">
<meta name="twitter:description" content="${excerpt}">
${previewImage ? `<meta name="twitter:image" content="${escapeHTML(previewImage)}">` : ''}

<link rel="canonical" href="${shareURL}">

<style>
* {
  box-sizing: border-box;
}

body {
  margin: 0;
  min-height: 100vh;
  padding: 36px 16px;
  background: #090909;
  color: #f5f2e9;
  font-family: Arial, sans-serif;
  display: flex;
  justify-content: center;
}

.share-page {
  width: 100%;
  max-width: 650px;
}

.brand {
  color: #d6b45c;
  font-size: 27px;
  font-weight: 800;
  letter-spacing: 3px;
  margin-bottom: 32px;
}

.brand span {
  color: #fff;
}

.preview-label {
  color: #c9a84c;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 2px;
  text-transform: uppercase;
  margin-bottom: 15px;
}

.crew-card {
  overflow: hidden;
  background: #141414;
  border: 1px solid rgba(201,168,76,.25);
  border-radius: 18px;
  box-shadow: 0 15px 45px rgba(0,0,0,.35);
}

.crew-banner {
  height: 190px;
  background: #202020;
  overflow: hidden;
}

.crew-banner img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.crew-details {
  padding: 25px;
}

.crew-identity {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-bottom: 22px;
}

.crew-logo {
  width: 76px;
  height: 76px;
  flex-shrink: 0;
  border-radius: 16px;
  object-fit: cover;
  background: #242424;
  border: 1px solid rgba(201,168,76,.35);
}

.crew-logo-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  color: #d6b45c;
  font-size: 30px;
  font-weight: 800;
}

.crew-name {
  font-size: 27px;
  line-height: 1.25;
  margin: 0;
  color: #fff;
  overflow-wrap: anywhere;
}

.crew-tagline {
  color: #d6b45c;
  font-size: 14px;
  margin: 8px 0 0;
}

.crew-description {
  color: #c9c9c9;
  font-size: 15px;
  line-height: 1.8;
  overflow-wrap: anywhere;
}

.crew-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  padding-top: 20px;
  margin-top: 22px;
  border-top: 1px solid #292929;
  color: #aaa;
  font-size: 13px;
}

.crew-meta strong {
  color: #d6b45c;
}

.open-button {
  display: block;
  width: 100%;
  margin-top: 22px;
  padding: 16px;
  border-radius: 10px;
  background: linear-gradient(135deg,#e0c16c,#b38a32);
  color: #111;
  font-size: 14px;
  font-weight: 800;
  text-align: center;
  text-decoration: none;
}

.share-note {
  margin-top: 22px;
  text-align: center;
  color: #777;
  font-size: 12px;
  line-height: 1.7;
}

@media (max-width: 480px) {
  body {
    padding: 25px 14px;
  }

  .crew-details {
    padding: 20px;
  }

  .crew-name {
    font-size: 22px;
  }

  .crew-banner {
    height: 145px;
  }
}
</style>
</head>

<body>
<main class="share-page">

  <div class="brand">AURUM<span>.</span></div>

  <div class="preview-label">
    Shared from AURUM Crew
  </div>

  <article class="crew-card">

    ${imageMarkup}

    <div class="crew-details">

      <div class="crew-identity">
        ${logoMarkup}

        <div>
          <h1 class="crew-name">${name}</h1>
          ${tagline ? `<p class="crew-tagline">${tagline}</p>` : ''}
        </div>
      </div>

      <div class="crew-description">${excerpt}</div>

      <div class="crew-meta">
        <span><strong>${memberCount}</strong> members</span>
        <span>Created by ${creator}</span>
      </div>

    </div>
  </article>

  <a class="open-button" href="${openURL}">
    Discover AURUM →
  </a>

  <div class="share-note">
    Discover the people, skills and opportunities
    behind this Crew on AURUM.
  </div>

</main>
</body>
</html>`;

        return new Response(html, {
          status: 200,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'public, max-age=60',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }

      // ── Standard route dispatch ─────────────────────────
      let response =
        (await handleWebhookRoutes(pathname, request, env))                   ||
        (await handleAuthRoutes(pathname, request, env))                      ||
        (await handleWalletRoutes(pathname, request, env))                    ||
        (await handleTipsRoutes(pathname, request, env))                      ||
        (await handleSubscriptionRoutes(pathname, request, env))              ||
        (await handleChallengePaymentRoutes(pathname, request, env))          ||
                (await handleFoundingRoutes(pathname, request, env))                  ||
        (await handleMarketingRoutes(pathname, request, env))                 ||
        (await handleLeagueRoutes(pathname, request.method, request, env))    ||
        (await handleBadgeRoutes(pathname, request.method, request, env))     ||
        (await handlePostRoutes(pathname, request.method, request, env))      ||
        (await handleSocialRoutes(pathname, request.method, request, env))    ||
        (await handleChallengeRoutes(pathname, request.method, request, env)) ||
(await handleSponsorMediaRoutes(pathname, request.method, request, env)) ||
		  (await handleMediaRoutes(pathname, request.method, request, env)) ||
(await handleDuelRoutes(pathname, request.method, request, env)) ||
(await handleLiveRoutes(pathname, request.method, request, env)) ||
        (await handleWorkRoutes(pathname, request.method, request, env))      ||
        (await handleCrewRoutes(pathname, request.method, request, env))      ||
        (await handleDmRoutes(pathname, request.method, request, env))        ||
        (await handleUserSearchRoutes(pathname, request.method, request, env)) ||
        (await handleSearchRoutes(pathname, request.method, request, env))     ||
        (await handleProfileRoutes(pathname, request.method, request, env))    ||
		  (await handlePassportRoutes(pathname, request.method, request, env)) ||
        (await handleCommentRoutes(pathname, request.method, request, env))    ||
        (await handleNotificationRoutes(pathname, request.method, request, env)) ||
        (await handleAdminRoutes(pathname, request.method, request, env));
      if (!response) {
        response = jsonResponse({ error: 'Route not found' }, 404);
      }

      return withCors(response, cors);

        } catch (err) {
      const requestId =
        request.headers.get('cf-ray') || crypto.randomUUID();

      console.error('[request] Unhandled error:', {
        requestId,
        errorName: err?.name || 'RequestError',
        pathname,
        method: request.method,
      });

      return withCors(
        jsonResponse(
          {
            error: 'Internal server error',
            request_id: requestId,
          },
          500,
        ),
        cors,
      );
    }
  },

    async scheduled(event, env, ctx) {
    const runCronTask = (name, task) =>
      Promise.resolve()
        .then(task)
        .catch((error) => {
          console.error(
            `[cron] ${name} failed:`,
            error?.name || 'ScheduledTaskError',
          );
        });

    ctx.waitUntil(
      runCronTask('event-deliveries', async () => {
        const summary = await processRegisteredEventDeliveries(
  env.DB,
  { env },
);

        if (summary.attempted > 0) {
          console.log('[event-dispatcher] Delivery summary:', {
            consumers: summary.consumers,
            attempted: summary.attempted,
            succeeded: summary.succeeded,
            failed: summary.failed,
            deadLettered: summary.deadLettered,
          });
        }
      }),
    );

    if (event.cron === '*/15 * * * *') {
		      ctx.waitUntil(
        runCronTask(
          'social-media-cleanup',
          () => cleanupSocialMedia(
            env.DB,
            env.AURUM_MEDIA
          )
        ),
      );
      ctx.waitUntil(
        runCronTask('duel', () => processDuelCron(env.DB)),
      );
      ctx.waitUntil(
        runCronTask('crew-battle', () => processCrewBattleCron(env.DB)),
      );
      return;
    }

		    if (event.cron !== '0 0 * * *') {
      return;
    }

    const dailyTasks = [
  ['leaderboard-snapshot', () => runLeaderboardSnapshot(env)],
  ['expired-appeals', () => finaliseExpiredAppeals(env.DB)],
  ['expired-subscriptions', () => processExpiredSubscriptions(env.DB)],
  ['expired-challenges', () => expireChallenges(env.DB)],
];

    ctx.waitUntil(
      Promise.all(
        dailyTasks.map(([name, task]) => runCronTask(name, task)),
      ),
    );
  },
};

// ── CORS helper ───────────────────────────────────────────────
function withCors(response, cors) {
  if (response.status === 101) return response;
  const newHeaders = new Headers(response.headers);
  Object.entries(cors).forEach(([k, v]) => newHeaders.set(k, v));
  return new Response(response.body, { status: response.status, headers: newHeaders });
}
