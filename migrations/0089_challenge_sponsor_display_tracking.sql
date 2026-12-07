CREATE TABLE IF NOT EXISTS challenge_sponsor_display_events (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL,
  display_event_id TEXT NOT NULL,
  duration_ms INTEGER NOT NULL
    CHECK (duration_ms BETWEEN 1000 AND 10000),
  created_at TEXT NOT NULL,

  UNIQUE(asset_id, display_event_id),

  FOREIGN KEY (asset_id)
    REFERENCES challenge_sponsor_assets(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_sponsor_display_events_asset
ON challenge_sponsor_display_events(asset_id, created_at);
