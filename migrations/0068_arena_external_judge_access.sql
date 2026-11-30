-- External judge credentials and restricted sessions.
ALTER TABLE challenge_judges
ADD COLUMN external_claim_token_hash TEXT;

ALTER TABLE challenge_judges
ADD COLUMN external_claim_expires_at TEXT;

ALTER TABLE challenge_judges
ADD COLUMN external_session_token_hash TEXT;

ALTER TABLE challenge_judges
ADD COLUMN external_session_expires_at TEXT;

ALTER TABLE challenge_judges
ADD COLUMN external_session_revoked_at TEXT;

ALTER TABLE challenge_judges
ADD COLUMN external_session_last_seen_at TEXT;

CREATE UNIQUE INDEX idx_challenge_judges_external_session
ON challenge_judges(external_session_token_hash)
WHERE external_session_token_hash IS NOT NULL;

-- Rebuild scores to support both member and external judge identities.
CREATE TABLE challenge_judge_scores_new (
  id TEXT PRIMARY KEY,

  challenge_id TEXT NOT NULL
    REFERENCES challenges(id) ON DELETE CASCADE,

  entry_id TEXT NOT NULL
    REFERENCES challenge_entries(id) ON DELETE CASCADE,

  judge_id TEXT
    REFERENCES challenge_judges(id) ON DELETE SET NULL,

  judge_user_id TEXT
    REFERENCES users(id),

  judge_identity_key TEXT NOT NULL,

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

  UNIQUE (challenge_id, entry_id, judge_identity_key)
);

INSERT INTO challenge_judge_scores_new (
  id,
  challenge_id,
  entry_id,
  judge_id,
  judge_user_id,
  judge_identity_key,
  criterion_scores_json,
  score_total,
  private_notes,
  participant_feedback,
  status,
  submitted_at,
  locked_at
)
SELECT
  id,
  challenge_id,
  entry_id,
  judge_id,
  judge_user_id,
  'user:' || judge_user_id,
  criterion_scores_json,
  score_total,
  private_notes,
  participant_feedback,
  status,
  submitted_at,
  locked_at
FROM challenge_judge_scores;

DROP TABLE challenge_judge_scores;

ALTER TABLE challenge_judge_scores_new
RENAME TO challenge_judge_scores;

CREATE INDEX idx_judge_scores_challenge
ON challenge_judge_scores(challenge_id, entry_id);

CREATE INDEX idx_judge_scores_judge
ON challenge_judge_scores(judge_identity_key, challenge_id);

-- Rebuild discussions to support external appointment identities.
CREATE TABLE challenge_judge_discussions_new (
  id TEXT PRIMARY KEY,

  challenge_id TEXT NOT NULL
    REFERENCES challenges(id) ON DELETE CASCADE,

  author_user_id TEXT
    REFERENCES users(id),

  author_judge_id TEXT
    REFERENCES challenge_judges(id) ON DELETE SET NULL,

  author_display_name TEXT NOT NULL,

  message TEXT NOT NULL
    CHECK (length(message) BETWEEN 1 AND 3000),

  created_at TEXT NOT NULL,

  CHECK (
    (author_user_id IS NOT NULL AND author_judge_id IS NULL)
    OR
    (author_user_id IS NULL AND author_judge_id IS NOT NULL)
  )
);

INSERT INTO challenge_judge_discussions_new (
  id,
  challenge_id,
  author_user_id,
  author_judge_id,
  author_display_name,
  message,
  created_at
)
SELECT
  d.id,
  d.challenge_id,
  d.author_user_id,
  NULL,
  COALESCE(u.display_name, 'AURUM Judge'),
  d.message,
  d.created_at
FROM challenge_judge_discussions d
LEFT JOIN users u ON u.id = d.author_user_id;

DROP TABLE challenge_judge_discussions;

ALTER TABLE challenge_judge_discussions_new
RENAME TO challenge_judge_discussions;

CREATE INDEX idx_judge_discussions_challenge
ON challenge_judge_discussions(challenge_id, created_at);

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

-- Attribute external judging events to their appointment.
ALTER TABLE challenge_judging_events
ADD COLUMN actor_judge_id TEXT
REFERENCES challenge_judges(id) ON DELETE SET NULL;

CREATE INDEX idx_judging_events_actor_judge
ON challenge_judging_events(actor_judge_id, created_at);
