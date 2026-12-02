
CREATE TABLE challenge_judging_consensus_rounds (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL
    REFERENCES challenges(id) ON DELETE CASCADE,
  entry_id TEXT NOT NULL
    REFERENCES challenge_entries(id) ON DELETE CASCADE,
  round_number INTEGER NOT NULL CHECK (round_number > 0),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'agreed', 'rejected')),
  agreed_score REAL,
  created_at TEXT NOT NULL,
  resolved_at TEXT,
  UNIQUE (challenge_id, entry_id, round_number)
);

CREATE INDEX idx_judging_consensus_rounds_entry
ON challenge_judging_consensus_rounds(challenge_id, entry_id, round_number);

CREATE TABLE challenge_judging_consensus_votes (
  id TEXT PRIMARY KEY,
  round_id TEXT NOT NULL
    REFERENCES challenge_judging_consensus_rounds(id) ON DELETE CASCADE,
  challenge_id TEXT NOT NULL
    REFERENCES challenges(id) ON DELETE CASCADE,
  entry_id TEXT NOT NULL
    REFERENCES challenge_entries(id) ON DELETE CASCADE,
  judge_identity_key TEXT NOT NULL,
  proposed_score REAL NOT NULL
    CHECK (proposed_score >= 0 AND proposed_score <= 100),
  submitted_at TEXT NOT NULL,
  UNIQUE (round_id, judge_identity_key)
);

CREATE INDEX idx_judging_consensus_votes_round
ON challenge_judging_consensus_votes(round_id);

CREATE TRIGGER prevent_consensus_vote_update
BEFORE UPDATE ON challenge_judging_consensus_votes
BEGIN
  SELECT RAISE(ABORT, 'Consensus votes are immutable');
END;

CREATE TRIGGER prevent_consensus_vote_delete
BEFORE DELETE ON challenge_judging_consensus_votes
BEGIN
  SELECT RAISE(ABORT, 'Consensus votes cannot be deleted');
END;

CREATE TRIGGER prevent_consensus_round_delete
BEFORE DELETE ON challenge_judging_consensus_rounds
BEGIN
  SELECT RAISE(ABORT, 'Consensus rounds cannot be deleted');
END;
