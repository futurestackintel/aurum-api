-- ============================================================
-- AURUM STAGE 7.3
-- Social media storage lifecycle and cleanup tracking
-- ============================================================

ALTER TABLE post_media_assets
ADD COLUMN cleanup_attempts INTEGER NOT NULL DEFAULT 0;

ALTER TABLE post_media_assets
ADD COLUMN cleanup_after TEXT;

ALTER TABLE post_media_assets
ADD COLUMN storage_deleted_at TEXT;

CREATE INDEX IF NOT EXISTS idx_post_media_cleanup_queue
ON post_media_assets(
  status,
  storage_deleted_at,
  cleanup_after,
  created_at
);
