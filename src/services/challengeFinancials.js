import { FinancialService } from './financialService.js';
import {
  assertSafeMinorUnits,
  validateCurrencyCode,
} from './money.js';

function requireText(value, fieldName) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${fieldName} is required`);
  }

  return value.trim();
}

function parseMetadata(value) {
  if (!value) return {};

  try {
    return JSON.parse(value);
  } catch {
    throw new Error('Invalid Challenge financial metadata');
  }
}

function allocateMinorUnitsByBps(amountMinor, allocations) {
  assertSafeMinorUnits(amountMinor);

  if (!Array.isArray(allocations) || allocations.length === 0) {
    throw new Error('At least one allocation is required');
  }

  const totalBps = allocations.reduce(
    (sum, item) => sum + item.share_bps,
    0
  );

  if (totalBps !== 10000) {
    throw new Error('Allocation shares must total 10000 basis points');
  }

  const calculated = allocations.map((item, index) => {
    const numerator =
      BigInt(amountMinor) * BigInt(item.share_bps);

    return {
      ...item,
      index,
      amount_minor: Number(numerator / 10000n),
      remainder: numerator % 10000n,
    };
  });

  let distributed = calculated.reduce(
    (sum, item) => sum + item.amount_minor,
    0
  );

  const remainderOrder = [...calculated].sort((a, b) => {
    if (a.remainder > b.remainder) return -1;
    if (a.remainder < b.remainder) return 1;

    return a.index - b.index;
  });

  let remaining = amountMinor - distributed;

  for (const item of remainderOrder) {
    if (remaining <= 0) break;

    calculated[item.index].amount_minor += 1;
    remaining -= 1;
  }

  if (remaining !== 0) {
    throw new Error('Allocation rounding requires reconciliation');
  }

  return calculated.map(item => ({
    ...item,
    remainder: undefined,
    index: undefined,
  }));
}

export class ChallengeFinancialService {
  constructor(db) {
    if (!db) {
      throw new Error('A D1 database binding is required');
    }

    this.db = db;
    this.financial = new FinancialService(db);
  }
/**

* Settle a paid Challenge's entire escrow to its winner.
* 
* Uses a stable operation and ledger idempotency key so retries
* cannot pay the winner twice.
  */
                  async settleWinner({
    challengeId,
    winnerId,
    moderatorId,
    rankedWinners = null,
  }) {
    challengeId = requireText(challengeId, 'Challenge ID');
    winnerId = requireText(winnerId, 'Winner ID');
    moderatorId = requireText(moderatorId, 'Moderator ID');

    const challenge = await this.db.prepare(`
      SELECT
        id,
        creator_id,
        status,
        financial_status,
        currency_code,
        pool_funded_minor,
        prize_distribution_json,
        creator_reward_bps,
        judge_reward_bps
      FROM challenges
      WHERE id = ?
    `).bind(challengeId).first();

    if (!challenge) {
      throw new Error('Challenge not found');
    }

    const currencyCode = validateCurrencyCode(challenge.currency_code);
    const poolMinor = challenge.pool_funded_minor;

    assertSafeMinorUnits(poolMinor);

    if (poolMinor <= 0) {
      throw new Error('This Challenge has no funded prize pool');
    }

    const creatorRewardBps = challenge.creator_reward_bps ?? 0;
    const judgeRewardBps = challenge.judge_reward_bps ?? 0;

    if (
      !Number.isInteger(creatorRewardBps) ||
      creatorRewardBps < 0 ||
      creatorRewardBps > 9999 ||
      !Number.isInteger(judgeRewardBps) ||
      judgeRewardBps < 0 ||
      judgeRewardBps > 9999 ||
      creatorRewardBps + judgeRewardBps > 9999
    ) {
      throw new Error('Challenge creator and judge reward terms are invalid');
    }

    let distribution;

    try {
      distribution = JSON.parse(
        challenge.prize_distribution_json || '[]'
      );
    } catch {
      throw new Error('Challenge prize distribution is invalid');
    }

    if (!Array.isArray(distribution)) {
      throw new Error('Challenge prize distribution must be an array');
    }

    if (distribution.length === 0) {
      distribution = [{ place: 1, share_bps: 10000 }];
    }

    if (distribution.length > 3) {
      throw new Error('Challenge prize distribution has too many positions');
    }

    const seenPlaces = new Set();
    let totalShareBps = 0;

    for (const item of distribution) {
      if (
        !item ||
        !Number.isInteger(item.place) ||
        item.place < 1 ||
        item.place > 3 ||
        seenPlaces.has(item.place) ||
        !Number.isInteger(item.share_bps) ||
        item.share_bps < 1 ||
        item.share_bps > 10000
      ) {
        throw new Error('Challenge prize distribution is invalid');
      }

      seenPlaces.add(item.place);
      totalShareBps += item.share_bps;
    }

    if (totalShareBps !== 10000) {
      throw new Error(
        'Challenge prize distribution must total 10000 basis points'
      );
    }

    const ranked = Array.isArray(rankedWinners)
      ? rankedWinners
      : [{ place: 1, userId: winnerId }];

    const winnerAllocations = distribution
      .map(item => {
        const rankedWinner = ranked.find(
          entry => entry.place === item.place
        );

        if (!rankedWinner?.userId) {
          throw new Error(
            `The approved results do not contain an eligible ${item.place}${item.place === 1 ? 'st' : item.place === 2 ? 'nd' : 'rd'}-place winner`
          );
        }

        return {
          place: item.place,
          user_id: requireText(
            rankedWinner.userId,
            'Prize winner ID'
          ),
          share_bps: item.share_bps,
        };
      })
      .sort((a, b) => a.place - b.place);

    const uniqueWinnerIds = new Set(
      winnerAllocations.map(item => item.user_id)
    );

    if (uniqueWinnerIds.size !== winnerAllocations.length) {
      throw new Error(
        'A participant cannot receive multiple prize positions'
      );
    }

    if (winnerAllocations[0].user_id !== winnerId) {
      throw new Error(
        'The first-place winner does not match the approved winner'
      );
    }

    const allocationMetadata = winnerAllocations.map(item => ({
      place: item.place,
      user_id: item.user_id,
      share_bps: item.share_bps,
    }));

    if (challenge.status === 'cancelled') {
      throw new Error('Cancelled Challenges cannot be settled');
    }

    const idempotencyKey =
      `challenge:${challengeId}:winner-settlement:v1`;

    /*
     * AURUM fee is calculated once from the gross pool.
     * Creator and judge percentages apply to the remaining 90%.
     */
    const platformFeeMinor = Number(
      (BigInt(poolMinor) * 1000n) / 10000n
    );

    const netMinor = poolMinor - platformFeeMinor;

    const creatorRewardMinor = Number(
      (BigInt(netMinor) * BigInt(creatorRewardBps)) / 10000n
    );

    const judgeRewardMinor = Number(
      (BigInt(netMinor) * BigInt(judgeRewardBps)) / 10000n
    );

    const participantPoolMinor =
      netMinor - creatorRewardMinor - judgeRewardMinor;

    assertSafeMinorUnits(creatorRewardMinor);
    assertSafeMinorUnits(judgeRewardMinor);
    assertSafeMinorUnits(participantPoolMinor);

    /*
     * Preserve the existing winner-only percentage settlement
     * when both new reward settings are zero.
     */
    const usesRewardAllocations =
      creatorRewardBps > 0 || judgeRewardBps > 0;

    const recipientMap = new Map();

    function addRecipient(userId, amountMinor, role, place = null) {
      userId = requireText(userId, 'Settlement recipient ID');

      if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) {
        throw new Error('Invalid recipient allocation amount');
      }

      if (amountMinor === 0) return;

      const current = recipientMap.get(userId) || {
        recipientType: 'user',
        recipientId: userId,
        amountMinor: 0,
        place: null,
        roles: [],
      };

      current.amountMinor += amountMinor;

      if (!Number.isSafeInteger(current.amountMinor)) {
        throw new Error('Recipient allocation exceeds safe limits');
      }

      if (!current.roles.includes(role)) {
        current.roles.push(role);
      }

      if (place !== null) {
        current.place = current.place === null
          ? place
          : Math.min(current.place, place);
      }

      recipientMap.set(userId, current);
    }

    let eligibleJudges = [];

    if (usesRewardAllocations) {
      if (creatorRewardMinor > 0) {
        if (!challenge.creator_id) {
          throw new Error(
            'Challenge creator cannot be identified for the declared reward'
          );
        }

        addRecipient(
          challenge.creator_id,
          creatorRewardMinor,
          'creator'
        );
      }

      if (judgeRewardMinor > 0) {
        const result = await this.db.prepare(`
          SELECT DISTINCT
            cj.judge_user_id AS user_id
          FROM challenge_judge_score_locks lock_record
          INNER JOIN challenge_judges cj
            ON cj.id = lock_record.judge_id
           AND cj.challenge_id = lock_record.challenge_id
          WHERE lock_record.challenge_id = ?
            AND lock_record.locked_by_user_id IS NOT NULL
            AND cj.identity_type = 'member'
            AND cj.invitation_status = 'accepted'
            AND cj.conflict_status = 'clear'
            AND cj.judge_user_id = lock_record.locked_by_user_id
          ORDER BY cj.judge_user_id ASC
        `).bind(challengeId).all();

        eligibleJudges = (result.results || [])
          .map(item => item.user_id)
          .filter(Boolean);

        eligibleJudges = [...new Set(eligibleJudges)].sort();

        if (eligibleJudges.length === 0) {
          throw new Error(
            'Judge rewards cannot be settled because no eligible registered judge has locked their scores'
          );
        }

        const baseShare = Math.floor(
          judgeRewardMinor / eligibleJudges.length
        );

        let remainder = judgeRewardMinor % eligibleJudges.length;

        for (const judgeId of eligibleJudges) {
          const amount = baseShare + (remainder > 0 ? 1 : 0);

          if (remainder > 0) remainder -= 1;

          addRecipient(judgeId, amount, 'judge');
        }
      }

      const participantAllocations = allocateMinorUnitsByBps(
        participantPoolMinor,
        distribution
      );

      for (const item of participantAllocations) {
        const rankedWinner = winnerAllocations.find(
          winner => winner.place === item.place
        );

        if (!rankedWinner) {
          throw new Error(
            'Participant prize allocation does not match the approved results'
          );
        }

        addRecipient(
          rankedWinner.user_id,
          item.amount_minor,
          'winner',
          item.place
        );
      }
    }

    const fixedAllocations = [...recipientMap.values()]
      .map(item => ({
        ...item,
        roles: item.roles.sort(),
      }))
      .sort((a, b) => a.recipientId.localeCompare(b.recipientId));

    if (usesRewardAllocations) {
      const allocatedTotal = fixedAllocations.reduce(
        (sum, item) => sum + item.amountMinor,
        0
      );

      if (allocatedTotal !== netMinor) {
        throw new Error(
          'Creator, judge and participant allocations do not reconcile with the net prize pool'
        );
      }
    }

    const settlementMetadata = {
      challenge_id: challengeId,
      winner_id: winnerId,
      winner_allocations: allocationMetadata,
      moderator_id: moderatorId,
      currency_code: currencyCode,
      gross_amount_minor: poolMinor,
      platform_fee_bps: 1000,
      creator_reward_bps: creatorRewardBps,
      judge_reward_bps: judgeRewardBps,
      creator_reward_minor: creatorRewardMinor,
      judge_reward_minor: judgeRewardMinor,
      participant_pool_minor: participantPoolMinor,
      eligible_judge_ids: eligibleJudges,
      recipient_allocations: usesRewardAllocations
        ? fixedAllocations
        : null,
    };

    /*
     * Completed Challenge retry: verify the recorded settlement
     * rather than issuing another payment.
     */
    if (challenge.status === 'completed') {
      if (challenge.financial_status !== 'settled') {
        throw new Error(
          'Challenge completion requires financial reconciliation'
        );
      }

      const existing = await this.db.prepare(`
        SELECT id, ledger_transaction_id, metadata_json
        FROM challenge_financial_operations
        WHERE challenge_id = ?
          AND operation_type = 'winner_settlement'
          AND actor_id = 'system'
          AND status = 'posted'
      `).bind(challengeId).first();

      if (!existing?.ledger_transaction_id) {
        throw new Error(
          'Settled Challenge has no verified settlement operation'
        );
      }

      const metadata = parseMetadata(existing.metadata_json);

      if (
        metadata.winner_id !== winnerId ||
        JSON.stringify(metadata.winner_allocations || []) !==
          JSON.stringify(allocationMetadata) ||
        JSON.stringify(metadata.recipient_allocations || null) !==
          JSON.stringify(settlementMetadata.recipient_allocations) ||
        metadata.creator_reward_bps !== creatorRewardBps ||
        metadata.judge_reward_bps !== judgeRewardBps
      ) {
        throw new Error(
          'Recorded Challenge settlement does not match the approved reward terms and prize distribution'
        );
      }

      const ledgerTransaction = await this.db.prepare(`
        SELECT status
        FROM ledger_transactions
        WHERE id = ?
      `).bind(existing.ledger_transaction_id).first();

      if (ledgerTransaction?.status !== 'posted') {
        throw new Error(
          'Challenge settlement ledger transaction is not posted'
        );
      }

      return {
        settled: true,
        already_settled: true,
        operation_id: existing.id,
        ledger_transaction_id: existing.ledger_transaction_id,
        winner_id: winnerId,
        winner_allocations: allocationMetadata,
      };
    }

    if (!['funded', 'settling'].includes(challenge.financial_status)) {
      throw new Error(
        'Challenge is not ready for financial settlement'
      );
    }

    const entryFunding = await this.db.prepare(`
      SELECT
        COUNT(*) AS operation_count,
        COALESCE(SUM(amount_minor), 0) AS total_minor
      FROM challenge_financial_operations
      WHERE challenge_id = ?
        AND operation_type = 'entry_funding'
        AND currency_code = ?
        AND status = 'posted'
    `).bind(challengeId, currencyCode).first();

    const sponsorFunding = await this.db.prepare(`
      SELECT
        COUNT(*) AS operation_count,
        COALESCE(SUM(amount_minor), 0) AS total_minor
      FROM challenge_sponsorship_contributions
      WHERE challenge_id = ?
        AND currency_code = ?
        AND status = 'posted'
    `).bind(challengeId, currencyCode).first();

    const verifiedFundingTotal =
      Number(entryFunding?.total_minor || 0) +
      Number(sponsorFunding?.total_minor || 0);

    const verifiedOperationCount =
      Number(entryFunding?.operation_count || 0) +
      Number(sponsorFunding?.operation_count || 0);

    if (
      verifiedFundingTotal !== poolMinor ||
      verifiedOperationCount < 1
    ) {
      throw new Error(
        'Challenge funding total does not reconcile with posted entry and sponsorship ledger operations'
      );
    }

    let legacyAllocations = null;

    if (!usesRewardAllocations) {
      legacyAllocations = winnerAllocations.map(item => ({
        recipientType: 'user',
        recipientId: item.user_id,
        place: item.place,
        shareBps: item.share_bps,
      }));
    }

    const existing = await this.db.prepare(`
      SELECT
        id,
        amount_minor,
        currency_code,
        ledger_transaction_id,
        status,
        metadata_json
      FROM challenge_financial_operations
      WHERE challenge_id = ?
        AND operation_type = 'winner_settlement'
        AND actor_id = 'system'
        AND idempotency_key = ?
    `).bind(challengeId, idempotencyKey).first();

    let operationId;
    let metadata;

    if (existing) {
      if (
        existing.amount_minor !== poolMinor ||
        existing.currency_code !== currencyCode
      ) {
        throw new Error(
          'Existing winner settlement does not match the Challenge pool'
        );
      }

      metadata = parseMetadata(existing.metadata_json);

      if (
        metadata.winner_id !== winnerId ||
        JSON.stringify(metadata.winner_allocations || []) !==
          JSON.stringify(allocationMetadata) ||
        JSON.stringify(metadata.recipient_allocations || null) !==
          JSON.stringify(settlementMetadata.recipient_allocations) ||
        metadata.creator_reward_bps !== creatorRewardBps ||
        metadata.judge_reward_bps !== judgeRewardBps
      ) {
        throw new Error(
          'Existing settlement does not match the approved reward terms and prize distribution'
        );
      }

      if (existing.status === 'posted') {
        return {
          settled: true,
          already_settled: true,
          operation_id: existing.id,
          ledger_transaction_id: existing.ledger_transaction_id,
          winner_id: winnerId,
          winner_allocations: allocationMetadata,
        };
      }

      if (existing.status !== 'pending') {
        throw new Error(
          'Winner settlement requires financial reconciliation'
        );
      }

      operationId = existing.id;
    } else {
      operationId = crypto.randomUUID();
      metadata = settlementMetadata;

      await this.db.prepare(`
        INSERT INTO challenge_financial_operations (
          id,
          challenge_id,
          entry_id,
          operation_type,
          actor_id,
          currency_code,
          amount_minor,
          idempotency_key,
          ledger_transaction_id,
          status,
          metadata_json
        )
        VALUES (
          ?,
          ?,
          NULL,
          'winner_settlement',
          'system',
          ?,
          ?,
          ?,
          NULL,
          'pending',
          ?
        )
      `).bind(
        operationId,
        challengeId,
        currencyCode,
        poolMinor,
        idempotencyKey,
        JSON.stringify(metadata)
      ).run();
    }

    const result = await this.financial.settleEscrow({
      escrowType: 'CHALLENGE',
      escrowId: challengeId,
      currencyCode,
      grossAmountMinor: poolMinor,
      recipientAllocations: usesRewardAllocations
        ? fixedAllocations.map(item => ({
            recipientType: 'user',
            recipientId: item.recipientId,
            amountMinor: item.amountMinor,
            place: item.place,
            roles: item.roles,
          }))
        : legacyAllocations,
      platformFeeBps: 1000,
      idempotencyKey,
      actorType: 'system',
      actorId: 'system',
      reference: challengeId,
      metadata,
    });

    const transactionId = result.transaction.id;
    const now = new Date().toISOString();

    const operationUpdate = await this.db.prepare(`
      UPDATE challenge_financial_operations
      SET
        status = 'posted',
        ledger_transaction_id = ?,
        updated_at = ?
      WHERE id = ?
        AND status = 'pending'
    `).bind(
      transactionId,
      now,
      operationId
    ).run();

    if (operationUpdate.meta?.changes !== 1) {
      const confirmed = await this.db.prepare(`
        SELECT status, ledger_transaction_id
        FROM challenge_financial_operations
        WHERE id = ?
      `).bind(operationId).first();

      if (
        confirmed?.status !== 'posted' ||
        confirmed.ledger_transaction_id !== transactionId
      ) {
        throw new Error(
          'Settlement posted but operation finalization requires reconciliation'
        );
      }
    }

    return {
      settled: true,
      already_settled: !result.created,
      operation_id: operationId,
      ledger_transaction_id: transactionId,
      winner_id: winnerId,
      winner_allocations: allocationMetadata,
      gross_amount_minor: poolMinor,
      currency_code: currencyCode,
      creator_reward_minor: creatorRewardMinor,
      judge_reward_minor: judgeRewardMinor,
      participant_pool_minor: participantPoolMinor,
    };
		  }

  /**
   * Fund one paid Challenge entry.
   *
   * Money moves:
   * User available wallet -> Challenge escrow.
   *
   * No platform fee is charged when entering.
   */
	  /**
   * Refund every funded entry in a Challenge.
   * One escrow refund transaction, multiple wallet credits.
   */
  
  async refundChallenge({
    challengeId,
    moderatorId = 'system',
    reason = 'Challenge cancelled or expired',
  }) {
    challengeId = requireText(challengeId, 'Challenge ID');
    moderatorId = requireText(moderatorId, 'Moderator ID');
    reason = requireText(reason, 'Refund reason');

    const challenge = await this.db.prepare(`
      SELECT
        id,
        status,
        financial_status,
        currency_code,
        pool_funded_minor
      FROM challenges
      WHERE id = ?
    `).bind(challengeId).first();

    if (!challenge) {
      throw new Error('Challenge not found');
    }

    if (challenge.financial_status === 'refunded') {
      return {
        refunded: true,
        already_refunded: true,
        challenge_id: challengeId,
      };
    }

    if (challenge.financial_status === 'settled') {
      throw new Error('A settled Challenge cannot be refunded');
    }

    if (!['funded', 'refunding'].includes(challenge.financial_status)) {
      throw new Error('Challenge is not ready for financial refunds');
    }

    const currencyCode = validateCurrencyCode(challenge.currency_code);
    const poolMinor = challenge.pool_funded_minor;

    assertSafeMinorUnits(poolMinor);

    if (poolMinor <= 0) {
      throw new Error('Challenge has no funded balance to refund');
    }

    await this.db.prepare(`
      UPDATE challenges
      SET financial_status = 'refunding',
          updated_at = ?
      WHERE id = ?
        AND financial_status IN ('funded', 'refunding')
    `).bind(new Date().toISOString(), challengeId).run();

    const terminal = await this.db.prepare(`
      SELECT outcome, ledger_transaction_id
      FROM financial_escrow_terminal_operations
      WHERE escrow_type = 'CHALLENGE'
        AND escrow_id = ?
    `).bind(challengeId).first();

    if (terminal) {
      if (terminal.outcome !== 'refund') {
        throw new Error('Challenge escrow already has a settlement outcome');
      }

      await this.db.prepare(`
        UPDATE challenges
        SET financial_status = 'refunded',
            updated_at = ?
        WHERE id = ?
          AND financial_status = 'refunding'
      `).bind(new Date().toISOString(), challengeId).run();

      return {
        refunded: true,
        already_refunded: true,
        challenge_id: challengeId,
        ledger_transaction_id: terminal.ledger_transaction_id,
      };
    }

    const { results: fundingOperations = [] } = await this.db.prepare(`
      SELECT
        ce.id AS entry_id,
        ce.user_id,
        cfo.id AS operation_id,
        cfo.amount_minor,
        cfo.currency_code,
        cfo.status
      FROM challenge_entries ce
      JOIN challenge_financial_operations cfo
        ON cfo.entry_id = ce.id
       AND cfo.operation_type = 'entry_funding'
      WHERE ce.challenge_id = ?
      ORDER BY ce.id ASC
    `).bind(challengeId).all();

    const { results: sponsorContributions = [] } = await this.db.prepare(`
      SELECT
        id,
        sponsor_user_id,
        amount_minor,
        currency_code,
        status
      FROM challenge_sponsorship_contributions
      WHERE challenge_id = ?
        AND status = 'posted'
      ORDER BY id ASC
    `).bind(challengeId).all();

    if (!fundingOperations.length && !sponsorContributions.length) {
      throw new Error('No funded Challenge entries or sponsorships were found');
    }

    let verifiedTotal = 0;

    for (const item of fundingOperations) {
      if (
        !item.operation_id ||
        item.status !== 'posted' ||
        item.currency_code !== currencyCode ||
        !Number.isSafeInteger(item.amount_minor) ||
        item.amount_minor <= 0
      ) {
        throw new Error(
          'Challenge entry funding requires reconciliation before refunds'
        );
      }

      verifiedTotal += item.amount_minor;

      if (!Number.isSafeInteger(verifiedTotal)) {
        throw new Error('Challenge refund total exceeds safe limits');
      }
    }

    for (const item of sponsorContributions) {
      if (
        item.status !== 'posted' ||
        item.currency_code !== currencyCode ||
        !Number.isSafeInteger(item.amount_minor) ||
        item.amount_minor <= 0
      ) {
        throw new Error(
          'Challenge sponsorship funding requires reconciliation before refunds'
        );
      }

      verifiedTotal += item.amount_minor;

      if (!Number.isSafeInteger(verifiedTotal)) {
        throw new Error('Challenge refund total exceeds safe limits');
      }
    }

    if (verifiedTotal !== poolMinor) {
      throw new Error(
        'Challenge refund total does not reconcile with its funded pool'
      );
    }

    const escrow = await this.financial.getEscrowAccount({
      escrowType: 'CHALLENGE',
      escrowId: challengeId,
      currencyCode,
    });

    const entries = [{
      accountId: escrow.id,
      currencyCode,
      side: 'debit',
      amountMinor: poolMinor,
      description: 'Challenge escrow refund',
    }];

    for (const item of fundingOperations) {
      const recipient = await this.financial.getOwnerAvailableAccount({
        ownerType: 'user',
        ownerId: item.user_id,
        currencyCode,
      });

      entries.push({
        accountId: recipient.id,
        currencyCode,
        side: 'credit',
        amountMinor: item.amount_minor,
        description: 'Challenge entry refund',
      });
    }

    for (const item of sponsorContributions) {
      const recipient = await this.financial.getOwnerAvailableAccount({
        ownerType: 'user',
        ownerId: item.sponsor_user_id,
        currencyCode,
      });

      entries.push({
        accountId: recipient.id,
        currencyCode,
        side: 'credit',
        amountMinor: item.amount_minor,
        description: 'Challenge sponsorship contribution refund',
      });
    }

    const refundOperations = [];

    for (const item of fundingOperations) {
      const operationKey =
        `challenge:${challengeId}:refund:${item.entry_id}:v1`;

      const existing = await this.db.prepare(`
        SELECT id, amount_minor, status, ledger_transaction_id
        FROM challenge_financial_operations
        WHERE challenge_id = ?
          AND operation_type = 'entry_refund'
          AND actor_id = 'system'
          AND idempotency_key = ?
      `).bind(challengeId, operationKey).first();

      if (existing) {
        if (
          existing.amount_minor !== item.amount_minor ||
          existing.status === 'failed' ||
          existing.status === 'reconciliation_required'
        ) {
          throw new Error(
            'Existing Challenge refund operation requires reconciliation'
          );
        }

        refundOperations.push({
          id: existing.id,
          entryId: item.entry_id,
          amountMinor: item.amount_minor,
          operationKey,
          existing: true,
        });
      } else {
        refundOperations.push({
          id: crypto.randomUUID(),
          entryId: item.entry_id,
          amountMinor: item.amount_minor,
          operationKey,
          existing: false,
        });
      }
    }

    const idempotencyKey =
      `challenge:${challengeId}:bulk-refund:v1`;

    const transactionId = crypto.randomUUID();
    const now = new Date().toISOString();

    const atomicStatements = [];

    for (const operation of refundOperations) {
      if (operation.existing) continue;

      atomicStatements.push(
        this.db.prepare(`
          INSERT INTO challenge_financial_operations (
            id,
            challenge_id,
            entry_id,
            operation_type,
            actor_id,
            currency_code,
            amount_minor,
            idempotency_key,
            ledger_transaction_id,
            status,
            metadata_json
          )
          VALUES (
            ?,
            ?,
            ?,
            'entry_refund',
            'system',
            ?,
            ?,
            ?,
            ?,
            'pending',
            ?
          )
        `).bind(
          operation.id,
          challengeId,
          operation.entryId,
          currencyCode,
          operation.amountMinor,
          operation.operationKey,
          transactionId,
          JSON.stringify({
            challenge_id: challengeId,
            entry_id: operation.entryId,
            amount_minor: operation.amountMinor,
            currency_code: currencyCode,
            reason,
            moderator_id: moderatorId,
          })
        )
      );
    }

    atomicStatements.push(
      this.db.prepare(`
        INSERT INTO financial_escrow_terminal_operations (
          id,
          escrow_type,
          escrow_id,
          currency_code,
          outcome,
          ledger_transaction_id
        )
        VALUES (?, 'CHALLENGE', ?, ?, 'refund', ?)
      `).bind(
        crypto.randomUUID(),
        challengeId,
        currencyCode,
        transactionId
      )
    );

    const result = await this.financial.ledger.postTransaction({
      transactionId,
      atomicStatements,

      atomicStatementsAfterPosting: [
        this.db.prepare(`
          UPDATE challenge_financial_operations
          SET status = 'posted',
              updated_at = ?
          WHERE challenge_id = ?
            AND operation_type = 'entry_refund'
            AND status = 'pending'
            AND ledger_transaction_id = ?
        `).bind(now, challengeId, transactionId),

        this.db.prepare(`
          UPDATE challenge_sponsorship_contributions
          SET
            status = 'refunded',
            refund_ledger_transaction_id = ?,
            updated_at = ?
          WHERE challenge_id = ?
            AND status = 'posted'
        `).bind(transactionId, now, challengeId),
      ],

      idempotencyScope: 'challenge-bulk-refund',
      idempotencyKey,

      sourceModule: 'financial_service',
      transactionType: 'escrow_refund',

      actorType: moderatorId === 'system'
        ? 'system'
        : 'platform_admin',
      actorId: moderatorId,

      description: 'Refund all Challenge entry and sponsorship payments',
      reference: challengeId,

      metadata: {
        challenge_id: challengeId,
        escrow_type: 'CHALLENGE',
        escrow_id: challengeId,
        currency_code: currencyCode,
        amount_minor: poolMinor,
        reason,
        refund_count:
          fundingOperations.length + sponsorContributions.length,
      },

      entries,
    });

    await this.db.prepare(`
      UPDATE challenges
      SET financial_status = 'refunded',
          updated_at = ?
      WHERE id = ?
        AND financial_status = 'refunding'
    `).bind(new Date().toISOString(), challengeId).run();

    const confirmed = await this.db.prepare(`
      SELECT financial_status
      FROM challenges
      WHERE id = ?
    `).bind(challengeId).first();

    if (confirmed?.financial_status !== 'refunded') {
      throw new Error(
        'Refund posted but Challenge finalization requires reconciliation'
      );
    }

    return {
      refunded: true,
      already_refunded: !result.created,
      challenge_id: challengeId,
      refund_count:
        fundingOperations.length + sponsorContributions.length,
      total_refunded_minor: poolMinor,
      currency_code: currencyCode,
      ledger_transaction_id: result.transaction.id,
    };
  }
	
  async fundEntry({
    challengeId,
    userId,
    idempotencyKey,
  }) {
    challengeId = requireText(challengeId, 'Challenge ID');
    userId = requireText(userId, 'User ID');
    idempotencyKey = requireText(
      idempotencyKey,
      'Idempotency key'
    );

    const challenge = await this.db.prepare(`
      SELECT
        id,
        creator_id,
        currency_code,
        entry_fee_minor,
        financial_status,
        status,
        ends_at,
        max_participants,
		prize_target_minor,
		funding_status,
        participant_count
      FROM challenges
      WHERE id = ?
    `).bind(challengeId).first();

    if (!challenge) {
      throw new Error('Challenge not found');
    }

    const currencyCode = validateCurrencyCode(
      challenge.currency_code
    );

    const amountMinor = challenge.entry_fee_minor;

    assertSafeMinorUnits(amountMinor);

    if (amountMinor <= 0) {
      throw new Error('This Challenge does not require paid entry');
    }

    // Idempotent retry recovery.
    const existing = await this.db.prepare(`
      SELECT
        id,
        entry_id,
        amount_minor,
        currency_code,
        idempotency_key,
        ledger_transaction_id,
        status,
        metadata_json
      FROM challenge_financial_operations
      WHERE challenge_id = ?
        AND operation_type = 'entry_funding'
        AND actor_id = ?
        AND idempotency_key = ?
    `).bind(
      challengeId,
      userId,
      idempotencyKey
    ).first();

    if (existing) {
      if (
        existing.amount_minor !== amountMinor ||
        existing.currency_code !== currencyCode
      ) {
        throw new Error(
          'Idempotency key was reused with different Challenge entry data'
        );
      }

      if (
        existing.status === 'posted' &&
        existing.ledger_transaction_id
      ) {
        return {
          funded: true,
          already_funded: true,
          entry_id: existing.entry_id,
          operation_id: existing.id,
          ledger_transaction_id:
            existing.ledger_transaction_id,
          amount_minor: existing.amount_minor,
          currency_code: existing.currency_code,
        };
      }

      throw new Error(
        'Previous Challenge funding operation requires reconciliation'
      );
    }

    if (challenge.creator_id === userId) {
      throw new Error(
        'Challenge creators cannot enter their own Challenge'
      );
    }

    if (challenge.status !== 'open') {
      throw new Error('Challenge is not open for entries');
    }

    if (new Date(challenge.ends_at) <= new Date()) {
      throw new Error('Challenge has expired');
    }

    if (
      !['pending', 'funding', 'funded'].includes(
        challenge.financial_status
      )
    ) {
      throw new Error(
        'Challenge is not accepting financial operations'
      );
    }

    if (
      challenge.max_participants !== null &&
      challenge.participant_count >= challenge.max_participants
    ) {
      throw new Error('Challenge is full');
    }

    const duplicateEntry = await this.db.prepare(`
      SELECT id
      FROM challenge_entries
      WHERE challenge_id = ?
        AND user_id = ?
    `).bind(
      challengeId,
      userId
    ).first();

    if (duplicateEntry) {
      throw new Error('You have already joined this Challenge');
    }

    const currency = await this.db.prepare(`
      SELECT minor_unit_exponent
      FROM financial_currencies
      WHERE currency_code = ?
        AND is_enabled = 1
    `).bind(currencyCode).first();

    if (!currency) {
      throw new Error('Challenge currency is not enabled');
    }

    const entryId = crypto.randomUUID();
    const operationId = crypto.randomUUID();
    const transactionId = crypto.randomUUID();
    const now = new Date().toISOString();

    const ledgerIdempotencyKey =
      `challenge:${challengeId}:entry:${userId}:${idempotencyKey}`;

    const source = await this.financial.getOwnerAvailableAccount({
      ownerType: 'user',
      ownerId: userId,
      currencyCode,
    });

    const escrow = await this.financial.getEscrowAccount({
      escrowType: 'CHALLENGE',
      escrowId: challengeId,
      currencyCode,
    });

    const result = await this.financial.ledger.postTransaction({
      transactionId,

      idempotencyScope: 'challenge-entry-funding',
      idempotencyKey: ledgerIdempotencyKey,

      sourceModule: 'challenge',
      transactionType: 'challenge_entry_funding',

      actorType: 'member',
      actorId: userId,

      description: 'Fund Challenge entry',
      reference: challengeId,

      metadata: {
        challenge_id: challengeId,
        entry_id: entryId,
        participant_id: userId,
        currency_code: currencyCode,
        amount_minor: amountMinor,
        platform_fee_minor: 0,
      },

      entries: [
        {
          accountId: source.id,
          currencyCode,
          side: 'debit',
          amountMinor,
          description: 'Challenge entry funded from wallet',
        },
        {
          accountId: escrow.id,
          currencyCode,
          side: 'credit',
          amountMinor,
          description: 'Challenge entry received into escrow',
        },
      ],

      // The entry must successfully exist before its
      // financial operation record can be inserted.
      atomicStatements: [
        this.db.prepare(`
          INSERT INTO challenge_entries (
            id,
            challenge_id,
            user_id,
            entry_fee_paid_cents,
            entry_fee_paid_minor
          )
          SELECT
            ?,
            c.id,
            ?,
            CASE
              WHEN c.currency_code = 'USD' THEN ?
              ELSE 0
            END,
            ?
          FROM challenges c
           WHERE c.id = ?
            AND c.status = 'open'
			AND (
  c.prize_target_minor = 0
  OR c.funding_status = 'open_for_participation'
)
            AND c.moderation_status = 'approved'
            AND c.deleted_at IS NULL
            AND c.ends_at > ?
            AND c.financial_status IN (
              'pending',
              'funding',
              'funded'
            )
            AND (
              c.max_participants IS NULL
              OR c.participant_count < c.max_participants
            )
            AND NOT EXISTS (
              SELECT 1
              FROM challenge_entries ce
              WHERE ce.challenge_id = c.id
                AND ce.user_id = ?
            )
        `).bind(
          entryId,
          userId,
          amountMinor,
          amountMinor,
          challengeId,
          now,
          userId
        ),

        // If the entry INSERT above fails to create a row,
        // this FK-linked operation insert fails the batch.
        this.db.prepare(`
          INSERT INTO challenge_financial_operations (
            id,
            challenge_id,
            entry_id,
            operation_type,
            actor_id,
            currency_code,
            amount_minor,
            idempotency_key,
            ledger_transaction_id,
            status,
            metadata_json
          )
          VALUES (
            ?,
            ?,
            ?,
            'entry_funding',
            ?,
            ?,
            ?,
            ?,
            ?,
            'pending',
            ?
          )
        `).bind(
          operationId,
          challengeId,
          entryId,
          userId,
          currencyCode,
          amountMinor,
          idempotencyKey,
          transactionId,
          JSON.stringify({
            challenge_id: challengeId,
            entry_id: entryId,
            participant_id: userId,
            currency_code: currencyCode,
            amount_minor: amountMinor,
          })
        ),
      ],

      // Mark the operation posted only after the ledger
      // transaction itself has been posted.
      atomicStatementsAfterPosting: [
        this.db.prepare(`
          UPDATE challenge_financial_operations
          SET
            status = 'posted',
            updated_at = ?
          WHERE id = ?
            AND status = 'pending'
            AND ledger_transaction_id = ?
        `).bind(
          now,
          operationId,
          transactionId
        ),

        this.db.prepare(`
  UPDATE challenges
  SET
    participant_count = participant_count + 1,
    pool_funded_minor = pool_funded_minor + ?,
    financial_status = 'funded',
    updated_at = ?
     WHERE id = ?
     AND status = 'open'
	 AND (
  c.prize_target_minor = 0
  OR c.funding_status = 'open_for_participation'
)
     AND moderation_status = 'approved'
     AND deleted_at IS NULL
     AND ends_at > ?
    AND financial_status IN (
      'pending',
      'funding',
      'funded'
    )
    AND (
      max_participants IS NULL
      OR participant_count < max_participants
    )
    AND EXISTS (
      SELECT 1
      FROM challenge_entries ce
      WHERE ce.id = ?
        AND ce.challenge_id = challenges.id
        AND ce.user_id = ?
    )
`).bind(
  amountMinor,
  now,
  challengeId,
  now,
  entryId,
  userId
),
      ],
    });

    return {
      funded: true,
      already_funded: !result.created,
      entry_id: entryId,
      operation_id: operationId,
      ledger_transaction_id:
        result.transaction.id,
      amount_minor: amountMinor,
      currency_code: currencyCode,
    };
  }
	}
