
CREATE TABLE challenge_judging_result_approvals (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL UNIQUE
    REFERENCES challenges(id) ON DELETE CASCADE,
  winner_entry_id TEXT NOT NULL
    REFERENCES challenge_entries(id),
  winner_user_id TEXT NOT NULL
    REFERENCES users(id),
  scoring_method TEXT NOT NULL
    CHECK (scoring_method IN (
      'weighted_average',
      'consensus',
      'lead_judge_decision'
    )),
  result_snapshot_json TEXT NOT NULL
    CHECK (json_valid(result_snapshot_json)),
  approved_by_creator_id TEXT NOT NULL
    REFERENCES users(id),
  approved_at TEXT NOT NULL
);

CREATE TRIGGER prevent_judging_result_approval_update
BEFORE UPDATE ON challenge_judging_result_approvals
BEGIN
  SELECT RAISE(ABORT, 'Judging result approvals are immutable');
END;

CREATE TRIGGER prevent_judging_result_approval_delete
BEFORE DELETE ON challenge_judging_result_approvals
BEGIN
  SELECT RAISE(ABORT, 'Judging result approvals cannot be deleted');
END;
