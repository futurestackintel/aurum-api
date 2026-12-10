-- AURUM Live SFU viewer subscription connections.
-- A viewer can have a separate receiving connection
-- without overwriting participant publishing records.

CREATE TABLE arena_live_sfu_subscriptions (
  id TEXT PRIMARY KEY,

  live_session_id TEXT NOT NULL
    REFERENCES arena_live_sessions(id) ON DELETE CASCADE,

  user_id TEXT NOT NULL
    REFERENCES users(id) ON DELETE RESTRICT,

  sfu_session_id TEXT NOT NULL UNIQUE,

  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'active', 'closed')),

  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,

  UNIQUE (id, live_session_id, user_id)
);

CREATE INDEX idx_arena_live_sfu_subscriptions_session
ON arena_live_sfu_subscriptions(
  live_session_id,
  status,
  created_at
);

CREATE INDEX idx_arena_live_sfu_subscriptions_user
ON arena_live_sfu_subscriptions(
  user_id,
  status,
  created_at DESC
);
