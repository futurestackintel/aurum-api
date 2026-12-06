CREATE TABLE IF NOT EXISTS challenge_sponsor_impressions (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL,
  challenge_id TEXT NOT NULL,
  impression_key TEXT NOT NULL,
  created_at TEXT NOT NULL,

  UNIQUE(asset_id, impression_key),

  FOREIGN KEY (asset_id)
    REFERENCES challenge_sponsor_assets(id) ON DELETE RESTRICT,
  FOREIGN KEY (challenge_id)
    REFERENCES challenges(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_sponsor_impressions_asset
ON challenge_sponsor_impressions(asset_id, created_at);
