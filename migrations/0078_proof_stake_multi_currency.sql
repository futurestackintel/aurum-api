-- AURUM 0078: Multi-currency proof stakes backed by the financial ledger.
-- Existing USD records are grandfathered; their historical obligations
-- are not falsely represented as ledger-funded balances.

ALTER TABLE post_stakes ADD COLUMN currency_code TEXT NOT NULL DEFAULT 'USD';

CREATE TRIGGER validate_post_stake_currency_insert
BEFORE INSERT ON post_stakes
WHEN NOT EXISTS (
  SELECT 1 FROM financial_currencies
  WHERE currency_code = NEW.currency_code
)
BEGIN
  SELECT RAISE(ABORT, 'Unsupported post stake currency');
END;

CREATE TRIGGER validate_post_stake_currency_update
BEFORE UPDATE OF currency_code ON post_stakes
WHEN NOT EXISTS (
  SELECT 1 FROM financial_currencies
  WHERE currency_code = NEW.currency_code
)
BEGIN
  SELECT RAISE(ABORT, 'Unsupported post stake currency');
END;

ALTER TABLE post_stakes ADD COLUMN amount_minor INTEGER NOT NULL DEFAULT 0
  CHECK (amount_minor >= 0);

ALTER TABLE post_stakes ADD COLUMN funding_transaction_id TEXT
  REFERENCES ledger_transactions(id);

ALTER TABLE post_stakes ADD COLUMN legacy_usd_record INTEGER NOT NULL DEFAULT 1
  CHECK (legacy_usd_record IN (0, 1));

ALTER TABLE posts ADD COLUMN stake_currency_code TEXT
  REFERENCES financial_currencies(currency_code);

CREATE INDEX idx_post_stakes_currency_status
ON post_stakes(currency_code, status);

CREATE TABLE post_stake_ledger_operations (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL UNIQUE REFERENCES post_stakes(post_id),
  outcome TEXT NOT NULL CHECK (outcome IN ('refund', 'slash')),
  currency_code TEXT NOT NULL REFERENCES financial_currencies(currency_code),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  ledger_transaction_id TEXT NOT NULL UNIQUE REFERENCES ledger_transactions(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TRIGGER validate_post_stake_ledger_operation
BEFORE INSERT ON post_stake_ledger_operations
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1
    FROM ledger_transactions
    WHERE id = NEW.ledger_transaction_id
      AND status = 'draft'
      AND source_module = 'proof_of_stake'
      AND transaction_type = CASE
        WHEN NEW.outcome = 'refund' THEN 'post_stake_refund'
        ELSE 'post_stake_slash'
      END
      AND json_extract(metadata_json, '$.post_id') = NEW.post_id
      AND json_extract(metadata_json, '$.currency_code') = NEW.currency_code
      AND json_extract(metadata_json, '$.amount_minor') = NEW.amount_minor
  )
  THEN RAISE(ABORT, 'Post stake operation does not match its ledger transaction')
  END;
END;

CREATE TRIGGER prevent_post_stake_operation_update
BEFORE UPDATE ON post_stake_ledger_operations
BEGIN
  SELECT RAISE(ABORT, 'Post stake ledger operations are immutable');
END;

CREATE TRIGGER prevent_post_stake_operation_delete
BEFORE DELETE ON post_stake_ledger_operations
BEGIN
  SELECT RAISE(ABORT, 'Post stake ledger operations cannot be deleted');
END;
