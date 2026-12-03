
-- AURUM 0077: Explicit currency for post tips.
--
-- Existing posts are assigned USD because the legacy post/tip
-- display was USD-denominated. New posts must explicitly choose
-- a currency through the application API.

ALTER TABLE posts
ADD COLUMN tip_currency_code TEXT NOT NULL DEFAULT 'USD'
REFERENCES financial_currencies(currency_code)
ON UPDATE RESTRICT
ON DELETE RESTRICT;

CREATE INDEX idx_posts_tip_currency
ON posts(tip_currency_code, created_at DESC);
