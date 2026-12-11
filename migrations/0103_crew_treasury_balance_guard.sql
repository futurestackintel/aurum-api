-- AURUM Stage 6
-- Migration 0103: Crew Treasury Available Balance Guard
--
-- Prevents Crew Treasury available accounts from being debited
-- beyond their posted ledger balance.
--
-- The check runs inside SQLite during the ledger write itself.
-- It protects both spending reservations and earnings
-- distribution reservations, including concurrent requests.

CREATE TRIGGER IF NOT EXISTS guard_crew_treasury_available_debit
BEFORE INSERT ON ledger_entries
WHEN NEW.entry_side = 'debit'
  AND EXISTS (
    SELECT 1
    FROM ledger_accounts
    WHERE id = NEW.account_id
      AND account_code LIKE 'CREW:AVAILABLE:%'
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
      'Insufficient available Crew Treasury balance'
    )
  END;

END;


-- Apply the same protection if a draft ledger entry is updated.

CREATE TRIGGER IF NOT EXISTS guard_crew_treasury_available_debit_update
BEFORE UPDATE OF account_id, entry_side, amount_minor
ON ledger_entries
WHEN NEW.entry_side = 'debit'
  AND EXISTS (
    SELECT 1
    FROM ledger_accounts
    WHERE id = NEW.account_id
      AND account_code LIKE 'CREW:AVAILABLE:%'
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
      'Insufficient available Crew Treasury balance'
    )
  END;

END;
