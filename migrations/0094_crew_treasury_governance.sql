
-- Stage 6 Batch 2: ledger-backed Crew Treasury and independent approvals.

CREATE TABLE IF NOT EXISTS crew_treasury_legacy_snapshots (
  id TEXT PRIMARY KEY,
  crew_id TEXT NOT NULL UNIQUE REFERENCES crews(id),
  legacy_wallet_id TEXT NOT NULL,
  balance_usd_text TEXT NOT NULL,
  total_funded_usd_text TEXT NOT NULL,
  total_spent_usd_text TEXT NOT NULL,
  legacy_created_at TEXT,
  legacy_updated_at TEXT,
  status TEXT NOT NULL DEFAULT 'pending_reconciliation'
    CHECK (status IN ('pending_reconciliation', 'reconciled', 'excluded')),
  captured_at TEXT NOT NULL
);

INSERT OR IGNORE INTO crew_treasury_legacy_snapshots (
  id,
  crew_id,
  legacy_wallet_id,
  balance_usd_text,
  total_funded_usd_text,
  total_spent_usd_text,
  legacy_created_at,
  legacy_updated_at,
  captured_at
)
SELECT
  lower(hex(randomblob(16))),
  crew_id,
  id,
  CAST(balance_usd AS TEXT),
  CAST(total_funded_usd AS TEXT),
  CAST(total_spent_usd AS TEXT),
  created_at,
  updated_at,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM crew_wallets;

CREATE TABLE IF NOT EXISTS crew_treasury_spend_requests (
  id TEXT PRIMARY KEY,
  crew_id TEXT NOT NULL REFERENCES crews(id),
  requested_by_user_id TEXT NOT NULL REFERENCES users(id),
  requested_by_role TEXT NOT NULL
    CHECK (requested_by_role IN ('captain', 'treasurer')),
  independent_approver_user_id TEXT NOT NULL REFERENCES users(id),
  independent_approver_role TEXT NOT NULL
    CHECK (independent_approver_role IN ('captain', 'treasurer')),
  currency_code TEXT NOT NULL REFERENCES financial_currencies(currency_code),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  reason TEXT NOT NULL CHECK (length(trim(reason)) > 0),
  status TEXT NOT NULL DEFAULT 'pending_approval'
    CHECK (status IN (
      'pending_approval',
      'pending_cosign',
      'approved',
      'releasing',
      'rejected',
      'cancelled'
    )),
  required_cosigns INTEGER NOT NULL DEFAULT 0 CHECK (required_cosigns >= 0),
  reservation_transaction_id TEXT NOT NULL UNIQUE,
  approved_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_crew_treasury_spend_requests_crew
ON crew_treasury_spend_requests(crew_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_crew_treasury_spend_requests_approver
ON crew_treasury_spend_requests(independent_approver_user_id, status);

CREATE TABLE IF NOT EXISTS crew_treasury_spend_approvals (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES crew_treasury_spend_requests(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  approval_type TEXT NOT NULL
    CHECK (approval_type IN (
      'independent_approval',
      'moderator_cosign',
      'veto'
    )),
  reason TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(request_id, user_id, approval_type)
);

CREATE INDEX IF NOT EXISTS idx_crew_treasury_spend_approvals_request
ON crew_treasury_spend_approvals(request_id, approval_type);

CREATE TABLE IF NOT EXISTS crew_treasury_audit_events (
  id TEXT PRIMARY KEY,
  crew_id TEXT NOT NULL REFERENCES crews(id),
  request_id TEXT REFERENCES crew_treasury_spend_requests(id),
  actor_user_id TEXT REFERENCES users(id),
  event_type TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_crew_treasury_audit_history
ON crew_treasury_audit_events(crew_id, created_at DESC);

-- Reservation releases must be tied to a request that has first
-- transitioned to "releasing" inside the same ledger posting batch.
CREATE TRIGGER IF NOT EXISTS validate_crew_treasury_reservation_release
BEFORE UPDATE OF status ON ledger_transactions
WHEN OLD.status = 'draft'
  AND NEW.status = 'posted'
  AND NEW.source_module = 'crew_treasury'
  AND NEW.transaction_type = 'reservation_release'
BEGIN
  SELECT CASE
    WHEN NEW.reference IS NULL
      OR NOT EXISTS (
        SELECT 1
        FROM crew_treasury_spend_requests
        WHERE id = NEW.reference
          AND status = 'releasing'
      )
    THEN RAISE(
      ABORT,
      'Crew Treasury reservation release is not authorized'
    )
  END;
END;
