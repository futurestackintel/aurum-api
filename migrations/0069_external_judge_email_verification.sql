ALTER TABLE challenge_judges
ADD COLUMN email_verified_at TEXT;

CREATE TABLE challenge_judge_email_verifications (
  judge_id TEXT PRIMARY KEY
    REFERENCES challenge_judges(id) ON DELETE CASCADE,

  code_hash TEXT NOT NULL,
  code_salt TEXT NOT NULL,

  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
    CHECK (attempts BETWEEN 0 AND 5),

  sent_at TEXT NOT NULL,
  sends_in_window INTEGER NOT NULL DEFAULT 1
    CHECK (sends_in_window BETWEEN 1 AND 5),

  window_started_at TEXT NOT NULL,
  consumed_at TEXT,

  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_judge_email_verification_expiry
ON challenge_judge_email_verifications(expires_at);
