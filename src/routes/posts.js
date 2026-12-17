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

      const cursorTime = url.searchParams.get('before');
      const cursorId = url.searchParams.get('before_id');

      if (
        (cursorTime && Number.isNaN(Date.parse(cursorTime))) ||
        (cursorTime && !cursorId) ||
        (!cursorTime && cursorId) ||
        (cursorTime && cursorTime.length > 100) ||
        (cursorId && cursorId.length > 100)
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

          u.id AS actor_id,
u.username AS actor_username,
u.display_name AS actor_display_name,
CASE
  WHEN COALESCE(upd.profile_photo_visible, 1) = 0 THEN NULL
  WHEN upd.profile_photo_media_id IS NULL THEN NULL
  ELSE '/api/profile/media/' || upd.profile_photo_media_id
END AS actor_profile_photo_url,
CASE
  WHEN u.account_type = 'organization'
    THEN CASE
      WHEN op.verification_status = 'verified' THEN 1
      ELSE 0
    END
  ELSE u.is_verified
END AS actor_verified,

u.account_type AS actor_account_type

FROM general_ledger_activities a

JOIN users u
  ON u.id = a.actor_id

LEFT JOIN organization_profiles op
  ON op.user_id = u.id

LEFT JOIN user_profile_details upd
  ON upd.user_id = u.id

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
  COALESCE(u.profile_visibility, 'members') = 'public'
  OR (
    COALESCE(u.profile_visibility, 'members') = 'members'
    AND ? IS NOT NULL
  )
  OR u.id = ?
)

          AND (
            u.stealth_mode = 0
            OR u.id = ?
          )

          AND (
            ? IS NULL
            OR a.occurred_at < ?
            OR (
              a.occurred_at = ?
              AND a.id < ?
            )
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
        cursorTime,
        cursorTime,
        cursorTime,
        cursorId,
        limit + 1
      ).all();

      const hasMore = results.length > limit;
      const pageResults = hasMore
        ? results.slice(0, limit)
        : results;

      const activities = pageResults.map(activity => {
        let metadata = {};

        try {
          metadata = JSON.parse(
            activity.metadata_json || '{}'
          );
        } catch {
          metadata = {};
        }

        const {
          metadata_json,
          ...safeActivity
        } = activity;

        return {
          ...safeActivity,
          metadata,
        };
      });

      const lastActivity = activities.length
        ? activities[activities.length - 1]
        : null;

      return jsonResponse({
        activities,
        pagination: {
          limit,
          has_more: hasMore,
          next_cursor: hasMore && lastActivity
            ? {
                occurred_at: lastActivity.occurred_at,
                id: lastActivity.id,
              }
            : null,
        },
      });

    } catch (err) {
      console.error(
        'General Ledger activity feed error:',
        err
      );

      return jsonResponse({
        error: 'Unable to load General Ledger activities.'
      }, 500);
    }
  }

	  // ==========================================================
  // GENERAL LEDGER — SINGLE ACTIVITY
  // GET /api/ledger/activities/:id
  //
  // Returns the complete stored activity projection only to
  // viewers permitted by its visibility and account settings.
  // ==========================================================

  const activityDetailMatch = path.match(
    /^\/api\/ledger\/activities\/([^/]+)$/
  );

  if (activityDetailMatch && method === 'GET') {
    try {
      const activityId = activityDetailMatch[1];

      if (
        !activityId ||
        activityId.length > 100 ||
        !/^[A-Za-z0-9_-]+$/.test(activityId)
      ) {
        return jsonResponse({
          error: 'Invalid activity reference.'
        }, 400);
      }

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

      const viewerId = viewer && !viewer.is_suspended
        ? viewer.id
        : null;

      const activity = await db.prepare(`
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

          u.id AS actor_id,
          u.username AS actor_username,
          u.display_name AS actor_display_name,

          CASE
            WHEN COALESCE(upd.profile_photo_visible, 1) = 0
              THEN NULL
            WHEN upd.profile_photo_media_id IS NULL
              THEN NULL
            ELSE '/api/profile/media/' || upd.profile_photo_media_id
          END AS actor_profile_photo_url,

          CASE
            WHEN u.account_type = 'organization'
              THEN CASE
                WHEN op.verification_status = 'verified'
                  THEN 1
                ELSE 0
              END
            ELSE u.is_verified
          END AS actor_verified,

          u.account_type AS actor_account_type

        FROM general_ledger_activities a

        JOIN users u
          ON u.id = a.actor_id

        LEFT JOIN organization_profiles op
          ON op.user_id = u.id

        LEFT JOIN user_profile_details upd
          ON upd.user_id = u.id

        WHERE a.id = ?
          AND a.removed_at IS NULL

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
            COALESCE(u.profile_visibility, 'members') = 'public'
            OR (
              COALESCE(u.profile_visibility, 'members') = 'members'
              AND ? IS NOT NULL
            )
            OR u.id = ?
          )

          AND (
            u.stealth_mode = 0
            OR u.id = ?
          )

        LIMIT 1
      `).bind(
        activityId,
        viewerId,
        viewerId,
        viewerId,
        viewerId
      ).first();

      if (!activity) {
        return jsonResponse({
          error: 'This activity is unavailable or you do not have permission to view it.'
        }, 404);
      }

      let metadata = {};

      try {
        metadata = JSON.parse(
          activity.metadata_json || '{}'
        );
      } catch {
        metadata = {};
      }

      delete activity.metadata_json;

      return jsonResponse({
        activity: {
          ...activity,
          metadata
        }
      });

    } catch (err) {
      console.error('Ledger activity detail error:', err);

      return jsonResponse({
        error: 'Unable to load this Ledger activity.'
      }, 500);
    }
  }

	  // ==========================================================
  // GENERAL LEDGER — EXTERNAL SHARE PREVIEW
  // GET /api/ledger/activities/:id/share-preview
  //
  // Returns teaser-only information for external sharing.
  // Never exposes full content, metadata or resource details.
  // Only publicly visible activity from publicly visible,
  // active accounts can be shared externally.
  // ==========================================================

  const activityShareMatch = path.match(
    /^\/api\/ledger\/activities\/([^/]+)\/share-preview$/
  );

  if (activityShareMatch && method === 'GET') {
    try {
      const activityId = activityShareMatch[1];

      if (
        !activityId ||
        activityId.length > 100 ||
        !/^[A-Za-z0-9_-]+$/.test(activityId)
      ) {
        return jsonResponse({
          error: 'Invalid activity reference.'
        }, 400);
      }

      const activity = await db.prepare(`
        SELECT
          a.id,
          a.activity_type,
          a.title,
          a.summary,
          a.occurred_at,

          u.username,
          COALESCE(
            NULLIF(u.display_name, ''),
            u.username,
            'AURUM Member'
          ) AS author_name,

          CASE
            WHEN u.account_type = 'organization'
              THEN CASE
                WHEN op.verification_status = 'verified'
                  THEN 1
                ELSE 0
              END
            ELSE u.is_verified
          END AS author_verified

        FROM general_ledger_activities a

        JOIN users u
          ON u.id = a.actor_id

        LEFT JOIN organization_profiles op
          ON op.user_id = u.id

        WHERE a.id = ?
          AND a.removed_at IS NULL
          AND a.visibility = 'public'

          AND u.account_deleted = 0
          AND u.deleted_at IS NULL
          AND u.is_suspended = 0
          AND u.stealth_mode = 0
          AND COALESCE(u.profile_visibility, 'members') = 'public'

        LIMIT 1
      `).bind(activityId).first();

      if (!activity) {
        return jsonResponse({
          error: 'This activity is unavailable for external sharing.'
        }, 404);
      }

      const allowedTypes = new Set([
        'achievement',
        'challenge',
        'duel',
        'work',
        'crew',
        'arena',
        'professional_update',
      ]);

      if (!allowedTypes.has(activity.activity_type)) {
        return jsonResponse({
          error: 'This activity cannot be shared.'
        }, 404);
      }

      const teaser = String(activity.summary || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 180);

      const typeLabels = {
        achievement: 'Achievement',
        challenge: 'Challenge',
        duel: 'Duel',
        work: 'Work',
        crew: 'Crew Update',
        arena: 'Arena Activity',
        professional_update: 'Professional Update',
      };

      return jsonResponse({
        preview: {
          id: activity.id,
          activity_type: activity.activity_type,
          activity_label: typeLabels[activity.activity_type],
          title: String(activity.title || '').slice(0, 160),
          excerpt: teaser,
          author_name: activity.author_name,
          author_username: activity.username,
          author_verified: !!activity.author_verified,
          occurred_at: activity.occurred_at,
          platform: 'AURUM',
          image_url: 'https://tryaurum.store/og-image.png',
        }
      });

    } catch (err) {
      console.error('Ledger share preview error:', err);

      return jsonResponse({
        error: 'Unable to prepare this share preview.'
      }, 500);
    }
  }

  // ==========================================================
  // PROFILE POSTS
  // GET /api/profiles/:username/posts
  // ==========================================================

  const profilePostsMatch = path.match(
    /^\/api\/profiles\/([^/]+)\/posts$/
  );

  if (profilePostsMatch && method === 'GET') {
    try {
      const username = decodeURIComponent(
        profilePostsMatch[1]
      );

      const profile = await db.prepare(`
        SELECT
          id,
          profile_visibility,
          stealth_mode,
          account_deleted,
          deleted_at,
          is_suspended
        FROM users
        WHERE username = ?
      `).bind(username).first();

      if (
        !profile ||
        profile.account_deleted ||
        profile.deleted_at
      ) {
        return jsonResponse({
          error: 'Profile not found'
        }, 404);
      }

      const visibility =
        profile.profile_visibility || 'members';

      const session = await optionalAuth(request, env);

      const viewerRecord = session.id
        ? await db.prepare(`
            SELECT id, is_suspended
            FROM users
            WHERE clerk_id = ?
              AND account_deleted = 0
              AND deleted_at IS NULL
          `).bind(session.id).first()
        : null;

      const isOwner =
        viewerRecord?.id === profile.id;

      const viewer =
        viewerRecord && !viewerRecord.is_suspended
          ? viewerRecord
          : null;

      if (profile.is_suspended && !isOwner) {
        return jsonResponse({
          error: 'Profile not found'
        }, 404);
      }

      if (visibility === 'private' && !isOwner) {
        return jsonResponse({
          error: 'This profile is private'
        }, 403);
      }

      if (
        visibility === 'members' &&
        !viewer &&
        !isOwner
      ) {
        return jsonResponse({
          error: 'Sign in to view this profile'
        }, 401);
      }

      if (profile.stealth_mode && !isOwner) {
        return jsonResponse({
          error: 'This profile is unavailable'
        }, 404);
      }

      const posts = await getPublicProfilePosts(
        profile.id,
        db
      );

      return jsonResponse({ posts });

    } catch (err) {
      console.error(
        'Get public profile posts error:',
        err
      );

      return jsonResponse({
        error: 'Unable to load profile activity.'
      }, 500);
    }
  }

  // ==========================================================
  // INDIVIDUAL POST
  // GET /api/posts/:id
  // ==========================================================

  const publicPostMatch = path.match(
    /^\/api\/posts\/([^/]+)$/
  );

  if (publicPostMatch && method === 'GET') {
    try {
      const session = await optionalAuth(request, env);

      const viewer = session.id
        ? await db.prepare(`
            SELECT id, league
            FROM users
            WHERE clerk_id = ?
              AND account_deleted = 0
              AND deleted_at IS NULL
              AND is_suspended = 0
          `).bind(session.id).first()
        : null;

      const post = await getPublicLedgerPost(
        publicPostMatch[1],
        db,
        viewer?.id ?? null,
        viewer?.league ?? null
      );

      return post
        ? jsonResponse({ post })
        : jsonResponse({
            error: 'Post not found'
          }, 404);

    } catch (err) {
      console.error('Get post error:', err);

      return jsonResponse({
        error: 'Unable to load post. Please try again.'
      }, 500);
    }
  }
        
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
            const author = await db.prepare(`
        SELECT
  u.id,
  u.username,
  u.display_name,
  CASE
    WHEN COALESCE(upd.profile_photo_visible, 1) = 0 THEN NULL
    WHEN upd.profile_photo_media_id IS NULL THEN NULL
    ELSE '/api/profile/media/' || upd.profile_photo_media_id
  END AS profile_photo_url
FROM users u
LEFT JOIN user_profile_details upd
  ON upd.user_id = u.id
WHERE u.clerk_id = ?
  AND u.account_deleted = 0
  AND u.deleted_at IS NULL
  AND u.is_suspended = 0
      `).bind(user.id).first();

      if (!author) {
        return jsonResponse({
          error: 'User not found'
        }, 404);
      }

      // Media IDs must belong to this author and must still
      // be unattached uploads.
      const mediaIds = Array.isArray(body.media_ids)
        ? body.media_ids
        : [];

      if (
        mediaIds.length > 4 ||
        mediaIds.some(id => typeof id !== 'string' || id.length > 100) ||
        new Set(mediaIds).size !== mediaIds.length
      ) {
        return jsonResponse({
          error: 'Invalid media attachments.'
        }, 400);
      }

      let mediaAssets = [];

      if (mediaIds.length) {
        const placeholders = mediaIds.map(() => '?').join(',');

        const result = await db.prepare(`
          SELECT
            id,
            media_type,
            mime_type,
            size_bytes,
                        status,
            post_id,
            cleanup_claimed_at
          FROM post_media_assets
          WHERE owner_id = ?
            AND id IN (${placeholders})
        `).bind(
          author.id,
          ...mediaIds
        ).all();

        mediaAssets = result.results || [];

        if (
          mediaAssets.length !== mediaIds.length ||
                    mediaAssets.some(asset =>
            asset.status !== 'uploaded' ||
            asset.post_id !== null ||
            asset.cleanup_claimed_at !== null
          )
        ) {
          return jsonResponse({
            error: 'One or more media attachments are no longer available.'
          }, 409);
        }

        const hasVideo = mediaAssets.some(
          asset => asset.media_type === 'video'
        );

        if (
          (hasVideo && mediaAssets.length !== 1) ||
          (!hasVideo && mediaAssets.some(
            asset => asset.media_type !== 'image'
          ))
        ) {
          return jsonResponse({
            error: 'Attach up to four images or one video.'
          }, 400);
        }
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();

      const title = typeof body.title === 'string'
        ? body.title.trim().slice(0, 200) || null
        : null;

      const mediaUrls = mediaAssets.map(asset =>
        `/api/media/${encodeURIComponent(asset.id)}`
      );

      // Insert the post and attach the media in one D1 batch.
      const statements = [
        db.prepare(`
          INSERT INTO posts (
            id,
            user_id,
            title,
            content,
            media_urls,
            post_type,
            visibility,
            moderation_status,
            tip_currency_code,
            created_at,
            updated_at
          )
          VALUES (?, ?, ?, ?, ?, 'social', ?, 'active', ?, ?, ?)
        `).bind(
          id,
          author.id,
          title,
          body.content.trim(),
          mediaUrls.length ? JSON.stringify(mediaUrls) : null,
          body.visibility || 'public',
          tipCurrencyCode,
          now,
          now
        )
      ];

      if (mediaIds.length) {
        const placeholders = mediaIds.map(() => '?').join(',');

        statements.push(
          db.prepare(`
                      UPDATE post_media_assets
          SET post_id = ?,
              status = 'attached',
              updated_at = ?
          WHERE owner_id = ?
            AND status = 'uploaded'
            AND post_id IS NULL
            AND cleanup_claimed_at IS NULL
            AND id IN (${placeholders})
          `).bind(
            id,
            now,
            author.id,
            ...mediaIds
          )
        );
      }

      await db.batch(statements);

      // Verify every requested asset was attached to this post.
      if (mediaIds.length) {
        const attached = await db.prepare(`
          SELECT COUNT(*) AS total
          FROM post_media_assets
          WHERE post_id = ?
            AND owner_id = ?
            AND status = 'attached'
        `).bind(id, author.id).first();

        if (Number(attached?.total || 0) !== mediaIds.length) {
          // Do not leave a post containing only some attachments.
          await db.prepare(`
            UPDATE post_media_assets
            SET post_id = NULL,
                status = 'uploaded',
                updated_at = ?
            WHERE post_id = ?
              AND owner_id = ?
          `).bind(
            new Date().toISOString(),
            id,
            author.id
          ).run();

          await db.prepare(`
            DELETE FROM posts
            WHERE id = ?
              AND user_id = ?
          `).bind(id, author.id).run();

          return jsonResponse({
            error: 'Your media could not be attached. Please try publishing again.'
          }, 409);
        }
      }
		      return jsonResponse({
        post: {
          id,
          user_id: author.id,
          username: author.username,
          display_name: author.display_name,
          profile_photo_url: author.profile_photo_url,
          title,
          content: body.content.trim(),
          media_urls: mediaUrls,
          post_type: 'social',
          stake_amount_usd: null,
          stake_status: 'none',
          visibility: body.visibility || 'public',
          tip_currency_code: tipCurrencyCode,
          created_at: now,
        },
      }, 201);
		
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
