-- Stage 5.5: Creator and judge financial reward declarations.
-- Both percentages apply to the distributable balance after AURUM's 10% fee.

ALTER TABLE challenges ADD COLUMN creator_reward_bps INTEGER
  NOT NULL DEFAULT 0
  CHECK (creator_reward_bps BETWEEN 0 AND 9999);

ALTER TABLE challenges ADD COLUMN judge_reward_bps INTEGER
  NOT NULL DEFAULT 0
  CHECK (judge_reward_bps BETWEEN 0 AND 9999);

CREATE TRIGGER prevent_challenge_reward_terms_after_launch
BEFORE UPDATE OF creator_reward_bps, judge_reward_bps ON challenges
WHEN (
  OLD.creator_reward_bps != NEW.creator_reward_bps
  OR OLD.judge_reward_bps != NEW.judge_reward_bps
)
AND (
  OLD.status != 'draft'
  OR OLD.pool_funded_minor > 0
  OR EXISTS (
    SELECT 1 FROM challenge_entries
    WHERE challenge_id = OLD.id
  )
  OR EXISTS (
    SELECT 1 FROM challenge_sponsorship_contributions
    WHERE challenge_id = OLD.id
      AND status IN ('posted', 'refunded')
  )
)
BEGIN
  SELECT RAISE(
    ABORT,
    'Creator and judge reward terms are locked after funding or launch'
  );
END;
