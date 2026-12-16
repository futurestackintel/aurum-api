import { notificationEnabled } from './notifications.js';
import { publishNotification } from './notificationPublisher.js';

export async function getOrCreateDmChannel(userAId, userBId, db) {
    if (userAId === userBId) {
    return { error: 'Cannot start a DM with yourself' };
  }

  const targetUser = await db
    .prepare(`SELECT id FROM users WHERE id = ? AND account_deleted = 0 AND deleted_at IS NULL AND is_suspended = 0`)
    .bind(userBId)
    .first();
  if (!targetUser) return { error: 'User not found' };

  // Consistent ordering so (A,B) and (B,A) always map to the same row
  const [firstId, secondId] = [userAId, userBId].sort();

  const existing = await db
    .prepare(`SELECT id FROM dm_channels WHERE user_a_id = ? AND user_b_id = ?`)
    .bind(firstId, secondId)
    .first();

  if (existing) return { channel_id: existing.id, created: false };

  const channelId = crypto.randomUUID();
  try {
    await db
      .prepare(`INSERT INTO dm_channels (id, user_a_id, user_b_id) VALUES (?, ?, ?)`)
      .bind(channelId, firstId, secondId)
      .run();
  } catch (insertError) {
    // A concurrent request may have inserted this canonical user pair after
    // our initial lookup. Reuse that channel and preserve unrelated errors.
    const racedChannel = await db
      .prepare(`SELECT id FROM dm_channels WHERE user_a_id = ? AND user_b_id = ?`)
      .bind(firstId, secondId)
      .first();
    if (racedChannel) return { channel_id: racedChannel.id, created: false };
    throw insertError;
  }

  return { channel_id: channelId, created: true };
}

export async function getDmChannels(userId, db) {
  const { results } = await db.prepare(`
    SELECT
      c.id AS channel_id,
      CASE WHEN c.user_a_id = ? THEN c.user_b_id ELSE c.user_a_id END AS other_user_id,
      u.username AS other_username,
      CASE
        WHEN COALESCE(upd.profile_photo_visible, 1) != 0
          AND upd.profile_photo_media_id IS NOT NULL
        THEN '/api/profile/media/' || upd.profile_photo_media_id
        ELSE NULL
      END AS other_profile_photo_url,
      (
        SELECT content
        FROM dm_messages
        WHERE channel_id = c.id AND deleted_at IS NULL
        ORDER BY created_at DESC
        LIMIT 1
      ) AS last_message,
      (
        SELECT created_at
        FROM dm_messages
        WHERE channel_id = c.id
        ORDER BY created_at DESC
        LIMIT 1
      ) AS last_message_at
    FROM dm_channels c
    JOIN users u
      ON u.id = (
        CASE WHEN c.user_a_id = ? THEN c.user_b_id ELSE c.user_a_id END
      )
    LEFT JOIN user_profile_details upd ON upd.user_id = u.id
    WHERE c.user_a_id = ? OR c.user_b_id = ?
    ORDER BY last_message_at DESC
  `).bind(userId, userId, userId, userId).all();

  return results;
}

export async function getDmMessages(channelId, limit, before, db) {
  const params = [channelId];

  let query = `
    SELECT
      m.id, m.sender_id, m.content, m.created_at, m.deleted_at,
      m.reply_to_message_id,
      r.content AS reply_content,
      r.deleted_at AS reply_deleted_at,
      ru.username AS reply_sender_username
    FROM dm_messages m
    LEFT JOIN dm_messages r ON r.id = m.reply_to_message_id
    LEFT JOIN users ru ON ru.id = r.sender_id
    WHERE m.channel_id = ?
  `;

  if (before) {
    query += ` AND m.created_at < ?`;
    params.push(before);
  }

  query += ` ORDER BY m.created_at DESC LIMIT ?`;
  params.push(Math.min(Math.max(Number(limit) || 50, 1), 100));

  const { results } = await db.prepare(query).bind(...params).all();

  if (!results.length) return [];

  const placeholders = results.map(() => '?').join(',');

  const { results: attachmentRows } = await db.prepare(`
    SELECT
      id,
      message_id,
      original_name,
      content_type,
      size_bytes
    FROM dm_attachments
    WHERE channel_id = ?
      AND message_id IN (${placeholders})
    ORDER BY created_at ASC
  `).bind(
    channelId,
    ...results.map(message => message.id)
  ).all();

  const attachmentsByMessage = {};

  for (const attachment of attachmentRows) {
    if (!attachmentsByMessage[attachment.message_id]) {
      attachmentsByMessage[attachment.message_id] = [];
    }

    attachmentsByMessage[attachment.message_id].push({
      id: attachment.id,
      name: attachment.original_name,
      content_type: attachment.content_type,
      size_bytes: attachment.size_bytes,
      url: `/api/dm/attachments/${attachment.id}`,
    });
  }

  return results.map(m => ({
    id: m.id,
    sender_id: m.sender_id,
    content: m.deleted_at ? null : m.content,
    deleted: !!m.deleted_at,
    created_at: m.created_at,

    attachments: attachmentsByMessage[m.id] || [],

    reply_to: m.reply_to_message_id ? {
      id: m.reply_to_message_id,
      sender_username: m.reply_sender_username,
      content: m.reply_deleted_at
        ? null
        : (m.reply_content || '').slice(0, 80),
      deleted: !!m.reply_deleted_at,
    } : null,
  }));
}
export async function sendDmMessage(
  channelId,
  senderId,
  content,
  db,
  replyToMessageId = null,
  attachmentIds = []
) {
  const channel = await db
    .prepare(`
      SELECT user_a_id, user_b_id
      FROM dm_channels
      WHERE id = ?
    `)
    .bind(channelId)
    .first();

  if (!channel) return { error: 'Channel not found' };

  if (
    senderId !== channel.user_a_id &&
    senderId !== channel.user_b_id
  ) {
    return {
      error: 'You are not a participant in this conversation'
    };
  }

  const cleanContent = String(content || '').trim();

  const ids = [...new Set(
    Array.isArray(attachmentIds)
      ? attachmentIds.filter(id => typeof id === 'string')
      : []
  )];

  if (ids.length > 5) {
    return { error: 'You can attach a maximum of 5 files per message' };
  }

  if (!cleanContent && !ids.length) {
    return { error: 'Message cannot be empty' };
  }

  if (cleanContent.length > 2000) {
    return { error: 'Message is too long' };
  }

  if (ids.length) {
    const placeholders = ids.map(() => '?').join(',');

    const { results: ownedAttachments } = await db.prepare(`
      SELECT id
      FROM dm_attachments
      WHERE channel_id = ?
        AND uploader_id = ?
        AND message_id IS NULL
        AND id IN (${placeholders})
    `).bind(
      channelId,
      senderId,
      ...ids
    ).all();

    if (ownedAttachments.length !== ids.length) {
      return {
        error: 'One or more attachments are invalid or unavailable'
      };
    }
  }

  let validReplyId = null;

  if (replyToMessageId) {
    const repliedMsg = await db
      .prepare(`
        SELECT id
        FROM dm_messages
        WHERE id = ?
          AND channel_id = ?
          AND deleted_at IS NULL
      `)
      .bind(replyToMessageId, channelId)
      .first();

    if (!repliedMsg) {
      return {
        error: 'The message you are replying to was not found'
      };
    }

    validReplyId = repliedMsg.id;
  }

  const messageId = crypto.randomUUID();

  await db.prepare(`
    INSERT INTO dm_messages (
      id,
      channel_id,
      sender_id,
      content,
      reply_to_message_id
    )
    VALUES (?, ?, ?, ?, ?)
  `).bind(
    messageId,
    channelId,
    senderId,
    cleanContent,
    validReplyId
  ).run();

  if (ids.length) {
    const placeholders = ids.map(() => '?').join(',');

    await db.prepare(`
      UPDATE dm_attachments
      SET message_id = ?
      WHERE channel_id = ?
        AND uploader_id = ?
        AND message_id IS NULL
        AND id IN (${placeholders})
    `).bind(
      messageId,
      channelId,
      senderId,
      ...ids
    ).run();
  }

  const recipientId =
    senderId === channel.user_a_id
      ? channel.user_b_id
      : channel.user_a_id;

  const senderRow = await db
    .prepare(`SELECT username FROM users WHERE id = ?`)
    .bind(senderId)
    .first();

  if (await notificationEnabled(recipientId, 'messages', db)) {
    try {
      await publishNotification(db, {
        recipientUserId: recipientId,
        type: 'dm_received',
        title: 'New message',
        body: `${senderRow?.username || 'Someone'} sent you a message.`,
        actionUrl: `/messages/${channelId}`,
        preference: 'messages',
        actorType: 'member',
        actorId: senderId,
        resourceType: 'dm_message',
        resourceId: messageId,
        requestId: messageId,
      });
    } catch (error) {
      console.error('[dm-notification]', error);
    }
  }

  return {
    message_id: messageId,
    reply_to_message_id: validReplyId,
  };
}
