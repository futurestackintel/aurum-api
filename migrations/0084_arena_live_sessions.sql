
-- AURUM Stage 5.5
-- Shared Live Session foundation.
-- Live sessions are independent of Challenge and Duel lifecycles.
-- Recording is disabled for the first release.

CREATE TABLE arena_live_sessions (
  id TEXT PRIMARY KEY,

  context_type TEXT NOT NULL
    CHECK (context_type IN ('challenge', 'duel')),

  challenge_id TEXT
    REFERENCES challenges(id) ON DELETE RESTRICT,

  duel_id TEXT
    REFERENCES duels(id) ON DELETE RESTRICT,

  creator_id TEXT NOT NULL
    REFERENCES users(id) ON DELETE RESTRICT,

  provider TEXT NOT NULL
    CHECK (provider IN ('cloudflare_stream')),

  provider_input_uid TEXT NOT NULL UNIQUE,

  status TEXT NOT NULL DEFAULT 'ready'
    CHECK (status IN (
      'ready',
      'live',
      'ended',
      'cancelled',
      'failed'
    )),

  recording_status TEXT NOT NULL DEFAULT 'disabled'
    CHECK (recording_status IN (
      'disabled',
      'pending',
      'recording',
      'available',
      'failed'
    )),

  playback_url TEXT NOT NULL,

  started_at TEXT,
  ended_at TEXT,

  failure_reason TEXT,

  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,

  CHECK (
    (
      context_type = 'challenge'
      AND challenge_id IS NOT NULL
      AND duel_id IS NULL
    )
    OR
    (
      context_type = 'duel'
      AND duel_id IS NOT NULL
      AND challenge_id IS NULL
    )
  )
);

CREATE INDEX idx_arena_live_sessions_challenge
ON arena_live_sessions(challenge_id, status, created_at DESC);

CREATE INDEX idx_arena_live_sessions_duel
ON arena_live_sessions(duel_id, status, created_at DESC);

CREATE INDEX idx_arena_live_sessions_creator
ON arena_live_sessions(creator_id, created_at DESC);

CREATE INDEX idx_arena_live_sessions_status
ON arena_live_sessions(status, created_at DESC);

-- Prevent multiple simultaneously active sessions
-- for the same Challenge or Duel.
CREATE UNIQUE INDEX idx_arena_live_one_active_challenge
ON arena_live_sessions(challenge_id)
WHERE challenge_id IS NOT NULL
AND status IN ('ready', 'live');

CREATE UNIQUE INDEX idx_arena_live_one_active_duel
ON arena_live_sessions(duel_id)
WHERE duel_id IS NOT NULL
AND status IN ('ready', 'live');
