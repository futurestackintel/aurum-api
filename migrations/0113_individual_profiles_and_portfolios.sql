PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS user_profile_details (
    user_id TEXT PRIMARY KEY,

    headline TEXT,
    location TEXT,

    skills_json TEXT NOT NULL DEFAULT '[]',
    interests_json TEXT NOT NULL DEFAULT '[]',
    social_links_json TEXT NOT NULL DEFAULT '{}',

    website_url TEXT,

    profile_photo_media_id TEXT,
    cover_media_id TEXT,

    profile_photo_visible INTEGER NOT NULL DEFAULT 1
        CHECK (profile_photo_visible IN (0, 1)),

    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,

    FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS profile_media_assets (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,

    object_key TEXT NOT NULL UNIQUE,

    purpose TEXT NOT NULL
        CHECK (purpose IN ('photo', 'cover', 'project')),

    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,

    created_at TEXT NOT NULL,

    FOREIGN KEY (owner_id)
        REFERENCES users(id)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_profile_media_owner
ON profile_media_assets(owner_id);

CREATE TABLE IF NOT EXISTS portfolio_projects (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,

    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    description TEXT,

    role TEXT,

    technologies_json TEXT NOT NULL DEFAULT '[]',

    project_url TEXT,
    repository_url TEXT,

    outcome TEXT,

    started_on TEXT,
    completed_on TEXT,

    visibility TEXT NOT NULL DEFAULT 'public'
        CHECK (visibility IN ('public', 'private')),

    sort_order INTEGER NOT NULL DEFAULT 0,

    cover_media_id TEXT,

    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,

    FOREIGN KEY (owner_id)
        REFERENCES users(id)
        ON DELETE CASCADE,

    FOREIGN KEY (cover_media_id)
        REFERENCES profile_media_assets(id)
        ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_portfolio_projects_owner
ON portfolio_projects(owner_id, visibility, sort_order);

CREATE INDEX IF NOT EXISTS idx_portfolio_projects_cover
ON portfolio_projects(cover_media_id);
