-- AURUM Stage 5.5
-- Track Cloudflare Live Input connection state and idempotent webhook events.

ALTER TABLE arena_live_sessions
ADD COLUMN provider_connection_status TEXT NOT NULL DEFAULT 'unknown'
CHECK (
  provider_connection_status IN (
    'unknown',
    'connected',
    'disconnected',
    'errored'
  )
);

ALTER TABLE arena_live_sessions
ADD COLUMN provider_last_event_at TEXT;

ALTER TABLE arena_live_sessions
ADD COLUMN provider_last_event_type TEXT;

ALTER TABLE arena_live_sessions
ADD COLUMN provider_error_code TEXT;

CREATE TABLE arena_live_provider_events (
  id TEXT PRIMARY KEY,

  provider_event_key TEXT NOT NULL UNIQUE,

  live_session_id TEXT NOT NULL
    REFERENCES arena_live_sessions(id) ON DELETE RESTRICT,

  provider_input_uid TEXT NOT NULL,

  event_type TEXT NOT NULL
    CHECK (
      event_type IN (
        'live_input.connected',
        'live_input.disconnected',
        'live_input.errored'
      )
    ),

  event_at TEXT NOT NULL,

  processing_status TEXT NOT NULL DEFAULT 'received'
    CHECK (
      processing_status IN (
        'received',
        'processing',
        'processed',
        'failed'
      )
    ),

  attempt_count INTEGER NOT NULL DEFAULT 0,

  processing_started_at TEXT,
  processed_at TEXT,
  last_error TEXT,

  created_at TEXT NOT NULL
);

CREATE INDEX idx_arena_live_provider_events_session
ON arena_live_provider_events(live_session_id, created_at DESC);

CREATE INDEX idx_arena_live_provider_events_status
ON arena_live_provider_events(processing_status, created_at);
