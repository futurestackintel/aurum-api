-- AURUM Stage 6
-- Migration 0105: Crew Earnings Distribution Release Safeguards
--
-- Corrects the incompatible "releasing" state in migration 0104.
-- Uses the existing "processing" state while distinguishing
-- approval from cancellation through approved_at and
-- release_transaction_id.
--
-- Approval:
--   status = processing
--   approved_at IS NOT NULL
--   release_transaction_id IS NULL
--
-- Cancellation:
--   status = processing
--   approved_at IS NULL
--   release_transaction_id = release ledger transaction ID


ALTER TABLE crew_treasury_distributions
ADD COLUMN release_transaction_id TEXT
REFERENCES ledger_transactions(id);


CREATE UNIQUE INDEX IF NOT EXISTS
idx_crew_treasury_distributions_release_transaction
ON crew_treasury_distributions(release_transaction_id)
WHERE release_transaction_id IS NOT NULL;


-- Replace the original approval posting guard.

DROP TRIGGER IF EXISTS validate_crew_distribution_posting;


CREATE TRIGGER validate_crew_distribution_posting
BEFORE UPDATE OF status ON ledger_transactions
WHEN OLD.status = 'draft'
  AND NEW.status = 'posted'
  AND NEW.source_module = 'crew_treasury'
  AND NEW.transaction_type = 'earnings_distribution'
BEGIN

  SELECT CASE
    WHEN NEW.reference IS NULL
      OR NOT EXISTS (
        SELECT 1
        FROM crew_treasury_distributions
        WHERE id = NEW.reference
          AND status = 'processing'
          AND approved_at IS NOT NULL
          AND release_transaction_id IS NULL
      )

    THEN RAISE(
      ABORT,
      'Crew earnings distribution approval is not authorized'
    )
  END;

END;


-- Replace migration 0104's incompatible release guard.

DROP TRIGGER IF EXISTS validate_crew_distribution_release;


CREATE TRIGGER validate_crew_distribution_release
BEFORE UPDATE OF status ON ledger_transactions
WHEN OLD.status = 'draft'
  AND NEW.status = 'posted'
  AND NEW.source_module = 'crew_treasury'
  AND NEW.transaction_type = 'earnings_distribution_release'
BEGIN

  SELECT CASE
    WHEN NEW.reference IS NULL
      OR NOT EXISTS (
        SELECT 1
        FROM crew_treasury_distributions
        WHERE id = NEW.reference
          AND status = 'processing'
          AND approved_at IS NULL
          AND release_transaction_id = NEW.id
      )

    THEN RAISE(
      ABORT,
      'Crew earnings distribution release is not authorized'
    )
  END;

END;
