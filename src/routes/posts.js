// ============================================================
// PROOF OF STAKE ROUTES
// POST /api/posts              — create post with stake
// GET  /api/posts              — get ledger feed
// POST /api/posts/:id/flag     — flag a post as fake
// POST /api/posts/:id/resolve  — admin: resolve verdict
// POST /api/posts/:id/appeal   — user: submit appeal
// POST /api/posts/:id/appeal/resolve — admin: resolve appeal
// GET  /api/posts/:id/flags    — admin: view flags on a post
// ============================================================

import {
  createPost,
  flagPost,
  resolvePost,
  getLedgerPosts,
  getPublicLedgerPost,
  getPublicProfilePosts,
  appealPost,
  resolveAppeal,
  deletePost,
} from '../services/proofOfStake.js';
import { requireAuth, requireAdmin, optionalAuth } from '../middleware/auth.js';
import { streakMiddleware } from '../services/streak.js';

export async function handlePostRoutes(path, method, request, env) {
  const db = env.DB;

  // ==========================================================
  // GENERAL LEDGER — PLATFORM ACTIVITY FEED
  // GET /api/ledger/activities
  // ==========================================================

  if (path === '/api/ledger/activities' && method === 'GET') {
    try {
      const session = await optionalAuth(request, env);

      const viewer = session.id
        ? await db.prepare(`
            SELECT id, league, is_suspended
            FROM users
            WHERE clerk_id = ?
              AND account_deleted = 0
              AND deleted_at IS NULL
          `).bind(session.id).first()
        : null;

      const viewerId = viewer && !viewer.is_suspended
        ? viewer.id
        : null;

      const url = new URL(request.url);

      const requestedLimit = Number(
        url.searchParams.get('limit') || 20
      );

      const limit = Number.isInteger(requestedLimit)
        ? Math.min(Math.max(requestedLimit, 1), 50)
        : 20;

      const cursor = url.searchParams.get('before');

      if (
        cursor &&
        (
          typeof cursor !== 'string' ||
          cursor.length > 100 ||
          Number.isNaN(Date.parse(cursor))
        )
      ) {
        return jsonResponse({
          error: 'Invalid activity cursor.'
        }, 400);
      }

      const { results } = await db.prepare(`
        SELECT
          a.id,
          a.activity_type,
          a.resource_type,
          a.resource_id,
          a.title,
          a.summary,
          a.visibility,
          a.metadata_json,
          a.occurred_at,

          CASE
            WHEN (
              u.stealth_mode = 1
              AND u.id != ?
            )
            OR (
              COALESCE(u.profile_visibility, 'members') = 'private'
              AND u.id != ?
            )
            THEN NULL
            ELSE u.id
          END AS actor_id,

          CASE
            WHEN (
              u.stealth_mode = 1
              AND u.id != ?
            )
            OR (
              COALESCE(u.profile_visibility, 'members') = 'private'
              AND u.id != ?
            )
            THEN 'Anonymous'
            ELSE u.username
          END AS actor_username,

          CASE
            WHEN (
              u.stealth_mode = 1
              AND u.id != ?
            )
            OR (
              COALESCE(u.profile_visibility, 'members') = 'private'
              AND u.id != ?
            )
            THEN NULL
            ELSE u.display_name
          END AS actor_display_name,

          CASE
            WHEN (
              u.stealth_mode = 1
              AND u.id != ?
            )
            OR (
              COALESCE(u.profile_visibility, 'members') = 'private'
              AND u.id != ?
            )
            THEN NULL
            ELSE u.avatar_url
          END AS actor_avatar_url,

          CASE
            WHEN (
              u.stealth_mode = 1
              AND u.id != ?
            )
            OR (
              COALESCE(u.profile_visibility, 'members') = 'private'
              AND u.id != ?
            )
            THEN 0
            ELSE u.is_verified
          END AS actor_verified

        FROM general_ledger_activities a

        JOIN users u
          ON u.id = a.actor_id

        WHERE a.removed_at IS NULL

          AND u.account_deleted = 0
          AND u.deleted_at IS NULL
          AND u.is_suspended = 0

          AND (
            a.visibility = 'public'
            OR (
              a.visibility = 'members_only'
              AND ? IS NOT NULL
            )
          )

          AND (
            COALESCE(u.profile_visibility, 'members') != 'private'
            OR u.id = ?
          )

          AND (
            u.stealth_mode = 0
            OR u.id = ?
          )

          AND (
            ? IS NULL
            OR a.occurred_at < ?
          )

        ORDER BY
          a.occurred_at DESC,
          a.id DESC

        LIMIT ?
      `).bind(
        viewerId,
        viewerId,
        viewerId,
        viewerId,
        viewerId,
        viewerId,
        viewerId,
        viewerId,
        viewerId,
        viewerId,
        viewerId,
        viewerId,
        cursor,
        cursor,
        limit
      ).all();

      const activities = results.map(activity => {
        let metadata = {};

        try {
          metadata = JSON.parse(activity.metadata_json || '{}');
        } catch {
          metadata = {};
        }

        return {
          ...activity,
          metadata,
          metadata_json: undefined,
        };
      });

      return jsonResponse({
        activities,
        pagination: {
          limit,
          next_cursor: activities.length
            ? activities[activities.length - 1].occurred_at
            : null,
          has_more: activities.length === limit,
        },
      });

    } catch (err) {
      console.error('General Ledger activity feed error:', err);

      return jsonResponse({
        error: 'Unable to load General Ledger activities.'
      }, 500);
    }
  }

  const profilePostsMatch = path.match(/^\\/api\\/profiles\\/([^/]+)\\/posts$/);

  // ── POST /api/posts — create post with stake ────────────
  if (path === '/api/posts/social' && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);
    try {
      const body = await request.json();
      if (typeof body.content !== 'string' || !body.content.trim()) return jsonResponse({ error: 'Post content is required' }, 400);
      if (body.content.trim().length > 5000) return jsonResponse({ error: 'Post must be 5000 characters or fewer' }, 400);
      if (body.visibility !== undefined && !['public', 'members_only'].includes(body.visibility)) return jsonResponse({ error: 'Invalid visibility' }, 400);
		      // Ordinary social publishing does not require users to
      // choose a tipping currency.
      //
      // Migration 0077 requires a valid currency at database
      // level, so USD is used as the default when none is supplied.
      // This does not perform FX conversion or move money.

      const requestedTipCurrency = typeof body.tip_currency_code === 'string'
        ? body.tip_currency_code.trim().toUpperCase()
        : '';

      const tipCurrencyCode = requestedTipCurrency || 'USD';

      if (!/^[A-Z]{3}$/.test(tipCurrencyCode)) {
        return jsonResponse({
          error: 'Invalid tipping currency.'
        }, 400);
      }

      const enabledCurrency = await db.prepare(`
        SELECT currency_code
        FROM financial_currencies
        WHERE currency_code = ?
          AND is_enabled = 1
      `).bind(tipCurrencyCode).first();

      if (!enabledCurrency) {
        return jsonResponse({
          error: requestedTipCurrency
            ? 'This tipping currency is not currently supported.'
            : 'The default tipping currency is currently unavailable.'
        }, 400);
	  }
      const author = await db.prepare(`SELECT id, username, display_name, avatar_url FROM users
        WHERE clerk_id = ? AND account_deleted = 0 AND deleted_at IS NULL AND is_suspended = 0`).bind(user.id).first();
      if (!author) return jsonResponse({ error: 'User not found' }, 404);
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const title = typeof body.title === 'string' ? body.title.trim().slice(0, 200) || null : null;
      await db.prepare(`
  INSERT INTO posts (
    id,
    user_id,
    title,
    content,
    post_type,
    visibility,
    moderation_status,
    tip_currency_code,
    created_at,
    updated_at
  )
  VALUES (?, ?, ?, ?, 'social', ?, 'active', ?, ?, ?)
`)
.bind(
  id,
  author.id,
  title,
  body.content.trim(),
  body.visibility || 'public',
  tipCurrencyCode,
  now,
  now
)
.run();
      return jsonResponse({ post: { id, user_id: author.id, username: author.username, display_name: author.display_name,
        avatar_url: author.avatar_url, title, content: body.content.trim(), post_type: 'social', stake_amount_usd: null,
        stake_status: 'none', visibility: body.visibility || 'public', tip_currency_code: tipCurrencyCode, created_at: now } }, 201);
    } catch (err) {
      console.error('Create social post error:', err);
      return jsonResponse({ error: 'Unable to create post. Please try again.' }, 500);
    }
  }

  if (path === '/api/posts' && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      // Fix 5 — await streakMiddleware
      await streakMiddleware(user.id, db);

      const body   = await request.json();
      const result = await createPost(user.id, body, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result, 201);
    } catch (err) {
      console.error('Create post error:', err);
      return jsonResponse({ error: 'Unable to create post. Please try again.' }, 500);
    }
  }

  // ── GET /api/posts — ledger feed ────────────────────────
  if (path === '/api/posts' && method === 'GET') {
    try {
      const url    = new URL(request.url);
      const limit  = Math.max(1, Math.min(50, parseInt(url.searchParams.get('limit') ?? '20', 10) || 20));
      const offset = Math.max(0, parseInt(url.searchParams.get('offset') ?? '0', 10) || 0);
      const mode = url.searchParams.get('mode') || 'all';
      if (!['all', 'following', 'community', 'proof'].includes(mode)) return jsonResponse({ error: 'Invalid feed mode' }, 400);
      const session = await optionalAuth(request, env);
      const viewer = session.id ? await db.prepare(`SELECT id, league FROM users WHERE clerk_id = ? AND account_deleted = 0 AND deleted_at IS NULL AND is_suspended = 0`).bind(session.id).first() : null;
      const posts  = await getLedgerPosts(limit, offset, db, viewer?.id ?? null, viewer?.league ?? null, mode);
      return jsonResponse({ posts });
    } catch (err) {
      console.error('Get posts error:', err);
      return jsonResponse({ error: 'Unable to load posts. Please try again.' }, 500);
    }
  }

	// ── DELETE /api/posts/:id ────────────────────────────────
  const deleteMatch = path.match(/^\/api\/posts\/([^/]+)$/);
  if (deleteMatch && method === 'DELETE') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const postId = deleteMatch[1];
      const result = await deletePost(postId, user.id, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Delete post error:', err);
      return jsonResponse({ error: 'Unable to delete post. Please try again.' }, 500);
    }
  }

  // ── POST /api/posts/:id/flag ────────────────────────────
  const flagMatch = path.match(/^\/api\/posts\/([^/]+)\/flag$/);
  if (flagMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const postId = flagMatch[1];
      const body   = await request.json().catch(() => ({}));
      const result = await flagPost(postId, user.id, body.reason, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Flag post error:', err);
      return jsonResponse({ error: 'Unable to flag post. Please try again.' }, 500);
    }
  }

  // ── POST /api/posts/:id/resolve — admin verdict ─────────
  const resolveMatch = path.match(/^\/api\/posts\/([^/]+)\/resolve$/);
  if (resolveMatch && method === 'POST') {
    const admin = await requireAdmin(request, env);
    if (admin.error) return jsonResponse({ error: admin.error }, 403);

    try {
      const postId = resolveMatch[1];
      const body   = await request.json();
      if (!body.verdict) return jsonResponse({ error: 'verdict is required' }, 400);
      const result = await resolvePost(postId, body.verdict, admin.id, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Resolve post error:', err);
      return jsonResponse({ error: 'Unable to resolve post. Please try again.' }, 500);
    }
  }

  // ── POST /api/posts/:id/appeal — user submits appeal ────
  const appealMatch = path.match(/^\/api\/posts\/([^/]+)\/appeal$/);
  if (appealMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const postId = appealMatch[1];
      const body   = await request.json().catch(() => ({}));
      const result = await appealPost(postId, user.id, body.appeal_reason, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Appeal post error:', err);
      return jsonResponse({ error: 'Unable to submit appeal. Please try again.' }, 500);
    }
  }

  // ── POST /api/posts/:id/appeal/resolve — admin resolves appeal ──
  const appealResolveMatch = path.match(/^\/api\/posts\/([^/]+)\/appeal\/resolve$/);
  if (appealResolveMatch && method === 'POST') {
    const admin = await requireAdmin(request, env);
    if (admin.error) return jsonResponse({ error: admin.error }, 403);

    try {
      const postId = appealResolveMatch[1];
      const body   = await request.json();
      if (!body.decision) return jsonResponse({ error: 'decision is required' }, 400);
      const result = await resolveAppeal(postId, body.decision, admin.id, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Resolve appeal error:', err);
      return jsonResponse({ error: 'Unable to resolve appeal. Please try again.' }, 500);
    }
  }

  // ── GET /api/posts/:id/flags — admin: view flags ────────
  const flagsMatch = path.match(/^\/api\/posts\/([^/]+)\/flags$/);
  if (flagsMatch && method === 'GET') {
    const admin = await requireAdmin(request, env);
    if (admin.error) return jsonResponse({ error: admin.error }, 403);

    try {
      const postId = flagsMatch[1];
      const { results } = await db
        .prepare(`
          SELECT f.id, f.reason, f.created_at, u.username
          FROM post_flags f
          JOIN users u ON u.id = f.flagged_by
          WHERE f.post_id = ?
          ORDER BY f.created_at ASC
        `)
        .bind(postId)
        .all();
      return jsonResponse({ post_id: postId, flags: results });
    } catch (err) {
      console.error('Get flags error:', err);
      return jsonResponse({ error: 'Unable to load flags. Please try again.' }, 500);
    }
  }

  return null;
}

// ── Helper ──────────────────────────────────────────────────
function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
