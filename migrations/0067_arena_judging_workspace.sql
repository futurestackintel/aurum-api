
ALTER TABLE challenge_judges
ADD COLUMN conflict_status TEXT NOT NULL DEFAULT 'pending'
CHECK (conflict_status IN ('pending', 'clear', 'conflict', 'recused'));

ALTER TABLE challenge_judges
ADD COLUMN conflict_details TEXT;

ALTER TABLE challenge_judges
ADD COLUMN conflict_declared_at TEXT;

CREATE TABLE challenge_judging_workspaces (
  challenge_id TEXT PRIMARY KEY
    REFERENCES challenges(id) ON DELETE CASCADE,

  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'locked', 'closed')),

  opened_by_user_id TEXT NOT NULL REFERENCES users(id),
  opened_at TEXT NOT NULL,
  locked_at TEXT,
  closed_at TEXT,

  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE challenge_judge_scores (
  id TEXT PRIMARY KEY,

  challenge_id TEXT NOT NULL
    REFERENCES challenges(id) ON DELETE CASCADE,

  entry_id TEXT NOT NULL
    REFERENCES challenge_entries(id) ON DELETE CASCADE,

  judge_id TEXT
    REFERENCES challenge_judges(id) ON DELETE SET NULL,

  judge_user_id TEXT NOT NULL
    REFERENCES users(id),

  criterion_scores_json TEXT NOT NULL
    CHECK (json_valid(criterion_scores_json)),

  score_total REAL NOT NULL
    CHECK (score_total >= 0 AND score_total <= 100),

  private_notes TEXT,
  participant_feedback TEXT,

  status TEXT NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'locked')),

  submitted_at TEXT NOT NULL,
  locked_at TEXT,

  UNIQUE (challenge_id, entry_id, judge_user_id)
);

CREATE INDEX idx_judge_scores_challenge
ON challenge_judge_scores(challenge_id, entry_id);

CREATE INDEX idx_judge_scores_judge
ON challenge_judge_scores(judge_user_id, challenge_id);

CREATE TABLE challenge_judge_discussions (
  id TEXT PRIMARY KEY,

  challenge_id TEXT NOT NULL
    REFERENCES challenges(id) ON DELETE CASCADE,

  author_user_id TEXT NOT NULL
    REFERENCES users(id),

  message TEXT NOT NULL
    CHECK (length(message) BETWEEN 1 AND 3000),

  created_at TEXT NOT NULL
);

CREATE INDEX idx_judge_discussions_challenge
ON challenge_judge_discussions(challenge_id, created_at);

CREATE TABLE challenge_judging_events (
  id TEXT PRIMARY KEY,

  challenge_id TEXT NOT NULL
    REFERENCES challenges(id) ON DELETE CASCADE,

  actor_user_id TEXT REFERENCES users(id),

  event_type TEXT NOT NULL
    CHECK (event_type IN (
      'workspace_opened',
      'conflict_declared',
      'conflict_cleared',
      'judge_recused',
      'score_submitted',
      'discussion_posted',
      'workspace_locked',
      'workspace_closed'
    )),

  metadata_json TEXT NOT NULL DEFAULT '{}'
    CHECK (json_valid(metadata_json)),

  created_at TEXT NOT NULL
);

CREATE INDEX idx_judging_events_challenge
ON challenge_judging_events(challenge_id, created_at);

CREATE TRIGGER prevent_judging_event_update
BEFORE UPDATE ON challenge_judging_events
BEGIN
  SELECT RAISE(ABORT, 'Judging event records are immutable');
END;

CREATE TRIGGER prevent_judging_event_delete
BEFORE DELETE ON challenge_judging_events
BEGIN
  SELECT RAISE(ABORT, 'Judging event records cannot be deleted');
END;

CREATE TRIGGER prevent_judge_discussion_update
BEFORE UPDATE ON challenge_judge_discussions
BEGIN
  SELECT RAISE(ABORT, 'Judge discussion messages are immutable');
END;

CREATE TRIGGER prevent_judge_discussion_delete
BEFORE DELETE ON challenge_judge_discussions
BEGIN
  SELECT RAISE(ABORT, 'Judge discussion messages cannot be deleted');
END;
