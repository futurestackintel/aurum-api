
-- Stage 5.4: creator-declared Challenge prize distribution.
-- Shares are basis points of the distributable 90% of the gross pool.
-- An empty array preserves legacy single-winner behaviour.

ALTER TABLE challenges ADD COLUMN prize_distribution_json TEXT
  NOT NULL DEFAULT '[]'
  CHECK (json_valid(prize_distribution_json));

CREATE TRIGGER prevent_challenge_prize_distribution_after_launch
BEFORE UPDATE OF prize_distribution_json ON challenges
WHEN OLD.prize_distribution_json != NEW.prize_distribution_json
 AND (
   OLD.status != 'draft'
   OR OLD.pool_funded_minor > 0
   OR EXISTS (
     SELECT 1
     FROM challenge_entries
     WHERE challenge_id = OLD.id
   )
   OR EXISTS (
     SELECT 1
     FROM challenge_sponsorship_contributions
     WHERE challenge_id = OLD.id
       AND status IN ('posted', 'refunded')
   )
 )
BEGIN
  SELECT RAISE(
    ABORT,
    'Challenge prize distribution is locked after funding or launch'
  );
END;
