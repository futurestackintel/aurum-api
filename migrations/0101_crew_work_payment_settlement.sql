-- ============================================================
-- AURUM WORK: CREW PAYMENT SETTLEMENT
-- Gross client debit, 5% platform fee, 95% Crew Treasury.
-- Currency remains unchanged throughout settlement.
-- ============================================================

CREATE TABLE work_crew_payments (
  id TEXT PRIMARY KEY,

  engagement_id TEXT NOT NULL
    REFERENCES work_engagements(id) ON DELETE RESTRICT,

  client_user_id TEXT NOT NULL
    REFERENCES users(id) ON DELETE RESTRICT,

  provider_crew_id TEXT NOT NULL
    REFERENCES crews(id) ON DELETE RESTRICT,

  payment_type TEXT NOT NULL
    CHECK (payment_type IN ('fixed', 'hourly')),

  payment_key TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL UNIQUE,

  amount_minor INTEGER NOT NULL
    CHECK (amount_minor > 0),

  platform_fee_minor INTEGER NOT NULL
    CHECK (platform_fee_minor >= 0),

  crew_net_minor INTEGER NOT NULL
    CHECK (crew_net_minor > 0),

  currency TEXT NOT NULL
    REFERENCES financial_currencies(currency_code)
    ON DELETE RESTRICT,

  approved_minutes INTEGER
    CHECK (approved_minutes IS NULL OR approved_minutes > 0),

  ledger_transaction_id TEXT NOT NULL UNIQUE
    REFERENCES ledger_transactions(id) ON DELETE RESTRICT,

  created_at TEXT NOT NULL DEFAULT (
    strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  ),

  CHECK (
    amount_minor = platform_fee_minor + crew_net_minor
  )
);

CREATE INDEX idx_work_crew_payments_engagement
ON work_crew_payments(engagement_id, created_at);

CREATE INDEX idx_work_crew_payments_crew
ON work_crew_payments(provider_crew_id, currency, created_at);

CREATE UNIQUE INDEX idx_work_crew_payments_one_fixed
ON work_crew_payments(engagement_id)
WHERE payment_type = 'fixed';


-- Validate the Crew engagement, amount, currency and approved work.
CREATE TRIGGER validate_work_crew_payment_engagement
BEFORE INSERT ON work_crew_payments
BEGIN

  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1
      FROM work_engagements e
      WHERE e.id = NEW.engagement_id
        AND e.client_user_id = NEW.client_user_id
        AND e.provider_type = 'crew'
        AND e.provider_crew_id = NEW.provider_crew_id
        AND e.currency = NEW.currency
        AND e.status NOT IN ('cancelled', 'disputed')
    )
    THEN RAISE(
      ABORT,
      'Crew Work payment does not match its engagement'
    )
  END;

  SELECT CASE
    WHEN EXISTS (
      SELECT 1
      FROM work_disputes d
      WHERE d.engagement_id = NEW.engagement_id
        AND d.status IN ('open', 'under_review')
    )
    THEN RAISE(
      ABORT,
      'Cannot pay a Crew engagement with an active dispute'
    )
  END;

  SELECT CASE
    WHEN NEW.payment_type = 'fixed'
      AND NOT EXISTS (
        SELECT 1
        FROM work_engagements e
        WHERE e.id = NEW.engagement_id
          AND e.pricing_model = 'fixed'
          AND e.status = 'completed'
          AND NEW.amount_minor = e.agreed_fixed_amount_minor
          AND NEW.approved_minutes IS NULL
      )
    THEN RAISE(
      ABORT,
      'Invalid fixed-price Crew Work payment'
    )
  END;

  SELECT CASE
    WHEN NEW.payment_type = 'hourly'
      AND NOT EXISTS (
        SELECT 1
        FROM work_engagements e
        WHERE e.id = NEW.engagement_id
          AND e.pricing_model = 'hourly'
          AND e.status IN ('active', 'completed')
          AND NEW.approved_minutes = (
            SELECT COALESCE(SUM(duration_minutes), 0)
            FROM work_time_entries
            WHERE engagement_id = NEW.engagement_id
              AND status = 'approved'
          )
          AND NEW.amount_minor = (
            (
              NEW.approved_minutes * e.agreed_hourly_rate_minor + 59
            ) / 60
          ) - COALESCE((
            SELECT SUM(amount_minor)
            FROM work_crew_payments
            WHERE engagement_id = NEW.engagement_id
              AND payment_type = 'hourly'
          ), 0)
          AND (
            (
              NEW.approved_minutes * e.agreed_hourly_rate_minor + 59
            ) / 60
          ) <= e.agreed_spending_limit_minor
      )
    THEN RAISE(
      ABORT,
      'Invalid or excessive hourly Crew Work payment'
    )
  END;

END;


-- Require the corresponding draft ledger transaction.
CREATE TRIGGER validate_work_crew_payment_ledger
BEFORE INSERT ON work_crew_payments
BEGIN

  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1
      FROM ledger_transactions
      WHERE id = NEW.ledger_transaction_id
        AND source_module = 'work'
        AND transaction_type = 'crew_work_payment'
        AND status = 'draft'
    )
    THEN RAISE(
      ABORT,
      'Crew Work payment requires its draft ledger transaction'
    )
  END;

END;


-- Payment records are immutable.
CREATE TRIGGER prevent_work_crew_payment_update
BEFORE UPDATE ON work_crew_payments
BEGIN
  SELECT RAISE(
    ABORT,
    'Crew Work payment records are immutable'
  );
END;

CREATE TRIGGER prevent_work_crew_payment_delete
BEFORE DELETE ON work_crew_payments
BEGIN
  SELECT RAISE(
    ABORT,
    'Crew Work payment records cannot be deleted'
  );
END;


-- Prevent the client's available wallet from going negative.
CREATE TRIGGER prevent_crew_work_payment_overdraft
BEFORE UPDATE OF status ON ledger_transactions
WHEN OLD.status = 'draft'
  AND NEW.status = 'posted'
  AND NEW.source_module = 'work'
  AND NEW.transaction_type = 'crew_work_payment'
BEGIN

  SELECT CASE
    WHEN EXISTS (
      SELECT 1
      FROM (
        SELECT
          le.account_id,
          SUM(le.amount_minor) AS debit_minor
        FROM ledger_entries le
        JOIN ledger_accounts la
          ON la.id = le.account_id
        WHERE le.transaction_id = NEW.id
          AND le.entry_side = 'debit'
          AND la.owner_type = 'user'
          AND la.account_class = 'liability'
          AND la.normal_balance = 'credit'
          AND la.account_code LIKE 'USER:AVAILABLE:%'
        GROUP BY le.account_id
      ) requested

      WHERE (
        SELECT COALESCE(
          SUM(
            CASE
              WHEN prior.entry_side = 'credit'
                THEN prior.amount_minor
              ELSE -prior.amount_minor
            END
          ),
          0
        )
        FROM ledger_entries prior
        JOIN ledger_transactions tx
          ON tx.id = prior.transaction_id
        WHERE prior.account_id = requested.account_id
          AND tx.status = 'posted'
      ) < requested.debit_minor
    )

    THEN RAISE(
      ABORT,
      'Insufficient available wallet balance for Crew Work payment'
    )
  END;

END;
