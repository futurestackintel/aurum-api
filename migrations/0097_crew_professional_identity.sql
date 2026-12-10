-- ============================================================
-- AURUM STAGE 6 — BATCH 4.4
-- Professional Crew Identity and Portfolio
-- ============================================================

CREATE TABLE crew_professional_profiles (
  crew_id TEXT PRIMARY KEY
    REFERENCES crews(id) ON DELETE CASCADE,

  tagline TEXT,
  logo_url TEXT,
  banner_url TEXT,
  website_url TEXT,
  location TEXT,
  expertise_json TEXT NOT NULL DEFAULT '[]',
  services_json TEXT NOT NULL DEFAULT '[]',

  is_public INTEGER NOT NULL DEFAULT 1
    CHECK (is_public IN (0, 1)),

  created_at TEXT NOT NULL DEFAULT (
    strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
  ),

  updated_at TEXT NOT NULL DEFAULT (
    strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
  ),

  CHECK (tagline IS NULL OR LENGTH(tagline) <= 160),
  CHECK (logo_url IS NULL OR LENGTH(logo_url) <= 1000),
  CHECK (banner_url IS NULL OR LENGTH(banner_url) <= 1000),
  CHECK (website_url IS NULL OR LENGTH(website_url) <= 1000),
  CHECK (location IS NULL OR LENGTH(location) <= 120)
);

CREATE TABLE crew_portfolio_projects (
  id TEXT PRIMARY KEY,

  crew_id TEXT NOT NULL
    REFERENCES crews(id) ON DELETE CASCADE,

  title TEXT NOT NULL,
  description TEXT NOT NULL,
  cover_image_url TEXT,
  project_url TEXT,
  technologies_json TEXT NOT NULL DEFAULT '[]',
  outcome TEXT,

  position INTEGER NOT NULL DEFAULT 0,

  created_at TEXT NOT NULL DEFAULT (
    strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
  ),

  updated_at TEXT NOT NULL DEFAULT (
    strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
  ),

  CHECK (LENGTH(title) BETWEEN 2 AND 100),
  CHECK (LENGTH(description) BETWEEN 10 AND 3000),
  CHECK (cover_image_url IS NULL OR LENGTH(cover_image_url) <= 1000),
  CHECK (project_url IS NULL OR LENGTH(project_url) <= 1000),
  CHECK (outcome IS NULL OR LENGTH(outcome) <= 500)
);

CREATE INDEX idx_crew_portfolio_projects
ON crew_portfolio_projects(crew_id, position, created_at DESC);

CREATE INDEX idx_crew_professional_public
ON crew_professional_profiles(is_public, updated_at DESC);
