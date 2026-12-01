CREATE TABLE challenge_judging_tie_break_votes (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL
    REFERENCES challenges(id) ON DELETE CASCADE,
  entry_id TEXT NOT NULL
    REFERENCES challenge_entries(id),
  judge_identity_key TEXT NOT NULL,
  judge_id TEXT
    REFERENCES challenge_judges(id) ON DELETE SET NULL,
  voted_by_user_id TEXT
    REFERENCES users(id),
  created_at TEXT NOT NULL,
  UNIQUE (challenge_id, judge_identity_key)
);

CREATE INDEX idx_judging_tie_break_votes_challenge
ON challenge_judging_tie_break_votes(challenge_id);

CREATE TRIGGER prevent_tie_break_vote_update
BEFORE UPDATE ON challenge_judging_tie_break_votes
BEGIN
  SELECT RAISE(ABORT, 'Tie-break votes are immutable');
END;

CREATE TRIGGER prevent_tie_break_vote_delete
BEFORE DELETE ON challenge_judging_tie_break_votes
BEGIN
  SELECT RAISE(ABORT, 'Tie-break votes cannot be deleted');
END;
