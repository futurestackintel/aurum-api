-- Store the publisher connection's own media-section IDs.
-- Cloudflare requires these MIDs to close published tracks.

ALTER TABLE arena_live_sfu_participants
ADD COLUMN camera_track_mid TEXT;

ALTER TABLE arena_live_sfu_participants
ADD COLUMN audio_track_mid TEXT;
