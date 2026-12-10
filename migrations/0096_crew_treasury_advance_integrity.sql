-- ============================================================
-- AURUM STAGE 6 — BATCH 4.2
-- Crew Treasury Advance Integrity Safeguards
-- ============================================================

-- One evidence submission per advance.
CREATE UNIQUE INDEX IF NOT EXISTS
idx_crew_treasury_advance_single_evidence
ON crew_treasury_advance_evidence(advance_id);


-- Only one successful reconciliation audit per spending request.
-- Each spending request can create only one advance.
CREATE UNIQUE INDEX IF NOT EXISTS
idx_crew_treasury_advance_single_reconciliation
ON crew_treasury_audit_events(request_id)
WHERE event_type = 'advance_reconciled';


-- Evidence can only be submitted by the designated purchaser
-- while the advance is still disbursed.
CREATE TRIGGER IF NOT EXISTS
validate_crew_treasury_advance_evidence
BEFORE INSERT ON crew_treasury_advance_evidence
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1
      FROM crew_treasury_advances
      WHERE id = NEW.advance_id
        AND purchaser_user_id = NEW.submitted_by_user_id
        AND status = 'disbursed'
    )
    THEN RAISE(
      ABORT,
      'Advance is not eligible for evidence submission'
    )
  END;
END;


-- Evidence insertion and status transition happen together.
CREATE TRIGGER IF NOT EXISTS
mark_crew_treasury_advance_evidence_submitted
AFTER INSERT ON crew_treasury_advance_evidence
BEGIN
  UPDATE crew_treasury_advances
  SET
    status = 'evidence_submitted',
    evidence_submitted_at = NEW.created_at,
    updated_at = NEW.created_at
  WHERE id = NEW.advance_id
    AND status = 'disbursed';
END;


-- Reconciliation must account for the complete advance.
CREATE TRIGGER IF NOT EXISTS
validate_crew_treasury_advance_reconciliation
BEFORE UPDATE OF status ON crew_treasury_advances
WHEN OLD.status = 'evidence_submitted'
  AND NEW.status = 'reconciled'
BEGIN
  SELECT CASE
    WHEN NEW.spent_amount_minor IS NULL
      OR NEW.spent_amount_minor + NEW.returned_amount_minor
        != NEW.amount_minor
    THEN RAISE(
      ABORT,
      'Advance reconciliation amounts do not balance'
    )
  END;

  SELECT CASE
    WHEN NEW.returned_amount_minor > 0
      AND NEW.return_transaction_id IS NULL
    THEN RAISE(
      ABORT,
      'Unused funds require a ledger return transaction'
    )
  END;

  SELECT CASE
    WHEN NEW.returned_amount_minor = 0
      AND NEW.return_transaction_id IS NOT NULL
    THEN RAISE(
      ABORT,
      'A zero-return reconciliation cannot reference a return transaction'
    )
  END;
END;


-- Once reconciled, an advance cannot be modified.
CREATE TRIGGER IF NOT EXISTS
prevent_crew_treasury_reconciled_advance_changes
BEFORE UPDATE ON crew_treasury_advances
WHEN OLD.status = 'reconciled'
BEGIN
  SELECT RAISE(
    ABORT,
    'A reconciled Crew Treasury advance is immutable'
  );
END;


-- A return ledger transaction cannot be posted unless its
-- advance reconciliation was successfully recorded in the
-- same atomic ledger posting batch.
CREATE TRIGGER IF NOT EXISTS
validate_crew_treasury_advance_return_posting
BEFORE UPDATE OF status ON ledger_transactions
WHEN OLD.status = 'draft'
  AND NEW.status = 'posted'
  AND NEW.source_module = 'crew_treasury'
  AND NEW.transaction_type = 'advance_return'
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (
      SELECT 1
      FROM crew_treasury_advances
      WHERE return_transaction_id = NEW.id
        AND status = 'reconciled'
        AND returned_amount_minor > 0
    )
    THEN RAISE(
      ABORT,
      'Crew Treasury advance return is not reconciled'
    )
  END;
END;
