CREATE TABLE IF NOT EXISTS dm_ws_tickets (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  channel_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_dm_ws_tickets_expiry
ON dm_ws_tickets(expires_at);

CREATE INDEX IF NOT EXISTS idx_dm_ws_tickets_channel
ON dm_ws_tickets(channel_id, user_id);
