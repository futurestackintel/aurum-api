
import { AccountProvisioningService } from './accountProvisioning.js';
import { LedgerService } from './ledger.js';
import { toMinorUnits } from './money.js';

const LAUNCH_CURRENCIES = ['NGN', 'USD', 'GHS', 'KES', 'ZAR'];

function nowISO() {
  return new Date().toISOString();
}

async function getUserId(clerkId, db) {
  const user = await db.prepare(`
    SELECT id FROM users WHERE clerk_id = ?
  `).bind(clerkId).first();

  return user?.id || null;
}

async function getMember(crewId, userId, db) {
  return db.prepare(`
    SELECT role
    FROM crew_members
    WHERE crew_id = ? AND user_id = ?
  `).bind(crewId, userId).first();
}

async function getRequest(requestId, db) {
  return db.prepare(`
    SELECT *
    FROM crew_treasury_spend_requests
    WHERE id = ?
  `).bind(requestId).first();
}

async function getAccountBalance(accountId, db) {
  const row = await db.prepare(`
    SELECT COALESCE(
      SUM(
        CASE
          WHEN entry.entry_side = 'credit' THEN entry.amount_minor
          ELSE -entry.amount_minor
        END
      ),
      0
    ) AS balance_minor
    FROM ledger_entries entry
    JOIN ledger_transactions transaction
      ON transaction.id = entry.transaction_id
    WHERE entry.account_id = ?
      AND transaction.status = 'posted'
  `).bind(accountId).first();

  return Number(row?.balance_minor || 0);
}

async function getCrewAccounts(crewId, currencyCode, db) {
  const provisioning = new AccountProvisioningService(db);
  const provisioned = await provisioning.provisionCrewAccounts(
    crewId,
    currencyCode
  );

  const available = provisioned.accounts.find(
    account => account.account_code ===
      `CREW:AVAILABLE:${crewId}:${currencyCode}`
  );

  const held = provisioned.accounts.find(
    account => account.account_code ===
      `CREW:HELD:${crewId}:${currencyCode}`
  );

  if (!available || !held) {
    throw new Error(`Crew Treasury accounts are unavailable for ${currencyCode}`);
  }

  return { available, held };
}

async function getEnabledLaunchCurrencies(db) {
  const { results } = await db.prepare(`
    SELECT currency_code, minor_unit_exponent
    FROM financial_currencies
    WHERE is_enabled = 1
      AND currency_code IN ('NGN', 'USD', 'GHS', 'KES', 'ZAR')
    ORDER BY CASE currency_code
      WHEN 'NGN' THEN 1
      WHEN 'USD' THEN 2
      WHEN 'GHS' THEN 3
      WHEN 'KES' THEN 4
      WHEN 'ZAR' THEN 5
      ELSE 6
    END
  `).all();

  return results || [];
}

async function writeAuditEvent(
  db,
  crewId,
  requestId,
  actorUserId,
  eventType,
  details = {}
) {
  await db.prepare(`
    INSERT INTO crew_treasury_audit_events (
      id,
      crew_id,
      request_id,
      actor_user_id,
      event_type,
      details_json,
      created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(
    crypto.randomUUID(),
    crewId,
    requestId || null,
    actorUserId || null,
    eventType,
    JSON.stringify(details),
    nowISO()
  ).run();
}

export async function getCrewTreasury(crewId, clerkId, db) {
  const userId = await getUserId(clerkId, db);
  if (!userId) return { error: 'User not found' };

  const membership = await getMember(crewId, userId, db);
  if (!membership) {
    return { error: 'You are not a member of this crew' };
  }

  const crew = await db.prepare(`
    SELECT id, is_frozen
    FROM crews
    WHERE id = ?
  `).bind(crewId).first();

  if (!crew) return { error: 'Crew not found' };

  const currencies = await getEnabledLaunchCurrencies(db);
  const balances = [];

  for (const currency of currencies) {
    const accounts = await getCrewAccounts(
      crewId,
      currency.currency_code,
      db
    );

    const [availableMinor, heldMinor] = await Promise.all([
      getAccountBalance(accounts.available.id, db),
      getAccountBalance(accounts.held.id, db),
    ]);

    balances.push({
      currency_code: currency.currency_code,
      minor_unit_exponent: currency.minor_unit_exponent,
      available_minor: availableMinor,
      held_minor: heldMinor,
    });
  }

  const legacy = await db.prepare(`
    SELECT
      balance_usd_text,
      total_funded_usd_text,
      total_spent_usd_text,
      status,
      captured_at
    FROM crew_treasury_legacy_snapshots
    WHERE crew_id = ?
  `).bind(crewId).first();

  const { results: requests } = await db.prepare(`
    SELECT
      request.id,
      request.currency_code,
      request.amount_minor,
      request.reason,
	  request.category,
request.purchaser_user_id,
purchaser.username AS purchaser_username,
      request.status,
      request.requested_by_role,
	  request.requested_by_user_id,
	  request.independent_approver_user_id,
      request.independent_approver_role,
      request.required_cosigns,
      request.approved_at,
      request.created_at,
      requester.username AS requested_by_username,
      approver.username AS approver_username,
      (
        SELECT COUNT(*)
        FROM crew_treasury_spend_approvals approval
        WHERE approval.request_id = request.id
          AND approval.approval_type = 'moderator_cosign'
      ) AS cosigns_received
    FROM crew_treasury_spend_requests request
    LEFT JOIN users requester
      ON requester.id = request.requested_by_user_id
	  LEFT JOIN users purchaser
  ON purchaser.id = request.purchaser_user_id
    LEFT JOIN users approver
      ON approver.id = request.independent_approver_user_id
    WHERE request.crew_id = ?
    ORDER BY request.created_at DESC
    LIMIT 50
  `).bind(crewId).all();

	  const { results: advances } = await db.prepare(`
    SELECT
      advance.id,
      advance.request_id,
      advance.purchaser_user_id,
      purchaser.username AS purchaser_username,
      advance.currency_code,
      advance.amount_minor,
      advance.spent_amount_minor,
      advance.returned_amount_minor,
      advance.status,
      advance.disbursed_at,
      advance.evidence_submitted_at,
      advance.reconciled_at
    FROM crew_treasury_advances advance
    LEFT JOIN users purchaser
      ON purchaser.id = advance.purchaser_user_id
    WHERE advance.crew_id = ?
    ORDER BY advance.created_at DESC
    LIMIT 50
  `).bind(crewId).all();

	  const { results: distributions } = await db.prepare(`
    SELECT
      distribution.id,
      distribution.currency_code,
      distribution.total_amount_minor,
      distribution.reason,
      distribution.status,
      distribution.requested_by_user_id,
      requester.username AS requester_username,
      distribution.independent_approver_user_id,
      approver.username AS approver_username,
      distribution.reservation_transaction_id,
      distribution.distribution_transaction_id,
      distribution.approved_at,
      distribution.completed_at,
      distribution.created_at
    FROM crew_treasury_distributions distribution
    LEFT JOIN users requester
      ON requester.id = distribution.requested_by_user_id
    LEFT JOIN users approver
      ON approver.id = distribution.independent_approver_user_id
    WHERE distribution.crew_id = ?
    ORDER BY distribution.created_at DESC
    LIMIT 50
  `).bind(crewId).all();

  const { results: distributionAllocations } = await db.prepare(`
    SELECT
      allocation.distribution_id,
      allocation.recipient_user_id,
      allocation.amount_minor,
      allocation.currency_code,
      recipient.username AS recipient_username
    FROM crew_treasury_distribution_allocations allocation
    LEFT JOIN users recipient
      ON recipient.id = allocation.recipient_user_id
    WHERE allocation.crew_id = ?
    ORDER BY allocation.created_at ASC
  `).bind(crewId).all();

  const allocationsByDistribution = {};

  for (const allocation of distributionAllocations || []) {
    if (!allocationsByDistribution[allocation.distribution_id]) {
      allocationsByDistribution[allocation.distribution_id] = [];
    }

    allocationsByDistribution[allocation.distribution_id].push(allocation);
  }

  const distributionHistory = (distributions || []).map(distribution => ({
    ...distribution,
    allocations:
      allocationsByDistribution[distribution.id] || [],
  }));

	  const { results: contributions } = await db.prepare(`
    SELECT
      contribution.id,
      contribution.contributor_user_id,
      contributor.username AS contributor_username,
      contribution.currency_code,
      contribution.amount_minor,
      contribution.transaction_id,
      contribution.status,
      contribution.created_at,
      contribution.completed_at
    FROM crew_treasury_contributions contribution
    LEFT JOIN users contributor
      ON contributor.id = contribution.contributor_user_id
    WHERE contribution.crew_id = ?
    ORDER BY contribution.created_at DESC
    LIMIT 50
  `).bind(crewId).all();

  const { results: subscriptions } = await db.prepare(`
    SELECT
      subscription.id,
      subscription.name,
      subscription.provider_name,
      subscription.administrator_user_id,
      administrator.username AS administrator_username,
      subscription.currency_code,
      subscription.amount_minor,
      subscription.billing_frequency,
      subscription.renewal_date,
      subscription.status,
      subscription.notes,
      subscription.created_at,
      subscription.updated_at
    FROM crew_treasury_subscriptions subscription
    LEFT JOIN users administrator
      ON administrator.id = subscription.administrator_user_id
    WHERE subscription.crew_id = ?
    ORDER BY
      CASE subscription.status
        WHEN 'active' THEN 1
        WHEN 'paused' THEN 2
        ELSE 3
      END,
      subscription.renewal_date ASC
    LIMIT 100
  `).bind(crewId).all();

  const { results: beneficiaries } = await db.prepare(`
    SELECT
      beneficiary.subscription_id,
      beneficiary.user_id,
      member.username
    FROM crew_treasury_subscription_beneficiaries beneficiary
    LEFT JOIN users member
      ON member.id = beneficiary.user_id
    JOIN crew_treasury_subscriptions subscription
      ON subscription.id = beneficiary.subscription_id
    WHERE subscription.crew_id = ?
  `).bind(crewId).all();

  const beneficiariesBySubscription = {};

  for (const beneficiary of beneficiaries || []) {
    if (!beneficiariesBySubscription[beneficiary.subscription_id]) {
      beneficiariesBySubscription[beneficiary.subscription_id] = [];
    }

    beneficiariesBySubscription[beneficiary.subscription_id].push({
      user_id: beneficiary.user_id,
      username: beneficiary.username || null,
    });
  }

  const { results: assets } = await db.prepare(`
    SELECT
      asset.id,
      asset.name,
      asset.description,
      asset.category,
      asset.currency_code,
      asset.purchase_amount_minor,
      asset.purchased_at,
      asset.custodian_user_id,
      custodian.username AS custodian_username,
      asset.status,
      asset.created_by_user_id,
      asset.created_at,
      asset.updated_at
    FROM crew_treasury_assets asset
    LEFT JOIN users custodian
      ON custodian.id = asset.custodian_user_id
    WHERE asset.crew_id = ?
    ORDER BY asset.created_at DESC
    LIMIT 100
  `).bind(crewId).all();

  const { results: custodyHistory } = await db.prepare(`
    SELECT
      history.id,
      history.asset_id,
      history.previous_custodian_user_id,
      previous.username AS previous_custodian_username,
      history.new_custodian_user_id,
      next.username AS new_custodian_username,
      history.changed_by_user_id,
      actor.username AS changed_by_username,
      history.reason,
      history.created_at
    FROM crew_treasury_asset_custody_history history
    JOIN crew_treasury_assets asset
      ON asset.id = history.asset_id
    LEFT JOIN users previous
      ON previous.id = history.previous_custodian_user_id
    LEFT JOIN users next
      ON next.id = history.new_custodian_user_id
    LEFT JOIN users actor
      ON actor.id = history.changed_by_user_id
    WHERE asset.crew_id = ?
    ORDER BY history.created_at DESC
    LIMIT 100
  `).bind(crewId).all();

  return {
    treasury: {
      crew_id: crewId,
      is_frozen: Boolean(crew.is_frozen),
      balances,
      legacy_reconciliation: legacy || null,
      spend_requests: requests || [],
      advances: advances || [],
      subscriptions: (subscriptions || []).map(subscription => ({
        ...subscription,
        beneficiaries:
          beneficiariesBySubscription[subscription.id] || [],
      })),
      assets: assets || [],
	  distributions: distributionHistory,
	  contributions: contributions || [],
      asset_custody_history: custodyHistory || [],
    },
  };
}

export async function createCrewSpendRequest(
  crewId,
  clerkId,
  body,
  db
) {
  const userId = await getUserId(clerkId, db);
  if (!userId) return { error: 'User not found' };

  const membership = await getMember(crewId, userId, db);
  if (!membership) {
    return { error: 'You are not a member of this crew' };
  }

  if (!['captain', 'treasurer'].includes(membership.role)) {
    return {
      error: 'Only the Captain or Treasurer can prepare a Crew spending request',
    };
  }

  const crew = await db.prepare(`
    SELECT is_frozen
    FROM crews
    WHERE id = ?
  `).bind(crewId).first();

  if (!crew) return { error: 'Crew not found' };
  if (crew.is_frozen) {
    return { error: 'Crew Treasury is frozen. New spending requests are blocked.' };
  }

  const currencyCode = String(body.currency_code || '').trim().toUpperCase();
  if (!LAUNCH_CURRENCIES.includes(currencyCode)) {
    return { error: 'Choose one of AURUM’s enabled launch currencies' };
  }

  const currency = await db.prepare(`
    SELECT minor_unit_exponent
    FROM financial_currencies
    WHERE currency_code = ?
      AND is_enabled = 1
  `).bind(currencyCode).first();

  if (!currency) return { error: `${currencyCode} is not currently enabled` };

  const reason = String(body.reason || '').trim();
  if (!reason || reason.length > 1000) {
    return { error: 'A reason of 1–1000 characters is required' };
  }

	const allowedCategories = [
  'software_subscriptions',
  'equipment_assets',
  'project_expenses',
  'operations',
  'training_development',
  'emergency',
];

const category = String(body.category || 'operations').trim();

if (!allowedCategories.includes(category)) {
  return { error: 'Choose a valid spending category' };
}

const purchaserUserId = String(body.purchaser_user_id || '').trim();

if (!purchaserUserId) {
  return { error: 'A designated purchaser is required' };
}

const purchaserMembership = await getMember(
  crewId,
  purchaserUserId,
  db
);

if (!purchaserMembership) {
  return { error: 'The designated purchaser must be a Crew member' };
}

  let amountMinor;

  try {
    amountMinor = toMinorUnits(
      String(body.amount ?? '').trim(),
      currency.minor_unit_exponent
    );
  } catch (error) {
    return { error: error.message };
  }

  if (amountMinor <= 0) {
    return { error: 'The requested amount must be greater than zero' };
  }

  const approverRole = membership.role === 'captain'
    ? 'treasurer'
    : 'captain';

  const independentApprover = await db.prepare(`
    SELECT user_id
    FROM crew_members
    WHERE crew_id = ?
      AND role = ?
    LIMIT 1
  `).bind(crewId, approverRole).first();

  if (!independentApprover) {
    return {
      error: `A ${approverRole.replace('_', ' ')} must be appointed before this request can be submitted. The requester cannot approve their own request.`,
    };
  }

  const { results: moderators } = await db.prepare(`
    SELECT user_id
    FROM crew_members
    WHERE crew_id = ?
      AND role = 'moderator'
  `).bind(crewId).all();

  const accounts = await getCrewAccounts(crewId, currencyCode, db);
  const availableMinor = await getAccountBalance(
    accounts.available.id,
    db
  );

  if (availableMinor < amountMinor) {
    return {
      error: 'The Crew Treasury does not have enough available funds in this currency',
      available_minor: availableMinor,
      requested_minor: amountMinor,
      currency_code: currencyCode,
    };
  }

  const requestId = crypto.randomUUID();
  const reservationTransactionId = crypto.randomUUID();
  const now = nowISO();
  const ledger = new LedgerService(db);

  await ledger.postTransaction({
    transactionId: reservationTransactionId,
    idempotencyScope: 'crew-treasury-reservation',
    idempotencyKey: requestId,
    sourceModule: 'crew_treasury',
    transactionType: 'reservation',
    actorType: 'member',
    actorId: userId,
    description: 'Reserve funds for a Crew spending request',
    reference: requestId,
    metadata: {
      crew_id: crewId,
      request_id: requestId,
      currency_code: currencyCode,
      amount_minor: amountMinor,
    },
    entries: [
      {
        accountId: accounts.available.id,
        currencyCode,
        side: 'debit',
        amountMinor,
        description: 'Crew funds reserved for pending spend',
      },
      {
        accountId: accounts.held.id,
        currencyCode,
        side: 'credit',
        amountMinor,
        description: 'Crew spending request reserve',
      },
    ],
    atomicStatements: [
      db.prepare(`
        INSERT INTO crew_treasury_spend_requests (
  id,
  crew_id,
  requested_by_user_id,
  requested_by_role,
  independent_approver_user_id,
  independent_approver_role,
  currency_code,
  amount_minor,
  reason,
  category,
  purchaser_user_id,
  status,
  required_cosigns,
  reservation_transaction_id,
  created_at,
  updated_at
)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_approval', ?, ?, ?, ?)
      `).bind(
        requestId,
crewId,
userId,
membership.role,
independentApprover.user_id,
approverRole,
currencyCode,
amountMinor,
reason,
category,
purchaserUserId,
moderators.length,
reservationTransactionId,
now,
now
      ),

      db.prepare(`
        INSERT INTO crew_treasury_audit_events (
          id,
          crew_id,
          request_id,
          actor_user_id,
          event_type,
          details_json,
          created_at
        )
        VALUES (?, ?, ?, ?, 'spend_request_created', ?, ?)
      `).bind(
        crypto.randomUUID(),
        crewId,
        requestId,
        userId,
        JSON.stringify({
          currency_code: currencyCode,
          amount_minor: amountMinor,
          required_cosigns: moderators.length,
          independent_approver_role: approverRole,
        }),
        now
      ),
    ],
  });

  return {
    spend_request: {
      id: requestId,
      status: 'pending_approval',
      currency_code: currencyCode,
      amount_minor: amountMinor,
      required_cosigns: moderators.length,
      independent_approver_role: approverRole,
	  category,
purchaser_user_id: purchaserUserId,
    },
  };
}

export async function approveCrewSpendRequest(
  requestId,
  clerkId,
  db
) {
  const userId = await getUserId(clerkId, db);
  if (!userId) return { error: 'User not found' };

  const request = await getRequest(requestId, db);
  if (!request) return { error: 'Spending request not found' };

  if (!['pending_approval', 'pending_cosign'].includes(request.status)) {
    return { error: `This request is already ${request.status}` };
  }

  if (request.independent_approver_user_id !== userId) {
    return {
      error: `Only the independent ${request.independent_approver_role.replace('_', ' ')} can approve this request`,
    };
  }

  if (request.requested_by_user_id === userId) {
    return { error: 'You cannot approve your own spending request' };
  }

  const membership = await getMember(request.crew_id, userId, db);
  if (!membership || membership.role !== request.independent_approver_role) {
    return {
      error: 'Your officer appointment has changed. This approval is no longer valid.',
    };
  }

  const existing = await db.prepare(`
    SELECT id
    FROM crew_treasury_spend_approvals
    WHERE request_id = ?
      AND user_id = ?
      AND approval_type = 'independent_approval'
  `).bind(requestId, userId).first();

  if (existing) return { error: 'You have already approved this request' };

  const { results: cosigns } = await db.prepare(`
    SELECT id
    FROM crew_treasury_spend_approvals
    WHERE request_id = ?
      AND approval_type = 'moderator_cosign'
  `).bind(requestId).all();

  const nextStatus = cosigns.length >= request.required_cosigns
    ? 'approved'
    : request.required_cosigns > 0
      ? 'pending_cosign'
      : 'approved';

  const now = nowISO();

  try {
    await db.batch([
      db.prepare(`
        INSERT INTO crew_treasury_spend_approvals (
          id, request_id, user_id, approval_type, created_at
        )
        VALUES (?, ?, ?, 'independent_approval', ?)
      `).bind(crypto.randomUUID(), requestId, userId, now),

      db.prepare(`
        UPDATE crew_treasury_spend_requests
        SET status = ?,
            approved_at = ?,
            updated_at = ?
        WHERE id = ?
          AND status IN ('pending_approval', 'pending_cosign')
      `).bind(nextStatus, now, now, requestId),

      db.prepare(`
        INSERT INTO crew_treasury_audit_events (
          id, crew_id, request_id, actor_user_id,
          event_type, details_json, created_at
        )
        VALUES (?, ?, ?, ?, 'spend_request_independently_approved', '{}', ?)
      `).bind(
        crypto.randomUUID(),
        request.crew_id,
        requestId,
        userId,
        now
      ),
    ]);
  } catch (error) {
    if (String(error.message).includes('UNIQUE')) {
      return { error: 'This approval has already been recorded' };
    }
    throw error;
  }

  return {
    spend_request: {
      id: requestId,
      status: nextStatus,
      approved_at: now,
    },
  };
}

export async function cosignCrewTreasurySpend(
  requestId,
  clerkId,
  db
) {
  const userId = await getUserId(clerkId, db);
  if (!userId) return { error: 'User not found' };

  const request = await getRequest(requestId, db);
  if (!request) return { error: 'Spending request not found' };

  if (!['pending_approval', 'pending_cosign'].includes(request.status)) {
    return { error: `This request is already ${request.status}` };
  }

  if (request.requested_by_user_id === userId) {
    return { error: 'The requester cannot co-sign their own spending request' };
  }

  const membership = await getMember(request.crew_id, userId, db);
  if (!membership || membership.role !== 'moderator') {
    return { error: 'Only an appointed Crew Moderator can co-sign spending requests' };
  }

  const existing = await db.prepare(`
    SELECT id
    FROM crew_treasury_spend_approvals
    WHERE request_id = ?
      AND user_id = ?
      AND approval_type = 'moderator_cosign'
  `).bind(requestId, userId).first();

  if (existing) return { error: 'You have already co-signed this request' };

  const { results: previousCosigns } = await db.prepare(`
    SELECT id
    FROM crew_treasury_spend_approvals
    WHERE request_id = ?
      AND approval_type = 'moderator_cosign'
  `).bind(requestId).all();

  const independentApproval = await db.prepare(`
    SELECT id
    FROM crew_treasury_spend_approvals
    WHERE request_id = ?
      AND approval_type = 'independent_approval'
  `).bind(requestId).first();

  const cosignsAfterThis = previousCosigns.length + 1;
  const approved = Boolean(independentApproval) &&
    cosignsAfterThis >= request.required_cosigns;

  const nextStatus = approved
    ? 'approved'
    : independentApproval
      ? 'pending_cosign'
      : 'pending_approval';

  const now = nowISO();

  try {
    await db.batch([
      db.prepare(`
        INSERT INTO crew_treasury_spend_approvals (
          id, request_id, user_id, approval_type, created_at
        )
        VALUES (?, ?, ?, 'moderator_cosign', ?)
      `).bind(crypto.randomUUID(), requestId, userId, now),

      db.prepare(`
        UPDATE crew_treasury_spend_requests
        SET status = ?,
            updated_at = ?
        WHERE id = ?
          AND status IN ('pending_approval', 'pending_cosign')
      `).bind(nextStatus, now, requestId),

      db.prepare(`
        INSERT INTO crew_treasury_audit_events (
          id, crew_id, request_id, actor_user_id,
          event_type, details_json, created_at
        )
        VALUES (?, ?, ?, ?, 'spend_request_moderator_cosigned', ?, ?)
      `).bind(
        crypto.randomUUID(),
        request.crew_id,
        requestId,
        userId,
        JSON.stringify({
          cosigns_received: cosignsAfterThis,
          required_cosigns: request.required_cosigns,
        }),
        now
      ),
    ]);
  } catch (error) {
    if (String(error.message).includes('UNIQUE')) {
      return { error: 'You have already co-signed this request' };
    }
    throw error;
  }

  return {
    spend_request: {
      id: requestId,
      status: nextStatus,
      cosigns_received: cosignsAfterThis,
      required_cosigns: request.required_cosigns,
    },
  };
}

async function releaseCrewSpendReservation(
  request,
  actorUserId,
  terminalStatus,
  reason,
  db,
  extraStatements = []
) {
  const accounts = await getCrewAccounts(
    request.crew_id,
    request.currency_code,
    db
  );

  const ledger = new LedgerService(db);
  const transactionId = crypto.randomUUID();
  const now = nowISO();

  await ledger.postTransaction({
    transactionId,
    idempotencyScope: 'crew-treasury-reservation-release',
    idempotencyKey: `${request.id}:${terminalStatus}`,
    sourceModule: 'crew_treasury',
    transactionType: 'reservation_release',
    actorType: 'member',
    actorId: actorUserId,
    description: `Release reserved Crew spending funds (${terminalStatus})`,
    reference: request.id,
    metadata: {
      crew_id: request.crew_id,
      request_id: request.id,
      currency_code: request.currency_code,
      amount_minor: request.amount_minor,
      terminal_status: terminalStatus,
      reason,
    },
    entries: [
      {
        accountId: accounts.held.id,
        currencyCode: request.currency_code,
        side: 'debit',
        amountMinor: request.amount_minor,
        description: 'Release reserved Crew funds',
      },
      {
        accountId: accounts.available.id,
        currencyCode: request.currency_code,
        side: 'credit',
        amountMinor: request.amount_minor,
        description: 'Return funds to Crew available balance',
      },
    ],
    atomicStatements: [
      db.prepare(`
        UPDATE crew_treasury_spend_requests
        SET status = 'releasing',
            updated_at = ?
        WHERE id = ?
          AND status IN ('pending_approval', 'pending_cosign')
      `).bind(now, request.id),

      ...extraStatements,

      db.prepare(`
        INSERT INTO crew_treasury_audit_events (
          id, crew_id, request_id, actor_user_id,
          event_type, details_json, created_at
        )
        VALUES (?, ?, ?, ?, 'spend_reservation_release_started', ?, ?)
      `).bind(
        crypto.randomUUID(),
        request.crew_id,
        request.id,
        actorUserId,
        JSON.stringify({ terminal_status: terminalStatus, reason }),
        now
      ),
    ],
    atomicStatementsAfterPosting: [
      db.prepare(`
        UPDATE crew_treasury_spend_requests
        SET status = ?,
            updated_at = ?
        WHERE id = ?
          AND status = 'releasing'
      `).bind(terminalStatus, now, request.id),

      db.prepare(`
        INSERT INTO crew_treasury_audit_events (
          id, crew_id, request_id, actor_user_id,
          event_type, details_json, created_at
        )
        VALUES (?, ?, ?, ?, 'spend_reservation_released', ?, ?)
      `).bind(
        crypto.randomUUID(),
        request.crew_id,
        request.id,
        actorUserId,
        JSON.stringify({ terminal_status: terminalStatus }),
        now
      ),
    ],
  });

  return {
    spend_request: {
      id: request.id,
      status: terminalStatus,
      currency_code: request.currency_code,
      amount_minor: request.amount_minor,
    },
  };
}

export async function vetoCrewTreasurySpend(
  requestId,
  clerkId,
  reason,
  db
) {
  const userId = await getUserId(clerkId, db);
  if (!userId) return { error: 'User not found' };

  const request = await getRequest(requestId, db);
  if (!request) return { error: 'Spending request not found' };

  if (!['pending_approval', 'pending_cosign'].includes(request.status)) {
    return { error: `This request is already ${request.status}` };
  }

  if (request.requested_by_user_id === userId) {
    return { error: 'The requester cannot veto their own spending request' };
  }

  const membership = await getMember(request.crew_id, userId, db);
  if (!membership || membership.role !== 'moderator') {
    return { error: 'Only an appointed Crew Moderator can veto a spending request' };
  }

  const vetoReason = String(reason || '').trim();
  if (!vetoReason || vetoReason.length > 1000) {
    return { error: 'A veto reason of 1–1000 characters is required' };
  }

  const now = nowISO();

  const approvalStatement = db.prepare(`
    INSERT INTO crew_treasury_spend_approvals (
      id, request_id, user_id, approval_type, reason, created_at
    )
    VALUES (?, ?, ?, 'veto', ?, ?)
  `).bind(
    crypto.randomUUID(),
    requestId,
    userId,
    vetoReason,
    now
  );

  return releaseCrewSpendReservation(
    request,
    userId,
    'rejected',
    vetoReason,
    db,
    [approvalStatement]
  );
}

export async function getCrewTreasuryAuditHistory(
  crewId,
  clerkId,
  limit = 50,
  db
) {
  const userId = await getUserId(clerkId, db);
  if (!userId) return { error: 'User not found' };

  const membership = await getMember(crewId, userId, db);
  if (!membership) {
    return { error: 'You are not a member of this crew' };
  }

  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);

  const { results } = await db.prepare(`
    SELECT
      event.id,
      event.request_id,
      event.event_type,
      event.details_json,
      event.created_at,
      actor.username AS actor_username
    FROM crew_treasury_audit_events event
    LEFT JOIN users actor
      ON actor.id = event.actor_user_id
    WHERE event.crew_id = ?
    ORDER BY event.created_at DESC
    LIMIT ?
  `).bind(crewId, safeLimit).all();

  return {
    events: (results || []).map(event => {
      let details = {};
      try {
        details = JSON.parse(event.details_json || '{}');
      } catch {
        details = {};
      }

      return {
        id: event.id,
        request_id: event.request_id,
        event_type: event.event_type,
        details,
        created_at: event.created_at,
        actor_username: event.actor_username || null,
      };
    }),
  };
}

// ============================================================
// BATCH 4.1 — PURCHASER ADVANCES AND RECONCILIATION
// ============================================================

async function getUserAccounts(userId, currencyCode, db) {
  const provisioning = new AccountProvisioningService(db);

  const provisioned = await provisioning.provisionUserAccounts(
    userId,
    currencyCode
  );

  const available = provisioned.accounts.find(
    account =>
      account.account_code ===
      `USER:AVAILABLE:${userId}:${currencyCode}`
  );

  if (!available) {
    throw new Error('Purchaser wallet account is unavailable');
  }

  return { available };
}


async function getAdvance(advanceId, db) {
  return db.prepare(`
    SELECT *
    FROM crew_treasury_advances
    WHERE id = ?
  `).bind(advanceId).first();
}


export async function disburseCrewTreasuryAdvance(
  requestId,
  clerkId,
  db
) {
  const actorUserId = await getUserId(clerkId, db);

  if (!actorUserId) {
    return { error: 'User not found' };
  }

  const request = await getRequest(requestId, db);

  if (!request) {
    return { error: 'Spending request not found' };
  }

  if (request.status !== 'approved') {
    return { error: 'This spending request has not completed approval' };
  }

  if (!request.purchaser_user_id) {
    return { error: 'No designated purchaser was assigned to this request' };
  }

  if (request.purchaser_user_id !== actorUserId) {
    return {
      error: 'Only the designated purchaser can receive this advance',
    };
  }

  const membership = await getMember(
    request.crew_id,
    actorUserId,
    db
  );

  if (!membership) {
    return {
      error: 'The designated purchaser is no longer a Crew member',
    };
  }

  const crew = await db.prepare(`
    SELECT is_frozen
    FROM crews
    WHERE id = ?
  `).bind(request.crew_id).first();

  if (!crew || crew.is_frozen) {
    return { error: 'Crew Treasury operations are currently restricted' };
  }

  const existing = await db.prepare(`
    SELECT id, status
    FROM crew_treasury_advances
    WHERE request_id = ?
  `).bind(requestId).first();

  if (existing) {
    return {
      error: 'An advance has already been created for this request',
      advance: existing,
    };
  }

  const outstanding = await db.prepare(`
    SELECT id
    FROM crew_treasury_advances
    WHERE crew_id = ?
      AND purchaser_user_id = ?
      AND status IN (
        'disbursed',
        'evidence_submitted',
        'disputed'
      )
    LIMIT 1
  `).bind(request.crew_id, actorUserId).first();

  if (outstanding) {
    return {
      error: 'You must reconcile your previous Crew advance before receiving another one',
      outstanding_advance_id: outstanding.id,
    };
  }

  const crewAccounts = await getCrewAccounts(
    request.crew_id,
    request.currency_code,
    db
  );

  const purchaserAccounts = await getUserAccounts(
    actorUserId,
    request.currency_code,
    db
  );

  const advanceId = crypto.randomUUID();
  const transactionId = crypto.randomUUID();
  const now = nowISO();

  const ledger = new LedgerService(db);

  try {
    await ledger.postTransaction({
      transactionId,
      idempotencyScope: 'crew-treasury-purchaser-advance',
      idempotencyKey: request.id,
      sourceModule: 'crew_treasury',
      transactionType: 'purchaser_advance',
      actorType: 'member',
      actorId: actorUserId,
      description: 'Approved Crew Treasury purchaser advance',
      reference: request.id,

      metadata: {
        crew_id: request.crew_id,
        request_id: request.id,
        advance_id: advanceId,
        purchaser_user_id: actorUserId,
        currency_code: request.currency_code,
        amount_minor: request.amount_minor,
      },

      entries: [
        {
          accountId: crewAccounts.held.id,
          currencyCode: request.currency_code,
          side: 'debit',
          amountMinor: request.amount_minor,
          description: 'Approved Crew spending advance',
        },
        {
          accountId: purchaserAccounts.available.id,
          currencyCode: request.currency_code,
          side: 'credit',
          amountMinor: request.amount_minor,
          description: 'Crew Treasury purchaser advance',
        },
      ],

      atomicStatements: [
        db.prepare(`
          INSERT INTO crew_treasury_advances (
            id,
            crew_id,
            request_id,
            purchaser_user_id,
            currency_code,
            amount_minor,
            status,
            disbursement_transaction_id,
            disbursed_at,
            created_at,
            updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, 'disbursed', ?, ?, ?, ?)
        `).bind(
          advanceId,
          request.crew_id,
          request.id,
          actorUserId,
          request.currency_code,
          request.amount_minor,
          transactionId,
          now,
          now,
          now
        ),

        db.prepare(`
          INSERT INTO crew_treasury_audit_events (
            id,
            crew_id,
            request_id,
            actor_user_id,
            event_type,
            details_json,
            created_at
          )
          VALUES (?, ?, ?, ?, 'purchaser_advance_disbursed', ?, ?)
        `).bind(
          crypto.randomUUID(),
          request.crew_id,
          request.id,
          actorUserId,
          JSON.stringify({
            advance_id: advanceId,
            amount_minor: request.amount_minor,
            currency_code: request.currency_code,
          }),
          now
        ),
      ],
    });
  } catch (error) {
    if (String(error.message).includes('UNIQUE')) {
      return {
        error: 'This purchaser already has an outstanding advance or this request has been processed',
      };
    }

    throw error;
  }

  return {
    advance: {
      id: advanceId,
      request_id: request.id,
      amount_minor: request.amount_minor,
      currency_code: request.currency_code,
      status: 'disbursed',
    },
  };
}


export async function submitCrewTreasuryAdvanceEvidence(
  advanceId,
  clerkId,
  body,
  db
) {
  const userId = await getUserId(clerkId, db);

  if (!userId) {
    return { error: 'User not found' };
  }

  const advance = await getAdvance(advanceId, db);

  if (!advance) {
    return { error: 'Treasury advance not found' };
  }

  if (advance.purchaser_user_id !== userId) {
    return {
      error: 'Only the designated purchaser can submit payment evidence',
    };
  }

  if (advance.status !== 'disbursed') {
    return {
      error: 'Evidence can only be submitted for an outstanding disbursed advance',
    };
  }

  const evidenceType = String(
    body.evidence_type || 'receipt'
  ).trim();

  const allowedTypes = [
    'receipt',
    'invoice',
    'payment_confirmation',
    'other',
  ];

  if (!allowedTypes.includes(evidenceType)) {
    return { error: 'Invalid evidence type' };
  }

  const description = String(body.description || '').trim();

  if (!description || description.length > 2000) {
    return {
      error: 'Evidence description must contain 1–2000 characters',
    };
  }

  const evidenceUrl = String(body.evidence_url || '').trim();

  if (
    evidenceUrl &&
    (
      evidenceUrl.length > 2000 ||
      !/^https:\/\//i.test(evidenceUrl)
    )
  ) {
    return {
      error: 'Evidence URL must be a valid HTTPS link',
    };
  }
	
const now = nowISO();

  await db.batch([
    db.prepare(`
      INSERT INTO crew_treasury_advance_evidence (
        id,
        advance_id,
        submitted_by_user_id,
        evidence_type,
        evidence_url,
        description,
        created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).bind(
      crypto.randomUUID(),
      advanceId,
      userId,
      evidenceType,
      evidenceUrl || null,
      description,
      now
    ),

    db.prepare(`
      INSERT INTO crew_treasury_audit_events (
        id,
        crew_id,
        request_id,
        actor_user_id,
        event_type,
        details_json,
        created_at
      )
      VALUES (?, ?, ?, ?, 'advance_evidence_submitted', ?, ?)
    `).bind(
      crypto.randomUUID(),
      advance.crew_id,
      advance.request_id,
      userId,
      JSON.stringify({
        advance_id: advanceId,
        evidence_type: evidenceType,
        evidence_url: evidenceUrl || null,
      }),
      now
    ),
  ]);

  return {
    advance: {
      id: advanceId,
      status: 'evidence_submitted',
    },
  };
}


export async function reconcileCrewTreasuryAdvance(
  advanceId,
  clerkId,
  body,
  db
) {
  const actorUserId = await getUserId(clerkId, db);

  if (!actorUserId) {
    return { error: 'User not found' };
  }

  const advance = await getAdvance(advanceId, db);

  if (!advance) {
    return { error: 'Treasury advance not found' };
  }

  const membership = await getMember(
    advance.crew_id,
    actorUserId,
    db
  );

  if (!membership || membership.role !== 'treasurer') {
    return {
      error: 'Only the appointed Crew Treasurer can reconcile an advance',
    };
  }

  if (advance.status !== 'evidence_submitted') {
    return {
      error: 'The purchaser must submit evidence before reconciliation',
    };
  }

  const spentAmount = Number(body.spent_amount_minor);

  if (
    !Number.isSafeInteger(spentAmount) ||
    spentAmount < 0 ||
    spentAmount > advance.amount_minor
  ) {
    return {
      error: 'Spent amount must be a valid minor-unit amount within the advance',
    };
  }

  const returnedAmount = advance.amount_minor - spentAmount;
  const now = nowISO();

  const statements = [];

  let returnTransactionId = null;

  if (returnedAmount > 0) {
    const crewAccounts = await getCrewAccounts(
      advance.crew_id,
      advance.currency_code,
      db
    );

    const purchaserAccounts = await getUserAccounts(
      advance.purchaser_user_id,
      advance.currency_code,
      db
    );

    const purchaserBalance = await getAccountBalance(
      purchaserAccounts.available.id,
      db
    );

    if (purchaserBalance < returnedAmount) {
      return {
        error: 'The purchaser wallet does not contain enough available funds to return the unused advance',
        required_return_minor: returnedAmount,
        available_minor: purchaserBalance,
      };
    }

    returnTransactionId = crypto.randomUUID();

    const ledger = new LedgerService(db);

    await ledger.postTransaction({
      transactionId: returnTransactionId,
      idempotencyScope: 'crew-treasury-advance-return',
      idempotencyKey: advance.id,
      sourceModule: 'crew_treasury',
      transactionType: 'advance_return',
      actorType: 'member',
      actorId: actorUserId,
      description: 'Return unused Crew Treasury purchaser advance',
      reference: advance.request_id,

      metadata: {
        advance_id: advance.id,
        crew_id: advance.crew_id,
        purchaser_user_id: advance.purchaser_user_id,
        returned_amount_minor: returnedAmount,
        spent_amount_minor: spentAmount,
      },

      entries: [
        {
          accountId: purchaserAccounts.available.id,
          currencyCode: advance.currency_code,
          side: 'debit',
          amountMinor: returnedAmount,
          description: 'Unused Crew advance returned',
        },
        {
          accountId: crewAccounts.available.id,
          currencyCode: advance.currency_code,
          side: 'credit',
          amountMinor: returnedAmount,
          description: 'Unused funds returned to Crew Treasury',
        },
      ],

      atomicStatements: [
        db.prepare(`
          UPDATE crew_treasury_advances
          SET status = 'reconciled',
              spent_amount_minor = ?,
              returned_amount_minor = ?,
              return_transaction_id = ?,
              reconciled_at = ?,
              updated_at = ?
          WHERE id = ?
            AND status = 'evidence_submitted'
        `).bind(
          spentAmount,
          returnedAmount,
          returnTransactionId,
          now,
          now,
          advanceId
        ),

        db.prepare(`
          INSERT INTO crew_treasury_audit_events (
            id,
            crew_id,
            request_id,
            actor_user_id,
            event_type,
            details_json,
            created_at
          )
          VALUES (?, ?, ?, ?, 'advance_reconciled', ?, ?)
        `).bind(
          crypto.randomUUID(),
          advance.crew_id,
          advance.request_id,
          actorUserId,
          JSON.stringify({
            advance_id: advanceId,
            spent_amount_minor: spentAmount,
            returned_amount_minor: returnedAmount,
          }),
          now
        ),
      ],
    });
  } else {
    await db.batch([
      db.prepare(`
        UPDATE crew_treasury_advances
        SET status = 'reconciled',
            spent_amount_minor = ?,
            returned_amount_minor = 0,
            reconciled_at = ?,
            updated_at = ?
        WHERE id = ?
          AND status = 'evidence_submitted'
      `).bind(
        spentAmount,
        now,
        now,
        advanceId
      ),

      db.prepare(`
        INSERT INTO crew_treasury_audit_events (
          id,
          crew_id,
          request_id,
          actor_user_id,
          event_type,
          details_json,
          created_at
        )
        VALUES (?, ?, ?, ?, 'advance_reconciled', ?, ?)
      `).bind(
        crypto.randomUUID(),
        advance.crew_id,
        advance.request_id,
        actorUserId,
        JSON.stringify({
          advance_id: advanceId,
          spent_amount_minor: spentAmount,
          returned_amount_minor: 0,
        }),
        now
      ),
    ]);
  }

  return {
    advance: {
      id: advanceId,
      status: 'reconciled',
      spent_amount_minor: spentAmount,
      returned_amount_minor: returnedAmount,
      return_transaction_id: returnTransactionId,
    },
  };
}

// ============================================================
// BATCH 4.3 — CREW SUBSCRIPTIONS AND ASSET MANAGEMENT
// ============================================================

const TREASURY_OFFICER_ROLES = ['captain', 'treasurer'];

const SUBSCRIPTION_FREQUENCIES = [
  'weekly',
  'monthly',
  'quarterly',
  'yearly',
];

const SUBSCRIPTION_STATUSES = [
  'active',
  'paused',
  'cancelled',
];

const ASSET_STATUSES = [
  'active',
  'under_maintenance',
  'lost',
  'retired',
  'disposed',
];

function isValidTreasuryDate(value) {
  if (value === null || value === undefined || value === '') {
    return true;
  }

  const date = String(value).trim();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return false;
  }

  const parsed = new Date(`${date}T00:00:00.000Z`);

  return !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === date;
}

async function getTreasuryOfficer(crewId, clerkId, db) {
  const userId = await getUserId(clerkId, db);

  if (!userId) {
    return { error: 'User not found' };
  }

  const membership = await getMember(crewId, userId, db);

  if (!membership) {
    return { error: 'You are not a member of this crew' };
  }

  if (!TREASURY_OFFICER_ROLES.includes(membership.role)) {
    return {
      error: 'Only the Crew Captain or Treasurer can manage Treasury subscriptions and assets',
    };
  }

  const crew = await db.prepare(`
    SELECT id, is_frozen
    FROM crews
    WHERE id = ?
  `).bind(crewId).first();

  if (!crew) {
    return { error: 'Crew not found' };
  }

  if (crew.is_frozen) {
    return {
      error: 'Crew Treasury is frozen. Changes are currently blocked.',
    };
  }

  return {
    userId,
    membership,
    crew,
  };
}

async function validateCrewMember(crewId, userId, db) {
  if (!userId) return false;

  const membership = await getMember(crewId, userId, db);

  return Boolean(membership);
}

async function validateTreasuryCurrency(currencyCode, db) {
  const code = String(currencyCode || '').trim().toUpperCase();

  if (!LAUNCH_CURRENCIES.includes(code)) {
    return null;
  }

  return db.prepare(`
    SELECT currency_code, minor_unit_exponent
    FROM financial_currencies
    WHERE currency_code = ?
      AND is_enabled = 1
  `).bind(code).first();
}

async function getSubscription(subscriptionId, db) {
  return db.prepare(`
    SELECT *
    FROM crew_treasury_subscriptions
    WHERE id = ?
  `).bind(subscriptionId).first();
}

async function getAsset(assetId, db) {
  return db.prepare(`
    SELECT *
    FROM crew_treasury_assets
    WHERE id = ?
  `).bind(assetId).first();
}


// ------------------------------------------------------------
// CREATE CREW SUBSCRIPTION
// ------------------------------------------------------------

export async function createCrewSubscription(
  crewId,
  clerkId,
  body,
  db
) {
  const officer = await getTreasuryOfficer(
    crewId,
    clerkId,
    db
  );

  if (officer.error) return officer;

  const name = String(body.name || '').trim();
  const providerName = String(body.provider_name || '').trim();
  const administratorUserId = String(
    body.administrator_user_id || ''
  ).trim();

  const frequency = String(
    body.billing_frequency || ''
  ).trim();

  const renewalDate = body.renewal_date || null;
  const notes = String(body.notes || '').trim();

  if (!name || name.length > 150) {
    return {
      error: 'Subscription name must contain 1–150 characters',
    };
  }

  if (providerName.length > 150) {
    return { error: 'Provider name cannot exceed 150 characters' };
  }

  if (!administratorUserId) {
    return { error: 'A Crew member must be assigned as administrator' };
  }

  if (!await validateCrewMember(
    crewId,
    administratorUserId,
    db
  )) {
    return {
      error: 'The subscription administrator must be a Crew member',
    };
  }

  if (!SUBSCRIPTION_FREQUENCIES.includes(frequency)) {
    return { error: 'Choose a valid billing frequency' };
  }

  if (!isValidTreasuryDate(renewalDate)) {
    return { error: 'Renewal date must use YYYY-MM-DD format' };
  }

  if (notes.length > 2000) {
    return { error: 'Subscription notes cannot exceed 2000 characters' };
  }

  const currency = await validateTreasuryCurrency(
    body.currency_code,
    db
  );

  if (!currency) {
    return {
      error: 'Choose an enabled AURUM launch currency',
    };
  }

  let amountMinor;

  try {
    amountMinor = toMinorUnits(
      String(body.amount ?? '').trim(),
      currency.minor_unit_exponent
    );
  } catch (error) {
    return { error: error.message };
  }

  if (amountMinor <= 0) {
    return {
      error: 'Subscription amount must be greater than zero',
    };
  }

  const beneficiaries = body.beneficiary_user_ids === undefined
    ? []
    : body.beneficiary_user_ids;

  if (!Array.isArray(beneficiaries) || beneficiaries.length > 100) {
    return {
      error: 'Beneficiaries must be a list of up to 100 Crew members',
    };
  }

  const uniqueBeneficiaries = [...new Set(
    beneficiaries.map(id => String(id).trim())
  )];

  for (const beneficiaryId of uniqueBeneficiaries) {
    if (!await validateCrewMember(
      crewId,
      beneficiaryId,
      db
    )) {
      return {
        error: 'Every subscription beneficiary must be a Crew member',
      };
    }
  }

  const subscriptionId = crypto.randomUUID();
  const now = nowISO();

  const statements = [
    db.prepare(`
      INSERT INTO crew_treasury_subscriptions (
        id,
        crew_id,
        name,
        provider_name,
        administrator_user_id,
        currency_code,
        amount_minor,
        billing_frequency,
        renewal_date,
        status,
        notes,
        created_by_user_id,
        created_at,
        updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)
    `).bind(
      subscriptionId,
      crewId,
      name,
      providerName || null,
      administratorUserId,
      currency.currency_code,
      amountMinor,
      frequency,
      renewalDate,
      notes || null,
      officer.userId,
      now,
      now
    ),
  ];

  for (const beneficiaryId of uniqueBeneficiaries) {
    statements.push(
      db.prepare(`
        INSERT INTO crew_treasury_subscription_beneficiaries (
          subscription_id,
          user_id,
          created_at
        )
        VALUES (?, ?, ?)
      `).bind(
        subscriptionId,
        beneficiaryId,
        now
      )
    );
  }

  statements.push(
    db.prepare(`
      INSERT INTO crew_treasury_audit_events (
        id,
        crew_id,
        request_id,
        actor_user_id,
        event_type,
        details_json,
        created_at
      )
      VALUES (?, ?, NULL, ?, 'subscription_created', ?, ?)
    `).bind(
      crypto.randomUUID(),
      crewId,
      officer.userId,
      JSON.stringify({
        subscription_id: subscriptionId,
        name,
        currency_code: currency.currency_code,
        amount_minor: amountMinor,
        billing_frequency: frequency,
        administrator_user_id: administratorUserId,
        beneficiary_count: uniqueBeneficiaries.length,
      }),
      now
    )
  );

  await db.batch(statements);

  return {
    subscription: {
      id: subscriptionId,
      crew_id: crewId,
      name,
      provider_name: providerName || null,
      administrator_user_id: administratorUserId,
      currency_code: currency.currency_code,
      amount_minor: amountMinor,
      billing_frequency: frequency,
      renewal_date: renewalDate,
      status: 'active',
      beneficiary_user_ids: uniqueBeneficiaries,
    },
  };
}


// ------------------------------------------------------------
// UPDATE CREW SUBSCRIPTION
// ------------------------------------------------------------

export async function updateCrewSubscription(
  subscriptionId,
  clerkId,
  body,
  db
) {
  const subscription = await getSubscription(
    subscriptionId,
    db
  );

  if (!subscription) {
    return { error: 'Crew subscription not found' };
  }

  const officer = await getTreasuryOfficer(
    subscription.crew_id,
    clerkId,
    db
  );

  if (officer.error) return officer;

  if (subscription.status === 'cancelled') {
    return {
      error: 'Cancelled subscriptions cannot be modified',
    };
  }

  const updates = {};
  const details = {};

  if (body.name !== undefined) {
    const value = String(body.name).trim();

    if (!value || value.length > 150) {
      return { error: 'Subscription name must contain 1–150 characters' };
    }

    updates.name = value;
    details.name = value;
  }

  if (body.provider_name !== undefined) {
    const value = String(body.provider_name).trim();

    if (value.length > 150) {
      return { error: 'Provider name cannot exceed 150 characters' };
    }

    updates.provider_name = value || null;
    details.provider_name = value || null;
  }

  if (body.administrator_user_id !== undefined) {
    const value = String(body.administrator_user_id).trim();

    if (!await validateCrewMember(
      subscription.crew_id,
      value,
      db
    )) {
      return {
        error: 'The subscription administrator must be a Crew member',
      };
    }

    updates.administrator_user_id = value;
    details.administrator_user_id = value;
  }

  if (body.currency_code !== undefined ||
      body.amount !== undefined) {
    const currencyCode = body.currency_code !== undefined
      ? body.currency_code
      : subscription.currency_code;

    const currency = await validateTreasuryCurrency(
      currencyCode,
      db
    );

    if (!currency) {
      return { error: 'Choose an enabled AURUM launch currency' };
    }

    let amountMinor = subscription.amount_minor;

    if (body.amount !== undefined) {
      try {
        amountMinor = toMinorUnits(
          String(body.amount).trim(),
          currency.minor_unit_exponent
        );
      } catch (error) {
        return { error: error.message };
      }
    }

    if (amountMinor <= 0) {
      return { error: 'Subscription amount must be greater than zero' };
    }

    updates.currency_code = currency.currency_code;
    updates.amount_minor = amountMinor;

    details.currency_code = currency.currency_code;
    details.amount_minor = amountMinor;
  }

  if (body.billing_frequency !== undefined) {
    const value = String(body.billing_frequency).trim();

    if (!SUBSCRIPTION_FREQUENCIES.includes(value)) {
      return { error: 'Choose a valid billing frequency' };
    }

    updates.billing_frequency = value;
    details.billing_frequency = value;
  }

  if (body.renewal_date !== undefined) {
    if (!isValidTreasuryDate(body.renewal_date)) {
      return { error: 'Renewal date must use YYYY-MM-DD format' };
    }

    updates.renewal_date = body.renewal_date || null;
    details.renewal_date = body.renewal_date || null;
  }

  if (body.notes !== undefined) {
    const value = String(body.notes).trim();

    if (value.length > 2000) {
      return { error: 'Subscription notes cannot exceed 2000 characters' };
    }

    updates.notes = value || null;
    details.notes = value || null;
  }

  if (body.status !== undefined) {
    const value = String(body.status).trim();

    if (!SUBSCRIPTION_STATUSES.includes(value)) {
      return { error: 'Choose a valid subscription status' };
    }

    updates.status = value;
    details.status = value;
  }

  const hasBeneficiaryUpdate =
    body.beneficiary_user_ids !== undefined;

  let beneficiaries = [];

  if (hasBeneficiaryUpdate) {
    if (!Array.isArray(body.beneficiary_user_ids) ||
        body.beneficiary_user_ids.length > 100) {
      return { error: 'Beneficiaries must be a list of up to 100 Crew members' };
    }

    beneficiaries = [...new Set(
      body.beneficiary_user_ids.map(id => String(id).trim())
    )];

    for (const beneficiaryId of beneficiaries) {
      if (!await validateCrewMember(
        subscription.crew_id,
        beneficiaryId,
        db
      )) {
        return {
          error: 'Every subscription beneficiary must be a Crew member',
        };
      }
    }
  }

  if (Object.keys(updates).length === 0 && !hasBeneficiaryUpdate) {
    return { error: 'No valid subscription changes were supplied' };
  }

  const now = nowISO();
  const statements = [];

  if (Object.keys(updates).length > 0) {
    const setClause = Object.keys(updates)
      .map(column => `${column} = ?`)
      .join(', ');

    statements.push(
      db.prepare(`
        UPDATE crew_treasury_subscriptions
        SET ${setClause}, updated_at = ?
        WHERE id = ?
      `).bind(
        ...Object.values(updates),
        now,
        subscriptionId
      )
    );
  }

  if (hasBeneficiaryUpdate) {
    statements.push(
      db.prepare(`
        DELETE FROM crew_treasury_subscription_beneficiaries
        WHERE subscription_id = ?
      `).bind(subscriptionId)
    );

    for (const beneficiaryId of beneficiaries) {
      statements.push(
        db.prepare(`
          INSERT INTO crew_treasury_subscription_beneficiaries (
            subscription_id,
            user_id,
            created_at
          )
          VALUES (?, ?, ?)
        `).bind(
          subscriptionId,
          beneficiaryId,
          now
        )
      );
    }
  }

  statements.push(
    db.prepare(`
      INSERT INTO crew_treasury_audit_events (
        id,
        crew_id,
        request_id,
        actor_user_id,
        event_type,
        details_json,
        created_at
      )
      VALUES (?, ?, NULL, ?, 'subscription_updated', ?, ?)
    `).bind(
      crypto.randomUUID(),
      subscription.crew_id,
      officer.userId,
      JSON.stringify({
        subscription_id: subscriptionId,
        changes: details,
        beneficiaries_updated: hasBeneficiaryUpdate,
        beneficiary_user_ids: hasBeneficiaryUpdate
          ? beneficiaries
          : undefined,
      }),
      now
    )
  );

  await db.batch(statements);

  return {
    subscription: {
      id: subscriptionId,
      ...updates,
      updated_at: now,
      ...(hasBeneficiaryUpdate
        ? { beneficiary_user_ids: beneficiaries }
        : {}),
    },
  };
}


// ------------------------------------------------------------
// CREATE CREW ASSET
// ------------------------------------------------------------

export async function createCrewAsset(
  crewId,
  clerkId,
  body,
  db
) {
  const officer = await getTreasuryOfficer(
    crewId,
    clerkId,
    db
  );

  if (officer.error) return officer;

  const name = String(body.name || '').trim();
  const description = String(body.description || '').trim();
  const category = String(body.category || 'equipment').trim();
  const purchasedAt = body.purchased_at || null;

  if (!name || name.length > 150) {
    return { error: 'Asset name must contain 1–150 characters' };
  }

  if (description.length > 2000) {
    return { error: 'Asset description cannot exceed 2000 characters' };
  }

  if (!category || category.length > 80) {
    return { error: 'Asset category must contain 1–80 characters' };
  }

  if (!isValidTreasuryDate(purchasedAt)) {
    return { error: 'Purchase date must use YYYY-MM-DD format' };
  }

  const currency = await validateTreasuryCurrency(
    body.currency_code,
    db
  );

  if (!currency) {
    return { error: 'Choose an enabled AURUM launch currency' };
  }

  let purchaseAmountMinor = 0;

  if (body.purchase_amount !== undefined &&
      body.purchase_amount !== null &&
      body.purchase_amount !== '') {
    try {
      purchaseAmountMinor = toMinorUnits(
        String(body.purchase_amount).trim(),
        currency.minor_unit_exponent
      );
    } catch (error) {
      return { error: error.message };
    }
  }

  if (purchaseAmountMinor < 0) {
    return { error: 'Purchase amount cannot be negative' };
  }

  const custodianUserId = body.custodian_user_id
    ? String(body.custodian_user_id).trim()
    : null;

  if (custodianUserId &&
      !await validateCrewMember(crewId, custodianUserId, db)) {
    return { error: 'The asset custodian must be a Crew member' };
  }

  const assetId = crypto.randomUUID();
  const now = nowISO();

  const statements = [
    db.prepare(`
      INSERT INTO crew_treasury_assets (
        id,
        crew_id,
        name,
        description,
        category,
        currency_code,
        purchase_amount_minor,
        purchased_at,
        custodian_user_id,
        status,
        created_by_user_id,
        created_at,
        updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)
    `).bind(
      assetId,
      crewId,
      name,
      description || null,
      category,
      currency.currency_code,
      purchaseAmountMinor,
      purchasedAt,
      custodianUserId,
      officer.userId,
      now,
      now
    ),
  ];

  if (custodianUserId) {
    statements.push(
      db.prepare(`
        INSERT INTO crew_treasury_asset_custody_history (
          id,
          asset_id,
          previous_custodian_user_id,
          new_custodian_user_id,
          changed_by_user_id,
          reason,
          created_at
        )
        VALUES (?, ?, NULL, ?, ?, 'Initial asset assignment', ?)
      `).bind(
        crypto.randomUUID(),
        assetId,
        custodianUserId,
        officer.userId,
        now
      )
    );
  }

  statements.push(
    db.prepare(`
      INSERT INTO crew_treasury_audit_events (
        id,
        crew_id,
        request_id,
        actor_user_id,
        event_type,
        details_json,
        created_at
      )
      VALUES (?, ?, NULL, ?, 'asset_created', ?, ?)
    `).bind(
      crypto.randomUUID(),
      crewId,
      officer.userId,
      JSON.stringify({
        asset_id: assetId,
        name,
        category,
        currency_code: currency.currency_code,
        purchase_amount_minor: purchaseAmountMinor,
        custodian_user_id: custodianUserId,
      }),
      now
    )
  );

  await db.batch(statements);

  return {
    asset: {
      id: assetId,
      crew_id: crewId,
      name,
      description: description || null,
      category,
      currency_code: currency.currency_code,
      purchase_amount_minor: purchaseAmountMinor,
      purchased_at: purchasedAt,
      custodian_user_id: custodianUserId,
      status: 'active',
      created_at: now,
    },
  };
}


// ------------------------------------------------------------
// UPDATE CREW ASSET AND CUSTODY
// ------------------------------------------------------------

export async function updateCrewAsset(
  assetId,
  clerkId,
  body,
  db
) {
  const asset = await getAsset(assetId, db);

  if (!asset) {
    return { error: 'Crew asset not found' };
  }

  const officer = await getTreasuryOfficer(
    asset.crew_id,
    clerkId,
    db
  );

  if (officer.error) return officer;

  if (asset.status === 'disposed') {
    return {
      error: 'Disposed assets cannot be modified',
    };
  }

  const updates = {};
  const details = {};

  if (body.name !== undefined) {
    const value = String(body.name).trim();

    if (!value || value.length > 150) {
      return { error: 'Asset name must contain 1–150 characters' };
    }

    updates.name = value;
    details.name = value;
  }

  if (body.description !== undefined) {
    const value = String(body.description).trim();

    if (value.length > 2000) {
      return { error: 'Asset description cannot exceed 2000 characters' };
    }

    updates.description = value || null;
    details.description = value || null;
  }

  if (body.category !== undefined) {
    const value = String(body.category).trim();

    if (!value || value.length > 80) {
      return { error: 'Asset category must contain 1–80 characters' };
    }

    updates.category = value;
    details.category = value;
  }

  if (body.purchased_at !== undefined) {
    if (!isValidTreasuryDate(body.purchased_at)) {
      return { error: 'Purchase date must use YYYY-MM-DD format' };
    }

    updates.purchased_at = body.purchased_at || null;
    details.purchased_at = body.purchased_at || null;
  }

  if (body.currency_code !== undefined ||
      body.purchase_amount !== undefined) {
    const currency = await validateTreasuryCurrency(
      body.currency_code !== undefined
        ? body.currency_code
        : asset.currency_code,
      db
    );

    if (!currency) {
      return { error: 'Choose an enabled AURUM launch currency' };
    }

    let amountMinor = asset.purchase_amount_minor;

    if (body.purchase_amount !== undefined) {
      try {
        amountMinor = toMinorUnits(
          String(body.purchase_amount).trim(),
          currency.minor_unit_exponent
        );
      } catch (error) {
        return { error: error.message };
      }
    }

    if (amountMinor < 0) {
      return { error: 'Purchase amount cannot be negative' };
    }

    updates.currency_code = currency.currency_code;
    updates.purchase_amount_minor = amountMinor;

    details.currency_code = currency.currency_code;
    details.purchase_amount_minor = amountMinor;
  }

  if (body.status !== undefined) {
    const value = String(body.status).trim();

    if (!ASSET_STATUSES.includes(value)) {
      return { error: 'Choose a valid asset status' };
    }

    updates.status = value;
    details.status = value;
  }

  const custodianChanging =
    body.custodian_user_id !== undefined;

  let newCustodianUserId = asset.custodian_user_id;

  if (custodianChanging) {
    newCustodianUserId = body.custodian_user_id
      ? String(body.custodian_user_id).trim()
      : null;

    if (newCustodianUserId &&
        !await validateCrewMember(
          asset.crew_id,
          newCustodianUserId,
          db
        )) {
      return { error: 'The asset custodian must be a Crew member' };
    }

    if (newCustodianUserId !== asset.custodian_user_id) {
      if (updates.status === 'disposed') {
        return {
          error: 'A disposed asset cannot be assigned to a custodian',
        };
      }

      updates.custodian_user_id = newCustodianUserId;

      details.previous_custodian_user_id =
        asset.custodian_user_id;

      details.new_custodian_user_id =
        newCustodianUserId;
    }
  }

  if (Object.keys(updates).length === 0) {
    return { error: 'No asset changes were supplied' };
  }

  const now = nowISO();
  const setClause = Object.keys(updates)
    .map(column => `${column} = ?`)
    .join(', ');

  const statements = [
    db.prepare(`
      UPDATE crew_treasury_assets
      SET ${setClause}, updated_at = ?
      WHERE id = ?
    `).bind(
      ...Object.values(updates),
      now,
      assetId
    ),
  ];

  if (custodianChanging &&
      newCustodianUserId !== asset.custodian_user_id) {
    statements.push(
      db.prepare(`
        INSERT INTO crew_treasury_asset_custody_history (
          id,
          asset_id,
          previous_custodian_user_id,
          new_custodian_user_id,
          changed_by_user_id,
          reason,
          created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).bind(
        crypto.randomUUID(),
        assetId,
        asset.custodian_user_id,
        newCustodianUserId,
        officer.userId,
        String(body.custody_reason || '').trim().slice(0, 500) || null,
        now
      )
    );
  }

  statements.push(
    db.prepare(`
      INSERT INTO crew_treasury_audit_events (
        id,
        crew_id,
        request_id,
        actor_user_id,
        event_type,
        details_json,
        created_at
      )
      VALUES (?, ?, NULL, ?, ?, ?, ?)
    `).bind(
      crypto.randomUUID(),
      asset.crew_id,
      officer.userId,
      custodianChanging &&
        newCustodianUserId !== asset.custodian_user_id
          ? 'asset_custodian_changed'
          : 'asset_updated',
      JSON.stringify({
        asset_id: assetId,
        changes: details,
      }),
      now
    )
  );

  await db.batch(statements);

  return {
    asset: {
      id: assetId,
      ...updates,
      updated_at: now,
    },
  };
}

export async function cancelCrewEarningsDistribution(
  distributionId,
  clerkId,
  db
) {
  const userId = await getUserId(clerkId, db);

  if (!userId) {
    return { error: 'User not found' };
  }

  const distribution = await db.prepare(`
    SELECT *
    FROM crew_treasury_distributions
    WHERE id = ?
  `).bind(distributionId).first();

  if (!distribution) {
    return { error: 'Earnings distribution not found' };
  }

  if (distribution.status !== 'pending_approval') {
    return {
      error: `This distribution cannot be cancelled because it is ${distribution.status}`,
    };
  }

  const membership = await getMember(
    distribution.crew_id,
    userId,
    db
  );

  if (
    !membership ||
    !['captain', 'treasurer'].includes(membership.role)
  ) {
    return {
      error: 'Only the Captain or Treasurer can cancel a pending distribution',
    };
  }

  const accounts = await getCrewAccounts(
    distribution.crew_id,
    distribution.currency_code,
    db
  );

  const heldBalance = await getAccountBalance(
    accounts.held.id,
    db
  );

  const amountMinor = Number(distribution.total_amount_minor);

  if (
    !Number.isSafeInteger(amountMinor) ||
    amountMinor <= 0
  ) {
    return {
      error: 'Invalid distribution reservation amount',
    };
  }

  if (heldBalance < amountMinor) {
    return {
      error: 'Reserved Treasury funds are insufficient for cancellation',
    };
  }

  const transactionId = crypto.randomUUID();
  const now = nowISO();

  const ledger = new LedgerService(db);

  await ledger.postTransaction({
    transactionId,

    idempotencyScope: 'crew-earnings-distribution-release',
    idempotencyKey: distributionId,

    sourceModule: 'crew_treasury',
    transactionType: 'earnings_distribution_release',

    actorType: 'member',
    actorId: userId,

    description: 'Release cancelled Crew earnings distribution reservation',

    reference: distributionId,

    metadata: {
      crew_id: distribution.crew_id,
      distribution_id: distributionId,
      currency_code: distribution.currency_code,
      total_amount_minor: amountMinor,
      cancelled_by_user_id: userId,
    },

    entries: [
      {
        accountId: accounts.held.id,
        currencyCode: distribution.currency_code,
        side: 'debit',
        amountMinor,
        description: 'Release cancelled earnings distribution reserve',
      },
      {
        accountId: accounts.available.id,
        currencyCode: distribution.currency_code,
        side: 'credit',
        amountMinor,
        description: 'Return cancelled earnings to Crew Treasury',
      },
    ],

    atomicStatements: [
      db.prepare(`
        UPDATE crew_treasury_distributions
        SET
          status = 'processing',
          release_transaction_id = ?,
          updated_at = ?
        WHERE id = ?
          AND status = 'pending_approval'
          AND approved_at IS NULL
          AND release_transaction_id IS NULL
      `).bind(
        transactionId,
        now,
        distributionId
      ),

      db.prepare(`
        INSERT INTO crew_treasury_audit_events (
          id,
          crew_id,
          request_id,
          actor_user_id,
          event_type,
          details_json,
          created_at
        )
        VALUES (?, ?, NULL, ?, 'earnings_distribution_cancellation_started', ?, ?)
      `).bind(
        crypto.randomUUID(),
        distribution.crew_id,
        userId,
        JSON.stringify({
          distribution_id: distributionId,
          release_transaction_id: transactionId,
          currency_code: distribution.currency_code,
          total_amount_minor: amountMinor,
        }),
        now
      ),
    ],

    atomicStatementsAfterPosting: [
      db.prepare(`
        UPDATE crew_treasury_distributions
        SET
          status = 'cancelled',
          updated_at = ?
        WHERE id = ?
          AND status = 'processing'
          AND approved_at IS NULL
          AND release_transaction_id = ?
      `).bind(
        now,
        distributionId,
        transactionId
      ),

      db.prepare(`
        INSERT INTO crew_treasury_audit_events (
          id,
          crew_id,
          request_id,
          actor_user_id,
          event_type,
          details_json,
          created_at
        )
        VALUES (?, ?, NULL, ?, 'earnings_distribution_cancelled', ?, ?)
      `).bind(
        crypto.randomUUID(),
        distribution.crew_id,
        userId,
        JSON.stringify({
          distribution_id: distributionId,
          transaction_id: transactionId,
          currency_code: distribution.currency_code,
          total_amount_minor: amountMinor,
        }),
        now
      ),
    ],
  });

  return {
    distribution: {
      id: distributionId,
      status: 'cancelled',
      currency_code: distribution.currency_code,
      total_amount_minor: amountMinor,
      release_transaction_id: transactionId,
    },
  };
}

export async function approveCrewEarningsDistribution(
  distributionId,
  clerkId,
  db
) {
  const userId = await getUserId(clerkId, db);
  if (!userId) return { error: 'User not found' };

  const distribution = await db.prepare(`
    SELECT *
    FROM crew_treasury_distributions
    WHERE id = ?
  `).bind(distributionId).first();

  if (!distribution) {
    return { error: 'Earnings distribution not found' };
  }

  if (distribution.status !== 'pending_approval') {
    return {
      error: `This distribution is already ${distribution.status}`,
    };
  }

  if (distribution.requested_by_user_id === userId) {
    return { error: 'You cannot approve your own distribution' };
  }

  if (distribution.independent_approver_user_id !== userId) {
    return {
      error: 'Only the designated independent officer can approve this distribution',
    };
  }

  const membership = await getMember(
    distribution.crew_id,
    userId,
    db
  );

  if (
    !membership ||
    membership.role !== distribution.independent_approver_role
  ) {
    return {
      error: 'Your officer appointment has changed. This approval is no longer valid.',
    };
  }

  const crew = await db.prepare(`
    SELECT is_frozen
    FROM crews
    WHERE id = ?
  `).bind(distribution.crew_id).first();

  if (!crew || crew.is_frozen) {
    return { error: 'Crew Treasury is unavailable or frozen' };
  }

  const { results: allocations } = await db.prepare(`
    SELECT *
    FROM crew_treasury_distribution_allocations
    WHERE distribution_id = ?
    ORDER BY recipient_user_id ASC
  `).bind(distributionId).all();

  if (!allocations?.length) {
    return { error: 'This distribution has no recipient allocations' };
  }

  const allocationTotal = allocations.reduce(
    (sum, item) => sum + Number(item.amount_minor),
    0
  );

  if (allocationTotal !== Number(distribution.total_amount_minor)) {
    return { error: 'Distribution allocation totals do not match the request' };
  }

  const provisioning = new AccountProvisioningService(db);
  const accounts = await getCrewAccounts(
    distribution.crew_id,
    distribution.currency_code,
    db
  );

  const heldBalance = await getAccountBalance(
    accounts.held.id,
    db
  );

  if (heldBalance < allocationTotal) {
    return { error: 'Reserved Treasury funds are insufficient' };
  }

  const entries = [
    {
      accountId: accounts.held.id,
      currencyCode: distribution.currency_code,
      side: 'debit',
      amountMinor: allocationTotal,
      description: 'Release reserved Crew earnings for member distribution',
    },
  ];

  const recipientAccountIds = [];

  for (const allocation of allocations) {
    const recipientMembership = await getMember(
      distribution.crew_id,
      allocation.recipient_user_id,
      db
    );

    if (!recipientMembership) {
      return {
        error: 'A selected recipient is no longer an active Crew member. Distribution cannot proceed.',
      };
    }

    const provisioned = await provisioning.provisionUserAccounts(
      allocation.recipient_user_id,
      distribution.currency_code
    );

    const wallet = provisioned.accounts.find(
      account =>
        account.account_code ===
        `USER:AVAILABLE:${allocation.recipient_user_id}:${distribution.currency_code}`
    );

    if (!wallet) {
      return {
        error: `Could not provision the ${distribution.currency_code} wallet for a recipient`,
      };
    }

    recipientAccountIds.push({
      allocationId: allocation.id,
      accountId: wallet.id,
    });

    entries.push({
      accountId: wallet.id,
      currencyCode: distribution.currency_code,
      side: 'credit',
      amountMinor: Number(allocation.amount_minor),
      description: 'Crew earnings received',
    });
  }

  const transactionId = crypto.randomUUID();
  const now = nowISO();
  const ledger = new LedgerService(db);

  await ledger.postTransaction({
    transactionId,
    idempotencyScope: 'crew-earnings-distribution',
    idempotencyKey: distributionId,
    sourceModule: 'crew_treasury',
    transactionType: 'earnings_distribution',
    actorType: 'member',
    actorId: userId,
    description: 'Approved Crew earnings distribution to member wallets',
    reference: distributionId,
    metadata: {
      crew_id: distribution.crew_id,
      distribution_id: distributionId,
      currency_code: distribution.currency_code,
      total_amount_minor: allocationTotal,
      recipient_count: allocations.length,
    },
    entries,
    atomicStatements: [
      db.prepare(`
        UPDATE crew_treasury_distributions
        SET
          status = 'processing',
          approved_at = ?,
          updated_at = ?
        WHERE id = ?
          AND status = 'pending_approval'
      `).bind(now, now, distributionId),

      ...recipientAccountIds.map(item => db.prepare(`
        UPDATE crew_treasury_distribution_allocations
        SET recipient_account_id = ?
        WHERE id = ?
      `).bind(item.accountId, item.allocationId)),

      db.prepare(`
        INSERT INTO crew_treasury_audit_events (
          id,
          crew_id,
          request_id,
          actor_user_id,
          event_type,
          details_json,
          created_at
        )
        VALUES (?, ?, NULL, ?, 'earnings_distribution_approved', ?, ?)
      `).bind(
        crypto.randomUUID(),
        distribution.crew_id,
        userId,
        JSON.stringify({
          distribution_id: distributionId,
          transaction_id: transactionId,
          currency_code: distribution.currency_code,
          total_amount_minor: allocationTotal,
        }),
        now
      ),
    ],
    atomicStatementsAfterPosting: [
      db.prepare(`
        UPDATE crew_treasury_distributions
        SET
          status = 'completed',
          distribution_transaction_id = ?,
          completed_at = ?,
          updated_at = ?
        WHERE id = ?
          AND status = 'processing'
      `).bind(transactionId, now, now, distributionId),

      db.prepare(`
        INSERT INTO crew_treasury_audit_events (
          id,
          crew_id,
          request_id,
          actor_user_id,
          event_type,
          details_json,
          created_at
        )
        VALUES (?, ?, NULL, ?, 'earnings_distribution_completed', ?, ?)
      `).bind(
        crypto.randomUUID(),
        distribution.crew_id,
        userId,
        JSON.stringify({
          distribution_id: distributionId,
          transaction_id: transactionId,
          currency_code: distribution.currency_code,
          total_amount_minor: allocationTotal,
        }),
        now
      ),
    ],
  });

  return {
    distribution: {
      id: distributionId,
      status: 'completed',
      currency_code: distribution.currency_code,
      total_amount_minor: allocationTotal,
      transaction_id: transactionId,
      recipient_count: allocations.length,
    },
  };
}

export async function createCrewEarningsDistribution(
  crewId,
  clerkId,
  body,
  db
) {
  const userId = await getUserId(clerkId, db);
  if (!userId) return { error: 'User not found' };

  const membership = await getMember(crewId, userId, db);

  if (!membership || !['captain', 'treasurer'].includes(membership.role)) {
    return {
      error: 'Only the Captain or Treasurer can prepare earnings distributions',
    };
  }

  const crew = await db.prepare(`
    SELECT is_frozen FROM crews WHERE id = ?
  `).bind(crewId).first();

  if (!crew) return { error: 'Crew not found' };

  if (crew.is_frozen) {
    return { error: 'Crew Treasury is frozen' };
  }

  const currencyCode = String(body.currency_code || '')
    .trim()
    .toUpperCase();

  if (!LAUNCH_CURRENCIES.includes(currencyCode)) {
    return { error: 'Choose a supported settlement currency' };
  }

  const currency = await db.prepare(`
    SELECT minor_unit_exponent
    FROM financial_currencies
    WHERE currency_code = ?
      AND is_enabled = 1
  `).bind(currencyCode).first();

  if (!currency) {
    return { error: `${currencyCode} is not currently enabled` };
  }

  const reason = String(body.reason || '').trim();

  if (!reason || reason.length > 1000) {
    return { error: 'A distribution reason of 1–1000 characters is required' };
  }

  if (
    !Array.isArray(body.allocations) ||
    body.allocations.length < 1 ||
    body.allocations.length > 50
  ) {
    return { error: 'Select between 1 and 50 Crew recipients' };
  }

  const approverRole =
    membership.role === 'captain' ? 'treasurer' : 'captain';

  const approver = await db.prepare(`
    SELECT user_id
    FROM crew_members
    WHERE crew_id = ?
      AND role = ?
    LIMIT 1
  `).bind(crewId, approverRole).first();

  if (!approver) {
    return {
      error: `A ${approverRole} must be appointed before submitting a distribution`,
    };
  }

  const allocations = [];
  const seenRecipients = new Set();
  let totalAmountMinor = 0;

  for (const item of body.allocations) {
    const recipientId = String(item.user_id || '').trim();

    if (!recipientId || seenRecipients.has(recipientId)) {
      return { error: 'Each recipient must be selected only once' };
    }

    seenRecipients.add(recipientId);

    const recipientMembership = await getMember(
      crewId,
      recipientId,
      db
    );

    if (!recipientMembership) {
      return {
        error: 'Every distribution recipient must be an active Crew member',
      };
    }

    let amountMinor;

    try {
      amountMinor = toMinorUnits(
        String(item.amount ?? '').trim(),
        currency.minor_unit_exponent
      );
    } catch (error) {
      return { error: error.message };
    }

    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
      return { error: 'Every member allocation must be greater than zero' };
    }

    totalAmountMinor += amountMinor;

    if (!Number.isSafeInteger(totalAmountMinor)) {
      return { error: 'The total distribution amount is too large' };
    }

    allocations.push({
      userId: recipientId,
      amountMinor,
    });
  }

  const accounts = await getCrewAccounts(
    crewId,
    currencyCode,
    db
  );

  const availableMinor = await getAccountBalance(
    accounts.available.id,
    db
  );

  if (availableMinor < totalAmountMinor) {
    return {
      error: 'Insufficient available Treasury balance',
      available_minor: availableMinor,
      requested_minor: totalAmountMinor,
      currency_code: currencyCode,
    };
  }

  const distributionId = crypto.randomUUID();
  const reservationTransactionId = crypto.randomUUID();
  const now = nowISO();

  const ledger = new LedgerService(db);

  await ledger.postTransaction({
    transactionId: reservationTransactionId,
    idempotencyScope: 'crew-earnings-distribution-reservation',
    idempotencyKey: distributionId,
    sourceModule: 'crew_treasury',
    transactionType: 'distribution_reservation',
    actorType: 'member',
    actorId: userId,
    description: 'Reserve Crew earnings for member distribution',
    reference: distributionId,
    metadata: {
      crew_id: crewId,
      distribution_id: distributionId,
      currency_code: currencyCode,
      total_amount_minor: totalAmountMinor,
    },
    entries: [
      {
        accountId: accounts.available.id,
        currencyCode,
        side: 'debit',
        amountMinor: totalAmountMinor,
        description: 'Crew earnings reserved for distribution',
      },
      {
        accountId: accounts.held.id,
        currencyCode,
        side: 'credit',
        amountMinor: totalAmountMinor,
        description: 'Pending member earnings distribution',
      },
    ],
    atomicStatements: [
      db.prepare(`
        INSERT INTO crew_treasury_distributions (
          id,
          crew_id,
          requested_by_user_id,
          requested_by_role,
          independent_approver_user_id,
          independent_approver_role,
          currency_code,
          total_amount_minor,
          reason,
          status,
          reservation_transaction_id,
          created_at,
          updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_approval', ?, ?, ?)
      `).bind(
        distributionId,
        crewId,
        userId,
        membership.role,
        approver.user_id,
        approverRole,
        currencyCode,
        totalAmountMinor,
        reason,
        reservationTransactionId,
        now,
        now
      ),

      ...allocations.map(allocation => db.prepare(`
        INSERT INTO crew_treasury_distribution_allocations (
          id,
          distribution_id,
          crew_id,
          recipient_user_id,
          amount_minor,
          currency_code,
          created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).bind(
        crypto.randomUUID(),
        distributionId,
        crewId,
        allocation.userId,
        allocation.amountMinor,
        currencyCode,
        now
      )),

      db.prepare(`
        INSERT INTO crew_treasury_audit_events (
          id,
          crew_id,
          request_id,
          actor_user_id,
          event_type,
          details_json,
          created_at
        )
        VALUES (?, ?, NULL, ?, 'earnings_distribution_created', ?, ?)
      `).bind(
        crypto.randomUUID(),
        crewId,
        userId,
        JSON.stringify({
          distribution_id: distributionId,
          currency_code: currencyCode,
          total_amount_minor: totalAmountMinor,
          recipient_count: allocations.length,
        }),
        now
      ),
    ],
  });

  return {
    distribution: {
      id: distributionId,
      status: 'pending_approval',
      currency_code: currencyCode,
      total_amount_minor: totalAmountMinor,
      recipient_count: allocations.length,
      independent_approver_user_id: approver.user_id,
    },
  };
}

// ============================================================
// BATCH 3 — CREW MEMBER TREASURY CONTRIBUTIONS
// ============================================================

export async function createCrewTreasuryContribution(
  crewId,
  clerkId,
  body,
  db
) {
  const userId = await getUserId(clerkId, db);

  if (!userId) {
    return { error: 'User not found' };
  }

  // Every contributor must be an active Crew member.

  const membership = await getMember(
    crewId,
    userId,
    db
  );

  if (!membership) {
    return {
      error: 'Only active Crew members can contribute',
    };
  }

  // Require a client-generated idempotency key.
  // This allows safe retries after uncertain network responses.

  const clientKey = String(
    body.idempotency_key || ''
  ).trim();

  if (
    !/^[A-Za-z0-9_-]{16,128}$/.test(clientKey)
  ) {
    return {
      error: 'A valid contribution request key is required',
    };
  }

  const currencyCode = String(
    body.currency_code || ''
  ).trim().toUpperCase();

  if (!LAUNCH_CURRENCIES.includes(currencyCode)) {
    return {
      error: 'Choose a supported settlement currency',
    };
  }

  const currency = await db.prepare(`
    SELECT minor_unit_exponent
    FROM financial_currencies
    WHERE currency_code = ?
      AND is_enabled = 1
  `).bind(currencyCode).first();

  if (!currency) {
    return {
      error: `${currencyCode} is not currently enabled`,
    };
  }

  let amountMinor;

  try {
    amountMinor = toMinorUnits(
      String(body.amount ?? '').trim(),
      currency.minor_unit_exponent
    );
  } catch (error) {
    return {
      error: error.message,
    };
  }

  if (
    !Number.isSafeInteger(amountMinor) ||
    amountMinor <= 0
  ) {
    return {
      error: 'Contribution amount must be greater than zero',
    };
  }

  // Check for an existing contribution using the same
  // request key before attempting another transfer.

  const existing = await db.prepare(`
    SELECT
      id,
      crew_id,
      contributor_user_id,
      currency_code,
      amount_minor,
      transaction_id,
      status,
      created_at
    FROM crew_treasury_contributions
    WHERE crew_id = ?
      AND contributor_user_id = ?
      AND idempotency_key = ?
  `).bind(
    crewId,
    userId,
    clientKey
  ).first();

  if (existing) {
    if (
      existing.currency_code !== currencyCode ||
      Number(existing.amount_minor) !== amountMinor
    ) {
      return {
        error: 'This contribution request key was already used for different details',
      };
    }

    return {
      contribution: existing,
      already_processed: true,
    };
  }

  const crew = await db.prepare(`
    SELECT id, is_frozen
    FROM crews
    WHERE id = ?
  `).bind(crewId).first();

  if (!crew) {
    return { error: 'Crew not found' };
  }

  if (crew.is_frozen) {
    return {
      error: 'Crew Treasury is frozen. Contributions are currently unavailable.',
    };
  }

  // Provision or retrieve the contributor's real wallet.

  const userAccounts = await getUserAccounts(
    userId,
    currencyCode,
    db
  );

  const personalBalance = await getAccountBalance(
    userAccounts.available.id,
    db
  );

  if (personalBalance < amountMinor) {
    return {
      error: 'Insufficient available wallet balance',
      available_minor: personalBalance,
      requested_minor: amountMinor,
      currency_code: currencyCode,
    };
  }

  // Retrieve the existing Crew Treasury accounts.

  const crewAccounts = await getCrewAccounts(
    crewId,
    currencyCode,
    db
  );

  const contributionId = crypto.randomUUID();
  const transactionId = crypto.randomUUID();
  const now = nowISO();

  const ledger = new LedgerService(db);

  const idempotencyKey = `${userId}:${clientKey}`;

  await ledger.postTransaction({
    transactionId,

    idempotencyScope:
      `crew-treasury-contribution:${crewId}`,

    idempotencyKey,

    sourceModule: 'crew_treasury',
    transactionType: 'member_contribution',

    actorType: 'member',
    actorId: userId,

    description: 'Member contribution to Crew Treasury',

    reference: contributionId,

    metadata: {
      crew_id: crewId,
      contributor_user_id: userId,
      contribution_id: contributionId,
      currency_code: currencyCode,
      amount_minor: amountMinor,
    },

    // One real debit and one real credit.
    // Both entries settle in exactly the same currency.

    entries: [
      {
        accountId: userAccounts.available.id,
        currencyCode,
        side: 'debit',
        amountMinor,
        description: 'Member contribution to Crew Treasury',
      },

      {
        accountId: crewAccounts.available.id,
        currencyCode,
        side: 'credit',
        amountMinor,
        description: 'Crew Treasury member contribution',
      },
    ],

    // Record the contribution and audit event inside
    // the same atomic ledger posting operation.

    atomicStatements: [
      db.prepare(`
        INSERT INTO crew_treasury_contributions (
          id,
          crew_id,
          contributor_user_id,
          currency_code,
          amount_minor,
          idempotency_key,
          transaction_id,
          status,
          created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, 'processing', ?)
      `).bind(
        contributionId,
        crewId,
        userId,
        currencyCode,
        amountMinor,
        clientKey,
        transactionId,
        now
      ),

      db.prepare(`
        INSERT INTO crew_treasury_audit_events (
          id,
          crew_id,
          request_id,
          actor_user_id,
          event_type,
          details_json,
          created_at
        )
        VALUES (?, ?, NULL, ?, 'member_contribution_started', ?, ?)
      `).bind(
        crypto.randomUUID(),
        crewId,
        userId,
        JSON.stringify({
          contribution_id: contributionId,
          transaction_id: transactionId,
          currency_code: currencyCode,
          amount_minor: amountMinor,
        }),
        now
      ),
    ],

    // Mark the contribution completed only after
    // the ledger transaction has successfully posted.

    atomicStatementsAfterPosting: [
      db.prepare(`
        UPDATE crew_treasury_contributions
        SET
          status = 'completed',
          completed_at = ?
        WHERE id = ?
          AND status = 'processing'
      `).bind(
        now,
        contributionId
      ),

      db.prepare(`
        INSERT INTO crew_treasury_audit_events (
          id,
          crew_id,
          request_id,
          actor_user_id,
          event_type,
          details_json,
          created_at
        )
        VALUES (?, ?, NULL, ?, 'member_contribution_completed', ?, ?)
      `).bind(
        crypto.randomUUID(),
        crewId,
        userId,
        JSON.stringify({
          contribution_id: contributionId,
          transaction_id: transactionId,
          currency_code: currencyCode,
          amount_minor: amountMinor,
        }),
        now
      ),
    ],
  });

    // Retrieve by the permanent request identity rather than
  // the locally generated ID. If an identical request arrived
  // concurrently, the ledger idempotency layer may have returned
  // the transaction created by the first request.

  const contribution = await db.prepare(`
    SELECT
      id,
      crew_id,
      contributor_user_id,
      currency_code,
      amount_minor,
      transaction_id,
      status,
      created_at,
      completed_at
    FROM crew_treasury_contributions
    WHERE crew_id = ?
      AND contributor_user_id = ?
      AND idempotency_key = ?
  `).bind(
    crewId,
    userId,
    clientKey
  ).first();

  if (!contribution) {
    throw new Error(
      'The contribution transaction was processed, but its permanent record could not be retrieved.'
    );
  }

  return {
    contribution,
    already_processed:
      contribution.id !== contributionId,
  };
}
