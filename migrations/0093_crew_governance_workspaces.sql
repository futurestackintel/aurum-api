
-- Stage 6, Batch 2A: Crew governance workspaces and accepted officer appointments.

CREATE TABLE IF NOT EXISTS crew_role_appointments (
  id TEXT PRIMARY KEY,
  crew_id TEXT NOT NULL REFERENCES crews(id) ON DELETE CASCADE,
  target_user_id TEXT NOT NULL REFERENCES users(id),
  appointed_by_user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL CHECK (role IN ('vice_captain', 'moderator', 'treasurer')),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
  created_at TEXT NOT NULL,
  responded_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_crew_role_appointments_target
ON crew_role_appointments(target_user_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_crew_role_appointments_crew
ON crew_role_appointments(crew_id, status, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_crew_one_pending_role_appointment
ON crew_role_appointments(crew_id, role)
WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS crew_governance_events (
  id TEXT PRIMARY KEY,
  crew_id TEXT NOT NULL REFERENCES crews(id) ON DELETE CASCADE,
  actor_user_id TEXT REFERENCES users(id),
  target_user_id TEXT REFERENCES users(id),
  event_type TEXT NOT NULL,
  details_json TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_crew_governance_events_history
ON crew_governance_events(crew_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_crew_governance_events_target
ON crew_governance_events(target_user_id, created_at DESC);
