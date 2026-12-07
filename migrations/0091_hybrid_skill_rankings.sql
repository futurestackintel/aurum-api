
-- Stage 5.6 Task 2: Hybrid skill rankings

CREATE TABLE skill_evidence (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  skill_key TEXT NOT NULL,
  skill_name TEXT NOT NULL,
  evidence_type TEXT NOT NULL
    CHECK (evidence_type IN ('work_sample', 'credential')),
  title TEXT NOT NULL,
  evidence_url TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'verified', 'rejected')),
  submitted_at TEXT NOT NULL,
  reviewed_at TEXT,
  reviewed_by TEXT,
  review_note TEXT
);

CREATE INDEX idx_skill_evidence_review
ON skill_evidence(status, submitted_at DESC);

CREATE INDEX idx_skill_evidence_user_skill
ON skill_evidence(user_id, skill_key, status);

CREATE TABLE skill_competition_results (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL
    REFERENCES challenges(id) ON DELETE RESTRICT,
  user_id TEXT NOT NULL
    REFERENCES users(id) ON DELETE RESTRICT,
  skill_key TEXT NOT NULL,
  skill_name TEXT NOT NULL,
  place INTEGER NOT NULL CHECK (place >= 1),
  final_score REAL,
  awarded_at TEXT NOT NULL,
  UNIQUE(challenge_id, user_id, skill_key)
);

CREATE INDEX idx_skill_competition_ranking
ON skill_competition_results(skill_key, place, user_id);

CREATE TRIGGER prevent_skill_competition_result_update
BEFORE UPDATE ON skill_competition_results
BEGIN
  SELECT RAISE(ABORT, 'Skill competition results are immutable');
END;

CREATE TRIGGER prevent_skill_competition_result_delete
BEFORE DELETE ON skill_competition_results
BEGIN
  SELECT RAISE(ABORT, 'Skill competition results cannot be deleted');
END;
