-- AURUM Stage 5.4: monetary Challenge sponsorship
-- No wallet balances are changed by this migration.

ALTER TABLE challenges ADD COLUMN prize_target_minor INTEGER
  NOT NULL DEFAULT 0 CHECK (prize_target_minor >= 0);

ALTER TABLE challenges ADD COLUMN funding_deadline_at TEXT;

ALTER TABLE challenges ADD COLUMN funding_status TEXT
  NOT NULL DEFAULT 'not_required'
  CHECK (funding_status IN (
    'not_required',
    'seeking_sponsorship',
    'funding_secured',
    'open_for_participation',
    'expired'
  ));

CREATE INDEX idx_challenges_funding_status
ON challenges(funding_status, funding_deadline_at);

CREATE TABLE challenge_sponsorships (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL
    REFERENCES challenges(id) ON DELETE RESTRICT,
  sponsor_user_id TEXT NOT NULL
    REFERENCES users(id) ON DELETE RESTRICT,
  currency_code TEXT NOT NULL
    REFERENCES financial_currencies(currency_code),
  proposed_amount_minor INTEGER NOT NULL
    CHECK (proposed_amount_minor > 0),
  agreed_amount_minor INTEGER
    CHECK (agreed_amount_minor IS NULL OR agreed_amount_minor > 0),
  message TEXT,
  terms_json TEXT NOT NULL
    CHECK (json_valid(terms_json)),
  status TEXT NOT NULL DEFAULT 'proposed'
    CHECK (status IN (
      'proposed', 'accepted', 'declined', 'withdrawn', 'cancelled'
    )),
  accepted_at TEXT,
  created_at TEXT NOT NULL DEFAULT
    (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT
    (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE UNIQUE INDEX idx_challenge_sponsorship_active_sponsor
ON challenge_sponsorships(challenge_id, sponsor_user_id)
WHERE status IN ('proposed', 'accepted');

CREATE INDEX idx_challenge_sponsorships_challenge
ON challenge_sponsorships(challenge_id, status, created_at);

CREATE TABLE challenge_sponsorship_contributions (
  id TEXT PRIMARY KEY,
  sponsorship_id TEXT NOT NULL
    REFERENCES challenge_sponsorships(id) ON DELETE RESTRICT,
  challenge_id TEXT NOT NULL
    REFERENCES challenges(id) ON DELETE RESTRICT,
  sponsor_user_id TEXT NOT NULL
    REFERENCES users(id) ON DELETE RESTRICT,
  currency_code TEXT NOT NULL
    REFERENCES financial_currencies(currency_code),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  idempotency_key TEXT NOT NULL,
  ledger_transaction_id TEXT NOT NULL
    REFERENCES ledger_transactions(id) ON DELETE RESTRICT,
  refund_ledger_transaction_id TEXT
    REFERENCES ledger_transactions(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN (
      'pending', 'posted', 'refunded', 'reconciliation_required'
    )),
  created_at TEXT NOT NULL DEFAULT
    (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT
    (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(challenge_id, sponsor_user_id, idempotency_key)
);

CREATE INDEX idx_challenge_sponsorship_contributions_challenge
ON challenge_sponsorship_contributions(challenge_id, status);

CREATE INDEX idx_challenge_sponsorship_contributions_sponsor
ON challenge_sponsorship_contributions(sponsor_user_id, created_at);

CREATE TRIGGER validate_challenge_sponsorship_currency
BEFORE INSERT ON challenge_sponsorships
WHEN NEW.currency_code != (
  SELECT currency_code FROM challenges WHERE id = NEW.challenge_id
)
BEGIN
  SELECT RAISE(ABORT, 'Sponsorship currency must match Challenge currency');
END;

CREATE TRIGGER prevent_accepted_sponsorship_terms_change
BEFORE UPDATE OF
  challenge_id,
  sponsor_user_id,
  currency_code,
  proposed_amount_minor,
  agreed_amount_minor,
  message,
  terms_json
ON challenge_sponsorships
WHEN OLD.status = 'accepted'
BEGIN
  SELECT RAISE(ABORT, 'Accepted sponsorship terms are immutable');
END;

CREATE TRIGGER prevent_challenge_sponsorship_delete
BEFORE DELETE ON challenge_sponsorships
BEGIN
  SELECT RAISE(ABORT, 'Sponsorship audit records cannot be deleted');
END;

CREATE TRIGGER validate_sponsorship_contribution_insert
BEFORE INSERT ON challenge_sponsorship_contributions
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1
      FROM challenge_sponsorships s
      JOIN challenges c ON c.id = s.challenge_id
      WHERE s.id = NEW.sponsorship_id
        AND s.challenge_id = NEW.challenge_id
        AND s.sponsor_user_id = NEW.sponsor_user_id
        AND s.currency_code = NEW.currency_code
        AND s.status = 'accepted'
        AND c.moderation_status = 'approved'
        AND c.status = 'draft'
        AND c.funding_status IN (
          'seeking_sponsorship', 'funding_secured'
        )
        AND c.funding_deadline_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    )
    THEN RAISE(ABORT, 'Sponsorship is not eligible for funding')
  END;

  SELECT CASE
    WHEN NEW.currency_code != (
      SELECT currency_code FROM challenges WHERE id = NEW.challenge_id
    )
    THEN RAISE(ABORT, 'Contribution currency must match Challenge currency')
  END;
END;

CREATE TRIGGER validate_sponsorship_contribution_posted
BEFORE UPDATE OF status ON challenge_sponsorship_contributions
WHEN NEW.status = 'posted'
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1 FROM ledger_transactions
      WHERE id = NEW.ledger_transaction_id
        AND status = 'posted'
    )
    THEN RAISE(ABORT, 'Posted sponsorship requires a posted ledger transaction')
  END;
END;

CREATE TRIGGER prevent_posted_sponsorship_contribution_mutation
BEFORE UPDATE ON challenge_sponsorship_contributions
WHEN OLD.status IN ('posted', 'refunded')
 AND (
   NEW.sponsorship_id != OLD.sponsorship_id
   OR NEW.challenge_id != OLD.challenge_id
   OR NEW.sponsor_user_id != OLD.sponsor_user_id
   OR NEW.currency_code != OLD.currency_code
   OR NEW.amount_minor != OLD.amount_minor
   OR NEW.idempotency_key != OLD.idempotency_key
   OR NEW.ledger_transaction_id != OLD.ledger_transaction_id
 )
BEGIN
  SELECT RAISE(ABORT, 'Posted sponsorship contribution is immutable');
END;

CREATE TRIGGER prevent_sponsorship_contribution_delete
BEFORE DELETE ON challenge_sponsorship_contributions
BEGIN
  SELECT RAISE(ABORT, 'Sponsorship contribution records cannot be deleted');
END;

CREATE TABLE challenge_funding_deadline_history (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL
    REFERENCES challenges(id) ON DELETE RESTRICT,
  changed_by TEXT NOT NULL
    REFERENCES users(id) ON DELETE RESTRICT,
  previous_deadline_at TEXT NOT NULL,
  new_deadline_at TEXT NOT NULL,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT
    (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_challenge_funding_deadline_history
ON challenge_funding_deadline_history(challenge_id, created_at);
