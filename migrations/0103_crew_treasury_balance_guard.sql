-- AURUM Stage 6
-- Migration 0103: Crew Treasury Balance Guards
--
-- Prevents Crew Treasury Available and Held accounts
-- from being debited beyond their posted ledger balances.
--
-- The checks run inside SQLite during ledger writes.
-- This protects spending reservations, earnings distributions,
-- and reservation releases against concurrent overdrafts.

CREATE TRIGGER IF NOT EXISTS guard_crew_treasury_balance_debit
BEFORE INSERT ON ledger_entries
WHEN NEW.entry_side = 'debit'
  AND EXISTS (
    SELECT 1
    FROM ledger_accounts
    WHERE id = NEW.account_id
      AND (
        account_code LIKE 'CREW:AVAILABLE:%'
        OR account_code LIKE 'CREW:HELD:%'
      )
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
      'Insufficient Crew Treasury account balance'
    )
  END;

END;


CREATE TRIGGER IF NOT EXISTS guard_crew_treasury_balance_debit_update
BEFORE UPDATE OF account_id, entry_side, amount_minor
ON ledger_entries
WHEN NEW.entry_side = 'debit'
  AND EXISTS (
    SELECT 1
    FROM ledger_accounts
    WHERE id = NEW.account_id
      AND (
        account_code LIKE 'CREW:AVAILABLE:%'
        OR account_code LIKE 'CREW:HELD:%'
      )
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
      'Insufficient Crew Treasury account balance'
    )
  END;

END;
