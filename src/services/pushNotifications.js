import {
  buildPushPayload,
} from '@block65/webcrypto-web-push';

const PUSH_CATEGORY_BY_TYPE = {
  post_reacted: 'social',
  post_tipped: 'social',
  post_commented: 'social',
  new_follower: 'social',
  connection_request: 'social',
  connection_accepted: 'social',

  challenge_won: 'challenges',
  challenge_joined: 'challenges',
  challenge_submission_received: 'challenges',
  challenge_ending_soon: 'challenges',
  challenge_cancelled: 'challenges',
  challenge_funding_expired: 'challenges',
  challenge_funding_deadline_changed: 'challenges',
  challenge_opened: 'challenges',
  challenge_sponsorship_proposed: 'challenges',
  challenge_sponsorship_accepted: 'challenges',
  challenge_sponsorship_funded: 'challenges',
  challenge_second_place: 'challenges',
  challenge_third_place: 'challenges',

  duel_received: 'duels',
  duel_accepted: 'duels',
  duel_result: 'duels',
  duel_announced: 'duels',

  badge_awarded: 'recognition',
  credential_verified: 'recognition',
  credential_rejected: 'recognition',
  credential_revoked: 'recognition',
  achievement_awarded: 'recognition',

  league_promoted: 'leagues',
  league_demoted: 'leagues',

  dm_received: 'messages',
  message_reaction: 'messages',

  crew_promoted: 'crews',
  crew_demoted: 'crews',
  crew_kicked: 'crews',
  crew_mention: 'crews',
  crew_invite: 'crews',
  crew_join_request: 'crews',
  room_invited: 'crews',

  deposit_completed: 'wallet',
  withdrawal_completed: 'wallet',

  tip_received: 'tips',

  stake_verified: 'system',
  stake_disputed: 'system',
  stake_forfeited: 'system',
  system_alert: 'system',
  subscription_renewal: 'system',
};

const SENSITIVE_CATEGORIES = new Set([
  'wallet',
  'tips',
  'system',
]);

export function isAllowedPushEndpoint(value) {
  try {
    const url = new URL(value);

    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port
    ) {
      return false;
    }

    const host = url.hostname.toLowerCase();

    return (
      host === 'fcm.googleapis.com' ||
      host.endsWith('.push.services.mozilla.com') ||
      host === 'push.services.mozilla.com' ||
      host === 'web.push.apple.com' ||
      host === 'notify.windows.com' ||
      host.endsWith('.notify.windows.com')
    );
  } catch {
    return false;
  }
}

export async function sendPushNotification(event, context) {
  const { db, env } = context;

  if (event.eventType !== 'notification.requested') {
    throw new Error('UnsupportedPushEvent');
  }

  if (
    !env.VAPID_PUBLIC_KEY ||
    !env.VAPID_PRIVATE_KEY ||
    !env.VAPID_SUBJECT
  ) {
    return {
      sent: 0,
      reason: 'push_not_configured',
    };
  }

  const payload = event.payload;

  const recipientUserId = payload?.recipientUserId;
  const type = payload?.type;

  if (
    typeof recipientUserId !== 'string' ||
    typeof type !== 'string'
  ) {
    throw new Error('InvalidPushNotificationPayload');
  }

  const category =
    PUSH_CATEGORY_BY_TYPE[type] || 'system';

  const preferences = await db.prepare(`
    SELECT *
    FROM push_notification_preferences
    WHERE user_id = ?
  `).bind(recipientUserId).first();

  if (!preferences || !preferences.enabled) {
    return {
      sent: 0,
      reason: 'push_disabled',
    };
  }

  if (!preferences[category]) {
    return {
      sent: 0,
      reason: 'push_category_disabled',
    };
  }

  const { results: subscriptions = [] } = await db.prepare(`
    SELECT
      ps.id,
      ps.endpoint,
      ps.p256dh,
      ps.auth,
      ps.expiration_time
    FROM push_subscriptions ps
    JOIN users u ON u.id = ps.user_id
    WHERE ps.user_id = ?
      AND u.account_deleted = 0
      AND u.deleted_at IS NULL
      AND u.is_suspended = 0
  `).bind(recipientUserId).all();

  if (!subscriptions.length) {
    return {
      sent: 0,
      reason: 'no_subscriptions',
    };
  }

  const vapid = {
    subject: env.VAPID_SUBJECT,
    publicKey: env.VAPID_PUBLIC_KEY,
    privateKey: env.VAPID_PRIVATE_KEY,
  };

  const sensitive = SENSITIVE_CATEGORIES.has(category);

  const notification = {
    title: sensitive
      ? 'AURUM account update'
      : String(payload.title || 'AURUM notification').slice(0, 160),

    body: sensitive
      ? 'You have an important account update. Open AURUM to view the details.'
      : String(payload.body || 'You have a new notification.').slice(0, 250),

    url:
      typeof payload.actionUrl === 'string' &&
      payload.actionUrl.startsWith('/') &&
      !payload.actionUrl.startsWith('//')
        ? payload.actionUrl
        : '/app.html',
  };

  let sent = 0;

  for (const subscription of subscriptions) {
    const existing = await db.prepare(`
      SELECT event_id
      FROM push_notification_deliveries
      WHERE event_id = ?
        AND subscription_id = ?
    `).bind(event.eventId, subscription.id).first();

    if (existing) continue;

    if (!isAllowedPushEndpoint(subscription.endpoint)) {
      await db.prepare(`
        DELETE FROM push_subscriptions
        WHERE id = ?
      `).bind(subscription.id).run();

      continue;
    }

    const browserSubscription = {
      endpoint: subscription.endpoint,
      expirationTime: subscription.expiration_time,
      keys: {
        p256dh: subscription.p256dh,
        auth: subscription.auth,
      },
    };

    const request = await buildPushPayload(
      {
        data: JSON.stringify(notification),
        options: {
          ttl: 3600,
        },
      },
      browserSubscription,
      vapid,
    );

    const response = await fetch(
      subscription.endpoint,
      {
        ...request,
        signal: AbortSignal.timeout(10000),
      },
    );

    if (
      response.status === 404 ||
      response.status === 410
    ) {
      await db.prepare(`
        DELETE FROM push_subscriptions
        WHERE id = ?
      `).bind(subscription.id).run();

      continue;
    }

    if (!response.ok) {
      const error = new Error('PushProviderRejected');
      error.name = 'PushProviderRejected';
      throw error;
    }

    const now = new Date().toISOString();

    await db.prepare(`
      INSERT OR IGNORE INTO push_notification_deliveries (
        event_id,
        subscription_id,
        sent_at
      )
      VALUES (?, ?, ?)
    `).bind(
      event.eventId,
      subscription.id,
      now,
    ).run();

    await db.prepare(`
      UPDATE push_subscriptions
      SET last_used_at = ?, updated_at = ?
      WHERE id = ?
    `).bind(
      now,
      now,
      subscription.id,
    ).run();

    sent++;
  }

  return {
    sent,
    subscriptions: subscriptions.length,
  };
}
