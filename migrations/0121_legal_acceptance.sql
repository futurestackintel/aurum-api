-- AURUM Stage 8: Mandatory legal acceptance

ALTER TABLE users ADD COLUMN age_confirmed_at TEXT;
ALTER TABLE users ADD COLUMN terms_accepted_version TEXT;
ALTER TABLE users ADD COLUMN terms_accepted_at TEXT;
ALTER TABLE users ADD COLUMN privacy_accepted_version TEXT;
ALTER TABLE users ADD COLUMN privacy_accepted_at TEXT;

ALTER TABLE organization_applications ADD COLUMN age_confirmed_at TEXT;
ALTER TABLE organization_applications ADD COLUMN terms_accepted_version TEXT;
ALTER TABLE organization_applications ADD COLUMN terms_accepted_at TEXT;
ALTER TABLE organization_applications ADD COLUMN privacy_accepted_version TEXT;
ALTER TABLE organization_applications ADD COLUMN privacy_accepted_at TEXT;
