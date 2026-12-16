import { getOrCreateDmChannel, sendDmMessage, getDmChannels, getDmMessages } from '../services/dm.js';
import { requireAuth } from '../middleware/auth.js';
import { setReaction, removeReaction, getReactionsForMessages } from '../services/reactions.js';
async function hashDmSocketTicket(ticket) {
  const bytes = new TextEncoder().encode(ticket);
  const digest = await crypto.subtle.digest('SHA-256', bytes);

  return [...new Uint8Array(digest)]
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');
}

function generateDmSocketTicket() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));

  return [...bytes]
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');
}
export async function handleDmRoutes(path, method, request, env) {
  const db = env.DB;

  // ── POST /api/dm/channels — start or find a DM channel ──────
  if (path === '/api/dm/channels' && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();
      if (!body.target_user_id) return jsonResponse({ error: 'target_user_id is required' }, 400);
      const userRow = await db.prepare(`SELECT id FROM users WHERE clerk_id = ?`).bind(user.id).first();
      if (!userRow) return jsonResponse({ error: 'User not found' }, 404);
      const result = await getOrCreateDmChannel(userRow.id, body.target_user_id, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result, result.created ? 201 : 200);
    } catch (err) {
      console.error('Get/create DM channel error:', err);
      return jsonResponse({ error: 'Unable to open conversation. Please try again.' }, 500);
    }
  }

	// ── GET /api/dm/channels ── list my DM conversations ─────────
  if (path === '/api/dm/channels' && method === 'GET') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const userRow = await db.prepare(`SELECT id FROM users WHERE clerk_id = ?`).bind(user.id).first();
      if (!userRow) return jsonResponse({ error: 'User not found' }, 404);
      const channels = await getDmChannels(userRow.id, db);
      return jsonResponse({ channels });
    } catch (err) {
      console.error('List DM channels error:', err);
      return jsonResponse({ error: 'Unable to load conversations. Please try again.' }, 500);
    }
  }

  // ── GET /api/dm/channels/:id/messages ── message history ──────
  const dmHistoryMatch = path.match(/^\/api\/dm\/channels\/([^/]+)\/messages$/);
  if (dmHistoryMatch && method === 'GET') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const userRow = await db.prepare(`SELECT id FROM users WHERE clerk_id = ?`).bind(user.id).first();
      if (!userRow) return jsonResponse({ error: 'User not found' }, 404);
      const channel = await db
        .prepare(`SELECT id FROM dm_channels WHERE id = ? AND (user_a_id = ? OR user_b_id = ?)`)
        .bind(dmHistoryMatch[1], userRow.id, userRow.id)
        .first();
      if (!channel) return jsonResponse({ error: 'You are not part of this conversation' }, 403);

      const url = new URL(request.url);
      const before = url.searchParams.get('before');
      const limit = parseInt(url.searchParams.get('limit') || '50', 10);
      const messages = await getDmMessages(dmHistoryMatch[1], limit, before, db);
      return jsonResponse({ messages });
    } catch (err) {
      console.error('Get DM history error:', err);
      return jsonResponse({ error: 'Unable to load messages. Please try again.' }, 500);
    }
  }

	  // ── DM attachment upload ──────────────────────────────────
  const dmUploadMatch = path.match(
    /^\/api\/dm\/channels\/([^/]+)\/attachments$/
  );

  if (dmUploadMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      if (!env.AURUM_MEDIA) {
        return jsonResponse({ error: 'Private media storage unavailable' }, 503);
      }

      const userRow = await db
        .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
        .bind(user.id)
        .first();

      if (!userRow) {
        return jsonResponse({ error: 'User not found' }, 404);
      }

      const channelId = dmUploadMatch[1];

      const channel = await db.prepare(`
        SELECT id
        FROM dm_channels
        WHERE id = ?
          AND (user_a_id = ? OR user_b_id = ?)
      `).bind(channelId, userRow.id, userRow.id).first();

      if (!channel) {
        return jsonResponse({ error: 'Conversation access denied' }, 403);
      }

      const form = await request.formData();
      const file = form.get('file');

      if (!file || typeof file.stream !== 'function') {
        return jsonResponse({ error: 'A file is required' }, 400);
      }

      if (!file.size || file.size > 15 * 1024 * 1024) {
        return jsonResponse({ error: 'Files must be between 1 byte and 15 MB' }, 400);
      }

      const allowedTypes = new Set([
        'image/jpeg',
        'image/png',
        'image/webp',
        'video/mp4',
        'video/webm',
        'application/pdf',
        'text/plain'
      ]);

      const contentType = String(file.type || '').toLowerCase();

      if (!allowedTypes.has(contentType)) {
        return jsonResponse({
          error: 'This file type is not supported'
        }, 415);
      }

      const originalName = String(file.name || 'attachment')
        .replace(/[\\\/\r\n"]/g, '_')
        .slice(0, 180);

      const attachmentId = crypto.randomUUID();
      const objectKey = `dm/${channelId}/${crypto.randomUUID()}`;

      await env.AURUM_MEDIA.put(
        objectKey,
        file.stream(),
        {
          httpMetadata: {
            contentType,
            cacheControl: 'private, no-store'
          }
        }
      );

      try {
        await db.prepare(`
          INSERT INTO dm_attachments (
            id,
            channel_id,
            uploader_id,
            object_key,
            original_name,
            content_type,
            size_bytes
          )
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).bind(
          attachmentId,
          channelId,
          userRow.id,
          objectKey,
          originalName,
          contentType,
          file.size
        ).run();
      } catch (databaseError) {
        await env.AURUM_MEDIA.delete(objectKey);
        throw databaseError;
      }

      return jsonResponse({
        attachment: {
          id: attachmentId,
          name: originalName,
          content_type: contentType,
          size_bytes: file.size,
          url: `/api/dm/attachments/${attachmentId}`
        }
      }, 201);

    } catch (error) {
      console.error('DM attachment upload error:', error);
      return jsonResponse({
        error: 'Unable to upload attachment. Please try again.'
      }, 500);
    }
  }

	  // ── DELETE private DM draft attachment ───────────────────
  const dmDeleteAttachmentMatch = path.match(
    /^\/api\/dm\/attachments\/([^/]+)$/
  );

  if (dmDeleteAttachmentMatch && method === 'DELETE') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      if (!env.AURUM_MEDIA) {
        return jsonResponse({
          error: 'Private media storage unavailable'
        }, 503);
      }

      const userRow = await db
        .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
        .bind(user.id)
        .first();

      if (!userRow) {
        return jsonResponse({ error: 'User not found' }, 404);
      }

      const deleted = await db.prepare(`
        DELETE FROM dm_attachments
        WHERE id = ?
          AND uploader_id = ?
          AND message_id IS NULL
        RETURNING object_key
      `).bind(
        dmDeleteAttachmentMatch[1],
        userRow.id
      ).first();

      if (!deleted) {
        return jsonResponse({
          error: 'Draft attachment not found or cannot be deleted'
        }, 404);
      }

      try {
        await env.AURUM_MEDIA.delete(deleted.object_key);
      } catch (storageError) {
        console.error(
          'DM draft attachment storage cleanup failed:',
          storageError
        );
      }

      return jsonResponse({ success: true });

    } catch (error) {
      console.error('DM attachment deletion error:', error);
      return jsonResponse({
        error: 'Unable to remove attachment.'
      }, 500);
    }
  }

  // ── Private DM attachment download ────────────────────────
  const dmAttachmentMatch = path.match(
    /^\/api\/dm\/attachments\/([^/]+)$/
  );

  if (dmAttachmentMatch && method === 'GET') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      if (!env.AURUM_MEDIA) {
        return jsonResponse({ error: 'Private media storage unavailable' }, 503);
      }

      const userRow = await db
        .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
        .bind(user.id)
        .first();

      if (!userRow) {
        return jsonResponse({ error: 'User not found' }, 404);
      }

      const attachment = await db.prepare(`
        SELECT
          a.object_key,
          a.original_name,
          a.content_type,
          c.user_a_id,
          c.user_b_id
        FROM dm_attachments a
        JOIN dm_channels c ON c.id = a.channel_id
        WHERE a.id = ?
      `).bind(dmAttachmentMatch[1]).first();

      if (!attachment) {
        return jsonResponse({ error: 'Attachment not found' }, 404);
      }

      if (
        userRow.id !== attachment.user_a_id &&
        userRow.id !== attachment.user_b_id
      ) {
        return jsonResponse({ error: 'Attachment access denied' }, 403);
      }

      const object = await env.AURUM_MEDIA.get(attachment.object_key);

      if (!object) {
        return jsonResponse({ error: 'Attachment file is unavailable' }, 404);
      }

      const safeName = attachment.original_name
        .replace(/[\\\/\r\n"]/g, '_')
        .slice(0, 180);

      const inlineTypes = new Set([
        'image/jpeg',
        'image/png',
        'image/webp',
        'video/mp4',
        'video/webm',
        'application/pdf'
      ]);

      const disposition = inlineTypes.has(attachment.content_type)
        ? 'inline'
        : 'attachment';

      return new Response(object.body, {
        status: 200,
        headers: {
          'Content-Type': attachment.content_type,
          'Content-Length': String(object.size),
          'Content-Disposition': `${disposition}; filename="${safeName}"`,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'private, no-store'
        }
      });

    } catch (error) {
      console.error('DM attachment download error:', error);
      return jsonResponse({
        error: 'Unable to retrieve attachment.'
      }, 500);
    }
  }

	// ── GET /api/dm/channels/:id/ws ── live DM WebSocket connection ──
    // ── POST /api/dm/channels/:id/ws-ticket ──
  // Issue a short-lived, single-use WebSocket ticket.
  const ticketMatch = path.match(
    /^\/api\/dm\/channels\/([^/]+)\/ws-ticket$/
  );

  if (ticketMatch && method === 'POST') {
    const user = await requireAuth(request, env);

    if (user.error) {
      return jsonResponse({ error: user.error }, 401);
    }

    try {
      const userRow = await db
        .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
        .bind(user.id)
        .first();

      if (!userRow) {
        return jsonResponse({ error: 'User not found' }, 404);
      }

      const channel = await db.prepare(`
        SELECT id
        FROM dm_channels
        WHERE id = ?
          AND (user_a_id = ? OR user_b_id = ?)
      `).bind(
        ticketMatch[1],
        userRow.id,
        userRow.id
      ).first();

      if (!channel) {
        return jsonResponse({
          error: 'You are not part of this conversation'
        }, 403);
      }

      const ticket = generateDmSocketTicket();
      const tokenHash = await hashDmSocketTicket(ticket);

      const now = new Date();
      const expiresAt = new Date(
        now.getTime() + 60 * 1000
      ).toISOString();

      await db.prepare(`
        INSERT INTO dm_ws_tickets (
          id,
          token_hash,
          channel_id,
          user_id,
          expires_at
        )
        VALUES (?, ?, ?, ?, ?)
      `).bind(
        crypto.randomUUID(),
        tokenHash,
        channel.id,
        userRow.id,
        expiresAt
      ).run();

      return jsonResponse({
        ticket,
        expires_in: 60
      }, 201);

    } catch (error) {
      console.error('DM socket ticket error:', error);

      return jsonResponse({
        error: 'Unable to establish a secure connection.'
      }, 500);
    }
  }

  // ── GET /api/dm/channels/:id/ws ──
  // Consume a single-use ticket before upgrading.
  const wsMatch = path.match(
    /^\/api\/dm\/channels\/([^/]+)\/ws$/
  );

  if (wsMatch && method === 'GET') {
    try {
      const url = new URL(request.url);
      const ticket = url.searchParams.get('ticket');

      if (!ticket || ticket.length !== 64) {
        return jsonResponse({
          error: 'Invalid or missing connection ticket.'
        }, 401);
      }

      const tokenHash = await hashDmSocketTicket(ticket);

      const now = new Date().toISOString();

      // Atomic consumption: a ticket cannot be reused.
      const consumed = await db.prepare(`
        UPDATE dm_ws_tickets
        SET consumed_at = ?
        WHERE token_hash = ?
          AND channel_id = ?
          AND consumed_at IS NULL
          AND expires_at > ?
        RETURNING user_id
      `).bind(
        now,
        tokenHash,
        wsMatch[1],
        now
      ).first();

      if (!consumed) {
        return jsonResponse({
          error: 'Connection ticket expired or already used.'
        }, 401);
      }

      const channel = await db.prepare(`
        SELECT id
        FROM dm_channels
        WHERE id = ?
          AND (user_a_id = ? OR user_b_id = ?)
      `).bind(
        wsMatch[1],
        consumed.user_id,
        consumed.user_id
      ).first();

      if (!channel) {
        return jsonResponse({
          error: 'Conversation access denied.'
        }, 403);
      }

      const doId = env.DM_ROOM.idFromName(wsMatch[1]);
      const doStub = env.DM_ROOM.get(doId);

      const headers = new Headers(request.headers);

      // Identity comes from the authenticated ticket, never the browser.
      headers.set(
        'X-Aurum-DM-User-Id',
        consumed.user_id
      );

      const internalRequest = new Request(request, {
        headers
      });

      return doStub.fetch(internalRequest);

    } catch (error) {
      console.error('DM WebSocket authentication error:', error);

      return jsonResponse({
        error: 'Unable to establish a secure connection.'
      }, 500);
    }
  }

    // ── POST /api/dm/channels/:id/messages — send a DM ──────────
  const messageMatch = path.match(
    /^\/api\/dm\/channels\/([^/]+)\/messages$/
  );

  if (messageMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();

      const userRow = await db
        .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
        .bind(user.id)
        .first();

      if (!userRow) {
        return jsonResponse({ error: 'User not found' }, 404);
      }

      const attachmentIds = Array.isArray(body.attachment_ids)
        ? body.attachment_ids
        : [];

      const result = await sendDmMessage(
        messageMatch[1],
        userRow.id,
        body.content || '',
        db,
        body.reply_to_message_id || null,
        attachmentIds
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      const doId = env.DM_ROOM.idFromName(messageMatch[1]);
      const doStub = env.DM_ROOM.get(doId);

      await doStub.fetch('https://internal/broadcast', {
        method: 'POST',
        body: JSON.stringify({
          id: result.message_id,
          channelId: messageMatch[1],
          senderId: userRow.id,
          content: body.content || '',
          replyToMessageId: result.reply_to_message_id,
          createdAt: new Date().toISOString(),
        }),
      });

      return jsonResponse({
        id: result.message_id,
        success: true,
        reply_to_message_id: result.reply_to_message_id
      }, 200);

    } catch (err) {
      console.error('Send DM error:', err);
      return jsonResponse({
        error: 'Unable to send message. Please try again.'
      }, 500);
    }
  }
  // ── POST /api/dm-messages/:id/reactions — set my reaction ──
  const dmReactionMatch = path.match(/^\/api\/dm-messages\/([^/]+)\/reactions$/);
  if (dmReactionMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();
      if (!body.emoji) return jsonResponse({ error: 'emoji is required' }, 400);
      const userRow = await db.prepare(`SELECT id FROM users WHERE clerk_id = ?`).bind(user.id).first();
      if (!userRow) return jsonResponse({ error: 'User not found' }, 404);
      const result = await setReaction('dm', dmReactionMatch[1], userRow.id, body.emoji, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);

      const msgRow = await db.prepare(`SELECT channel_id FROM dm_messages WHERE id = ?`).bind(dmReactionMatch[1]).first();
      if (msgRow) {
        const doId = env.DM_ROOM.idFromName(msgRow.channel_id);
        const doStub = env.DM_ROOM.get(doId);
        await doStub.fetch('https://internal/broadcast', {
          method: 'POST',
          body: JSON.stringify({
            type: 'reaction',
            messageId: dmReactionMatch[1],
            userId: userRow.id,
            emoji: body.emoji,
            action: 'set',
          }),
        });
      }
      return jsonResponse({ success: true }, 200);
    } catch (err) {
      console.error('Set DM reaction error:', err);
      return jsonResponse({ error: 'Unable to react. Please try again.' }, 500);
    }
  }

	// ── POST /api/dm-messages/reactions/batch — fetch reactions for many messages ──
  if (path === '/api/dm-messages/reactions/batch' && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();
      const messageIds = Array.isArray(body.message_ids) ? body.message_ids : [];
      const userRow = await db.prepare(`SELECT id FROM users WHERE clerk_id = ?`).bind(user.id).first();
      if (!userRow) return jsonResponse({ error: 'User not found' }, 404);
      const reactions = await getReactionsForMessages('dm', messageIds, userRow.id, db);
      return jsonResponse({ reactions });
    } catch (err) {
      console.error('Batch fetch DM reactions error:', err);
      return jsonResponse({ error: 'Unable to load reactions. Please try again.' }, 500);
    }
  }

  // ── DELETE /api/dm-messages/:id/reactions — remove my reaction ──
  if (dmReactionMatch && method === 'DELETE') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const userRow = await db.prepare(`SELECT id FROM users WHERE clerk_id = ?`).bind(user.id).first();
      if (!userRow) return jsonResponse({ error: 'User not found' }, 404);
      await removeReaction('dm', dmReactionMatch[1], userRow.id, db);

      const msgRow = await db.prepare(`SELECT channel_id FROM dm_messages WHERE id = ?`).bind(dmReactionMatch[1]).first();
      if (msgRow) {
        const doId = env.DM_ROOM.idFromName(msgRow.channel_id);
        const doStub = env.DM_ROOM.get(doId);
        await doStub.fetch('https://internal/broadcast', {
          method: 'POST',
          body: JSON.stringify({
            type: 'reaction',
            messageId: dmReactionMatch[1],
            userId: userRow.id,
            action: 'remove',
          }),
        });
      }
      return jsonResponse({ success: true }, 200);
    } catch (err) {
      console.error('Remove DM reaction error:', err);
      return jsonResponse({ error: 'Unable to remove reaction. Please try again.' }, 500);
    }
  }

  return null;
}
function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
