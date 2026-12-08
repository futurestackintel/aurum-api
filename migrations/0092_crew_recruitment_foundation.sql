-- Stage 6, Batch 1: Crew recruitment foundation

ALTER TABLE crews
ADD COLUMN recruitment_mode TEXT NOT NULL DEFAULT 'request'
CHECK (recruitment_mode IN ('open', 'request', 'application'));

ALTER TABLE crews
ADD COLUMN recruitment_config_json TEXT;

ALTER TABLE crew_join_requests
ADD COLUMN application_json TEXT;

ALTER TABLE crew_join_requests
ADD COLUMN submitted_at TEXT;

CREATE INDEX IF NOT EXISTS idx_crew_recruitment_mode
ON crews(recruitment_mode);

CREATE INDEX IF NOT EXISTS idx_crew_application_requests
ON crew_join_requests(crew_id, type, status, submitted_at);
