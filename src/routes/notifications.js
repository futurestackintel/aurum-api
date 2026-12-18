// Authenticated notification routes.

import {
  getNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
  getNotificationPreferences,
  getNotificationCategories,
  NOTIFICATION_CATEGORIES,
} from '../services/notifications.js';

import { requireAuth } from '../middleware/auth.js';
import {
  isAllowedPushEndpoint,
} from '../services/pushNotifications.js';

const PUSH_CATEGORY_FIELDS = [
  'social',
  'challenges',
  'duels',
  'recognition',
  'leagues',
  'messages',
  'crews',
  'wallet',
  'tips',
  'system',
];

const PUSH_SETTING_FIELDS = [
  'enabled',
  ...PUSH_CATEGORY_FIELDS,
];

const DEFAULT_PUSH_PREFERENCES = {
  enabled: 0,
  social: 1,
  challenges: 1,
  duels: 1,
  recognition: 1,
  leagues: 1,
  messages: 1,
  crews: 1,
  wallet: 1,
  tips: 1,
  system: 1,
};


function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function validInteger(value, fallback, min, max) {
  if (value === null) return fallback;
  if (!/^\d+$/.test(value)) return null;

  const number = Number(value);

  if (!Number.isSafeInteger(number) || number < min || number > max) {
    return null;
  }

  return number;
}

export async function handleNotificationRoutes(pathname, method, request, env) {
  if (!pathname.startsWith('/api/notifications')) return null;

  const user = await requireAuth(request, env);
  if (user.error) return jsonResponse({ error: user.error }, 401);

  const dbUser = await env.DB
    .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
    .bind(user.id)
    .first();

  if (!dbUser) return jsonResponse({ error: 'User not found' }, 404);

  const url = new URL(request.url);

  if (pathname === '/api/notifications' && method === 'GET') {
    const limit = validInteger(url.searchParams.get('limit'), 30, 1, 50);
    const offset = validInteger(url.searchParams.get('offset'), 0, 0, 1000000);
    const status = url.searchParams.get('status') || 'all';
    const type = url.searchParams.get('type') || null;
	const category = url.searchParams.get('category') || null;

    if (limit === null || offset === null) {
      return jsonResponse({ error: 'Invalid pagination parameters' }, 400);
    }

    if (!['all', 'read', 'unread'].includes(status)) {
      return jsonResponse({ error: 'Invalid notification status filter' }, 400);
    }

    if (
      type !== null &&
      !/^[a-z][a-z0-9_]{0,49}$/.test(type)
    ) {
      return jsonResponse({ error: 'Invalid notification type' }, 400);
    }

	  if (
  category !== null &&
  !NOTIFICATION_CATEGORIES.some((item) => item.id === category)
) {
  return jsonResponse({ error: 'Invalid notification category' }, 400);
}

    const notifications = await getNotifications(
      dbUser.id,
      env,
	{ limit, offset, status, type, category },
	);

    return jsonResponse({
      notifications,
      pagination: { limit, offset },
      filters: { status, type, category },
    });
  }

	  // PUSH SETTINGS

  if (
    pathname === '/api/notifications/push' &&
    method === 'GET'
  ) {
    const preferences = await env.DB.prepare(`
      SELECT *
      FROM push_notification_preferences
      WHERE user_id = ?
    `).bind(dbUser.id).first();

    const subscriptionCount = await env.DB.prepare(`
      SELECT COUNT(*) AS count
      FROM push_subscriptions
      WHERE user_id = ?
    `).bind(dbUser.id).first();

    const configured = !!(
      env.VAPID_PUBLIC_KEY &&
      env.VAPID_PRIVATE_KEY &&
      env.VAPID_SUBJECT
    );

    return jsonResponse({
      configured,
      publicKey: configured
        ? env.VAPID_PUBLIC_KEY
        : null,
      preferences: preferences || DEFAULT_PUSH_PREFERENCES,
      subscriptionCount: subscriptionCount?.count || 0,
    });
  }


  // SAVE PUSH PREFERENCES

  if (
    pathname === '/api/notifications/push/preferences' &&
    method === 'PATCH'
  ) {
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

    if (!fields.length) {
      return jsonResponse({ error: 'No preferences provided' }, 400);
    }

    for (const field of fields) {
      if (!PUSH_SETTING_FIELDS.includes(field)) {
        return jsonResponse({
          error: `Unsupported push preference: ${field}`,
        }, 400);
      }

      if (typeof body[field] !== 'boolean') {
        return jsonResponse({
          error: `${field} must be a boolean`,
        }, 400);
      }
    }

    const existing = await env.DB.prepare(`
      SELECT *
      FROM push_notification_preferences
      WHERE user_id = ?
    `).bind(dbUser.id).first();

    const merged = {
      ...DEFAULT_PUSH_PREFERENCES,
      ...(existing || {}),
      ...Object.fromEntries(
        fields.map(field => [
          field,
          body[field] ? 1 : 0,
        ]),
      ),
    };

    if (merged.enabled) {
      const count = await env.DB.prepare(`
        SELECT COUNT(*) AS count
        FROM push_subscriptions
        WHERE user_id = ?
      `).bind(dbUser.id).first();

      if (
        !env.VAPID_PUBLIC_KEY ||
        !env.VAPID_PRIVATE_KEY ||
        !env.VAPID_SUBJECT ||
        !count?.count
      ) {
        return jsonResponse({
          error: 'Enable push notifications on at least one device first.',
        }, 400);
      }
    }

    const now = new Date().toISOString();

    const columns = [
      'user_id',
      ...PUSH_SETTING_FIELDS,
      'updated_at',
    ];

    const values = [
      dbUser.id,
      ...PUSH_SETTING_FIELDS.map(field => merged[field]),
      now,
    ];

    const updates = PUSH_SETTING_FIELDS.map(
      field => `${field} = excluded.${field}`
    );

    updates.push('updated_at = excluded.updated_at');

    await env.DB.prepare(`
      INSERT INTO push_notification_preferences (
        ${columns.join(', ')}
      )
      VALUES (${columns.map(() => '?').join(', ')})
      ON CONFLICT(user_id)
      DO UPDATE SET ${updates.join(', ')}
    `).bind(...values).run();

    return jsonResponse({
      updated: true,
      preferences: merged,
    });
  }


  // REGISTER A DEVICE

  if (
    pathname === '/api/notifications/push/subscriptions' &&
    method === 'POST'
  ) {
    if (
      !env.VAPID_PUBLIC_KEY ||
      !env.VAPID_PRIVATE_KEY ||
      !env.VAPID_SUBJECT
    ) {
      return jsonResponse({
        error: 'Push notifications are not configured.',
      }, 503);
    }

    let body;

    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON body' }, 400);
    }

    const endpoint = body?.endpoint;
    const p256dh = body?.keys?.p256dh;
    const auth = body?.keys?.auth;

    if (
      typeof endpoint !== 'string' ||
      endpoint.length > 4096 ||
      !isAllowedPushEndpoint(endpoint) ||
      typeof p256dh !== 'string' ||
      !/^[A-Za-z0-9_-]{20,200}$/.test(p256dh) ||
      typeof auth !== 'string' ||
      !/^[A-Za-z0-9_-]{16,100}$/.test(auth)
    ) {
      return jsonResponse({
        error: 'Invalid push subscription.',
      }, 400);
    }

    const existing = await env.DB.prepare(`
      SELECT id
      FROM push_subscriptions
      WHERE endpoint = ?
    `).bind(endpoint).first();

    if (!existing) {
      const count = await env.DB.prepare(`
        SELECT COUNT(*) AS count
        FROM push_subscriptions
        WHERE user_id = ?
      `).bind(dbUser.id).first();

      if (count?.count >= 10) {
        return jsonResponse({
          error: 'Maximum of 10 registered devices reached.',
        }, 400);
      }
    }

    const expirationTime =
      body.expirationTime === null ||
      body.expirationTime === undefined
        ? null
        : Number(body.expirationTime);

    if (
      expirationTime !== null &&
      (!Number.isSafeInteger(expirationTime) || expirationTime < 0)
    ) {
      return jsonResponse({
        error: 'Invalid subscription expiration.',
      }, 400);
    }

    const now = new Date().toISOString();

    await env.DB.prepare(`
      INSERT INTO push_subscriptions (
        id,
        user_id,
        endpoint,
        p256dh,
        auth,
        expiration_time,
        user_agent,
        created_at,
        updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(endpoint)
      DO UPDATE SET
        user_id = excluded.user_id,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        expiration_time = excluded.expiration_time,
        user_agent = excluded.user_agent,
        updated_at = excluded.updated_at
    `).bind(
      crypto.randomUUID(),
      dbUser.id,
      endpoint,
      p256dh,
      auth,
      expirationTime,
      (request.headers.get('User-Agent') || '').slice(0, 300),
      now,
      now,
    ).run();

    const count = await env.DB.prepare(`
      SELECT COUNT(*) AS count
      FROM push_subscriptions
      WHERE user_id = ?
    `).bind(dbUser.id).first();

    return jsonResponse({
      registered: true,
      subscriptionCount: count?.count || 0,
    });
  }


  // REMOVE A DEVICE

  if (
    pathname === '/api/notifications/push/subscriptions' &&
    method === 'DELETE'
  ) {
    let body;

    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON body' }, 400);
    }

    if (
      typeof body?.endpoint !== 'string' ||
      !isAllowedPushEndpoint(body.endpoint)
    ) {
      return jsonResponse({
        error: 'Invalid push endpoint.',
      }, 400);
    }

    await env.DB.prepare(`
      DELETE FROM push_subscriptions
      WHERE user_id = ?
        AND endpoint = ?
    `).bind(
      dbUser.id,
      body.endpoint,
    ).run();

    const count = await env.DB.prepare(`
      SELECT COUNT(*) AS count
      FROM push_subscriptions
      WHERE user_id = ?
    `).bind(dbUser.id).first();

    if (!count?.count) {
      await env.DB.prepare(`
        UPDATE push_notification_preferences
        SET enabled = 0, updated_at = ?
        WHERE user_id = ?
      `).bind(
        new Date().toISOString(),
        dbUser.id,
      ).run();
    }

    return jsonResponse({
      removed: true,
      subscriptionCount: count?.count || 0,
    });
  }

  if (pathname === '/api/notifications/unread-count' && method === 'GET') {
    const type = url.searchParams.get('type') || null;

    if (
      type !== null &&
      !/^[a-z][a-z0-9_]{0,49}$/.test(type)
    ) {
      return jsonResponse({ error: 'Invalid notification type' }, 400);
    }

    const count = await getUnreadCount(dbUser.id, env, type);
    return jsonResponse({ count });
  }

  if (pathname === '/api/notifications/preferences' && method === 'GET') {
    const preferences = await getNotificationPreferences(dbUser.id, env);
    return jsonResponse({ preferences });
  }

	  if (pathname === '/api/notifications/categories' && method === 'GET') {
    const categories = await getNotificationCategories(dbUser.id, env);
    return jsonResponse({ categories });
  }

  const readMatch = pathname.match(/^\/api\/notifications\/([^/]+)\/read$/);

  if (readMatch && method === 'PATCH') {
    try {
      const result = await markAsRead(readMatch[1], dbUser.id, env);
      return jsonResponse(result);
    } catch (err) {
      return jsonResponse({ error: err.message }, 404);
    }
  }

  if (pathname === '/api/notifications/read-all' && method === 'PATCH') {
    const result = await markAllAsRead(dbUser.id, env);
    return jsonResponse(result);
  }

  return null;
}
