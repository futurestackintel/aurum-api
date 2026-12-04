
-- Expand Arena recognition types to support official prize placements.
-- Preserve all existing recognition records.

DROP TRIGGER IF EXISTS prevent_arena_recognition_update;
DROP TRIGGER IF EXISTS prevent_arena_recognition_delete;

CREATE TABLE arena_recognition_records_new (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL
    REFERENCES challenges(id) ON DELETE RESTRICT,
  user_id TEXT NOT NULL
    REFERENCES users(id) ON DELETE RESTRICT,

  recognition_type TEXT NOT NULL
    CHECK (recognition_type IN (
      'winner',
      'second_place',
      'third_place',
      'participant',
      'organizer',
      'judge'
    )),

  title TEXT NOT NULL,
  description TEXT NOT NULL,
  awarded_at TEXT NOT NULL,

  UNIQUE (challenge_id, user_id, recognition_type)
);

INSERT INTO arena_recognition_records_new (
  id,
  challenge_id,
  user_id,
  recognition_type,
  title,
  description,
  awarded_at
)
SELECT
  id,
  challenge_id,
  user_id,
  recognition_type,
  title,
  description,
  awarded_at
FROM arena_recognition_records;

DROP TABLE arena_recognition_records;

ALTER TABLE arena_recognition_records_new
RENAME TO arena_recognition_records;

CREATE INDEX idx_arena_recognition_user
ON arena_recognition_records(user_id, awarded_at DESC);

CREATE INDEX idx_arena_recognition_challenge
ON arena_recognition_records(challenge_id, recognition_type);

CREATE TRIGGER prevent_arena_recognition_update
BEFORE UPDATE ON arena_recognition_records
BEGIN
  SELECT RAISE(ABORT, 'Arena recognition records are immutable');
END;

CREATE TRIGGER prevent_arena_recognition_delete
BEFORE DELETE ON arena_recognition_records
BEGIN
  SELECT RAISE(ABORT, 'Arena recognition records cannot be deleted');
END;
