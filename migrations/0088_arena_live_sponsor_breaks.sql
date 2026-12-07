-- Stage 5.5: Durable, host-controlled sponsor intermission playback.

CREATE TABLE arena_live_sponsor_breaks (
  id TEXT PRIMARY KEY,
  live_session_id TEXT NOT NULL
    REFERENCES arena_live_sessions(id) ON DELETE RESTRICT,
  challenge_id TEXT NOT NULL
    REFERENCES challenges(id) ON DELETE RESTRICT,
  asset_id TEXT NOT NULL
    REFERENCES challenge_sponsor_assets(id) ON DELETE RESTRICT,
  started_by TEXT NOT NULL
    REFERENCES users(id) ON DELETE RESTRICT,

  status TEXT NOT NULL DEFAULT 'playing'
    CHECK (status IN ('playing', 'ended', 'cancelled')),

  duration_seconds INTEGER NOT NULL
    CHECK (duration_seconds BETWEEN 5 AND 300),

  started_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  ended_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX idx_arena_live_one_sponsor_break
ON arena_live_sponsor_breaks(live_session_id)
WHERE status = 'playing';

CREATE INDEX idx_arena_live_sponsor_break_history
ON arena_live_sponsor_breaks(live_session_id, created_at DESC);

CREATE INDEX idx_arena_live_sponsor_break_challenge
ON arena_live_sponsor_breaks(challenge_id, created_at DESC);
