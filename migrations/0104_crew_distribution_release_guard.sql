-- AURUM Stage 6
-- Migration 0104: Crew Earnings Distribution Release Guard
--
-- A distribution cancellation may only post after the
-- distribution has atomically entered the releasing state.

CREATE TRIGGER IF NOT EXISTS validate_crew_distribution_release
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
          AND status = 'releasing'
      )

    THEN RAISE(
      ABORT,
      'Crew earnings distribution release is not authorized'
    )
  END;

END;
