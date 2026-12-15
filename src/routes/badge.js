// ============================================================
// BADGE ROUTES
// GET  /api/badges/me              — current user's badges
// GET  /api/badges/:userId         — any user's badges (public)
// POST /api/badges/award           — admin: manually award a badge
// ============================================================

import { getUserBadges, adminAwardBadge } from '../services/badge.js';
import {
  requireAuth,
  requireAdmin,
  optionalAuth,
} from '../middleware/auth.js';

export async function handleBadgeRoutes(path, method, request, env) {
  const db = env.DB;

  // ── GET /api/badges/me ──────────────────────────────────
  if (path === '/api/badges/me' && method === 'GET') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const dbUser = await db
        .prepare(`SELECT id FROM users WHERE clerk_id = ? AND deleted_at IS NULL`)
        .bind(user.id)
        .first();
      if (!dbUser) return jsonResponse({ error: 'User not found' }, 404);

      const badges = await getUserBadges(dbUser.id, db);
      return jsonResponse({ badges });
    } catch (err) {
      console.error("Get badges error:", err);
      return jsonResponse({ error: "Unable to load badges. Please try again." }, 500);
    }
  }

  // ── GET /api/badges/:userId ─────────────────────────────
  // Public badges must respect account and profile privacy.
  const publicMatch = path.match(/^\/api\/badges\/([^/]+)$/);

  if (publicMatch && method === 'GET') {
    try {
      const userId = decodeURIComponent(publicMatch[1]);
      const session = await optionalAuth(request, env);

      const viewer = session.id
        ? await db.prepare(`
            SELECT id, is_suspended
            FROM users
            WHERE clerk_id = ?
              AND account_deleted = 0
              AND deleted_at IS NULL
            LIMIT 1
          `).bind(session.id).first()
        : null;

      const viewerId = viewer && !viewer.is_suspended
        ? viewer.id
        : null;

      const target = await db.prepare(`
        SELECT
          id,
          profile_visibility,
          stealth_mode,
          is_suspended
        FROM users
        WHERE id = ?
          AND account_deleted = 0
          AND deleted_at IS NULL
        LIMIT 1
      `).bind(userId).first();

      if (!target || target.is_suspended) {
        return jsonResponse({ error: 'User not found' }, 404);
      }

      const isOwner = viewerId === target.id;
      const visibility = target.profile_visibility || 'members';

      if (target.stealth_mode && !isOwner) {
        return jsonResponse({ error: 'User not found' }, 404);
      }

      if (visibility === 'private' && !isOwner) {
        return jsonResponse({ error: 'User not found' }, 404);
      }

      if (visibility === 'members' && !viewerId && !isOwner) {
        return jsonResponse({ error: 'User not found' }, 404);
      }

      const badges = await getUserBadges(
        target.id,
        db,
        !isOwner
      );

      return jsonResponse({ badges });

    } catch (err) {
      console.error('Get public badges error:', err);

      return jsonResponse({
        error: 'Unable to load badges. Please try again.',
      }, 500);
    }
	}

  // ── POST /api/badges/award ──────────────────────────────
  if (path === '/api/badges/award' && method === 'POST') {
    const admin = await requireAdmin(request, env);
    if (admin.error) return jsonResponse({ error: admin.error }, 403);

    try {
      const body = await request.json();
      const { user_id, badge_type } = body;

      if (!user_id || !badge_type) {
        return jsonResponse({ error: 'user_id and badge_type are required' }, 400);
      }

      const result = await adminAwardBadge(user_id, badge_type, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);

      return jsonResponse({
        message: result.awarded
          ? `Badge ${badge_type} awarded to ${user_id}`
          : result.reason,
        ...result,
      });
    } catch (err) {
      console.error("Award badge error:", err);
      return jsonResponse({ error: "Unable to award badge. Please try again." }, 500);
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
