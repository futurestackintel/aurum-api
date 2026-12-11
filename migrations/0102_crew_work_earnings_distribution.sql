-- AURUM Stage 6 — Crew Work Earnings Distribution

CREATE TABLE IF NOT EXISTS crew_treasury_distributions (
  id TEXT PRIMARY KEY,
  crew_id TEXT NOT NULL REFERENCES crews(id),
  requested_by_user_id TEXT NOT NULL REFERENCES users(id),
  requested_by_role TEXT NOT NULL
    CHECK (requested_by_role IN ('captain', 'treasurer')),
  independent_approver_user_id TEXT NOT NULL REFERENCES users(id),
  independent_approver_role TEXT NOT NULL
    CHECK (independent_approver_role IN ('captain', 'treasurer')),
  currency_code TEXT NOT NULL
    REFERENCES financial_currencies(currency_code),
  total_amount_minor INTEGER NOT NULL
    CHECK (total_amount_minor > 0),
  reason TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 1000),
  status TEXT NOT NULL DEFAULT 'pending_approval'
    CHECK (status IN (
      'pending_approval',
      'processing',
      'completed',
      'cancelled'
    )),
  reservation_transaction_id TEXT NOT NULL UNIQUE
    REFERENCES ledger_transactions(id),
  distribution_transaction_id TEXT UNIQUE
    REFERENCES ledger_transactions(id),
  approved_at TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_crew_treasury_distributions_crew
ON crew_treasury_distributions(crew_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_crew_treasury_distributions_approver
ON crew_treasury_distributions(independent_approver_user_id, status);

CREATE TABLE IF NOT EXISTS crew_treasury_distribution_allocations (
  id TEXT PRIMARY KEY,
  distribution_id TEXT NOT NULL
    REFERENCES crew_treasury_distributions(id),
  crew_id TEXT NOT NULL REFERENCES crews(id),
  recipient_user_id TEXT NOT NULL REFERENCES users(id),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency_code TEXT NOT NULL
    REFERENCES financial_currencies(currency_code),
  recipient_account_id TEXT REFERENCES ledger_accounts(id),
  created_at TEXT NOT NULL,
  UNIQUE(distribution_id, recipient_user_id)
);

CREATE INDEX IF NOT EXISTS idx_crew_distribution_allocations_recipient
ON crew_treasury_distribution_allocations(recipient_user_id, created_at DESC);

-- A distribution can only be posted after its request enters processing.
CREATE TRIGGER IF NOT EXISTS validate_crew_distribution_posting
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
      )
    THEN RAISE(
      ABORT,
      'Crew earnings distribution is not authorized'
    )
  END;
END;
