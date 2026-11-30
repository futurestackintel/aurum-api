-- Stage 5.3: External judge identity and scoped access.

ALTER TABLE challenge_judges
ADD COLUMN external_session_token_hash TEXT;

ALTER TABLE challenge_judges
ADD COLUMN external_session_expires_at TEXT;

ALTER TABLE challenge_judges
ADD COLUMN external_session_last_seen_at TEXT;

ALTER TABLE challenge_judges
ADD COLUMN external_session_revoked_at TEXT;

CREATE UNIQUE INDEX idx_challenge_judges_external_session
ON challenge_judges(external_session_token_hash)
WHERE external_session_token_hash IS NOT NULL;


-- Rebuild scores to support both registered and external judges.
-- Existing creator/member scores retain their user identity.
-- Appointed judges are additionally identified by judge_id.

ALTER TABLE challenge_judge_scores
RENAME TO challenge_judge_scores_old;

CREATE TABLE challenge_judge_scores (
  id TEXT PRIMARY KEY,

  challenge_id TEXT NOT NULL
    REFERENCES challenges(id) ON DELETE CASCADE,

  entry_id TEXT NOT NULL
    REFERENCES challenge_entries(id) ON DELETE CASCADE,

  judge_id TEXT
    REFERENCES challenge_judges(id) ON DELETE SET NULL,

  judge_user_id TEXT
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

  CHECK (
    judge_id IS NOT NULL OR judge_user_id IS NOT NULL
  )
);

INSERT INTO challenge_judge_scores (
  id,
  challenge_id,
  entry_id,
  judge_id,
  judge_user_id,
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
  criterion_scores_json,
  score_total,
  private_notes,
  participant_feedback,
  status,
  submitted_at,
  locked_at
FROM challenge_judge_scores_old;

DROP TABLE challenge_judge_scores_old;

CREATE UNIQUE INDEX idx_judge_scores_identity
ON challenge_judge_scores (
  challenge_id,
  entry_id,
  COALESCE(judge_id, ''),
  COALESCE(judge_user_id, '')
);

CREATE INDEX idx_judge_scores_challenge
ON challenge_judge_scores(challenge_id, entry_id);

CREATE INDEX idx_judge_scores_judge
ON challenge_judge_scores(judge_user_id, challenge_id);


-- Discussion messages can now be authored by an appointed external judge.
ALTER TABLE challenge_judge_discussions
RENAME TO challenge_judge_discussions_old;

CREATE TABLE challenge_judge_discussions (
  id TEXT PRIMARY KEY,

  challenge_id TEXT NOT NULL
    REFERENCES challenges(id) ON DELETE CASCADE,

  author_user_id TEXT
    REFERENCES users(id),

  author_judge_id TEXT
    REFERENCES challenge_judges(id),

  author_display_name TEXT NOT NULL,

  message TEXT NOT NULL
    CHECK (length(message) BETWEEN 1 AND 3000),

  created_at TEXT NOT NULL,

  CHECK (
    author_user_id IS NOT NULL OR author_judge_id IS NOT NULL
  )
);

INSERT INTO challenge_judge_discussions (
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
  COALESCE(u.display_name, 'AURUM Member'),
  d.message,
  d.created_at
FROM challenge_judge_discussions_old d
LEFT JOIN users u ON u.id = d.author_user_id;

DROP TABLE challenge_judge_discussions_old;

CREATE INDEX idx_judge_discussions_challenge
ON challenge_judge_discussions(challenge_id, created_at);


-- Preserve immutable discussion history.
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
