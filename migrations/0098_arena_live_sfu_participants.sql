-- AURUM Live SFU participant and stage foundation.
-- Stream sessions remain supported independently.

CREATE TABLE arena_live_sfu_participants (
  id TEXT PRIMARY KEY,

  live_session_id TEXT NOT NULL
    REFERENCES arena_live_sessions(id) ON DELETE CASCADE,

  user_id TEXT NOT NULL
    REFERENCES users(id) ON DELETE RESTRICT,

  role TEXT NOT NULL
    CHECK (role IN (
      'host',
      'spotlight',
      'duel_competitor',
      'viewer'
    )),

  status TEXT NOT NULL DEFAULT 'invited'
    CHECK (status IN (
      'invited',
      'accepted',
      'active',
      'declined',
      'removed',
      'left'
    )),

  -- Spotlight uses slot 1.
  -- Duel competitors use slots 1 and 2.
  stage_slot INTEGER
    CHECK (stage_slot IS NULL OR stage_slot IN (1, 2)),

  invited_by_user_id TEXT
    REFERENCES users(id) ON DELETE SET NULL,

  producer_session_id TEXT,
  consumer_session_id TEXT,

  camera_track_name TEXT,
  audio_track_name TEXT,

  invited_at TEXT,
  responded_at TEXT,
  joined_at TEXT,
  left_at TEXT,

  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,

  UNIQUE (live_session_id, user_id)
);

CREATE INDEX idx_arena_live_sfu_participants_session
ON arena_live_sfu_participants(
  live_session_id,
  status,
  created_at
);

CREATE INDEX idx_arena_live_sfu_participants_user
ON arena_live_sfu_participants(
  user_id,
  status,
  created_at DESC
);

CREATE INDEX idx_arena_live_sfu_participants_stage
ON arena_live_sfu_participants(
  live_session_id,
  stage_slot,
  status
);

-- A stage position can only be occupied by one accepted
-- or active participant at a time.
CREATE UNIQUE INDEX idx_arena_live_sfu_unique_stage_slot
ON arena_live_sfu_participants(
  live_session_id,
  stage_slot
)
WHERE stage_slot IS NOT NULL
AND status IN ('accepted', 'active');

-- A Live Session can have only one active host record.
CREATE UNIQUE INDEX idx_arena_live_sfu_unique_host
ON arena_live_sfu_participants(live_session_id)
WHERE role = 'host'
AND status IN ('accepted', 'active');
