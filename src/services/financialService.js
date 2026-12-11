
import { LedgerService } from './ledger.js';
import { AccountProvisioningService } from './accountProvisioning.js';
import {
  assertSafeMinorUnits,
  validateCurrencyCode,
} from './money.js';

const PLATFORM_FEE_BPS = 200;
const BASIS_POINTS = 10000;

function requireText(value, fieldName) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${fieldName} is required`);
  }

  return value.trim();
}

function validateOwnerType(ownerType) {
  if (!['user', 'crew'].includes(ownerType)) {
    throw new Error('Owner type must be user or crew');
  }

  return ownerType;
}

function validateActorType(actorType) {
  if (!['member', 'platform_admin', 'system'].includes(actorType)) {
    throw new Error('Invalid financial actor type');
  }

  return actorType;
}

function validateEscrowType(escrowType) {
  if (!['DUEL', 'CHALLENGE', 'CREW_BATTLE', 'POST_STAKE'].includes(escrowType)) {
  throw new Error('Unsupported escrow type');
}

  return escrowType;
}

function validateFinancialMetadata(metadata) {
  if (
    typeof metadata !== 'object' ||
    metadata === null ||
    Array.isArray(metadata)
  ) {
    throw new Error('Financial metadata must be an object');
  }

  return metadata;
}

function getAccount(accounts, accountCode) {
  const account = accounts.find(
    item => item.account_code === accountCode
  );

  if (!account) {
    throw new Error(`Required financial account not found: ${accountCode}`);
  }

  return account;
}

export class FinancialService {
  constructor(db) {
    if (!db) {
      throw new Error('A D1 database binding is required');
    }

    this.db = db;
    this.ledger = new LedgerService(db);
    this.accounts = new AccountProvisioningService(db);
  }

  async getOwnerAvailableAccount({
    ownerType,
    ownerId,
    currencyCode,
  }) {
    ownerType = validateOwnerType(ownerType);
    ownerId = requireText(ownerId, 'Owner ID');
    currencyCode = validateCurrencyCode(currencyCode);

    const provisioned = ownerType === 'user'
      ? await this.accounts.provisionUserAccounts(ownerId, currencyCode)
      : await this.accounts.provisionCrewAccounts(ownerId, currencyCode);

    const prefix = ownerType === 'user' ? 'USER' : 'CREW';

    return getAccount(
      provisioned.accounts,
      `${prefix}:AVAILABLE:${ownerId}:${currencyCode}`
    );
  }

  async getEscrowAccount({
    escrowType,
    escrowId,
    currencyCode,
  }) {
		escrowType = validateEscrowType(escrowType);
    return this.accounts.provisionEscrowAccount({
      escrowType,
      escrowId,
      currencyCode,
    });
  }

  /**
   * Move available user or crew funds into feature escrow.
   * This is an internal ledger movement, not a provider payment.
   */
  async fundEscrow({
    ownerType,
    ownerId,
    escrowType,
    escrowId,
    currencyCode,
    amountMinor,
    idempotencyKey,
    actorType = 'system',
    actorId = null,
    requestId = null,
    reference = null,
	transactionId = null,
    metadata = {},
	atomicStatements = []
  }) {
    ownerType = validateOwnerType(ownerType);
    ownerId = requireText(ownerId, 'Owner ID');
    escrowId = requireText(escrowId, 'Escrow ID');
    idempotencyKey = requireText(idempotencyKey, 'Idempotency key');
    currencyCode = validateCurrencyCode(currencyCode);
    assertSafeMinorUnits(amountMinor);
    actorType = validateActorType(actorType);
		    escrowType = validateEscrowType(escrowType);
    metadata = validateFinancialMetadata(metadata);

    if (amountMinor === 0) {
      throw new Error('Escrow funding amount must be greater than zero');
    }

    const source = await this.getOwnerAvailableAccount({
      ownerType,
      ownerId,
      currencyCode,
    });

    const escrow = await this.getEscrowAccount({
      escrowType,
      escrowId,
      currencyCode,
    });

    return this.ledger.postTransaction({
      transactionId,
	  atomicStatements,
      idempotencyScope: `financial-escrow-fund:${escrowType.toLowerCase()}`,
      idempotencyKey,
      sourceModule: 'financial_service',
      transactionType: 'escrow_funding',
      actorType,
      actorId,
      requestId,
      description: `Fund ${escrowType} escrow`,
      reference,
      metadata: {
        ...metadata,
        owner_type: ownerType,
        owner_id: ownerId,
        escrow_type: escrowType,
        escrow_id: escrowId,
        amount_minor: amountMinor,
        currency_code: currencyCode,
      },
      entries: [
        {
          accountId: source.id,
          currencyCode,
          side: 'debit',
          amountMinor,
          description: 'Funds moved into escrow',
        },
        {
          accountId: escrow.id,
          currencyCode,
          side: 'credit',
          amountMinor,
          description: 'Escrow funded',
        },
      ],
    });
  }

  /**
   * Settle an escrow once.
   * The fixed 2% platform fee is calculated from the gross settlement.
   * The recipient receives the remaining amount.
   */
  
  async settleEscrow({
    escrowType,
    escrowId,
    currencyCode,
    grossAmountMinor,
    feeableAmountMinor = null,
    platformFeeBps = PLATFORM_FEE_BPS,
    recipientType = null,
    recipientId = null,
    recipientAllocations = null,
    idempotencyKey,
    actorType = 'system',
    actorId = null,
    requestId = null,
    reference = null,
    metadata = {},
  }) {
    escrowId = requireText(escrowId, 'Escrow ID');
    idempotencyKey = requireText(idempotencyKey, 'Idempotency key');
    currencyCode = validateCurrencyCode(currencyCode);
    assertSafeMinorUnits(grossAmountMinor);

    const feeBasisMinor = feeableAmountMinor ?? grossAmountMinor;
    assertSafeMinorUnits(feeBasisMinor);

    if (feeBasisMinor > grossAmountMinor) {
      throw new Error('Feeable amount cannot exceed gross settlement amount');
    }

    actorType = validateActorType(actorType);
    escrowType = validateEscrowType(escrowType);
    metadata = validateFinancialMetadata(metadata);

    if (
      !Number.isInteger(platformFeeBps) ||
      platformFeeBps < 0 ||
      platformFeeBps > BASIS_POINTS
    ) {
      throw new Error('Invalid settlement platform fee');
    }

    if (grossAmountMinor === 0) {
      throw new Error('Settlement amount must be greater than zero');
    }

    const escrow = await this.getEscrowAccount({
      escrowType,
      escrowId,
      currencyCode,
    });

    const feeMinor = Number(
      (BigInt(feeBasisMinor) * BigInt(platformFeeBps)) /
      BigInt(BASIS_POINTS)
    );

    const recipientAmountMinor = grossAmountMinor - feeMinor;

    if (recipientAmountMinor <= 0) {
      throw new Error('Settlement amount is too small after platform fee');
    }

    let allocations = [];

if (recipientAllocations !== null) {
  if (
    !Array.isArray(recipientAllocations) ||
    recipientAllocations.length < 1 ||
    recipientAllocations.length > 100
  ) {
    throw new Error('Provide between one and 100 recipient allocations');
  }

  const seenRecipients = new Set();
  const usesFixedAmounts = recipientAllocations.every(
    item => Number.isSafeInteger(item?.amountMinor)
  );
  const usesShares = recipientAllocations.every(
    item => Number.isInteger(item?.shareBps)
  );

  if (!usesFixedAmounts && !usesShares) {
    throw new Error(
      'Allocations must use either fixed amounts or percentage shares, not a mixture'
    );
  }

  allocations = recipientAllocations.map(item => {
    const type = validateOwnerType(item?.recipientType || 'user');
    const id = requireText(item?.recipientId, 'Recipient ID');
    const recipientKey = `${type}:${id}`;

    if (seenRecipients.has(recipientKey)) {
      throw new Error(
        'Each recipient must appear only once in the settlement'
      );
    }

    seenRecipients.add(recipientKey);

    const place = item.place ?? null;

    if (
      place !== null &&
      (!Number.isInteger(place) || place < 1 || place > 3)
    ) {
      throw new Error('Invalid prize placement');
    }

    const roles = Array.isArray(item.roles)
      ? [...new Set(item.roles.map(role =>
          requireText(role, 'Allocation role')
        ))].sort()
      : [];

    return {
      recipientType: type,
      recipientId: id,
      shareBps: usesShares ? item.shareBps : null,
      amountMinor: usesFixedAmounts ? item.amountMinor : 0,
      place,
      roles,
    };
  });

  if (usesFixedAmounts) {
    for (const item of allocations) {
      assertSafeMinorUnits(item.amountMinor);

      if (item.amountMinor <= 0) {
        throw new Error('Every recipient allocation must be positive');
      }
    }

    const total = allocations.reduce(
      (sum, item) => sum + item.amountMinor,
      0
    );

    if (total !== recipientAmountMinor) {
      throw new Error(
        'Fixed recipient allocations must exactly equal the net settlement amount'
      );
    }
  } else {
    let totalShareBps = 0;

    for (const item of allocations) {
      if (
        !Number.isInteger(item.shareBps) ||
        item.shareBps < 1 ||
        item.shareBps > BASIS_POINTS
      ) {
        throw new Error('Recipient share must be between 1 and 10000 basis points');
      }

      totalShareBps += item.shareBps;
    }

    if (totalShareBps !== BASIS_POINTS) {
      throw new Error('Recipient shares must total exactly 10000 basis points');
    }

    const calculated = allocations.map((item, index) => {
      const numerator =
        BigInt(recipientAmountMinor) * BigInt(item.shareBps);

      return {
        ...item,
        index,
        amountMinor: Number(numerator / BigInt(BASIS_POINTS)),
        remainder: numerator % BigInt(BASIS_POINTS),
      };
    });

    let distributed = calculated.reduce(
      (sum, item) => sum + item.amountMinor,
      0
    );

    const remainderOrder = [...calculated].sort((a, b) => {
      if (a.remainder > b.remainder) return -1;
      if (a.remainder < b.remainder) return 1;

      const aPlace = a.place ?? 999;
      const bPlace = b.place ?? 999;

      if (aPlace !== bPlace) return aPlace - bPlace;

      return a.recipientId.localeCompare(b.recipientId);
    });

    let remaining = recipientAmountMinor - distributed;

    for (const item of remainderOrder) {
      if (remaining <= 0) break;
      calculated[item.index].amountMinor += 1;
      remaining -= 1;
    }

    if (remaining !== 0) {
      throw new Error('Recipient allocation rounding requires reconciliation');
    }

    allocations = calculated.map(item => ({
      ...item,
      remainder: undefined,
      index: undefined,
    }));

    if (allocations.some(item => item.amountMinor <= 0)) {
      throw new Error('The settlement is too small to fund every configured recipient');
    }
  }

  const verifiedTotal = allocations.reduce(
    (sum, item) => sum + item.amountMinor,
    0
  );

  if (verifiedTotal !== recipientAmountMinor) {
    throw new Error('Recipient allocations do not reconcile with the net settlement');
  }
} else {
  recipientType = validateOwnerType(recipientType);
  recipientId = requireText(recipientId, 'Recipient ID');

  allocations = [{
    recipientType,
    recipientId,
    shareBps: BASIS_POINTS,
    place: 1,
    roles: ['winner'],
    amountMinor: recipientAmountMinor,
  }];
}
	  
	  const entries = [{
      accountId: escrow.id,
      currencyCode,
      side: 'debit',
      amountMinor: grossAmountMinor,
      description: 'Gross escrow settlement',
    }];

    for (const allocation of allocations) {
      const recipient = await this.getOwnerAvailableAccount({
        ownerType: allocation.recipientType,
        ownerId: allocation.recipientId,
        currencyCode,
      });

      entries.push({
  accountId: recipient.id,
  currencyCode,
  side: 'credit',
  amountMinor: allocation.amountMinor,
  description: allocation.roles?.length
    ? `Challenge settlement: ${allocation.roles.join(', ')}`
    : allocation.place
      ? `Challenge prize for ${allocation.place}${allocation.place === 1 ? 'st' : allocation.place === 2 ? 'nd' : 'rd'} place`
      : 'Challenge settlement',
});
    }

    if (feeMinor > 0) {
      const revenue = await this.accounts.provisionPlatformAccount({
        accountType: 'fee_revenue',
        currencyCode,
      });

      entries.push({
        accountId: revenue.id,
        currencyCode,
        side: 'credit',
        amountMinor: feeMinor,
        description: `AURUM ${platformFeeBps / 100}% settlement revenue`,
      });
    }

    const transactionId = crypto.randomUUID();

    return this.ledger.postTransaction({
      transactionId,
      atomicStatements: [
        this.db.prepare(`
          INSERT INTO financial_escrow_terminal_operations (
            id,
            escrow_type,
            escrow_id,
            currency_code,
            outcome,
            ledger_transaction_id
          )
          VALUES (?, ?, ?, ?, 'settlement', ?)
        `).bind(
          crypto.randomUUID(),
          escrowType,
          escrowId,
          currencyCode,
          transactionId
        ),
      ],
      idempotencyScope: `financial-escrow-settle:${escrowType.toLowerCase()}`,
      idempotencyKey,
      sourceModule: 'financial_service',
      transactionType: 'escrow_settlement',
      actorType,
      actorId,
      requestId,
      description: `Settle ${escrowType} escrow`,
      reference,
      metadata: {
        ...metadata,
        escrow_type: escrowType,
        escrow_id: escrowId,
        recipient_type: allocations.length === 1
          ? allocations[0].recipientType
          : 'multiple',
        recipient_id: allocations.length === 1
          ? allocations[0].recipientId
          : null,
        recipient_allocations: allocations,
        currency_code: currencyCode,
        gross_amount_minor: grossAmountMinor,
        fee_basis_minor: feeBasisMinor,
        platform_fee_bps: platformFeeBps,
        platform_fee_minor: feeMinor,
        recipient_amount_minor: recipientAmountMinor,
      },
      entries,
    });
  }

  /**
   * Return escrow funds to their original user or crew.
   * Refunds never generate platform revenue.
   */
  async refundEscrow({
    ownerType,
    ownerId,
    escrowType,
    escrowId,
    currencyCode,
    amountMinor,
    idempotencyKey,
    actorType = 'system',
    actorId = null,
    requestId = null,
    reference = null,
    metadata = {},
  }) {
    ownerType = validateOwnerType(ownerType);
    ownerId = requireText(ownerId, 'Owner ID');
    escrowId = requireText(escrowId, 'Escrow ID');
    idempotencyKey = requireText(idempotencyKey, 'Idempotency key');
    currencyCode = validateCurrencyCode(currencyCode);
    assertSafeMinorUnits(amountMinor);
    actorType = validateActorType(actorType);
		escrowType = validateEscrowType(escrowType);
    metadata = validateFinancialMetadata(metadata);

    if (amountMinor === 0) {
      throw new Error('Refund amount must be greater than zero');
    }

    const escrow = await this.getEscrowAccount({
      escrowType,
      escrowId,
      currencyCode,
    });

    const recipient = await this.getOwnerAvailableAccount({
      ownerType,
      ownerId,
      currencyCode,
    });

		const transactionId = crypto.randomUUID();

    return this.ledger.postTransaction({
			transactionId,
      atomicStatements: [
        this.db.prepare(`
          INSERT INTO financial_escrow_terminal_operations (
            id,
            escrow_type,
            escrow_id,
            currency_code,
            outcome,
            ledger_transaction_id
          )
          VALUES (?, ?, ?, ?, 'refund', ?)
        `).bind(
          crypto.randomUUID(),
          escrowType,
          escrowId,
          currencyCode,
          transactionId
        ),
      ],
      idempotencyScope: `financial-escrow-refund:${escrowType.toLowerCase()}`,
      idempotencyKey,
      sourceModule: 'financial_service',
      transactionType: 'escrow_refund',
      actorType,
      actorId,
      requestId,
      description: `Refund ${escrowType} escrow`,
      reference,
      metadata: {
        ...metadata,
        owner_type: ownerType,
        owner_id: ownerId,
        escrow_type: escrowType,
        escrow_id: escrowId,
        amount_minor: amountMinor,
        currency_code: currencyCode,
        platform_fee_minor: 0,
      },
      entries: [
        {
          accountId: escrow.id,
          currencyCode,
          side: 'debit',
          amountMinor,
          description: 'Funds returned from escrow',
        },
        {
          accountId: recipient.id,
          currencyCode,
          side: 'credit',
          amountMinor,
          description: 'Escrow refund received',
        },
      ],
    });
  }

  /**
   * Transfer money between two users' available wallet accounts.
   * No payment-provider request, fee or currency conversion.
   */
  async transferBetweenUsers({
    senderUserId,
    recipientUserId,
    actorUserId,
    currencyCode,
    amountMinor,
    idempotencyKey,
    requestId = null,
    description = 'Internal wallet transfer',
    reference = null,
    metadata = {},
  }) {
    senderUserId = requireText(senderUserId, 'Sender user ID');
    recipientUserId = requireText(recipientUserId, 'Recipient user ID');
    actorUserId = requireText(actorUserId, 'Actor user ID');
    idempotencyKey = requireText(idempotencyKey, 'Idempotency key');

    currencyCode = validateCurrencyCode(currencyCode);
    assertSafeMinorUnits(amountMinor);

    if (amountMinor === 0) {
      throw new Error('Transfer amount must be greater than zero');
    }

    if (senderUserId === recipientUserId) {
      throw new Error('Cannot transfer funds to the same user');
    }

    if (actorUserId !== senderUserId) {
      throw new Error('Actor must be the sender');
    }

    if (
      typeof metadata !== 'object' ||
      metadata === null ||
      Array.isArray(metadata)
    ) {
      throw new Error('Transfer metadata must be an object');
    }

    const senderAvailable = await this.getOwnerAvailableAccount({
      ownerType: 'user',
      ownerId: senderUserId,
      currencyCode,
    });

    const recipientAvailable = await this.getOwnerAvailableAccount({
      ownerType: 'user',
      ownerId: recipientUserId,
      currencyCode,
    });

    return this.ledger.postTransaction({
      idempotencyScope: 'financial-user-transfer',
      idempotencyKey,
      sourceModule: 'financial_service',
      transactionType: 'wallet_transfer',
      actorType: 'member',
      actorId: actorUserId,
      requestId,
      description,
      reference,
      metadata,
      entries: [
        {
          accountId: senderAvailable.id,
          currencyCode,
          side: 'debit',
          amountMinor,
          description: 'Wallet transfer sent',
        },
        {
          accountId: recipientAvailable.id,
          currencyCode,
          side: 'credit',
          amountMinor,
          description: 'Wallet transfer received',
        },
      ],
    });
  }

  /**
   * Atomic individual Work payment.
   * The payment record and balanced ledger transaction are committed
   * in the same D1 batch.
   */
  async transferWorkPayment({
    senderUserId,
    recipientUserId,
    actorUserId,
    currencyCode,
    amountMinor,
    idempotencyKey,
    transactionId,
    paymentId,
    paymentKey,
    engagementId,
    paymentType,
    approvedMinutes = null,
  }) {
    senderUserId = requireText(senderUserId, 'Sender user ID');
    recipientUserId = requireText(recipientUserId, 'Recipient user ID');
    actorUserId = requireText(actorUserId, 'Actor user ID');
    idempotencyKey = requireText(idempotencyKey, 'Idempotency key');
    transactionId = requireText(transactionId, 'Transaction ID');
    paymentId = requireText(paymentId, 'Payment ID');
    paymentKey = requireText(paymentKey, 'Payment key');
    engagementId = requireText(engagementId, 'Engagement ID');

    currencyCode = validateCurrencyCode(currencyCode);
    assertSafeMinorUnits(amountMinor);

    if (amountMinor <= 0) {
      throw new Error('Work payment must be greater than zero');
    }

    if (senderUserId === recipientUserId) {
      throw new Error('Client and provider cannot be the same user');
    }

    if (actorUserId !== senderUserId) {
      throw new Error('Only the client can initiate this payment');
    }

    if (!['fixed', 'hourly'].includes(paymentType)) {
      throw new Error('Invalid Work payment type');
    }

    const sender = await this.getOwnerAvailableAccount({
      ownerType: 'user',
      ownerId: senderUserId,
      currencyCode,
    });

    const recipient = await this.getOwnerAvailableAccount({
      ownerType: 'user',
      ownerId: recipientUserId,
      currencyCode,
    });

    return this.ledger.postTransaction({
      transactionId,
      idempotencyScope: 'financial-work-payment',
      idempotencyKey,
      sourceModule: 'work',
      transactionType: 'work_payment',
      actorType: 'member',
      actorId: actorUserId,
      description: 'AURUM Work provider payment',
      reference: engagementId,
      metadata: {
        engagement_id: engagementId,
        payment_type: paymentType,
        payment_key: paymentKey,
        amount_minor: amountMinor,
        currency_code: currencyCode,
      },
      entries: [
        {
          accountId: sender.id,
          currencyCode,
          side: 'debit',
          amountMinor,
          description: 'Work payment sent',
        },
        {
          accountId: recipient.id,
          currencyCode,
          side: 'credit',
          amountMinor,
          description: 'Work payment received',
        },
      ],
      atomicStatements: [
        this.db.prepare(`
          INSERT INTO work_payments (
            id,
            engagement_id,
            client_user_id,
            provider_user_id,
            payment_type,
            payment_key,
            idempotency_key,
            amount_minor,
            currency,
            approved_minutes,
            ledger_transaction_id,
            created_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(
          paymentId,
          engagementId,
          senderUserId,
          recipientUserId,
          paymentType,
          paymentKey,
          idempotencyKey,
          amountMinor,
          currencyCode,
          approvedMinutes,
          transactionId,
          new Date().toISOString(),
        ),
      ],
    });
  }
	  /**
   * Atomic Crew Work payment.
   *
   * Client pays gross amount.
   * 5% goes to AURUM fee revenue.
   * 95% goes to Crew Treasury.
   */
  async transferCrewWorkPayment({
    senderUserId,
    crewId,
    actorUserId,
    currencyCode,
    amountMinor,
    idempotencyKey,
    transactionId,
    paymentId,
    paymentKey,
    engagementId,
    paymentType,
    approvedMinutes = null,
  }) {
    senderUserId = requireText(senderUserId, 'Sender user ID');
    crewId = requireText(crewId, 'Crew ID');
    actorUserId = requireText(actorUserId, 'Actor user ID');
    idempotencyKey = requireText(idempotencyKey, 'Idempotency key');
    transactionId = requireText(transactionId, 'Transaction ID');
    paymentId = requireText(paymentId, 'Payment ID');
    paymentKey = requireText(paymentKey, 'Payment key');
    engagementId = requireText(engagementId, 'Engagement ID');

    currencyCode = validateCurrencyCode(currencyCode);
    assertSafeMinorUnits(amountMinor);

    if (amountMinor <= 0) {
      throw new Error('Crew Work payment must be greater than zero');
    }

    if (actorUserId !== senderUserId) {
      throw new Error('Only the client can initiate this payment');
    }

    if (!['fixed', 'hourly'].includes(paymentType)) {
      throw new Error('Invalid Crew Work payment type');
    }

    const platformFeeMinor = Math.floor(amountMinor / 20);
    const crewNetMinor = amountMinor - platformFeeMinor;

    if (crewNetMinor <= 0) {
      throw new Error('Invalid Crew settlement amount');
    }

    const clientAccount = await this.getOwnerAvailableAccount({
      ownerType: 'user',
      ownerId: senderUserId,
      currencyCode,
    });

    const crewAccount = await this.getOwnerAvailableAccount({
      ownerType: 'crew',
      ownerId: crewId,
      currencyCode,
    });

    const feeAccount = await this.accounts.provisionPlatformAccount({
      accountType: 'fee_revenue',
      currencyCode,
    });

    const entries = [
      {
        accountId: clientAccount.id,
        currencyCode,
        side: 'debit',
        amountMinor,
        description: 'Crew Work payment sent',
      },
      {
        accountId: crewAccount.id,
        currencyCode,
        side: 'credit',
        amountMinor: crewNetMinor,
        description: 'Crew Work earnings received',
      },
    ];

    if (platformFeeMinor > 0) {
      entries.push({
        accountId: feeAccount.id,
        currencyCode,
        side: 'credit',
        amountMinor: platformFeeMinor,
        description: 'AURUM Crew Work platform fee',
      });
    }

    return this.ledger.postTransaction({
      transactionId,
      idempotencyScope: 'financial-crew-work-payment',
      idempotencyKey,
      sourceModule: 'work',
      transactionType: 'crew_work_payment',
      actorType: 'member',
      actorId: actorUserId,
      description: 'AURUM Crew Work payment settlement',
      reference: engagementId,

      metadata: {
        engagement_id: engagementId,
        crew_id: crewId,
        payment_type: paymentType,
        payment_key: paymentKey,
        amount_minor: amountMinor,
        platform_fee_minor: platformFeeMinor,
        crew_net_minor: crewNetMinor,
        currency_code: currencyCode,
      },

      entries,

      atomicStatements: [
        this.db.prepare(`
          INSERT INTO work_crew_payments (
            id,
            engagement_id,
            client_user_id,
            provider_crew_id,
            payment_type,
            payment_key,
            idempotency_key,
            amount_minor,
            platform_fee_minor,
            crew_net_minor,
            currency,
            approved_minutes,
            ledger_transaction_id,
            created_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(
          paymentId,
          engagementId,
          senderUserId,
          crewId,
          paymentType,
          paymentKey,
          idempotencyKey,
          amountMinor,
          platformFeeMinor,
          crewNetMinor,
          currencyCode,
          approvedMinutes,
          transactionId,
          new Date().toISOString(),
        ),
      ],
    });
			}
	
  async returnPostStake({
    postId,
    userId,
    currencyCode,
    amountMinor,
    idempotencyKey,
    actorId = null,
	atomicStatementsAfterPosting = [],
  }) {
    currencyCode = validateCurrencyCode(currencyCode);
    assertSafeMinorUnits(amountMinor);

    if (amountMinor <= 0) throw new Error('Invalid stake refund amount');

    const escrow = await this.getEscrowAccount({
      escrowType: 'POST_STAKE',
      escrowId: postId,
      currencyCode,
    });

    const recipient = await this.getOwnerAvailableAccount({
      ownerType: 'user',
      ownerId: userId,
      currencyCode,
    });

    const transactionId = crypto.randomUUID();

    return this.ledger.postTransaction({
	  atomicStatementsAfterPosting,
      transactionId,
      idempotencyScope: 'proof-post-stake-refund',
      idempotencyKey,
      sourceModule: 'proof_of_stake',
      transactionType: 'post_stake_refund',
      actorType: 'system',
      actorId,
      description: 'Return verified proof-post stake',
      reference: postId,
      metadata: {
        post_id: postId,
        currency_code: currencyCode,
        amount_minor: amountMinor,
      },
      entries: [
        {
          accountId: escrow.id,
          currencyCode,
          side: 'debit',
          amountMinor,
          description: 'Proof-post stake returned from escrow',
        },
        {
          accountId: recipient.id,
          currencyCode,
          side: 'credit',
          amountMinor,
          description: 'Verified proof-post stake refund',
        },
      ],
      atomicStatements: [
        this.db.prepare(`
          INSERT INTO post_stake_ledger_operations
            (id, post_id, outcome, currency_code, amount_minor, ledger_transaction_id)
          VALUES (?, ?, 'refund', ?, ?, ?)
        `).bind(
          crypto.randomUUID(), postId, currencyCode, amountMinor, transactionId
        ),
        this.db.prepare(`
          UPDATE post_stakes
          SET status = 'returned', updated_at = ?
          WHERE post_id = ? AND status IN ('locked', 'appeal_pending')
        `).bind(new Date().toISOString(), postId),
      ],
    });
  }

  async slashPostStake({
    postId,
    currencyCode,
    amountMinor,
    flaggerIds,
    idempotencyKey,
    actorId = null,
	atomicStatementsAfterPosting = [],
  }) {
    currencyCode = validateCurrencyCode(currencyCode);
    assertSafeMinorUnits(amountMinor);

    if (amountMinor <= 0) throw new Error('Invalid stake slash amount');

    const escrow = await this.getEscrowAccount({
      escrowType: 'POST_STAKE',
      escrowId: postId,
      currencyCode,
    });

    const uniqueFlaggers = [...new Set(flaggerIds)].filter(Boolean);
    const proposedFlaggerPool = Math.floor(amountMinor / 2);
    const perFlagger = uniqueFlaggers.length
      ? Math.floor(proposedFlaggerPool / uniqueFlaggers.length)
      : 0;

    const totalFlaggerPayout = perFlagger * uniqueFlaggers.length;
    const platformShare = amountMinor - totalFlaggerPayout;

    const revenue = await this.accounts.provisionPlatformAccount({
      accountType: 'fee_revenue',
      currencyCode,
    });

    const entries = [{
      accountId: escrow.id,
      currencyCode,
      side: 'debit',
      amountMinor,
      description: 'Slashed proof-post stake',
    }, {
      accountId: revenue.id,
      currencyCode,
      side: 'credit',
      amountMinor: platformShare,
      description: 'Platform share of slashed stake',
    }];

    for (const flaggerId of uniqueFlaggers) {
      if (!perFlagger) continue;

      const account = await this.getOwnerAvailableAccount({
        ownerType: 'user',
        ownerId: flaggerId,
        currencyCode,
      });

      entries.push({
        accountId: account.id,
        currencyCode,
        side: 'credit',
        amountMinor: perFlagger,
        description: 'Correct fake-post flag reward',
      });
    }

    const transactionId = crypto.randomUUID();

    return this.ledger.postTransaction({
	  atomicStatementsAfterPosting,
      transactionId,
      idempotencyScope: 'proof-post-stake-slash',
      idempotencyKey,
      sourceModule: 'proof_of_stake',
      transactionType: 'post_stake_slash',
      actorType: 'system',
      actorId,
      description: 'Slash fake proof-post stake',
      reference: postId,
      metadata: {
        post_id: postId,
        currency_code: currencyCode,
        amount_minor: amountMinor,
        platform_share_minor: platformShare,
        flagger_reward_each_minor: perFlagger,
        flagger_count: uniqueFlaggers.length,
      },
      entries,
      atomicStatements: [
        this.db.prepare(`
          INSERT INTO post_stake_ledger_operations
            (id, post_id, outcome, currency_code, amount_minor, ledger_transaction_id)
          VALUES (?, ?, 'slash', ?, ?, ?)
        `).bind(
          crypto.randomUUID(), postId, currencyCode, amountMinor, transactionId
        ),
        this.db.prepare(`
          UPDATE post_stakes
          SET status = 'slashed', updated_at = ?
          WHERE post_id = ? AND status = 'appeal_pending'
        `).bind(new Date().toISOString(), postId),
      ],
    });
  }
}
