-- ============================================================
-- AURUM STAGE 8: REFERRAL & MARKETER FOUNDATION
-- Migration 0122
--
-- Establishes marketer applications, approvals, configurable
-- multi-currency commissions and external payout tracking.
--
-- This migration does NOT:
-- - Credit user wallets.
-- - Create financial ledger transactions.
-- - Initiate external payouts.
-- - Automatically pay marketers.
-- ============================================================

-- 1. MARKETER APPLICATIONS

CREATE TABLE marketer_applications (
  id TEXT PRIMARY KEY,

  user_id TEXT NOT NULL
    REFERENCES users(id)
    ON DELETE RESTRICT,

  promotion_channels_json TEXT NOT NULL
    CHECK (json_valid(promotion_channels_json)),

  audience_description TEXT NOT NULL,

  application_note TEXT,

  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (
      status IN (
        'pending',
        'approved',
        'rejected'
      )
    ),

  review_note TEXT,

  reviewed_by TEXT,
  reviewed_at TEXT,

  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX idx_marketer_application_active_user
ON marketer_applications(user_id)
WHERE status IN ('pending', 'approved');


CREATE INDEX idx_marketer_application_status
ON marketer_applications(status, created_at);


-- 2. APPROVED MARKETERS

CREATE TABLE marketers (
  user_id TEXT PRIMARY KEY
    REFERENCES users(id)
    ON DELETE RESTRICT,

  status TEXT NOT NULL DEFAULT 'active'
    CHECK (
      status IN (
        'active',
        'suspended'
      )
    ),

  approved_by TEXT NOT NULL,
  approved_at TEXT NOT NULL,

  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX idx_marketers_status
ON marketers(status, approved_at);


-- 3. PER-CURRENCY COMMISSION CONFIGURATION

CREATE TABLE referral_commission_settings (
  currency_code TEXT PRIMARY KEY
    REFERENCES financial_currencies(currency_code)
    ON DELETE RESTRICT,

  commission_rate_bps INTEGER NOT NULL DEFAULT 0
    CHECK (
      commission_rate_bps >= 0
      AND commission_rate_bps <= 10000
    ),

  minimum_payout_minor INTEGER NOT NULL DEFAULT 0
    CHECK (minimum_payout_minor >= 0),

  is_enabled INTEGER NOT NULL DEFAULT 0
    CHECK (is_enabled IN (0, 1)),

  updated_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);


-- 4. MARKETER COMMISSION RECORDS

CREATE TABLE referral_commissions (
  id TEXT PRIMARY KEY,

  marketer_id TEXT NOT NULL
    REFERENCES marketers(user_id)
    ON DELETE RESTRICT,

  referred_user_id TEXT NOT NULL
    REFERENCES users(id)
    ON DELETE RESTRICT,

  deposit_operation_id TEXT NOT NULL
    REFERENCES financial_payment_operations(id)
    ON DELETE RESTRICT,

  currency_code TEXT NOT NULL
    REFERENCES financial_currencies(currency_code)
    ON DELETE RESTRICT,

  deposit_amount_minor INTEGER NOT NULL
    CHECK (deposit_amount_minor > 0),

  commission_rate_bps INTEGER NOT NULL
    CHECK (
      commission_rate_bps >= 0
      AND commission_rate_bps <= 10000
    ),

  commission_amount_minor INTEGER NOT NULL
    CHECK (commission_amount_minor > 0),

  status TEXT NOT NULL DEFAULT 'eligible'
    CHECK (
      status IN (
        'eligible',
        'paid',
        'reversed',
        'cancelled'
      )
    ),

  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,

  UNIQUE(referred_user_id),
  UNIQUE(deposit_operation_id)
);


CREATE INDEX idx_referral_commissions_marketer
ON referral_commissions(marketer_id, status, currency_code);


CREATE INDEX idx_referral_commissions_referred
ON referral_commissions(referred_user_id);


-- 5. MARKETER PAYOUT REQUESTS

CREATE TABLE marketer_payout_requests (
  id TEXT PRIMARY KEY,

  marketer_id TEXT NOT NULL
    REFERENCES marketers(user_id)
    ON DELETE RESTRICT,

  currency_code TEXT NOT NULL
    REFERENCES financial_currencies(currency_code)
    ON DELETE RESTRICT,

  amount_minor INTEGER NOT NULL
    CHECK (amount_minor > 0),

  status TEXT NOT NULL DEFAULT 'requested'
    CHECK (
      status IN (
        'requested',
        'approved',
        'paid',
        'rejected',
        'cancelled'
      )
    ),

  requested_at TEXT NOT NULL,

  payment_due_at TEXT NOT NULL,

  reviewed_by TEXT,
  reviewed_at TEXT,

  paid_by TEXT,
  paid_at TEXT,

  external_payment_reference TEXT,

  admin_note TEXT,

  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);


CREATE INDEX idx_marketer_payout_status
ON marketer_payout_requests(status, requested_at);


CREATE INDEX idx_marketer_payout_user
ON marketer_payout_requests(marketer_id, currency_code, status);


-- 6. COMMISSION-TO-PAYOUT RECORDS

CREATE TABLE marketer_payout_items (
  payout_request_id TEXT NOT NULL
    REFERENCES marketer_payout_requests(id)
    ON DELETE RESTRICT,

  commission_id TEXT NOT NULL
    REFERENCES referral_commissions(id)
    ON DELETE RESTRICT,

  amount_minor INTEGER NOT NULL
    CHECK (amount_minor > 0),

  created_at TEXT NOT NULL,

  PRIMARY KEY (
    payout_request_id,
    commission_id
  ),

  UNIQUE(commission_id)
);


CREATE INDEX idx_marketer_payout_items_commission
ON marketer_payout_items(commission_id);


-- ============================================================
-- END MIGRATION 0122
-- ============================================================
