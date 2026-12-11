-- ============================================================
-- AURUM 0107
-- GENERAL LEDGER ACTIVITY FOUNDATION
--
-- This is a social/activity projection.
-- It is NOT the Financial Ledger.
--
-- Source domain records remain authoritative.
-- Activity records reference source resources rather than
-- duplicating financial, private, or competitive data.
-- ============================================================

CREATE TABLE IF NOT EXISTS general_ledger_activities (
  id TEXT PRIMARY KEY,

  source_event_id TEXT NOT NULL UNIQUE
    REFERENCES domain_events(event_id)
    ON DELETE RESTRICT,

  activity_type TEXT NOT NULL
    CHECK (
      activity_type IN (
        'achievement',
        'challenge',
        'duel',
        'work',
        'crew',
        'arena',
        'professional_update'
      )
    ),

  actor_id TEXT NOT NULL
    REFERENCES users(id)
    ON DELETE RESTRICT,

  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,

  title TEXT NOT NULL
    CHECK (length(title) BETWEEN 1 AND 160),

  summary TEXT
    CHECK (summary IS NULL OR length(summary) <= 600),

  visibility TEXT NOT NULL DEFAULT 'public'
    CHECK (visibility IN ('public', 'members_only')),

  metadata_json TEXT NOT NULL DEFAULT '{}'
    CHECK (json_valid(metadata_json)),

  occurred_at TEXT NOT NULL,

  created_at TEXT NOT NULL
    DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),

  removed_at TEXT
);

-- Main chronological activity feed.
CREATE INDEX IF NOT EXISTS idx_general_ledger_feed
ON general_ledger_activities (
  visibility,
  occurred_at DESC,
  id DESC
)
WHERE removed_at IS NULL;

-- Actor activity lookup.
CREATE INDEX IF NOT EXISTS idx_general_ledger_actor
ON general_ledger_activities (
  actor_id,
  occurred_at DESC
)
WHERE removed_at IS NULL;

-- Source resource lookup.
CREATE INDEX IF NOT EXISTS idx_general_ledger_resource
ON general_ledger_activities (
  resource_type,
  resource_id
)
WHERE removed_at IS NULL;

-- Activity types can be filtered efficiently.
CREATE INDEX IF NOT EXISTS idx_general_ledger_type
ON general_ledger_activities (
  activity_type,
  occurred_at DESC
)
WHERE removed_at IS NULL;
