PRAGMA foreign_keys = ON;

-- ============================================================
-- AURUM STAGE 8.2
-- WEALTH PASSPORT — CREDENTIALS & PROFESSIONAL RECOGNITION
--
-- Credentials are distinct from badges and achievements.
-- Verification decisions and revocation history are retained.
-- ============================================================

CREATE TABLE IF NOT EXISTS professional_credentials (
    id TEXT PRIMARY KEY,

    user_id TEXT NOT NULL
        REFERENCES users(id) ON DELETE CASCADE,

    credential_name TEXT NOT NULL,
    credential_type TEXT NOT NULL
        CHECK (
            credential_type IN (
                'academic',
                'professional',
                'technical',
                'industry',
                'licence',
                'other'
            )
        ),

    issuing_organization TEXT NOT NULL,
    credential_reference TEXT,

    description TEXT,

    issued_on TEXT,
    expires_on TEXT,

    credential_url TEXT,

    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (
            status IN (
                'pending',
                'verified',
                'rejected',
                'revoked',
                'expired'
            )
        ),

    visibility TEXT NOT NULL DEFAULT 'private'
        CHECK (
            visibility IN ('public', 'private')
        ),

    submitted_at TEXT NOT NULL,
    reviewed_at TEXT,
    reviewed_by TEXT REFERENCES users(id),

    review_note TEXT,

    revoked_at TEXT,
    revoked_by TEXT REFERENCES users(id),
    revocation_reason TEXT,

    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,

    CHECK (LENGTH(TRIM(credential_name)) BETWEEN 2 AND 160),
    CHECK (LENGTH(TRIM(issuing_organization)) BETWEEN 2 AND 180),
    CHECK (
        credential_reference IS NULL
        OR LENGTH(credential_reference) <= 160
    ),
    CHECK (
        description IS NULL
        OR LENGTH(description) <= 3000
    ),
    CHECK (
        review_note IS NULL
        OR LENGTH(review_note) <= 2000
    ),
    CHECK (
        revocation_reason IS NULL
        OR LENGTH(revocation_reason) <= 2000
    ),
    CHECK (
        expires_on IS NULL
        OR issued_on IS NULL
        OR expires_on >= issued_on
    )
);

CREATE INDEX IF NOT EXISTS idx_professional_credentials_user
ON professional_credentials(user_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_professional_credentials_review
ON professional_credentials(status, submitted_at ASC);

CREATE INDEX IF NOT EXISTS idx_professional_credentials_issuer
ON professional_credentials(issuing_organization);


-- ------------------------------------------------------------
-- CREDENTIAL EVIDENCE
-- Evidence is stored separately so a credential can have
-- multiple supporting documents or verification references.
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS credential_evidence (
    id TEXT PRIMARY KEY,

    credential_id TEXT NOT NULL
        REFERENCES professional_credentials(id) ON DELETE CASCADE,

    evidence_type TEXT NOT NULL
        CHECK (
            evidence_type IN (
                'certificate',
                'issuer_verification',
                'portfolio',
                'document',
                'other'
            )
        ),

    evidence_url TEXT NOT NULL,
    description TEXT,

    submitted_at TEXT NOT NULL,

    CHECK (LENGTH(evidence_url) <= 2048),
    CHECK (
        description IS NULL
        OR LENGTH(description) <= 1000
    )
);

CREATE INDEX IF NOT EXISTS idx_credential_evidence_credential
ON credential_evidence(credential_id);


-- ------------------------------------------------------------
-- CREDENTIAL REVIEW HISTORY
-- Append-only audit trail for verification decisions.
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS credential_review_history (
    id TEXT PRIMARY KEY,

    credential_id TEXT NOT NULL
        REFERENCES professional_credentials(id) ON DELETE RESTRICT,

    reviewer_id TEXT NOT NULL
        REFERENCES users(id) ON DELETE RESTRICT,

    decision TEXT NOT NULL
        CHECK (
            decision IN (
                'verified',
                'rejected',
                'revoked'
            )
        ),

    decision_note TEXT,

    created_at TEXT NOT NULL,

    CHECK (
        decision_note IS NULL
        OR LENGTH(decision_note) <= 2000
    )
);

CREATE INDEX IF NOT EXISTS idx_credential_review_history
ON credential_review_history(credential_id, created_at DESC);

CREATE TRIGGER IF NOT EXISTS credential_review_history_no_update
BEFORE UPDATE ON credential_review_history
BEGIN
    SELECT RAISE(ABORT, 'Credential review history is immutable');
END;

CREATE TRIGGER IF NOT EXISTS credential_review_history_no_delete
BEFORE DELETE ON credential_review_history
BEGIN
    SELECT RAISE(ABORT, 'Credential review history is immutable');
END;


-- ------------------------------------------------------------
-- ACHIEVEMENT RECORDS
--
-- AURUM achievements are separate from professional
-- credentials. Official Arena recognition remains authoritative
-- in arena_recognition_records and is not duplicated here.
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS professional_achievements (
    id TEXT PRIMARY KEY,

    user_id TEXT NOT NULL
        REFERENCES users(id) ON DELETE CASCADE,

    achievement_key TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,

    category TEXT NOT NULL
        CHECK (
            category IN (
                'professional',
                'work',
                'competition',
                'community',
                'milestone',
                'special'
            )
        ),

    source_type TEXT NOT NULL
        CHECK (
            source_type IN (
                'system',
                'admin',
                'work',
                'arena',
                'community'
            )
        ),

    source_id TEXT,

    visibility TEXT NOT NULL DEFAULT 'public'
        CHECK (
            visibility IN ('public', 'private')
        ),

    awarded_at TEXT NOT NULL,

    revoked_at TEXT,
    revoked_by TEXT REFERENCES users(id),
    revocation_reason TEXT,

    created_at TEXT NOT NULL,

    UNIQUE(user_id, achievement_key, source_type, source_id),

    CHECK (LENGTH(title) BETWEEN 2 AND 160),
    CHECK (
        description IS NULL
        OR LENGTH(description) <= 2000
    )
);

CREATE INDEX IF NOT EXISTS idx_professional_achievements_user
ON professional_achievements(user_id, visibility, awarded_at DESC);

CREATE INDEX IF NOT EXISTS idx_professional_achievements_category
ON professional_achievements(category, awarded_at DESC);


-- ------------------------------------------------------------
-- ACHIEVEMENT CATALOGUE
-- Defines available recognition and its award criteria.
-- No automatic award rules are activated by this migration.
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS achievement_definitions (
    achievement_key TEXT PRIMARY KEY,

    title TEXT NOT NULL,
    description TEXT NOT NULL,

    category TEXT NOT NULL
        CHECK (
            category IN (
                'professional',
                'work',
                'competition',
                'community',
                'milestone',
                'special'
            )
        ),

    icon_key TEXT NOT NULL,

    is_active INTEGER NOT NULL DEFAULT 1
        CHECK (is_active IN (0, 1)),

    is_legacy INTEGER NOT NULL DEFAULT 0
        CHECK (is_legacy IN (0, 1)),

    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_achievement_definitions_active
ON achievement_definitions(is_active, category);


-- ------------------------------------------------------------
-- NOTIFICATION PREFERENCES
-- Existing notification preference rows are extended safely.
-- ------------------------------------------------------------

ALTER TABLE notification_preferences
ADD COLUMN credential_updates INTEGER NOT NULL DEFAULT 1
CHECK (credential_updates IN (0, 1));

ALTER TABLE notification_preferences
ADD COLUMN achievement_awards INTEGER NOT NULL DEFAULT 1
CHECK (achievement_awards IN (0, 1));
