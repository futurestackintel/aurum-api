-- AURUM Stage 6
-- Migration 0106: Crew Treasury Member Contributions
--
-- Enables active Crew members to contribute from their
-- personal available wallets into their Crew Treasury.
--
-- Contributions settle in one exact currency.
-- No FX or platform contribution fee is applied.
-- Every contribution is permanently recorded.

CREATE TABLE IF NOT EXISTS crew_treasury_contributions (
  id TEXT PRIMARY KEY,

  crew_id TEXT NOT NULL
    REFERENCES crews(id),

  contributor_user_id TEXT NOT NULL
    REFERENCES users(id),

  currency_code TEXT NOT NULL
    REFERENCES financial_currencies(currency_code),

  amount_minor INTEGER NOT NULL
    CHECK (amount_minor > 0),

  idempotency_key TEXT NOT NULL,

  transaction_id TEXT NOT NULL UNIQUE
    REFERENCES ledger_transactions(id),

  status TEXT NOT NULL DEFAULT 'processing'
    CHECK (status IN ('processing', 'completed')),

  created_at TEXT NOT NULL,
  completed_at TEXT,

  UNIQUE (
    crew_id,
    contributor_user_id,
    idempotency_key
  )
);


CREATE INDEX IF NOT EXISTS
idx_crew_treasury_contributions_crew_history
ON crew_treasury_contributions(
  crew_id,
  created_at DESC
);


CREATE INDEX IF NOT EXISTS
idx_crew_treasury_contributions_member_history
ON crew_treasury_contributions(
  contributor_user_id,
  created_at DESC
);


-- Protect the contributor's personal available wallet
-- against concurrent overdrafts during contributions.

CREATE TRIGGER IF NOT EXISTS
guard_crew_contribution_wallet_debit

BEFORE INSERT ON ledger_entries

WHEN NEW.entry_side = 'debit'

AND EXISTS (
  SELECT 1
  FROM ledger_transactions transaction
  JOIN ledger_accounts account
    ON account.id = NEW.account_id
  WHERE transaction.id = NEW.transaction_id
    AND transaction.source_module = 'crew_treasury'
    AND transaction.transaction_type = 'member_contribution'
    AND account.account_code LIKE 'USER:AVAILABLE:%'
)

BEGIN

  SELECT CASE
    WHEN (
      SELECT COALESCE(
        SUM(
          CASE
            WHEN entry.entry_side = 'credit'
              THEN entry.amount_minor
            ELSE -entry.amount_minor
          END
        ),
        0
      )
      FROM ledger_entries entry
      JOIN ledger_transactions transaction
        ON transaction.id = entry.transaction_id
      WHERE entry.account_id = NEW.account_id
        AND transaction.status = 'posted'
    ) < NEW.amount_minor

    THEN RAISE(
      ABORT,
      'Insufficient personal wallet balance for Crew contribution'
    )
  END;

END;


-- A contribution ledger transaction can only post when
-- its matching contribution record is in processing state
-- and both ledger entries match the authorized accounts.

CREATE TRIGGER IF NOT EXISTS
validate_crew_treasury_contribution_posting

BEFORE UPDATE OF status ON ledger_transactions

WHEN OLD.status = 'draft'
  AND NEW.status = 'posted'
  AND NEW.source_module = 'crew_treasury'
  AND NEW.transaction_type = 'member_contribution'

BEGIN

  SELECT CASE
    WHEN NEW.reference IS NULL

      OR NOT EXISTS (
        SELECT 1
        FROM crew_treasury_contributions contribution

        WHERE contribution.id = NEW.reference
          AND contribution.transaction_id = NEW.id
          AND contribution.status = 'processing'

          AND (
            SELECT COUNT(*)
            FROM ledger_entries
            WHERE transaction_id = NEW.id
          ) = 2

          AND EXISTS (
            SELECT 1
            FROM ledger_entries entry
            JOIN ledger_accounts account
              ON account.id = entry.account_id

            WHERE entry.transaction_id = NEW.id
              AND entry.entry_side = 'debit'
              AND entry.amount_minor = contribution.amount_minor
              AND entry.currency_code = contribution.currency_code
              AND account.account_code =
                'USER:AVAILABLE:'
                || contribution.contributor_user_id
                || ':'
                || contribution.currency_code
          )

          AND EXISTS (
            SELECT 1
            FROM ledger_entries entry
            JOIN ledger_accounts account
              ON account.id = entry.account_id

            WHERE entry.transaction_id = NEW.id
              AND entry.entry_side = 'credit'
              AND entry.amount_minor = contribution.amount_minor
              AND entry.currency_code = contribution.currency_code
              AND account.account_code =
                'CREW:AVAILABLE:'
                || contribution.crew_id
                || ':'
                || contribution.currency_code
          )
      )

    THEN RAISE(
      ABORT,
      'Crew Treasury contribution is not authorized'
    )
  END;

END;
