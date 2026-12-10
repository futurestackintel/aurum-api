-- ============================================================
-- AURUM STAGE 6 — BATCH 4.1
-- Crew Treasury Spending Operations
-- ============================================================

-- Extend existing spending requests.
ALTER TABLE crew_treasury_spend_requests
ADD COLUMN category TEXT NOT NULL DEFAULT 'operations'
CHECK (category IN (
  'software_subscriptions',
  'equipment_assets',
  'project_expenses',
  'operations',
  'training_development',
  'emergency'
));

ALTER TABLE crew_treasury_spend_requests
ADD COLUMN purchaser_user_id TEXT REFERENCES users(id);

CREATE INDEX IF NOT EXISTS idx_crew_treasury_spend_purchaser
ON crew_treasury_spend_requests(crew_id, purchaser_user_id, status);


-- ------------------------------------------------------------
-- PURCHASER ADVANCES
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS crew_treasury_advances (
  id TEXT PRIMARY KEY,
  crew_id TEXT NOT NULL REFERENCES crews(id),
  request_id TEXT NOT NULL UNIQUE
    REFERENCES crew_treasury_spend_requests(id),
  purchaser_user_id TEXT NOT NULL REFERENCES users(id),
  currency_code TEXT NOT NULL
    REFERENCES financial_currencies(currency_code),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),

  status TEXT NOT NULL DEFAULT 'disbursed'
    CHECK (status IN (
      'disbursed',
      'evidence_submitted',
      'disputed',
      'reconciled'
    )),

  disbursement_transaction_id TEXT NOT NULL UNIQUE
    REFERENCES ledger_transactions(id),

  spent_amount_minor INTEGER,
  returned_amount_minor INTEGER NOT NULL DEFAULT 0
    CHECK (returned_amount_minor >= 0),

  return_transaction_id TEXT UNIQUE
    REFERENCES ledger_transactions(id),

  disbursed_at TEXT NOT NULL,
  evidence_submitted_at TEXT,
  reconciled_at TEXT,

  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,

  CHECK (
    spent_amount_minor IS NULL
    OR (
      spent_amount_minor >= 0
      AND spent_amount_minor <= amount_minor
    )
  ),

  CHECK (returned_amount_minor <= amount_minor)
);

CREATE INDEX IF NOT EXISTS idx_crew_treasury_advances_crew
ON crew_treasury_advances(crew_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_crew_treasury_advances_purchaser
ON crew_treasury_advances(crew_id, purchaser_user_id, status);


-- A purchaser cannot receive another advance from the same Crew
-- while an earlier advance remains outstanding.
CREATE UNIQUE INDEX IF NOT EXISTS idx_crew_treasury_one_outstanding_advance
ON crew_treasury_advances(crew_id, purchaser_user_id)
WHERE status IN (
  'disbursed',
  'evidence_submitted',
  'disputed'
);


-- ------------------------------------------------------------
-- RECEIPTS AND PAYMENT EVIDENCE
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS crew_treasury_advance_evidence (
  id TEXT PRIMARY KEY,
  advance_id TEXT NOT NULL
    REFERENCES crew_treasury_advances(id),
  submitted_by_user_id TEXT NOT NULL REFERENCES users(id),

  evidence_type TEXT NOT NULL
    CHECK (evidence_type IN (
      'receipt',
      'invoice',
      'payment_confirmation',
      'other'
    )),

  evidence_url TEXT,
  description TEXT NOT NULL
    CHECK (length(trim(description)) BETWEEN 1 AND 2000),

  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_crew_treasury_advance_evidence
ON crew_treasury_advance_evidence(advance_id, created_at DESC);


-- ------------------------------------------------------------
-- SHARED CREW SUBSCRIPTIONS
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS crew_treasury_subscriptions (
  id TEXT PRIMARY KEY,
  crew_id TEXT NOT NULL REFERENCES crews(id),
  name TEXT NOT NULL,
  provider_name TEXT,
  administrator_user_id TEXT NOT NULL REFERENCES users(id),
  currency_code TEXT NOT NULL
    REFERENCES financial_currencies(currency_code),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),

  billing_frequency TEXT NOT NULL
    CHECK (billing_frequency IN (
      'weekly',
      'monthly',
      'quarterly',
      'yearly'
    )),

  renewal_date TEXT,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'paused', 'cancelled')),

  notes TEXT,
  created_by_user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_crew_treasury_subscriptions
ON crew_treasury_subscriptions(crew_id, status, renewal_date);


CREATE TABLE IF NOT EXISTS crew_treasury_subscription_beneficiaries (
  subscription_id TEXT NOT NULL
    REFERENCES crew_treasury_subscriptions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  PRIMARY KEY(subscription_id, user_id)
);


-- ------------------------------------------------------------
-- CREW-OWNED ASSETS
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS crew_treasury_assets (
  id TEXT PRIMARY KEY,
  crew_id TEXT NOT NULL REFERENCES crews(id),
  name TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL DEFAULT 'equipment',
  currency_code TEXT NOT NULL
    REFERENCES financial_currencies(currency_code),
  purchase_amount_minor INTEGER NOT NULL
    CHECK (purchase_amount_minor >= 0),

  purchased_at TEXT,
  custodian_user_id TEXT REFERENCES users(id),

  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN (
      'active',
      'under_maintenance',
      'lost',
      'retired',
      'disposed'
    )),

  created_by_user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_crew_treasury_assets
ON crew_treasury_assets(crew_id, status, created_at DESC);


CREATE TABLE IF NOT EXISTS crew_treasury_asset_custody_history (
  id TEXT PRIMARY KEY,
  asset_id TEXT NOT NULL
    REFERENCES crew_treasury_assets(id),
  previous_custodian_user_id TEXT REFERENCES users(id),
  new_custodian_user_id TEXT REFERENCES users(id),
  changed_by_user_id TEXT NOT NULL REFERENCES users(id),
  reason TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_crew_treasury_asset_custody
ON crew_treasury_asset_custody_history(asset_id, created_at DESC);
