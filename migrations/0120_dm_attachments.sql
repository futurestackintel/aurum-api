CREATE TABLE IF NOT EXISTS dm_attachments (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL REFERENCES dm_channels(id) ON DELETE CASCADE,
  uploader_id TEXT NOT NULL REFERENCES users(id),
  message_id TEXT REFERENCES dm_messages(id) ON DELETE SET NULL,
  object_key TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_dm_attachments_channel
ON dm_attachments(channel_id, created_at);

CREATE INDEX IF NOT EXISTS idx_dm_attachments_message
ON dm_attachments(message_id);

CREATE INDEX IF NOT EXISTS idx_dm_attachments_uploader
ON dm_attachments(uploader_id);
