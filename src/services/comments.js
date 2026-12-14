// ============================================================
// AURUM COMMENTS SERVICE
// Uses the existing post_comments table (id, post_id, user_id,
// parent_comment_id, content, moderation_status, created_at,
// deleted_at). Threading is supported via parent_comment_id —
// a null parent means a top-level comment, a non-null parent
// means a reply to that comment.
//
// Design decisions (per user):
//   - Full threading (replies to replies) supported.
//   - Free to comment — no stake required.
//   - Only the comment's author can delete it (soft delete via
//     deleted_at, matching the pattern already used elsewhere,
//     e.g. posts.deleted_at, users.deleted_at).
// ============================================================

import { canViewPost } from './proofOfStake.js';
import { publishNotification } from './notificationPublisher.js';

const MAX_COMMENT_LENGTH = 1000;

function nowISO() {
  return new Date().toISOString();
}

async function resolveActiveUser(clerkId, db) {
  return db.prepare(`SELECT id, league FROM users
    WHERE clerk_id = ? AND account_deleted = 0 AND deleted_at IS NULL AND is_suspended = 0`)
    .bind(clerkId)
    .first();
}

// ── CREATE COMMENT (top-level or reply) ──────────────────────

export async function createComment(postId, clerkId, body, db) {
  const user = await resolveActiveUser(clerkId, db);
  if (!user) return { error: 'User not found' };
  const userId = user.id;

  const { content, parent_comment_id } = body;

  if (!content || typeof content !== 'string' || content.trim().length === 0) {
    return { error: 'Comment content is required' };
  }
  if (content.trim().length > MAX_COMMENT_LENGTH) {
    return { error: `Comment must be ${MAX_COMMENT_LENGTH} characters or fewer` };
  }

  if (!(await canViewPost(postId, db, user))) return { error: 'Post not found' };

  const post = await db
    .prepare(`SELECT id, user_id FROM posts WHERE id = ? AND deleted_at IS NULL`)
    .bind(postId)
    .first();

  if (!post) return { error: 'Post not found' };

  // If replying, confirm the parent comment exists, belongs to
  // this same post, and isn't itself deleted.
  if (parent_comment_id) {
    const parent = await db
      .prepare(`
        SELECT id FROM post_comments
        WHERE id = ? AND post_id = ? AND deleted_at IS NULL
      `)
      .bind(parent_comment_id, postId)
      .first();

    if (!parent) return { error: 'Parent comment not found' };
  }

  const now       = nowISO();
  const commentId = crypto.randomUUID();

  await db
    .prepare(`
      INSERT INTO post_comments
        (id, post_id, user_id, parent_comment_id, content,
         moderation_status, created_at)
      VALUES (?, ?, ?, ?, ?, 'active', ?)
    `)
    .bind(
      commentId,
      postId,
      userId,
      parent_comment_id ?? null,
      content.trim(),
      now,
    )
    .run();

  // Keep posts.comment_count in sync — used across the app for
  // display counts (e.g. ledger feed cards).
  await db
    .prepare(`
      UPDATE posts SET comment_count = comment_count + 1
      WHERE id = ?
    `)
    .bind(postId)
    .run();

  // Notify the post author, unless they're commenting on their
  // own post. If this is a reply, also notify the parent
  // comment's author (if different from both the post author
  // and the replier) so reply threads actually reach people.
  const notifyTargets = new Set();
  if (post.user_id !== userId) notifyTargets.add(post.user_id);

  if (parent_comment_id) {
    const parentAuthor = await db
      .prepare(`SELECT user_id FROM post_comments WHERE id = ?`)
      .bind(parent_comment_id)
      .first();
    if (parentAuthor && parentAuthor.user_id !== userId) {
      notifyTargets.add(parentAuthor.user_id);
    }
  }

  for (const targetUserId of notifyTargets) {
  try {
    await publishNotification(db, {
      recipientUserId: targetUserId,
      type: 'post_commented',
      title: 'New comment',
      body: parent_comment_id
        ? 'Someone replied to your comment'
        : 'Someone commented on your post',
      actionUrl: `/posts/${postId}`,
      actorType: 'member',
      actorId: userId,
      resourceType: 'post_comment',
      resourceId: commentId,
      requestId: `${commentId}:${targetUserId}`,
    });
  } catch (error) {
    console.error('[comment-notification]', error);
  }
}

  const author = await db
    .prepare(`SELECT username, league FROM users WHERE id = ?`)
    .bind(userId)
    .first();

  return {
    comment: {
      id: commentId,
      post_id: postId,
      parent_comment_id: parent_comment_id ?? null,
      content: content.trim(),
      created_at: now,
      user_id: userId,
      username: author?.username ?? null,
      league: author?.league ?? null,
      replies: [],
    },
  };
}

// ── GET COMMENTS FOR A POST (threaded) ────────────────────────

export async function getCommentsForPost(postId, db, viewer = null) {
  const viewerContext = typeof viewer === 'string' ? { id: viewer } : (viewer || null);
  if (!(await canViewPost(postId, db, viewerContext))) return { error: 'Post not found' };

  const { results: rows } = await db
    .prepare(`
      WITH comment_rows AS (
        SELECT pc.id, pc.parent_comment_id, pc.content, pc.created_at, pc.user_id,
          u.username,
u.league,
upd.profile_photo_media_id,
COALESCE(upd.profile_photo_visible, 1) AS profile_photo_visible,
u.hide_league,
u.stealth_mode,
          CASE WHEN
            (u.stealth_mode = 1 AND COALESCE(u.id != ?, 1) = 1) OR
            (u.profile_visibility = 'private' AND COALESCE(u.id != ?, 1) = 1) OR
            (COALESCE(u.profile_visibility, 'members') = 'members' AND ? IS NULL)
          THEN 1 ELSE 0 END AS identity_hidden,
          CASE WHEN u.stealth_mode = 0 AND (
            u.profile_visibility = 'public' OR
            (COALESCE(u.profile_visibility, 'members') = 'members' AND ? IS NOT NULL) OR u.id = ?
          ) THEN u.username ELSE NULL END AS profile_username
        FROM post_comments pc
JOIN users u ON u.id = pc.user_id
LEFT JOIN user_profile_details upd
  ON upd.user_id = u.id
        WHERE pc.post_id = ? AND pc.deleted_at IS NULL AND pc.moderation_status = 'active'
          AND u.account_deleted = 0 AND u.deleted_at IS NULL AND u.is_suspended = 0
      )
      SELECT id, parent_comment_id, content, created_at,
  CASE WHEN identity_hidden = 1 THEN NULL ELSE user_id END AS user_id,
  CASE WHEN identity_hidden = 1 THEN 'Member' ELSE username END AS username,
  CASE WHEN identity_hidden = 1 OR hide_league = 1 THEN NULL ELSE league END AS league,
  CASE
    WHEN identity_hidden = 1 OR profile_photo_visible = 0 THEN NULL
    WHEN profile_photo_media_id IS NULL THEN NULL
    ELSE '/api/profile/media/' || profile_photo_media_id
  END AS profile_photo_url,
  profile_username
      FROM comment_rows ORDER BY created_at ASC
    `)
    .bind(viewerContext?.id ?? null, viewerContext?.id ?? null, viewerContext?.id ?? null,
      viewerContext?.id ?? null, viewerContext?.id ?? null, postId)
    .all();

  // Build the reply tree in memory — comment volume per post is
  // small enough that this is simpler and fast enough compared
  // to a recursive CTE (D1/SQLite support WITH RECURSIVE, but
  // this keeps the query portable and easy to reason about).
  const byId = new Map();
  const roots = [];

  for (const row of rows) {
    byId.set(row.id, { ...row, replies: [] });
  }

  for (const row of rows) {
    const node = byId.get(row.id);
    if (row.parent_comment_id && byId.has(row.parent_comment_id)) {
      byId.get(row.parent_comment_id).replies.push(node);
    } else {
      roots.push(node);
    }
  }

  return {
    comments: roots,
    total: rows.length,
  };
}

// ── DELETE COMMENT (author only, soft delete) ─────────────────

export async function deleteComment(commentId, clerkId, db) {
  const user = await resolveActiveUser(clerkId, db);
  if (!user) return { error: 'User not found' };
  const userId = user.id;

  const comment = await db
    .prepare(`
      SELECT id, post_id, user_id FROM post_comments
      WHERE id = ? AND deleted_at IS NULL
    `)
    .bind(commentId)
    .first();

  if (!comment) return { error: 'Comment not found' };

  if (comment.user_id !== userId) {
    return { error: 'You can only delete your own comments' };
  }

  const now = nowISO();

  await db
    .prepare(`UPDATE post_comments SET deleted_at = ? WHERE id = ?`)
    .bind(now, commentId)
    .run();

  await db
    .prepare(`
      UPDATE posts
      SET comment_count = MAX(comment_count - 1, 0)
      WHERE id = ?
    `)
    .bind(comment.post_id)
    .run();

  return { deleted: true, comment_id: commentId };
}

