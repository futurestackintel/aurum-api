-- ============================================================
-- 0079: Enable AURUM launch currencies
--
-- Launch payment routing:
-- NGN -> Paystack
-- USD, GHS, KES, ZAR -> Flutterwave
--
-- This migration enables ledger currencies only.
-- It does not create FX rates or convert balances.
-- ============================================================

INSERT INTO financial_currencies (
  currency_code,
  minor_unit_exponent,
  is_enabled
)
VALUES
  ('NGN', 2, 1),
  ('USD', 2, 1),
  ('GHS', 2, 1),
  ('KES', 2, 1),
  ('ZAR', 2, 1)
ON CONFLICT(currency_code)
DO UPDATE SET
  is_enabled = 1;
