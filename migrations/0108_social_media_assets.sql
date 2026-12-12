-- ============================================================
-- AURUM STAGE 7.3
-- General social media assets
--
-- Sponsor media remains separate.
-- All general media is stored in the private AURUM_MEDIA bucket.
-- ============================================================

CREATE TABLE IF NOT EXISTS post_media_assets (
  id TEXT PRIMARY KEY,

  owner_id TEXT NOT NULL
    REFERENCES users(id) ON DELETE CASCADE,

  post_id TEXT
    REFERENCES posts(id) ON DELETE SET NULL,

  object_key TEXT NOT NULL UNIQUE,

  original_name TEXT NOT NULL,

  mime_type TEXT NOT NULL
    CHECK (
      mime_type IN (
        'image/jpeg',
        'image/png',
        'image/webp',
        'video/mp4',
        'video/webm'
      )
    ),

  media_type TEXT NOT NULL
    CHECK (media_type IN ('image', 'video')),

  size_bytes INTEGER NOT NULL
    CHECK (size_bytes > 0),

  status TEXT NOT NULL DEFAULT 'uploaded'
    CHECK (
      status IN (
        'uploaded',
        'attached',
        'removed'
      )
    ),

  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,

  CHECK (
    (status = 'attached' AND post_id IS NOT NULL)
    OR
    (status != 'attached' AND post_id IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_post_media_owner_status
ON post_media_assets(owner_id, status, created_at);

CREATE INDEX IF NOT EXISTS idx_post_media_post_status
ON post_media_assets(post_id, status);

CREATE INDEX IF NOT EXISTS idx_post_media_cleanup
ON post_media_assets(status, created_at);
