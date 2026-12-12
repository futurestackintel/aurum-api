-- ============================================================
-- AURUM STAGE 7.3
-- Fix social media asset deletion relationship
--
-- Preserve media records when their parent post is hard-deleted.
-- Mark the media as removed so it cannot be delivered.
-- ============================================================

ALTER TABLE post_media_assets
RENAME TO post_media_assets_old;

CREATE TABLE post_media_assets (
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
  updated_at TEXT NOT NULL
);

INSERT INTO post_media_assets (
  id,
  owner_id,
  post_id,
  object_key,
  original_name,
  mime_type,
  media_type,
  size_bytes,
  status,
  created_at,
  updated_at
)
SELECT
  id,
  owner_id,
  post_id,
  object_key,
  original_name,
  mime_type,
  media_type,
  size_bytes,
  status,
  created_at,
  updated_at
FROM post_media_assets_old;

DROP TABLE post_media_assets_old;

CREATE INDEX IF NOT EXISTS idx_post_media_owner_status
ON post_media_assets(owner_id, status, created_at);

CREATE INDEX IF NOT EXISTS idx_post_media_post_status
ON post_media_assets(post_id, status);

CREATE INDEX IF NOT EXISTS idx_post_media_cleanup
ON post_media_assets(status, created_at);

-- When a post is hard-deleted, its attached media becomes
-- inaccessible and is marked for storage cleanup.

CREATE TRIGGER IF NOT EXISTS trg_post_media_post_deleted
AFTER UPDATE OF post_id ON post_media_assets
WHEN OLD.post_id IS NOT NULL
  AND NEW.post_id IS NULL
  AND OLD.status = 'attached'
BEGIN
  UPDATE post_media_assets
  SET status = 'removed',
      updated_at = datetime('now')
  WHERE id = NEW.id;
END;
