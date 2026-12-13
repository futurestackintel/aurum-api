-- ============================================================
-- AURUM STAGE 7.3
-- Social media cleanup claim protection
-- ============================================================

ALTER TABLE post_media_assets
ADD COLUMN cleanup_claimed_at TEXT;

CREATE INDEX IF NOT EXISTS idx_post_media_cleanup_claims
ON post_media_assets(
  cleanup_claimed_at,
  storage_deleted_at,
  status
);
