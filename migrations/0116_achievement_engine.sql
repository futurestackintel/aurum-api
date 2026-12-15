PRAGMA foreign_keys = ON;

-- ============================================================
-- AURUM STAGE 8.2
-- ACHIEVEMENT ENGINE
-- ============================================================

INSERT INTO achievement_definitions (
  achievement_key,
  title,
  description,
  category,
  icon_key,
  is_active,
  is_legacy,
  created_at,
  updated_at
)
VALUES

(
  'first_completed_work',
  'First Professional Engagement',
  'Completed your first professional Work engagement on AURUM.',
  'work',
  'briefcase',
  1,
  0,
  datetime('now'),
  datetime('now')
),

(
  'work_completions_5',
  'Five Completed Engagements',
  'Completed five professional Work engagements on AURUM.',
  'work',
  'briefcase-check',
  1,
  0,
  datetime('now'),
  datetime('now')
),

(
  'work_completions_10',
  'Ten Completed Engagements',
  'Completed ten professional Work engagements on AURUM.',
  'work',
  'briefcase-star',
  1,
  0,
  datetime('now'),
  datetime('now')
),

(
  'first_five_star_review',
  'First Five-Star Review',
  'Received your first five-star review for completed Work.',
  'professional',
  'star',
  1,
  0,
  datetime('now'),
  datetime('now')
),

(
  'five_star_reviews_5',
  'Five-Star Reputation',
  'Received five five-star reviews for completed Work.',
  'professional',
  'stars',
  1,
  0,
  datetime('now'),
  datetime('now')
),

(
  'first_verified_skill',
  'First Verified Skill',
  'Had your first professional skill verified by AURUM.',
  'professional',
  'verified',
  1,
  0,
  datetime('now'),
  datetime('now')
),

(
  'verified_skills_5',
  'Multi-Skilled Professional',
  'Had five distinct professional skills verified by AURUM.',
  'professional',
  'skills',
  1,
  0,
  datetime('now'),
  datetime('now')
)

ON CONFLICT(achievement_key) DO UPDATE SET
  title = excluded.title,
  description = excluded.description,
  category = excluded.category,
  icon_key = excluded.icon_key,
  is_active = 1,
  is_legacy = 0,
  updated_at = datetime('now');


-- ============================================================
-- ACHIEVEMENT REVIEW HISTORY
-- Administrative revocation decisions are append-only.
-- ============================================================

CREATE TABLE IF NOT EXISTS achievement_review_history (
  id TEXT PRIMARY KEY,

  achievement_id TEXT NOT NULL
    REFERENCES professional_achievements(id)
    ON DELETE RESTRICT,

  reviewer_id TEXT NOT NULL
    REFERENCES users(id)
    ON DELETE RESTRICT,

  decision TEXT NOT NULL
    CHECK (decision IN ('revoked')),

  decision_note TEXT NOT NULL,

  created_at TEXT NOT NULL,

  CHECK (
    LENGTH(TRIM(decision_note)) BETWEEN 10 AND 2000
  )
);

CREATE INDEX IF NOT EXISTS idx_achievement_review_history
ON achievement_review_history (
  achievement_id,
  created_at DESC
);


CREATE TRIGGER IF NOT EXISTS achievement_review_history_no_update
BEFORE UPDATE ON achievement_review_history
BEGIN
  SELECT RAISE(ABORT, 'Achievement review history is immutable');
END;


CREATE TRIGGER IF NOT EXISTS achievement_review_history_no_delete
BEFORE DELETE ON achievement_review_history
BEGIN
  SELECT RAISE(ABORT, 'Achievement review history is immutable');
END;
