
-- ============================================================
-- AURUM STAGE 8.2 — INTEGRITY CORRECTIONS
--
-- 1. Restore post_media_assets status/post_id consistency
--    lost during migration 0109 table rebuild.
-- 2. Enforce idempotent achievements when source_id is NULL.
--
-- Existing migrations are preserved. This is additive.
-- ============================================================

-- ------------------------------------------------------------
-- 1. SOCIAL MEDIA ASSET INTEGRITY
-- ------------------------------------------------------------

CREATE TRIGGER IF NOT EXISTS trg_post_media_validate_insert
BEFORE INSERT ON post_media_assets
WHEN
  (NEW.status = 'attached' AND NEW.post_id IS NULL)
  OR
  (NEW.status != 'attached' AND NEW.post_id IS NOT NULL)
BEGIN
  SELECT RAISE(
    ABORT,
    'Invalid post media status/post relationship'
  );
END;

CREATE TRIGGER IF NOT EXISTS trg_post_media_validate_update
BEFORE UPDATE OF status, post_id ON post_media_assets
WHEN
  (NEW.status = 'attached' AND NEW.post_id IS NULL)
  OR
  (NEW.status != 'attached' AND NEW.post_id IS NOT NULL)
BEGIN
  SELECT RAISE(
    ABORT,
    'Invalid post media status/post relationship'
  );
END;

-- ------------------------------------------------------------
-- 2. ACHIEVEMENT IDEMPOTENCY
--
-- The existing table UNIQUE constraint handles non-NULL
-- source_id values. SQLite permits multiple NULL values in
-- UNIQUE constraints, so this partial index handles NULL.
-- ------------------------------------------------------------

CREATE UNIQUE INDEX IF NOT EXISTS
  idx_professional_achievements_unique_without_source
ON professional_achievements (
  user_id,
  achievement_key,
  source_type
)
WHERE source_id IS NULL;
