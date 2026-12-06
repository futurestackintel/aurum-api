
-- AURUM 0077: Explicit currency for post tips.
--
-- Existing posts retain USD as their historical tip currency.
-- New posts must explicitly provide a supported currency through
-- the application API.
--
-- SQLite does not permit adding a REFERENCES column with a
-- non-NULL default, so the column is added nullable, existing
-- rows are backfilled, and triggers enforce the required value.

ALTER TABLE posts
ADD COLUMN tip_currency_code TEXT
REFERENCES financial_currencies(currency_code)
ON UPDATE RESTRICT
ON DELETE RESTRICT;

UPDATE posts
SET tip_currency_code = 'USD'
WHERE tip_currency_code IS NULL;

CREATE TRIGGER validate_post_tip_currency_insert
BEFORE INSERT ON posts
WHEN NEW.tip_currency_code IS NULL
  OR NOT EXISTS (
    SELECT 1
    FROM financial_currencies
    WHERE currency_code = NEW.tip_currency_code
  )
BEGIN
  SELECT RAISE(ABORT, 'A valid post tip currency is required');
END;

CREATE TRIGGER validate_post_tip_currency_update
BEFORE UPDATE OF tip_currency_code ON posts
WHEN NEW.tip_currency_code IS NULL
  OR NOT EXISTS (
    SELECT 1
    FROM financial_currencies
    WHERE currency_code = NEW.tip_currency_code
  )
BEGIN
  SELECT RAISE(ABORT, 'A valid post tip currency is required');
END;

CREATE INDEX idx_posts_tip_currency
ON posts(tip_currency_code, created_at DESC);
