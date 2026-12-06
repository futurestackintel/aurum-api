-- Stage 5.5: Private sponsor media and creator-controlled placements.

CREATE TABLE IF NOT EXISTS challenge_sponsor_assets (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL,
  sponsorship_id TEXT NOT NULL,
  sponsor_user_id TEXT NOT NULL,
  uploaded_by TEXT NOT NULL,

  object_key TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  media_type TEXT NOT NULL
    CHECK (media_type IN ('video', 'image')),
  size_bytes INTEGER NOT NULL
    CHECK (size_bytes > 0),

  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN (
      'pending',
      'approved',
      'rejected',
      'paused',
      'removed'
    )),

  placement_json TEXT NOT NULL DEFAULT '[]'
    CHECK (json_valid(placement_json)),

  reviewed_by TEXT,
  reviewed_at TEXT,
  rejection_reason TEXT,

  impression_count INTEGER NOT NULL DEFAULT 0,
  display_ms INTEGER NOT NULL DEFAULT 0,

  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,

  FOREIGN KEY (challenge_id)
    REFERENCES challenges(id) ON DELETE RESTRICT,
  FOREIGN KEY (sponsorship_id)
    REFERENCES challenge_sponsorships(id) ON DELETE RESTRICT,
  FOREIGN KEY (sponsor_user_id)
    REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY (uploaded_by)
    REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY (reviewed_by)
    REFERENCES users(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_sponsor_assets_challenge_status
ON challenge_sponsor_assets(
  challenge_id,
  status,
  created_at
);

CREATE INDEX IF NOT EXISTS idx_sponsor_assets_sponsorship
ON challenge_sponsor_assets(
  sponsorship_id,
  created_at
);

CREATE INDEX IF NOT EXISTS idx_sponsor_assets_rotation
ON challenge_sponsor_assets(
  challenge_id,
  status,
  impression_count,
  created_at
);

CREATE TABLE IF NOT EXISTS challenge_sponsor_asset_events (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL,
  challenge_id TEXT NOT NULL,
  actor_user_id TEXT,
  event_type TEXT NOT NULL,
  event_json TEXT NOT NULL DEFAULT '{}'
    CHECK (json_valid(event_json)),
  created_at TEXT NOT NULL,

  FOREIGN KEY (asset_id)
    REFERENCES challenge_sponsor_assets(id) ON DELETE RESTRICT,
  FOREIGN KEY (challenge_id)
    REFERENCES challenges(id) ON DELETE RESTRICT,
  FOREIGN KEY (actor_user_id)
    REFERENCES users(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_sponsor_asset_events_asset
ON challenge_sponsor_asset_events(asset_id, created_at);
