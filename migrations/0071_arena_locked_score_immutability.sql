-- Prevent changes to evaluations after a judge has locked them.

CREATE TRIGGER prevent_locked_judge_score_update
BEFORE UPDATE ON challenge_judge_scores
WHEN EXISTS (
  SELECT 1
  FROM challenge_judge_score_locks
  WHERE challenge_id = OLD.challenge_id
    AND judge_identity_key = OLD.judge_identity_key
)
BEGIN
  SELECT RAISE(ABORT, 'Judge scores are already locked');
END;

CREATE TRIGGER prevent_locked_judge_score_delete
BEFORE DELETE ON challenge_judge_scores
WHEN EXISTS (
  SELECT 1
  FROM challenge_judge_score_locks
  WHERE challenge_id = OLD.challenge_id
    AND judge_identity_key = OLD.judge_identity_key
)
BEGIN
  SELECT RAISE(ABORT, 'Locked judge scores cannot be deleted');
END;
