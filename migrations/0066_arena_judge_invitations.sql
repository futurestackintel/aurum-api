CREATE TABLE challenge_judges (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL
    REFERENCES challenges(id) ON DELETE CASCADE,

  judge_user_id TEXT
    REFERENCES users(id) ON DELETE SET NULL,

  invited_by_user_id TEXT NOT NULL
    REFERENCES users(id),

  identity_type TEXT NOT NULL
    CHECK (identity_type IN ('member', 'external')),

  display_name TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE,

  professional_profile_url TEXT,
  professional_summary TEXT,

  judge_role TEXT NOT NULL DEFAULT 'judge'
    CHECK (judge_role IN ('judge', 'lead_judge')),

  invitation_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (invitation_status IN (
      'pending', 'accepted', 'declined', 'revoked', 'expired'
    )),

  verification_status TEXT NOT NULL DEFAULT 'not_required'
    CHECK (verification_status IN (
      'not_required', 'pending', 'verified', 'rejected'
    )),

  verification_notes TEXT,
  verified_by_user_id TEXT REFERENCES users(id),
  verified_at TEXT,

  invitation_token_hash TEXT UNIQUE,
  invitation_expires_at TEXT,

  accepted_at TEXT,
  declined_at TEXT,
  revoked_at TEXT,

  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,

);
CREATE UNIQUE INDEX idx_challenge_judges_active_email
ON challenge_judges(challenge_id, email)
WHERE invitation_status IN ('pending', 'accepted');

CREATE INDEX idx_challenge_judges_challenge
ON challenge_judges(challenge_id, invitation_status);

CREATE INDEX idx_challenge_judges_user
ON challenge_judges(judge_user_id);

CREATE INDEX idx_challenge_judges_verification
ON challenge_judges(verification_status, invitation_status);

CREATE TABLE challenge_judge_events (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL
    REFERENCES challenges(id) ON DELETE CASCADE,
  judge_id TEXT NOT NULL
    REFERENCES challenge_judges(id),

  actor_user_id TEXT REFERENCES users(id),
  actor_type TEXT NOT NULL
    CHECK (actor_type IN ('creator', 'judge', 'admin', 'system')),

  action TEXT NOT NULL
    CHECK (action IN (
      'invited',
      'accepted',
      'declined',
      'revoked',
      'verified',
      'verification_rejected'
    )),

  metadata_json TEXT NOT NULL DEFAULT '{}'
    CHECK (json_valid(metadata_json)),

  created_at TEXT NOT NULL
);

CREATE INDEX idx_challenge_judge_events
ON challenge_judge_events(challenge_id, judge_id, created_at);

CREATE TRIGGER prevent_challenge_judge_event_update
BEFORE UPDATE ON challenge_judge_events
BEGIN
  SELECT RAISE(ABORT, 'Judge event records are immutable');
END;

CREATE TRIGGER prevent_challenge_judge_event_delete
BEFORE DELETE ON challenge_judge_events
BEGIN
  SELECT RAISE(ABORT, 'Judge event records cannot be deleted');
END;
