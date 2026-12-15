PRAGMA foreign_keys = ON;

-- ============================================================
-- AURUM STAGE 8.3
-- ORGANIZATION IDENTITY FOUNDATION
-- ============================================================

ALTER TABLE users
ADD COLUMN account_type TEXT NOT NULL DEFAULT 'individual'
CHECK (account_type IN ('individual', 'organization'));

CREATE INDEX IF NOT EXISTS idx_users_account_type
ON users(account_type, deleted_at);


-- Organization applications are submitted before an AURUM
-- organization account is activated.

CREATE TABLE IF NOT EXISTS organization_applications (
    id TEXT PRIMARY KEY,

    clerk_id TEXT NOT NULL UNIQUE,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,

    legal_name TEXT NOT NULL,
    registration_number TEXT,
    country TEXT NOT NULL,
    industry TEXT NOT NULL,
    website_url TEXT,
    description TEXT NOT NULL,
    evidence_url TEXT NOT NULL,

    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected')),

    review_note TEXT,
    reviewed_by TEXT REFERENCES users(id),
    reviewed_at TEXT,

    organization_user_id TEXT UNIQUE
        REFERENCES users(id),

    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_organization_applications_status
ON organization_applications(status, created_at);


-- Public organizational identity.
-- This is separate from the individual profile system.

CREATE TABLE IF NOT EXISTS organization_profiles (
    user_id TEXT PRIMARY KEY
        REFERENCES users(id) ON DELETE CASCADE,

    legal_name TEXT NOT NULL,
    registration_number TEXT,
    country TEXT NOT NULL,
    industry TEXT NOT NULL,
    website_url TEXT,
    description TEXT NOT NULL,
    logo_url TEXT,
    cover_url TEXT,

    verification_status TEXT NOT NULL DEFAULT 'verified'
        CHECK (verification_status IN ('pending', 'verified', 'revoked')),

    verified_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_organization_profiles_industry
ON organization_profiles(industry);
