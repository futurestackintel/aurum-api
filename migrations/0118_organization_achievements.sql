PRAGMA foreign_keys = ON;

-- ============================================================
-- AURUM STAGE 8.3
-- ORGANIZATION ACHIEVEMENTS
-- Separate recognition system for verified organizations.
-- ============================================================

CREATE TABLE IF NOT EXISTS organization_achievements (
    id TEXT PRIMARY KEY,

    user_id TEXT NOT NULL
        REFERENCES users(id) ON DELETE CASCADE,

    achievement_key TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,

    category TEXT NOT NULL
        CHECK (
            category IN (
                'credibility',
                'sponsorship',
                'impact',
                'team',
                'work',
                'milestone',
                'special'
            )
        ),

    source_type TEXT NOT NULL DEFAULT 'admin'
        CHECK (
            source_type IN (
                'admin',
                'system',
                'sponsorship',
                'work',
                'crew',
                'community'
            )
        ),

    source_id TEXT,

    visibility TEXT NOT NULL DEFAULT 'public'
        CHECK (visibility IN ('public', 'private')),

    awarded_at TEXT NOT NULL,

    revoked_at TEXT,
    revoked_by TEXT REFERENCES users(id),
    revocation_reason TEXT,

    created_at TEXT NOT NULL,

    UNIQUE(user_id, achievement_key, source_type, source_id),

    CHECK (LENGTH(TRIM(title)) BETWEEN 2 AND 160),
    CHECK (LENGTH(TRIM(description)) BETWEEN 2 AND 2000)
);

CREATE INDEX IF NOT EXISTS idx_organization_achievements_user
ON organization_achievements(
    user_id,
    visibility,
    awarded_at DESC
);

CREATE INDEX IF NOT EXISTS idx_organization_achievements_category
ON organization_achievements(
    category,
    awarded_at DESC
);

CREATE UNIQUE INDEX IF NOT EXISTS
idx_organization_achievements_unique_without_source
ON organization_achievements(
    user_id,
    achievement_key,
    source_type
)
WHERE source_id IS NULL;
