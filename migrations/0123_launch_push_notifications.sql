-- ============================================================
-- AURUM LAUNCH NOTIFICATION SYSTEM
-- Migration 0123
-- ============================================================

-- 1. Expand notification types without losing existing records.

CREATE TABLE notifications_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,

  type TEXT NOT NULL CHECK (type IN (
    'tip_received',
    'challenge_won',
    'challenge_joined',
    'challenge_ending_soon',
    'challenge_submission_received',
    'challenge_cancelled',
    'challenge_funding_expired',
    'challenge_funding_deadline_changed',
    'challenge_opened',
    'challenge_sponsorship_proposed',
    'challenge_sponsorship_accepted',
    'challenge_sponsorship_funded',
    'challenge_second_place',
    'challenge_third_place',

    'duel_received',
    'duel_accepted',
    'duel_result',
    'duel_announced',

    'post_reacted',
    'post_tipped',
    'post_commented',

    'badge_awarded',
    'credential_verified',
    'credential_rejected',
    'credential_revoked',
    'achievement_awarded',

    'league_promoted',
    'league_demoted',

    'stake_verified',
    'stake_disputed',
    'stake_forfeited',

    'room_invited',
    'subscription_renewal',
    'system_alert',

    'crew_promoted',
    'crew_demoted',
    'crew_kicked',
    'crew_mention',
    'crew_invite',
    'crew_join_request',

    'dm_received',
    'message_reaction',

    'new_follower',
    'connection_request',
    'connection_accepted',

    'deposit_completed',
    'withdrawal_completed'
  )),

  title TEXT NOT NULL,
  body TEXT NOT NULL,
  action_url TEXT,
  metadata TEXT,

  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (
    strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
  ),

  read_at TEXT,

  source_event_id TEXT
    REFERENCES domain_events(event_id)
    ON DELETE RESTRICT
);

INSERT INTO notifications_new (
  id,
  user_id,
  type,
  title,
  body,
  action_url,
  metadata,
  is_read,
  created_at,
  read_at,
  source_event_id
)
SELECT
  id,
  user_id,
  type,
  title,
  body,
  action_url,
  metadata,
  is_read,
  created_at,
  read_at,
  source_event_id
FROM notifications;

DROP TABLE notifications;

ALTER TABLE notifications_new RENAME TO notifications;

CREATE INDEX idx_notifications_user_unread
ON notifications(user_id, created_at DESC)
WHERE is_read = 0;

CREATE INDEX idx_notifications_user_all
ON notifications(user_id, created_at DESC);

CREATE UNIQUE INDEX idx_notifications_event_recipient
ON notifications(source_event_id, user_id)
WHERE source_event_id IS NOT NULL;


-- 2. Push notification subscriptions.

CREATE TABLE push_subscriptions (
  id TEXT PRIMARY KEY,

  user_id TEXT NOT NULL
    REFERENCES users(id)
    ON DELETE CASCADE,

  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,

  expiration_time INTEGER,
  user_agent TEXT,

  last_used_at TEXT,

  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_push_subscriptions_user
ON push_subscriptions(user_id);


-- 3. Independent push notification preferences.

CREATE TABLE push_notification_preferences (
  user_id TEXT PRIMARY KEY
    REFERENCES users(id)
    ON DELETE CASCADE,

  enabled INTEGER NOT NULL DEFAULT 0
    CHECK (enabled IN (0, 1)),

  social INTEGER NOT NULL DEFAULT 1,
  challenges INTEGER NOT NULL DEFAULT 1,
  duels INTEGER NOT NULL DEFAULT 1,
  recognition INTEGER NOT NULL DEFAULT 1,
  leagues INTEGER NOT NULL DEFAULT 1,
  messages INTEGER NOT NULL DEFAULT 1,
  crews INTEGER NOT NULL DEFAULT 1,
  wallet INTEGER NOT NULL DEFAULT 1,
  tips INTEGER NOT NULL DEFAULT 1,
  system INTEGER NOT NULL DEFAULT 1,

  updated_at TEXT NOT NULL
);


-- 4. Track successful push deliveries per event and device.

CREATE TABLE push_notification_deliveries (
  event_id TEXT NOT NULL
    REFERENCES domain_events(event_id)
    ON DELETE RESTRICT,

  subscription_id TEXT NOT NULL
    REFERENCES push_subscriptions(id)
    ON DELETE CASCADE,

  sent_at TEXT NOT NULL,

  PRIMARY KEY (event_id, subscription_id)
);

CREATE INDEX idx_push_deliveries_event
ON push_notification_deliveries(event_id);
