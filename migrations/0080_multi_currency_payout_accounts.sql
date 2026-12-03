-- ============================================================
-- 0080: MULTI-CURRENCY PAYOUT ACCOUNTS
-- One encrypted payout destination per user and settlement currency.
-- Existing encrypted NGN bank details are preserved.
-- ============================================================

CREATE TABLE user_payout_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL
    REFERENCES users(id) ON DELETE RESTRICT,

  currency_code TEXT NOT NULL
    REFERENCES financial_currencies(currency_code)
    ON UPDATE RESTRICT ON DELETE RESTRICT,

  country_code TEXT NOT NULL,
  bank_name TEXT NOT NULL,
  bank_code TEXT NOT NULL,
  account_name TEXT NOT NULL,

  account_number_ciphertext TEXT NOT NULL,
  account_number_iv TEXT NOT NULL,
  account_number_last4 TEXT NOT NULL,

  recipient_details_ciphertext TEXT,
  recipient_details_iv TEXT,

  is_active INTEGER NOT NULL DEFAULT 1
    CHECK (is_active IN (0, 1)),

  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,

  UNIQUE(user_id, currency_code)
);

CREATE INDEX idx_user_payout_accounts_user
ON user_payout_accounts(user_id, is_active);

-- Preserve existing encrypted NGN accounts.
INSERT INTO user_payout_accounts (
  id,
  user_id,
  currency_code,
  country_code,
  bank_name,
  bank_code,
  account_name,
  account_number_ciphertext,
  account_number_iv,
  account_number_last4,
  is_active,
  created_at,
  updated_at
)
SELECT
  lower(hex(randomblob(16))),
  user_id,
  'NGN',
  'NG',
  bank_name,
  bank_code,
  account_name,
  account_number_ciphertext,
  account_number_iv,
  account_number_last4,
  1,
  created_at,
  updated_at
FROM user_bank_details
WHERE account_number_ciphertext IS NOT NULL
  AND account_number_iv IS NOT NULL
  AND bank_code IS NOT NULL
ON CONFLICT(user_id, currency_code) DO NOTHING;
