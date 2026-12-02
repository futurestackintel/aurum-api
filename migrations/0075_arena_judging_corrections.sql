
-- Stage 5.3: Auditable judging correction requests and approved amendments.
-- Original judge scores, locks and creator approvals remain unchanged.

CREATE TABLE challenge_judging_correction_cases (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL
    REFERENCES challenges(id) ON DELETE CASCADE,

  correction_type TEXT NOT NULL
    CHECK (correction_type IN ('score', 'result')),

  target_entry_id TEXT
    REFERENCES challenge_entries(id),
  target_score_id TEXT
    REFERENCES challenge_judge_scores(id),

  original_value_json TEXT NOT NULL
    CHECK (json_valid(original_value_json)),
  proposed_value_json TEXT NOT NULL
    CHECK (json_valid(proposed_value_json)),

  reason TEXT NOT NULL
    CHECK (length(trim(reason)) >= 20),
  evidence_urls_json TEXT NOT NULL DEFAULT '[]'
    CHECK (json_valid(evidence_urls_json)),

  requested_by_user_id TEXT REFERENCES users(id),
  requested_by_judge_id TEXT REFERENCES challenge_judges(id),
  requester_identity_key TEXT NOT NULL,

  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),

  created_at TEXT NOT NULL
);

CREATE INDEX idx_judging_correction_cases_challenge
ON challenge_judging_correction_cases(challenge_id, created_at);

CREATE INDEX idx_judging_correction_cases_status
ON challenge_judging_correction_cases(status, created_at);

CREATE TABLE challenge_judging_correction_decisions (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL UNIQUE
    REFERENCES challenge_judging_correction_cases(id),
  decision TEXT NOT NULL
    CHECK (decision IN ('approved', 'rejected')),
  reviewed_by_admin_id TEXT NOT NULL REFERENCES users(id),
  review_reason TEXT NOT NULL
    CHECK (length(trim(review_reason)) >= 20),
  reviewed_at TEXT NOT NULL
);

CREATE TABLE challenge_judging_score_amendments (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL UNIQUE
    REFERENCES challenge_judging_correction_cases(id),
  challenge_id TEXT NOT NULL
    REFERENCES challenges(id) ON DELETE CASCADE,
  entry_id TEXT NOT NULL
    REFERENCES challenge_entries(id),
  score_id TEXT NOT NULL
    REFERENCES challenge_judge_scores(id),
  original_score REAL NOT NULL,
  amended_score REAL NOT NULL
    CHECK (amended_score >= 0 AND amended_score <= 100),
  approved_by_admin_id TEXT NOT NULL REFERENCES users(id),
  approved_at TEXT NOT NULL
);

CREATE TABLE challenge_judging_result_amendments (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL UNIQUE
    REFERENCES challenge_judging_correction_cases(id),
  challenge_id TEXT NOT NULL
    REFERENCES challenges(id) ON DELETE CASCADE,
  original_winner_entry_id TEXT NOT NULL
    REFERENCES challenge_entries(id),
  amended_winner_entry_id TEXT NOT NULL
    REFERENCES challenge_entries(id),
  amended_winner_user_id TEXT NOT NULL
    REFERENCES users(id),
  approved_by_admin_id TEXT NOT NULL REFERENCES users(id),
  approved_at TEXT NOT NULL
);

-- Correction decisions and amendments are permanent records.
CREATE TRIGGER prevent_judging_correction_decision_update
BEFORE UPDATE ON challenge_judging_correction_decisions
BEGIN
  SELECT RAISE(ABORT, 'Judging correction decisions are immutable');
END;

CREATE TRIGGER prevent_judging_correction_decision_delete
BEFORE DELETE ON challenge_judging_correction_decisions
BEGIN
  SELECT RAISE(ABORT, 'Judging correction decisions cannot be deleted');
END;

CREATE TRIGGER prevent_judging_score_amendment_update
BEFORE UPDATE ON challenge_judging_score_amendments
BEGIN
  SELECT RAISE(ABORT, 'Judging score amendments are immutable');
END;

CREATE TRIGGER prevent_judging_score_amendment_delete
BEFORE DELETE ON challenge_judging_score_amendments
BEGIN
  SELECT RAISE(ABORT, 'Judging score amendments cannot be deleted');
END;

CREATE TRIGGER prevent_judging_result_amendment_update
BEFORE UPDATE ON challenge_judging_result_amendments
BEGIN
  SELECT RAISE(ABORT, 'Judging result amendments are immutable');
END;

CREATE TRIGGER prevent_judging_result_amendment_delete
BEFORE DELETE ON challenge_judging_result_amendments
BEGIN
  SELECT RAISE(ABORT, 'Judging result amendments cannot be deleted');
END;
