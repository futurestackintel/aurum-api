
CREATE TABLE challenge_judge_score_locks (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL
    REFERENCES challenges(id) ON DELETE CASCADE,
  judge_id TEXT
    REFERENCES challenge_judges(id) ON DELETE SET NULL,
  judge_identity_key TEXT NOT NULL,
  locked_by_user_id TEXT REFERENCES users(id),
  score_count INTEGER NOT NULL CHECK (score_count > 0),
  locked_at TEXT NOT NULL,

  UNIQUE (challenge_id, judge_identity_key)
);

CREATE INDEX idx_judge_score_locks_challenge
ON challenge_judge_score_locks(challenge_id);

CREATE TRIGGER prevent_scores_after_judge_lock
BEFORE INSERT ON challenge_judge_scores
WHEN EXISTS (
  SELECT 1
  FROM challenge_judge_score_locks
  WHERE challenge_id = NEW.challenge_id
    AND judge_identity_key = NEW.judge_identity_key
)
BEGIN
  SELECT RAISE(ABORT, 'Judge scores are already locked');
END;

CREATE TRIGGER prevent_judge_score_lock_update
BEFORE UPDATE ON challenge_judge_score_locks
BEGIN
  SELECT RAISE(ABORT, 'Judge score locks are immutable');
END;

CREATE TRIGGER prevent_judge_score_lock_delete
BEFORE DELETE ON challenge_judge_score_locks
BEGIN
  SELECT RAISE(ABORT, 'Judge score locks cannot be deleted');
END;
