import { FinancialService } from './financialService.js';
import {
  toMinorUnits,
  fromMinorUnits,
  validateCurrencyCode,
  validateMinorUnitExponent,
} from './money.js';
import { publishNotification } from './notificationPublisher.js';

const SPONSORSHIP_TERMS = {
  sponsorship_fee_bps: 0,
  prize_pool_contribution_bps: 10000,
  judging_influence: false,
  settlement_fee_bps: 1000,
};

function requireText(value, label) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${label} is required`);
  }
  return value.trim();
}

async function resolveUserId(clerkId, db) {
  const row = await db.prepare(
    'SELECT id FROM users WHERE clerk_id = ?'
  ).bind(clerkId).first();

  return row?.id || null;
}

async function notify(
  db,
  recipientUserId,
  type,
  title,
  body,
  challengeId,
) {
  if (!recipientUserId) return;

  try {
    await publishNotification(db, {
      recipientUserId,
      type,
      title,
      body,
      actionUrl: `/arena?challenge=${challengeId}`,
      preference: 'challenge_updates',
      resourceType: 'challenge',
      resourceId: challengeId,
      requestId: `challenge:${type}:${challengeId}:${recipientUserId}`,
    });
  } catch (error) {
    console.error(
      'Challenge sponsorship notification failed:',
      error?.name,
    );
  }
}

async function getChallenge(challengeId, db) {
  return db.prepare(`
    SELECT
      id,
      creator_id,
      status,
      moderation_status,
      currency_code,
      prize_target_minor,
      pool_funded_minor,
      funding_deadline_at,
      funding_status,
      starts_at,
      ends_at
    FROM challenges
    WHERE id = ?
      AND deleted_at IS NULL
  `).bind(challengeId).first();
}

async function getCurrency(db, currencyCode) {
  const row = await db.prepare(`
    SELECT minor_unit_exponent
    FROM financial_currencies
    WHERE currency_code = ?
      AND is_enabled = 1
  `).bind(currencyCode).first();

  if (!row) throw new Error('Challenge currency is not enabled');

  return validateMinorUnitExponent(row.minor_unit_exponent);
}

export async function createSponsorshipProposal(
  challengeId,
  clerkId,
  body,
  db
) {
  const sponsorUserId = await resolveUserId(clerkId, db);
  if (!sponsorUserId) return { error: 'User not found' };

  const challenge = await getChallenge(challengeId, db);
  if (!challenge) return { error: 'Challenge not found' };

  if (
    challenge.moderation_status !== 'approved' ||
    challenge.status !== 'draft' ||
    !['seeking_sponsorship', 'funding_secured'].includes(
      challenge.funding_status
    )
  ) {
    return { error: 'This Challenge is not seeking sponsorship' };
  }

  if (
    !challenge.funding_deadline_at ||
    new Date(challenge.funding_deadline_at) <= new Date()
  ) {
    return { error: 'The sponsorship funding deadline has passed' };
  }

  const currencyCode = validateCurrencyCode(challenge.currency_code);
  const exponent = await getCurrency(db, currencyCode);

  let amountMinor;
  try {
    if (typeof body?.amount !== 'string') {
      return { error: 'Sponsorship amount must be a decimal string' };
    }
    amountMinor = toMinorUnits(body.amount, exponent);
  } catch (error) {
    return { error: error.message };
  }

  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    return { error: 'Sponsorship amount must be greater than zero' };
  }

  const message = typeof body.message === 'string'
    ? body.message.trim()
    : '';

  if (message.length > 1000) {
    return { error: 'Sponsorship message cannot exceed 1,000 characters' };
  }

  const isCreatorGuarantee = sponsorUserId === challenge.creator_id;
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  try {
    await db.prepare(`
      INSERT INTO challenge_sponsorships (
        id,
        challenge_id,
        sponsor_user_id,
        currency_code,
        proposed_amount_minor,
        agreed_amount_minor,
        message,
        terms_json,
        status,
        accepted_at,
        created_at,
        updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      id,
      challengeId,
      sponsorUserId,
      currencyCode,
      amountMinor,
      isCreatorGuarantee ? amountMinor : null,
      message || null,
      JSON.stringify(SPONSORSHIP_TERMS),
      isCreatorGuarantee ? 'accepted' : 'proposed',
      isCreatorGuarantee ? now : null,
      now,
      now
    ).run();
  } catch (error) {
    if (String(error.message || '').includes('UNIQUE')) {
      return {
        error: 'You already have an active sponsorship proposal for this Challenge',
      };
    }
    throw error;
  }

  if (!isCreatorGuarantee) {
    await notify(
      db,
      challenge.creator_id,
      'challenge_sponsorship_proposed',
      'New sponsorship proposal',
      'A member has proposed monetary sponsorship for your Challenge.',
      challengeId
    );
  }

  return {
    created: true,
    sponsorship_id: id,
    status: isCreatorGuarantee ? 'accepted' : 'proposed',
    amount_minor: amountMinor,
    currency_code: currencyCode,
    creator_guarantee: isCreatorGuarantee,
  };
}

export async function acceptSponsorshipProposal(
  challengeId,
  sponsorshipId,
  clerkId,
  db
) {
  const creatorId = await resolveUserId(clerkId, db);
  if (!creatorId) return { error: 'User not found' };

  const challenge = await getChallenge(challengeId, db);
  if (!challenge || challenge.creator_id !== creatorId) {
    return { error: 'Only the Challenge creator can accept proposals' };
  }

  if (
    challenge.status !== 'draft' ||
    !['seeking_sponsorship', 'funding_secured'].includes(
      challenge.funding_status
    )
  ) {
    return { error: 'This Challenge is no longer accepting sponsorship proposals' };
  }

	if (
  !challenge.funding_deadline_at ||
  new Date(challenge.funding_deadline_at) <= new Date()
) {
  return { error: 'The sponsorship funding deadline has passed' };
}
	
  const now = new Date().toISOString();

  const result = await db.prepare(`
    UPDATE challenge_sponsorships
    SET
      agreed_amount_minor = proposed_amount_minor,
      status = 'accepted',
      accepted_at = ?,
      updated_at = ?
    WHERE id = ?
      AND challenge_id = ?
      AND status = 'proposed'
  `).bind(now, now, sponsorshipId, challengeId).run();

  if (result.meta?.changes !== 1) {
    return { error: 'This proposal is no longer available for acceptance' };
  }

  const sponsorship = await db.prepare(`
    SELECT sponsor_user_id, proposed_amount_minor, currency_code
    FROM challenge_sponsorships
    WHERE id = ?
  `).bind(sponsorshipId).first();

  await notify(
    db,
    sponsorship.sponsor_user_id,
    'challenge_sponsorship_accepted',
    'Sponsorship proposal accepted',
    'The Challenge creator accepted your sponsorship proposal. You can now fund the agreed amount.',
    challengeId
  );

  return {
    accepted: true,
    sponsorship_id: sponsorshipId,
    agreed_amount_minor: sponsorship.proposed_amount_minor,
    currency_code: sponsorship.currency_code,
  };
}

export async function contributeToSponsorship({
  challengeId,
  sponsorshipId,
  clerkId,
  amount,
  idempotencyKey,
  db,
}) {
  const sponsorUserId = await resolveUserId(clerkId, db);
  if (!sponsorUserId) throw new Error('User not found');

  idempotencyKey = requireText(idempotencyKey, 'Idempotency key');

  if (idempotencyKey.length > 128) {
    throw new Error('Idempotency key is too long');
  }

  const existing = await db.prepare(`
    SELECT
      id,
      amount_minor,
      currency_code,
      status,
      ledger_transaction_id
    FROM challenge_sponsorship_contributions
    WHERE challenge_id = ?
      AND sponsor_user_id = ?
      AND idempotency_key = ?
  `).bind(challengeId, sponsorUserId, idempotencyKey).first();

  if (existing) {
    if (existing.status === 'posted') {
      return {
        contributed: true,
        already_contributed: true,
        contribution_id: existing.id,
        amount_minor: existing.amount_minor,
        currency_code: existing.currency_code,
        ledger_transaction_id: existing.ledger_transaction_id,
      };
    }

    throw new Error('Previous sponsorship contribution requires reconciliation');
  }

  const challenge = await getChallenge(challengeId, db);
  if (!challenge) throw new Error('Challenge not found');

  if (
    challenge.moderation_status !== 'approved' ||
    challenge.status !== 'draft' ||
    !['seeking_sponsorship', 'funding_secured'].includes(
      challenge.funding_status
    )
  ) {
    throw new Error('This Challenge is not accepting sponsorship contributions');
  }

  if (
    !challenge.funding_deadline_at ||
    new Date(challenge.funding_deadline_at) <= new Date()
  ) {
    throw new Error('The sponsorship funding deadline has passed');
  }

  const sponsorship = await db.prepare(`
    SELECT
      id,
      sponsor_user_id,
      currency_code,
      agreed_amount_minor,
      status
    FROM challenge_sponsorships
    WHERE id = ?
      AND challenge_id = ?
  `).bind(sponsorshipId, challengeId).first();

  if (
    !sponsorship ||
    sponsorship.sponsor_user_id !== sponsorUserId ||
    sponsorship.status !== 'accepted'
  ) {
    throw new Error('No accepted sponsorship agreement was found');
  }

  const currencyCode = validateCurrencyCode(challenge.currency_code);

  if (sponsorship.currency_code !== currencyCode) {
    throw new Error('Sponsorship currency does not match Challenge currency');
  }

  const exponent = await getCurrency(db, currencyCode);

  if (typeof amount !== 'string') {
    throw new Error('Contribution amount must be a decimal string');
  }

  const amountMinor = toMinorUnits(amount, exponent);

  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new Error('Contribution amount must be greater than zero');
  }

  const funded = await db.prepare(`
    SELECT COALESCE(SUM(amount_minor), 0) AS total_minor
    FROM challenge_sponsorship_contributions
    WHERE sponsorship_id = ?
      AND status = 'posted'
  `).bind(sponsorshipId).first();

  const remainingMinor =
    sponsorship.agreed_amount_minor - Number(funded?.total_minor || 0);

  if (amountMinor > remainingMinor) {
    throw new Error('Contribution exceeds the remaining agreed sponsorship amount');
  }

  const financial = new FinancialService(db);
  const source = await financial.getOwnerAvailableAccount({
    ownerType: 'user',
    ownerId: sponsorUserId,
    currencyCode,
  });

  const escrow = await financial.getEscrowAccount({
    escrowType: 'CHALLENGE',
    escrowId: challengeId,
    currencyCode,
  });

  const contributionId = crypto.randomUUID();
  const transactionId = crypto.randomUUID();
  const now = new Date().toISOString();

  const result = await financial.ledger.postTransaction({
    transactionId,
    idempotencyScope: 'challenge-sponsorship-contribution',
    idempotencyKey:
      `challenge:${challengeId}:sponsor:${sponsorUserId}:${idempotencyKey}`,
    sourceModule: 'challenge_sponsorship',
    transactionType: 'challenge_sponsorship_funding',
    actorType: 'member',
    actorId: sponsorUserId,
    description: 'Fund Challenge sponsorship',
    reference: challengeId,
    metadata: {
      challenge_id: challengeId,
      sponsorship_id: sponsorshipId,
      contribution_id: contributionId,
      sponsor_user_id: sponsorUserId,
      currency_code: currencyCode,
      amount_minor: amountMinor,
      sponsorship_fee_minor: 0,
      prize_pool_credit_minor: amountMinor,
    },
    entries: [
      {
        accountId: source.id,
        currencyCode,
        side: 'debit',
        amountMinor,
        description: 'Sponsorship contribution from wallet',
      },
      {
        accountId: escrow.id,
        currencyCode,
        side: 'credit',
        amountMinor,
        description: 'Sponsorship contribution to Challenge prize pool',
      },
    ],
    atomicStatements: [
      db.prepare(`
        INSERT INTO challenge_sponsorship_contributions (
          id,
          sponsorship_id,
          challenge_id,
          sponsor_user_id,
          currency_code,
          amount_minor,
          idempotency_key,
          ledger_transaction_id,
          status
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')
      `).bind(
        contributionId,
        sponsorshipId,
        challengeId,
        sponsorUserId,
        currencyCode,
        amountMinor,
        idempotencyKey,
        transactionId
      ),
    ],
    atomicStatementsAfterPosting: [
      db.prepare(`
        UPDATE challenge_sponsorship_contributions
        SET status = 'posted', updated_at = ?
        WHERE id = ?
          AND status = 'pending'
          AND ledger_transaction_id = ?
      `).bind(now, contributionId, transactionId),

      db.prepare(`
        UPDATE challenges
        SET
          pool_funded_minor = pool_funded_minor + ?,
          financial_status = 'funded',
          funding_status = CASE
            WHEN pool_funded_minor + ? >= prize_target_minor
              THEN 'funding_secured'
            ELSE 'seeking_sponsorship'
          END,
          updated_at = ?
        WHERE id = ?
          AND status = 'draft'
          AND funding_status IN (
            'seeking_sponsorship', 'funding_secured'
          )
      `).bind(amountMinor, amountMinor, now, challengeId),
    ],
  });

  await notify(
    db,
    challenge.creator_id,
    'challenge_sponsorship_funded',
    'Challenge prize pool funded',
    'A sponsor contribution has been securely added to your Challenge prize pool.',
    challengeId
  );

  return {
    contributed: true,
    already_contributed: !result.created,
    contribution_id: contributionId,
    amount_minor: amountMinor,
    currency_code: currencyCode,
    ledger_transaction_id: result.transaction.id,
    sponsorship_fee_minor: 0,
  };
}

export async function getChallengeSponsorships(
  challengeId,
  viewerUserId,
  isCreator,
  db,
  exponent
) {
  const { results = [] } = await db.prepare(`
    SELECT
      s.id,
      s.sponsor_user_id,
      s.currency_code,
      s.proposed_amount_minor,
      s.agreed_amount_minor,
      s.message,
      s.terms_json,
      s.status,
      s.accepted_at,
      s.created_at,
            u.username,
      u.display_name,
      u.account_type,

      CASE
        WHEN u.account_type = 'organization'
          THEN CASE
            WHEN op.verification_status = 'verified' THEN 1
            ELSE 0
          END
        ELSE u.is_verified
      END AS sponsor_verified,

      CASE
        WHEN u.account_type = 'organization'
          AND op.verification_status = 'verified'
        THEN 1
        ELSE 0
      END AS sponsor_is_verified_organization,
      COALESCE(SUM(
        CASE WHEN c.status = 'posted' THEN c.amount_minor ELSE 0 END
      ), 0) AS funded_minor
    FROM challenge_sponsorships s
        JOIN users u
      ON u.id = s.sponsor_user_id

    LEFT JOIN organization_profiles op
      ON op.user_id = u.id

    LEFT JOIN challenge_sponsorship_contributions c
      ON c.sponsorship_id = s.id
    WHERE s.challenge_id = ?
      AND (
        s.status = 'accepted'
        OR s.sponsor_user_id = ?
        OR ? = 1
      )
    GROUP BY s.id
    ORDER BY
      CASE WHEN s.status = 'accepted' THEN 0 ELSE 1 END,
      s.created_at ASC
  `).bind(
    challengeId,
    viewerUserId || '',
    isCreator ? 1 : 0
  ).all();

  return results.map(row => {
    const isCurrentUser = row.sponsor_user_id === viewerUserId;
    const agreedMinor = Number(
      row.agreed_amount_minor || row.proposed_amount_minor
    );
    const fundedMinor = Number(row.funded_minor || 0);

        return {
      id: row.id,
      sponsor_user_id: row.sponsor_user_id,
      sponsor_username: row.username || null,
      sponsor_name: row.display_name || row.username || 'AURUM member',
	      sponsor_account_type: row.account_type || 'individual',
      sponsor_verified: Boolean(row.sponsor_verified),
      sponsor_is_verified_organization:
        Boolean(row.sponsor_is_verified_organization),
      currency_code: row.currency_code,
      status: row.status,
      proposed_amount: fromMinorUnits(row.proposed_amount_minor, exponent),
      agreed_amount: row.agreed_amount_minor == null
        ? null
        : fromMinorUnits(row.agreed_amount_minor, exponent),
      funded_amount: fromMinorUnits(fundedMinor, exponent),
      remaining_amount: fromMinorUnits(
        Math.max(0, agreedMinor - fundedMinor),
        exponent
      ),
      message: isCreator || isCurrentUser ? row.message : null,
      is_current_user: isCurrentUser,
      accepted_at: row.accepted_at,
      created_at: row.created_at,
    };
  });
}

export async function extendChallengeFundingDeadline(
  challengeId,
  clerkId,
  body,
  db
) {
  const creatorId = await resolveUserId(clerkId, db);
  if (!creatorId) return { error: 'User not found' };

  const challenge = await getChallenge(challengeId, db);

  if (!challenge || challenge.creator_id !== creatorId) {
    return { error: 'Only the Challenge creator can extend the funding deadline' };
  }

  if (
    challenge.status !== 'draft' ||
    challenge.funding_status !== 'seeking_sponsorship'
  ) {
    return { error: 'This Challenge is not eligible for a funding deadline extension' };
  }

  const newDeadline = new Date(body?.funding_deadline_at);

  if (
    Number.isNaN(newDeadline.getTime()) ||
    newDeadline <= new Date() ||
    newDeadline.toISOString() <= challenge.funding_deadline_at
  ) {
    return { error: 'The new funding deadline must be later and in the future' };
  }

  const now = new Date().toISOString();

  await db.batch([
    db.prepare(`
      INSERT INTO challenge_funding_deadline_history (
        id,
        challenge_id,
        changed_by,
        previous_deadline_at,
        new_deadline_at,
        reason
      )
      VALUES (?, ?, ?, ?, ?, ?)
    `).bind(
      crypto.randomUUID(),
      challengeId,
      creatorId,
      challenge.funding_deadline_at,
      newDeadline.toISOString(),
      typeof body.reason === 'string'
        ? body.reason.trim().slice(0, 500) || null
        : null
    ),
    db.prepare(`
      UPDATE challenges
      SET funding_deadline_at = ?, updated_at = ?
      WHERE id = ?
        AND creator_id = ?
        AND funding_status = 'seeking_sponsorship'
        AND status = 'draft'
    `).bind(newDeadline.toISOString(), now, challengeId, creatorId),
  ]);

  const { results: sponsors = [] } = await db.prepare(`
    SELECT DISTINCT sponsor_user_id
    FROM challenge_sponsorships
    WHERE challenge_id = ?
      AND status = 'accepted'
  `).bind(challengeId).all();

  for (const sponsor of sponsors) {
    await notify(
      db,
      sponsor.sponsor_user_id,
      'challenge_funding_deadline_changed',
      'Challenge funding deadline extended',
      'The creator has extended the sponsorship funding deadline.',
      challengeId
    );
  }

  return {
    extended: true,
    challenge_id: challengeId,
    funding_deadline_at: newDeadline.toISOString(),
  };
}

export async function openChallengeForParticipation(
  challengeId,
  clerkId,
  body,
  db
) {
  const creatorId = await resolveUserId(clerkId, db);
  if (!creatorId) return { error: 'User not found' };

  const challenge = await getChallenge(challengeId, db);

  if (!challenge || challenge.creator_id !== creatorId) {
    return { error: 'Only the Challenge creator can open participation' };
  }

  if (
    challenge.status !== 'draft' ||
    challenge.funding_status !== 'funding_secured' ||
    challenge.pool_funded_minor < challenge.prize_target_minor
  ) {
    return { error: 'The required Challenge prize funding has not been secured' };
  }

  const newStart = new Date(body?.starts_at);

  if (Number.isNaN(newStart.getTime()) || newStart <= new Date()) {
    return { error: 'Choose a future Challenge start date and time' };
  }

  const oldStart = new Date(challenge.starts_at);
  const oldEnd = new Date(challenge.ends_at);
  const duration = oldEnd.getTime() - oldStart.getTime();

  if (!Number.isFinite(duration) || duration <= 0) {
    return { error: 'The Challenge duration is invalid' };
  }

  const newEnd = new Date(newStart.getTime() + duration);
  const now = new Date().toISOString();

  const result = await db.prepare(`
    UPDATE challenges
    SET
      status = 'open',
      starts_at = ?,
      ends_at = ?,
      funding_status = 'open_for_participation',
      updated_at = ?
    WHERE id = ?
      AND creator_id = ?
      AND status = 'draft'
      AND moderation_status = 'approved'
      AND funding_status = 'funding_secured'
      AND pool_funded_minor >= prize_target_minor
  `).bind(
    newStart.toISOString(),
    newEnd.toISOString(),
    now,
    challengeId,
    creatorId
  ).run();

  if (result.meta?.changes !== 1) {
    return { error: 'Challenge funding state changed; refresh and try again' };
  }

  const { results: sponsors = [] } = await db.prepare(`
    SELECT DISTINCT sponsor_user_id
    FROM challenge_sponsorships
    WHERE challenge_id = ?
      AND status = 'accepted'
  `).bind(challengeId).all();

  for (const sponsor of sponsors) {
    await notify(
      db,
      sponsor.sponsor_user_id,
      'challenge_opened',
      'Sponsored Challenge is now open',
      'The Challenge creator has secured the prize pool and opened participation.',
      challengeId
    );
  }

  return {
    opened: true,
    challenge_id: challengeId,
    status: 'open',
    funding_status: 'open_for_participation',
    starts_at: newStart.toISOString(),
    ends_at: newEnd.toISOString(),
  };
}
