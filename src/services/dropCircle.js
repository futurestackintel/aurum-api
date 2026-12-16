// ============================================================
// DROP CIRCLE (ARENA) — FULL LIFECYCLE
// CRITICAL FIX: challenge_entries columns corrected to match the
// REAL production schema (confirmed via PRAGMA table_info and a
// full sqlite_master dump). The code previously wrote to columns
// that never existed:
//   entry_amount     -> real column is entry_fee_paid_cents (INTEGER, cents)
//   achievement_proof -> real columns are achievement_proof_urls (TEXT)
//                        and proof_description (TEXT), separately
//   joined_at        -> real column is created_at
// This was silently breaking joinChallenge, submitProof,
// getChallengeById's entry list, and resolveChallenge's entry query.
// Fixed below.
// ============================================================

import { addScoreEvent } from './aurumScore.js';
import {
  toMinorUnits,
  fromMinorUnits,
  validateCurrencyCode,
  validateMinorUnitExponent,
} from './money.js';
import { ChallengeFinancialService } from './challengeFinancials.js';
import { publishNotification } from './notificationPublisher.js';
import { getChallengeSponsorships } from './challengeSponsorships.js';
import {
  recordSkillCompetitionResults,
} from './skillRankings.js';

import {
  publishGeneralLedgerActivity,
} from './generalLedgerActivityPublisher.js';

const PLATFORM_FEE_PERCENT = 5;

// ── HELPERS ──────────────────────────────────────────────────

function nowISO() {
  return new Date().toISOString();
}

async function resolveUserId(clerkId, db) {
  const row = await db
    .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
    .bind(clerkId)
    .first();
  return row?.id ?? null;
}


function normalizePrizeDistribution(value) {
  if (!Array.isArray(value)) {
    throw new Error('Prize distribution must be an array');
  }

  if (value.length === 0) return [];

  if (value.length > 3) {
    throw new Error('A Challenge can configure up to three prize positions');
  }

  const seen = new Set();

  const distribution = value.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error('Each prize position must be an object');
    }

    const place = item.place;
    const shareBps = item.share_bps;

    if (
      !Number.isInteger(place) ||
      place < 1 ||
      place > 3 ||
      seen.has(place)
    ) {
      throw new Error('Prize positions must be unique positions from 1 to 3');
    }

    if (
      !Number.isInteger(shareBps) ||
      shareBps < 1 ||
      shareBps > 10000
    ) {
      throw new Error('Each prize share must be between 1 and 10000 basis points');
    }

    seen.add(place);

    return {
      place,
      share_bps: shareBps,
    };
  }).sort((a, b) => a.place - b.place);

  const totalShare = distribution.reduce(
    (total, item) => total + item.share_bps,
    0
  );

  if (totalShare !== 10000) {
    throw new Error('Prize distribution shares must total exactly 100%');
  }

  return distribution;
}

function normalizeChallengeRewards(creatorRewardBps, judgeRewardBps) {
  const creator = creatorRewardBps ?? 0;
  const judges = judgeRewardBps ?? 0;

  if (
    !Number.isInteger(creator) ||
    creator < 0 ||
    creator > 9999
  ) {
    throw new Error('Creator reward must be between 0% and 99.99%');
  }

  if (
    !Number.isInteger(judges) ||
    judges < 0 ||
    judges > 9999
  ) {
    throw new Error('Judge reward must be between 0% and 99.99%');
  }

  if (creator + judges > 9999) {
    throw new Error(
      'Creator and judge rewards must leave at least 0.01% for participant prizes'
    );
  }

  return {
    creator_reward_bps: creator,
    judge_reward_bps: judges,
  };
}
// ── STAGE 1: CREATE CHALLENGE (already correct — challenges
//    table schema matches what's coded here) ──────────────────

export async function createChallenge(clerkId, body, db) {
  const {
    title,
    type,
    primary_skill,
    skill_tags = [],
    competition_format = 'practical_task',
	arena_category = 'other',
    entry_fee,
    currency_code = 'USD',
    ends_at,
    starts_at,
    description,
    rules,
    max_entries,
    verification_method,
    prize_target = '0',
    funding_deadline_at,
    prize_distribution = [],
	creator_reward_bps = 0,
    judge_reward_bps = 0,
  } = body;

	  let prizeDistribution;

  try {
    prizeDistribution = normalizePrizeDistribution(
      prize_distribution
    );
  } catch (error) {
    return { error: error.message };
  }

  if (typeof title !== 'string' || !title.trim()) {
    return { error: 'Title is required' };
  }

  if (typeof entry_fee !== 'string') {
    return { error: 'Entry fee must be provided as a decimal string' };
  }

  if (!ends_at) {
    return { error: 'End date is required' };
  }

  if (!type) {
    return { error: 'Challenge type is required' };
  }

	let challengeRewards;

try {
  challengeRewards = normalizeChallengeRewards(
    creator_reward_bps,
    judge_reward_bps
  );
} catch (error) {
  return { error: error.message };
}

  const normalizedSkill = typeof primary_skill === 'string'
    ? primary_skill.trim()
    : '';

  if (normalizedSkill.length > 80) {
    return { error: 'Primary skill cannot exceed 80 characters' };
  }

  if (
    !Array.isArray(skill_tags) ||
    skill_tags.length > 8 ||
    skill_tags.some(tag =>
      typeof tag !== 'string' ||
      !tag.trim() ||
      tag.trim().length > 40
    )
  ) {
    return {
      error: 'Provide up to 8 valid skill tags, each no longer than 40 characters',
    };
  }

  const normalizedSkillTags = [
    ...new Set(skill_tags.map(tag => tag.trim().toLowerCase())),
  ];

  if (
    typeof competition_format !== 'string' ||
    !/^[a-z][a-z0-9_]{1,39}$/.test(competition_format)
  ) {
    return { error: 'Invalid competition format' };
  }

  if (typeof rules !== 'string' || !rules.trim()) {
    return { error: 'Competition rules are required' };
  }

  if (rules.trim().length > 10000) {
    return { error: 'Competition rules cannot exceed 10,000 characters' };
  }

	  const validArenaCategories = [
    'technology_programming',
    'business_entrepreneurship',
    'design_creativity',
    'gaming',
    'education_knowledge',
    'sports_fitness',
    'social_impact',
    'other',
  ];

  if (!validArenaCategories.includes(arena_category)) {
    return { error: 'Invalid Arena challenge category' };
  }

  const validTypes = [
    'revenue',
    'deals_closed',
    'growth',
    'savings',
    'custom',
    'charity_brawl',
  ];

  if (!validTypes.includes(type)) {
    return {
      error: `type must be one of: ${validTypes.join(', ')}`,
    };
  }

  const validVerification = [
    'proof_upload',
    'honor_system',
    'admin_verified',
  ];

  const verificationMethod =
    verification_method ?? 'proof_upload';

  if (!validVerification.includes(verificationMethod)) {
    return {
      error: `verification_method must be one of: ${validVerification.join(', ')}`,
    };
  }

  if (
    max_entries !== undefined &&
    max_entries !== null &&
    (!Number.isInteger(max_entries) || max_entries < 1)
  ) {
    return { error: 'Maximum entries must be a positive integer' };
  }

  let currencyCode;
  let entryFeeMinor;
  let prizeTargetMinor;
  let currency;

  try {
    currencyCode = validateCurrencyCode(currency_code);

    currency = await db.prepare(`
      SELECT minor_unit_exponent, is_enabled
      FROM financial_currencies
      WHERE currency_code = ?
    `).bind(currencyCode).first();

    if (!currency) {
      return { error: 'Challenge currency is not registered' };
    }

    const exponent = validateMinorUnitExponent(
      currency.minor_unit_exponent
    );

    entryFeeMinor = toMinorUnits(entry_fee, exponent);

    if (typeof prize_target !== 'string') {
      return { error: 'Prize target must be a decimal string' };
    }

    prizeTargetMinor = toMinorUnits(prize_target, exponent);
  } catch (error) {
    return { error: error.message };
  }

  if (entryFeeMinor < 0) {
    return { error: 'Entry fee cannot be negative' };
  }

  if (prizeTargetMinor < 0) {
    return { error: 'Prize target cannot be negative' };
  }

  if (
    (entryFeeMinor > 0 || prizeTargetMinor > 0) &&
    currency.is_enabled !== 1
  ) {
    return {
      error: 'Challenge currency is not enabled for financial activity',
    };
  }

  if (entryFeeMinor > 0 && prizeTargetMinor <= 0) {
    return {
      error: 'Paid Challenges must secure a minimum prize pool before participation opens',
    };
  }

  let fundingDeadlineAt = null;

  if (prizeTargetMinor > 0) {
    const deadline = new Date(funding_deadline_at);

    if (
      !funding_deadline_at ||
      Number.isNaN(deadline.getTime()) ||
      deadline <= new Date()
    ) {
      return {
        error: 'A future sponsorship funding deadline is required',
      };
    }

    fundingDeadlineAt = deadline.toISOString();
  }

  if (entryFeeMinor > 0) {
    const rule = await db.prepare(`
      SELECT minimum_entry_minor
      FROM challenge_currency_rules
      WHERE currency_code = ?
        AND is_enabled = 1
    `).bind(currencyCode).first();

    if (!rule) {
      return {
        error: 'Paid Challenges are not enabled for this currency',
      };
    }

    if (entryFeeMinor < rule.minimum_entry_minor) {
      return {
        error: 'Entry fee is below the minimum for this currency',
        minimum_entry_minor: rule.minimum_entry_minor,
        currency_code: currencyCode,
      };
    }
  }

  const endsAtDate = new Date(ends_at);

  if (Number.isNaN(endsAtDate.getTime())) {
    return { error: 'Invalid end date' };
  }

  if (endsAtDate <= new Date()) {
    return { error: 'ends_at must be in the future' };
  }

  const startsAtDate = starts_at
    ? new Date(starts_at)
    : new Date();

  if (Number.isNaN(startsAtDate.getTime())) {
    return { error: 'Invalid start date' };
  }

  if (startsAtDate >= endsAtDate) {
    return { error: 'Challenge start must be before its end' };
  }

  const now = nowISO();
  const challengeId = crypto.randomUUID();

  const internalUserId = await resolveUserId(clerkId, db);

  if (!internalUserId) {
    return { error: 'User not found' };
  }

  const legacyEntryFeeCents =
    currencyCode === 'USD' ? entryFeeMinor : 0;

  await db.prepare(`
    INSERT INTO challenges (
      id,
      creator_id,
      title,
      description,
      rules,
      challenge_type,
      primary_skill,
      skill_tags,
      competition_format,
	  arena_category,
      verification_method,
      entry_fee_cents,
      pool_total_cents,
      max_participants,
      participant_count,
      status,
      starts_at,
      ends_at,
      moderation_status,
      currency_code,
      entry_fee_minor,
      pool_funded_minor,
      prize_target_minor,
      funding_deadline_at,
      funding_status,
      prize_distribution_json,
	  creator_reward_bps,
      judge_reward_bps,
      financial_status,
      created_at,
      updated_at
    )
          VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0,
      'draft', ?, ?, 'pending',
     ?, ?, 0, ?, ?, ?, ?, 'pending', ?, ?
    )
  `).bind(
    challengeId,
    internalUserId,
    title.trim(),
    description ?? '',
    rules.trim(),
    type,
    normalizedSkill || null,
    JSON.stringify(normalizedSkillTags),
    competition_format,
	arena_category,
    verificationMethod,
    legacyEntryFeeCents,
    max_entries ?? null,
    startsAtDate.toISOString(),
    endsAtDate.toISOString(),
    currencyCode,
    entryFeeMinor,
    prizeTargetMinor,
    fundingDeadlineAt,
    JSON.stringify(prizeDistribution),
	  challengeRewards.creator_reward_bps,
challengeRewards.judge_reward_bps,
    prizeTargetMinor > 0
      ? 'seeking_sponsorship'
      : 'not_required',
    now,
    now,
  ).run();

  await db.prepare(`
    INSERT INTO treasury_ledger (
      id,
      challenge_id,
      total_held_cents,
      platform_fee_cents,
      winner_payout_cents,
      status,
      created_at,
      updated_at
    )
    VALUES (?, ?, 0, 0, 0, 'holding', ?, ?)
  `).bind(
    crypto.randomUUID(),
    challengeId,
    now,
    now,
  ).run();

  return {
    challenge: {
      id: challengeId,
      title: title.trim(),
      type,
      status: 'draft',
      moderation_status: 'pending',
      publication_status: 'awaiting_review',
      financial_status: 'pending',
      currency_code: currencyCode,
      entry_fee_minor: entryFeeMinor,
      entry_fee: fromMinorUnits(
        entryFeeMinor,
        currency.minor_unit_exponent
      ),
      prize_target_minor: prizeTargetMinor,
      prize_target: fromMinorUnits(
        prizeTargetMinor,
        currency.minor_unit_exponent
      ),
		creator_reward_bps: challengeRewards.creator_reward_bps,
judge_reward_bps: challengeRewards.judge_reward_bps,
      funding_deadline_at: fundingDeadlineAt,
      funding_status: prizeTargetMinor > 0
        ? 'seeking_sponsorship'
        : 'not_required',
      entries: 0,
	  prize_distribution: prizeDistribution,
      starts_at: startsAtDate.toISOString(),
      ends_at: endsAtDate.toISOString(),
    },
  };
}


const EDITABLE_CHALLENGE_TYPES = [
  'revenue',
  'deals_closed',
  'growth',
  'savings',
  'custom',
  'charity_brawl',
];

const EDITABLE_VERIFICATION_METHODS = [
  'proof_upload',
  'honor_system',
  'admin_verified',
];

export async function updateChallenge(challengeId, clerkId, body, db) {
  const userId = await resolveUserId(clerkId, db);
  if (!userId) return { error: 'User not found' };

  const challenge = await db.prepare(`
    SELECT *
    FROM challenges
    WHERE id = ?
      AND creator_id = ?
      AND deleted_at IS NULL
  `).bind(challengeId, userId).first();

  if (!challenge) return { error: 'Challenge not found' };

  if (!['draft', 'open'].includes(challenge.status)) {
    return { error: 'This challenge can no longer be edited' };
  }

    if (
    challenge.status === 'open' &&
    challenge.starts_at &&
    new Date(challenge.starts_at) <= new Date()
  ) {
    return { error: 'Only challenges that have not started can be edited' };
  }

  const entries = await db.prepare(`
    SELECT COUNT(*) AS total
    FROM challenge_entries
    WHERE challenge_id = ?
  `).bind(challengeId).first();

  if (entries?.total > 0 || challenge.pool_funded_minor > 0) {
    return { error: 'A challenge with participants or funded money cannot be edited' };
  }

	const activeSponsorship = await db.prepare(`
  SELECT id
  FROM challenge_sponsorships
  WHERE challenge_id = ?
    AND status IN ('proposed', 'accepted')
  LIMIT 1
`).bind(challengeId).first();

if (activeSponsorship) {
  return {
    error: 'Challenge terms cannot be edited while sponsorship proposals or agreements are active. Resolve the sponsorships first.',
  };
}

  const title = body.title === undefined
    ? challenge.title
    : body.title;

  const description = body.description === undefined
    ? challenge.description
    : body.description;

  const rules = body.rules === undefined
    ? challenge.rules
    : body.rules;

  const type = body.type === undefined
    ? challenge.challenge_type
    : body.type;

	  const primarySkill = body.primary_skill === undefined
    ? challenge.primary_skill
    : body.primary_skill;

  const skillTags = body.skill_tags === undefined
    ? (() => {
        try {
          return JSON.parse(challenge.skill_tags || '[]');
        } catch {
          return [];
        }
      })()
    : body.skill_tags;

  const competitionFormat = body.competition_format === undefined
    ? challenge.competition_format || 'practical_task'
    : body.competition_format;
	
  const verificationMethod = body.verification_method === undefined
    ? challenge.verification_method
    : body.verification_method;

  const startsAt = body.starts_at === undefined
    ? challenge.starts_at
    : body.starts_at;

  const endsAt = body.ends_at === undefined
    ? challenge.ends_at
    : body.ends_at;

  const maxEntries = body.max_entries === undefined
    ? challenge.max_participants
    : body.max_entries;

	  let prizeDistribution;

  try {
    prizeDistribution = body.prize_distribution === undefined
      ? normalizePrizeDistribution(
          JSON.parse(challenge.prize_distribution_json || '[]')
        )
      : normalizePrizeDistribution(body.prize_distribution);
  } catch (error) {
    return { error: error.message };
  }

  if (typeof title !== 'string' || !title.trim()) {
    return { error: 'Title is required' };
  }

  if (!EDITABLE_CHALLENGE_TYPES.includes(type)) {
    return { error: 'Invalid challenge type' };
  }

  if (!EDITABLE_VERIFICATION_METHODS.includes(verificationMethod)) {
    return { error: 'Invalid verification method' };
  }

  if (
    maxEntries !== null &&
    (!Number.isInteger(maxEntries) || maxEntries < 1)
  ) {
    return { error: 'Maximum entries must be a positive integer' };
  }
	let challengeRewards;

try {
  challengeRewards = normalizeChallengeRewards(
    body.creator_reward_bps === undefined
      ? challenge.creator_reward_bps ?? 0
      : body.creator_reward_bps,
    body.judge_reward_bps === undefined
      ? challenge.judge_reward_bps ?? 0
      : body.judge_reward_bps
  );
} catch (error) {
  return { error: error.message };
}

  const startDate = new Date(startsAt);
  const endDate = new Date(endsAt);

  if (
    Number.isNaN(startDate.getTime()) ||
    Number.isNaN(endDate.getTime()) ||
    startDate <= new Date() ||
    endDate <= startDate
  ) {
    return { error: 'Please provide valid future challenge dates' };
  }
	  if (
    primarySkill !== null &&
    primarySkill !== undefined &&
    (
      typeof primarySkill !== 'string' ||
      primarySkill.trim().length > 80
    )
  ) {
    return { error: 'Primary skill cannot exceed 80 characters' };
  }

  if (
    !Array.isArray(skillTags) ||
    skillTags.length > 8 ||
    skillTags.some(tag =>
      typeof tag !== 'string' ||
      !tag.trim() ||
      tag.trim().length > 40
    )
  ) {
    return { error: 'Invalid challenge skill tags' };
  }

  if (
    typeof competitionFormat !== 'string' ||
    !/^[a-z][a-z0-9_]{1,39}$/.test(competitionFormat)
  ) {
    return { error: 'Invalid competition format' };
  }

  const result = await db.prepare(`
    UPDATE challenges
    SET title = ?,
        description = ?,
        rules = ?,
        challenge_type = ?,
		primary_skill = ?,
        skill_tags = ?,
        competition_format = ?,
        verification_method = ?,
        starts_at = ?,
        ends_at = ?,
        max_participants = ?,
        prize_distribution_json = ?,
		creator_reward_bps = ?,
        judge_reward_bps = ?,
        status = 'draft',
        moderation_status = 'pending',
        updated_at = ?
    WHERE id = ?
      AND creator_id = ?
      AND status IN ('draft', 'open')
      AND moderation_status IN ('pending', 'approved', 'rejected')
      AND deleted_at IS NULL
      AND (status = 'draft' OR starts_at > ?)
      AND pool_funded_minor = 0
      AND NOT EXISTS (
        SELECT 1 FROM challenge_entries
        WHERE challenge_id = challenges.id
      )
	AND NOT EXISTS (
        SELECT 1 FROM challenge_financial_operations
        WHERE challenge_id = challenges.id
      )
	  AND NOT EXISTS (
  SELECT 1
  FROM challenge_sponsorships
  WHERE challenge_id = challenges.id
    AND status IN ('proposed', 'accepted')
)
  `).bind(
    title.trim(),
    description ?? '',
    rules ?? null,
    type,
    primarySkill?.trim() || null,
    JSON.stringify([
      ...new Set(skillTags.map(tag => tag.trim().toLowerCase()))
    ]),
    competitionFormat,
    verificationMethod,
    startDate.toISOString(),
    endDate.toISOString(),
    maxEntries,
    JSON.stringify(prizeDistribution),
	challengeRewards.creator_reward_bps,
challengeRewards.judge_reward_bps,
    nowISO(),
    challengeId,
    userId,
    nowISO()
  ).run();

  if (result.meta?.changes !== 1) {
    return { error: 'Challenge changed or is no longer eligible for editing' };
  }

  return {
    updated: true,
    challenge_id: challengeId,
    status: 'draft',
    moderation_status: 'pending',
    publication_status: 'awaiting_review',
  };
}

const JUDGING_MODES = [
  'creator_only',
  'invited_panel',
  'creator_and_panel',
  'aurum_assigned',
  'hybrid',
];

const EVALUATION_METHODS = [
  'rubric',
  'practical',
  'rubric_and_practical',
];

const SCORING_METHODS = [
  'weighted_average',
  'consensus',
  'lead_judge_decision',
];

const TIE_BREAK_METHODS = [
  'lead_judge_review',
  'additional_panel_review',
  'creator_review',
];

function validateJudgingConfig(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Invalid judging configuration' };
  }

  const config = {
    judging_mode: body.judging_mode ?? 'creator_only',
    evaluation_method: body.evaluation_method ?? 'rubric',
    scoring_method: body.scoring_method ?? 'weighted_average',
    score_scale: body.score_scale ?? 100,
    criteria: body.criteria ?? [],
    tie_break_method: body.tie_break_method ?? 'lead_judge_review',
    disclose_judges: body.disclose_judges ?? true,
    disclose_individual_scores:
      body.disclose_individual_scores ?? false,
  };

  if (!JUDGING_MODES.includes(config.judging_mode)) {
    return { error: 'Invalid judging mode' };
  }

  if (!EVALUATION_METHODS.includes(config.evaluation_method)) {
    return { error: 'Invalid evaluation method' };
  }

  if (!SCORING_METHODS.includes(config.scoring_method)) {
    return { error: 'Invalid scoring method' };
  }

  if (!TIE_BREAK_METHODS.includes(config.tie_break_method)) {
    return { error: 'Invalid tie-break method' };
  }

  if (![10, 100].includes(config.score_scale)) {
    return { error: 'Score scale must be 10 or 100' };
  }

  if (
    typeof config.disclose_judges !== 'boolean' ||
    typeof config.disclose_individual_scores !== 'boolean'
  ) {
    return { error: 'Disclosure settings must be boolean values' };
  }

  if (
    !Array.isArray(config.criteria) ||
    config.criteria.length < 1 ||
    config.criteria.length > 12
  ) {
    return { error: 'Provide between 1 and 12 judging criteria' };
  }

  const normalizedCriteria = [];
  const names = new Set();

  for (const criterion of config.criteria) {
    if (!criterion || typeof criterion !== 'object') {
      return { error: 'Each judging criterion must be an object' };
    }

    const name = typeof criterion.name === 'string'
      ? criterion.name.trim()
      : '';

    const description = typeof criterion.description === 'string'
      ? criterion.description.trim()
      : '';

    const weight = criterion.weight;

    if (!name || name.length > 80) {
      return { error: 'Criterion names must be 1–80 characters' };
    }

    if (description.length > 500) {
      return { error: 'Criterion descriptions cannot exceed 500 characters' };
    }

    if (
      !Number.isInteger(weight) ||
      weight < 1 ||
      weight > 100
    ) {
      return { error: 'Criterion weights must be between 1 and 100' };
    }

    const normalizedName = name.toLowerCase();

    if (names.has(normalizedName)) {
      return { error: 'Judging criterion names must be unique' };
    }

    names.add(normalizedName);

    normalizedCriteria.push({
      name,
      description,
      weight,
    });
  }

  const totalWeight = normalizedCriteria.reduce(
    (total, criterion) => total + criterion.weight,
    0
  );

  if (totalWeight !== 100) {
    return { error: 'Judging criterion weights must total 100' };
  }

  return {
    config: {
      ...config,
      criteria: normalizedCriteria,
    },
  };
}

export async function getChallengeJudgingConfig(
  challengeId,
  clerkId,
  db
) {
  const userId = await resolveUserId(clerkId, db);

  if (!userId) return { error: 'User not found' };

  const challenge = await db.prepare(`
    SELECT id, creator_id
    FROM challenges
    WHERE id = ?
      AND deleted_at IS NULL
  `).bind(challengeId).first();

  if (!challenge || challenge.creator_id !== userId) {
    return { error: 'Challenge not found', status: 404 };
  }

  const row = await db.prepare(`
    SELECT *
    FROM challenge_judging_config
    WHERE challenge_id = ?
  `).bind(challengeId).first();

  if (!row) {
    return {
      config: {
        challenge_id: challengeId,
        judging_mode: 'creator_only',
        evaluation_method: 'rubric',
        scoring_method: 'weighted_average',
        score_scale: 100,
        criteria: [],
        tie_break_method: 'lead_judge_review',
        disclose_judges: true,
        disclose_individual_scores: false,
        locked: false,
      },
    };
  }

  let criteria = [];

  try {
    criteria = JSON.parse(row.criteria_json || '[]');
  } catch {
    return { error: 'Stored judging configuration is invalid', status: 500 };
  }

  return {
    config: {
      ...row,
      criteria,
      disclose_judges: Boolean(row.disclose_judges),
      disclose_individual_scores: Boolean(
        row.disclose_individual_scores
      ),
      locked: Boolean(row.config_locked_at),
    },
  };
}

export async function saveChallengeJudgingConfig(
  challengeId,
  clerkId,
  body,
  db
) {
  const userId = await resolveUserId(clerkId, db);

  if (!userId) return { error: 'User not found' };

  const challenge = await db.prepare(`
    SELECT id, creator_id, status, starts_at
    FROM challenges
    WHERE id = ?
      AND deleted_at IS NULL
  `).bind(challengeId).first();

  if (!challenge || challenge.creator_id !== userId) {
    return { error: 'Challenge not found', status: 404 };
  }

  if (
    challenge.status !== 'draft' ||
    (challenge.starts_at && new Date(challenge.starts_at) <= new Date())
  ) {
    return {
      error: 'Judging configuration can only be changed before publication',
      status: 409,
    };
  }

  const existing = await db.prepare(`
    SELECT config_locked_at
    FROM challenge_judging_config
    WHERE challenge_id = ?
  `).bind(challengeId).first();

  if (existing?.config_locked_at) {
    return {
      error: 'Judging configuration is locked',
      status: 409,
    };
  }

  const validation = validateJudgingConfig(body);

  if (validation.error) {
    return { error: validation.error, status: 400 };
  }

  const config = validation.config;
  const now = nowISO();

  await db.prepare(`
    INSERT INTO challenge_judging_config (
      challenge_id,
      judging_mode,
      evaluation_method,
      scoring_method,
      score_scale,
      criteria_json,
      tie_break_method,
      disclose_judges,
      disclose_individual_scores,
      created_at,
      updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(challenge_id) DO UPDATE SET
      judging_mode = excluded.judging_mode,
      evaluation_method = excluded.evaluation_method,
      scoring_method = excluded.scoring_method,
      score_scale = excluded.score_scale,
      criteria_json = excluded.criteria_json,
      tie_break_method = excluded.tie_break_method,
      disclose_judges = excluded.disclose_judges,
      disclose_individual_scores = excluded.disclose_individual_scores,
      updated_at = excluded.updated_at
    WHERE challenge_judging_config.config_locked_at IS NULL
  `).bind(
    challengeId,
    config.judging_mode,
    config.evaluation_method,
    config.scoring_method,
    config.score_scale,
    JSON.stringify(config.criteria),
    config.tie_break_method,
    config.disclose_judges ? 1 : 0,
    config.disclose_individual_scores ? 1 : 0,
    now,
    now
  ).run();

  return {
    saved: true,
    challenge_id: challengeId,
    config,
    updated_at: now,
  };
}

async function hashJudgeInvitationToken(token) {
  const data = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest('SHA-256', data);

  return Array.from(new Uint8Array(digest))
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');
}

function generateJudgeEmailCode() {
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);

  return String(bytes[0] % 1000000).padStart(6, '0');
}

function generateJudgeEmailSalt() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);

  return Array.from(bytes)
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');
}

function escapeJudgeEmailHtml(value) {
  return String(value || '').replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function maskJudgeEmail(email) {
  const [local, domain] = String(email || '').split('@');

  if (!local || !domain) return '';

  return `${local.slice(0, 2)}***@${domain}`;
}

function createJudgeInvitationToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);

  return Array.from(bytes)
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');
}

function validateProfessionalProfile(url, summary) {
  if (
    typeof url !== 'string' ||
    typeof summary !== 'string' ||
    summary.trim().length < 30 ||
    summary.trim().length > 1000
  ) {
    return false;
  }

  try {
    const parsed = new URL(url);

    return (
      ['https:', 'http:'].includes(parsed.protocol) &&
      parsed.hostname.includes('.')
    );
  } catch {
    return false;
  }
}

async function recordChallengeJudgeEvent(
  db,
  challengeId,
  judgeId,
  actorUserId,
  actorType,
  action,
  metadata = {}
) {
  await db.prepare(`
    INSERT INTO challenge_judge_events (
      id,
      challenge_id,
      judge_id,
      actor_user_id,
      actor_type,
      action,
      metadata_json,
      created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    crypto.randomUUID(),
    challengeId,
    judgeId,
    actorUserId || null,
    actorType,
    action,
    JSON.stringify(metadata),
    nowISO()
  ).run();
}

export async function getChallengeJudges(
  challengeId,
  clerkId,
  db
) {
  const creatorId = await resolveUserId(clerkId, db);

  if (!creatorId) return { error: 'User not found' };

  const challenge = await db.prepare(`
    SELECT id
    FROM challenges
    WHERE id = ?
      AND creator_id = ?
      AND deleted_at IS NULL
  `).bind(challengeId, creatorId).first();

  if (!challenge) {
    return { error: 'Challenge not found', status: 404 };
  }

  const { results } = await db.prepare(`
    SELECT
      id,
      judge_user_id,
      identity_type,
      display_name,
      email,
      professional_profile_url,
      professional_summary,
      judge_role,
      invitation_status,
      verification_status,
      verification_notes,
      verified_at,
      accepted_at,
      invitation_expires_at,
      created_at
    FROM challenge_judges
    WHERE challenge_id = ?
    ORDER BY
      CASE judge_role WHEN 'lead_judge' THEN 0 ELSE 1 END,
      created_at ASC
  `).bind(challengeId).all();

  return { judges: results };
}

export async function inviteChallengeJudge(
  challengeId,
  clerkId,
  body,
  db
) {
  const creatorId = await resolveUserId(clerkId, db);

  if (!creatorId) return { error: 'User not found' };

  const challenge = await db.prepare(`
    SELECT id, status
    FROM challenges
    WHERE id = ?
      AND creator_id = ?
      AND deleted_at IS NULL
  `).bind(challengeId, creatorId).first();

  if (!challenge) {
    return { error: 'Challenge not found', status: 404 };
  }

  if (challenge.status !== 'draft') {
    return {
      error: 'Judges can only be appointed before publication',
      status: 409,
    };
  }

  const config = await db.prepare(`
    SELECT judging_mode
    FROM challenge_judging_config
    WHERE challenge_id = ?
  `).bind(challengeId).first();

  if (
    !config ||
    !['invited_panel', 'creator_and_panel', 'hybrid'].includes(
      config.judging_mode
    )
  ) {
    return {
      error: 'The selected judging mode does not allow creator-appointed judges',
      status: 409,
    };
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Invalid judge details', status: 400 };
  }

  const email = typeof body.email === 'string'
    ? body.email.trim().toLowerCase()
    : '';

  if (
    !email ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    return { error: 'Provide a valid judge email address', status: 400 };
  }

  const judgeRole = body.judge_role ?? 'judge';

  if (!['judge', 'lead_judge'].includes(judgeRole)) {
    return { error: 'Invalid judge role', status: 400 };
  }

  const existing = await db.prepare(`
    SELECT id, judge_role, invitation_status
    FROM challenge_judges
    WHERE challenge_id = ?
      AND email = ?
  `).bind(challengeId, email).first();

  if (existing) {
    return {
      error: 'This person has already been invited to judge this challenge',
      status: 409,
    };
  }

  const count = await db.prepare(`
    SELECT COUNT(*) AS total
    FROM challenge_judges
    WHERE challenge_id = ?
      AND invitation_status IN ('pending', 'accepted')
  `).bind(challengeId).first();

  if (count.total >= 12) {
    return {
      error: 'A judging panel cannot exceed 12 appointed judges',
      status: 409,
    };
  }

  if (judgeRole === 'lead_judge') {
    const lead = await db.prepare(`
      SELECT id
      FROM challenge_judges
      WHERE challenge_id = ?
        AND judge_role = 'lead_judge'
        AND invitation_status IN ('pending', 'accepted')
    `).bind(challengeId).first();

    if (lead) {
      return {
        error: 'This challenge already has a lead judge',
        status: 409,
      };
    }
  }

  const member = await db.prepare(`
    SELECT id, display_name, email
    FROM users
    WHERE email = ?
      AND deleted_at IS NULL
      AND is_suspended = 0
  `).bind(email).first();

  if (member?.id === creatorId) {
    return {
      error: 'The creator cannot invite themselves as a separate panel judge',
      status: 400,
    };
  }

  const identityType = member ? 'member' : 'external';

  const displayName = member
    ? member.display_name
    : typeof body.display_name === 'string'
      ? body.display_name.trim()
      : '';

  if (!displayName || displayName.length > 120) {
    return {
      error: 'Provide a valid judge display name',
      status: 400,
    };
  }

  let profileUrl = null;
  let professionalSummary = null;

  if (identityType === 'external') {
    profileUrl = typeof body.professional_profile_url === 'string'
      ? body.professional_profile_url.trim()
      : '';

    professionalSummary = typeof body.professional_summary === 'string'
      ? body.professional_summary.trim()
      : '';

    if (!validateProfessionalProfile(profileUrl, professionalSummary)) {
      return {
        error: 'External judges require a professional profile URL and a 30–1000 character professional background',
        status: 400,
      };
    }
  }

  const token = createJudgeInvitationToken();
  const tokenHash = await hashJudgeInvitationToken(token);
  const now = nowISO();
  const expiresAt = new Date(
    Date.now() + 7 * 24 * 60 * 60 * 1000
  ).toISOString();

  const judgeId = crypto.randomUUID();

  await db.prepare(`
    INSERT INTO challenge_judges (
      id,
      challenge_id,
      judge_user_id,
      invited_by_user_id,
      identity_type,
      display_name,
      email,
      professional_profile_url,
      professional_summary,
      judge_role,
      invitation_status,
      verification_status,
      invitation_token_hash,
      invitation_expires_at,
      created_at,
      updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?)
  `).bind(
    judgeId,
    challengeId,
    member?.id || null,
    creatorId,
    identityType,
    displayName,
    email,
    profileUrl,
    professionalSummary,
    judgeRole,
    identityType === 'external' ? 'pending' : 'not_required',
    tokenHash,
    expiresAt,
    now,
    now
  ).run();

  await recordChallengeJudgeEvent(
    db,
    challengeId,
    judgeId,
    creatorId,
    'creator',
    'invited',
    {
      identity_type: identityType,
      judge_role: judgeRole,
    }
  );

  return {
    invited: true,
    judge_id: judgeId,
    identity_type: identityType,
    invitation_status: 'pending',
    verification_status: identityType === 'external'
      ? 'pending'
      : 'not_required',
    invitation_token: token,
    expires_at: expiresAt,
    delivery_note: 'Share this one-time invitation token with the judge. It will not be shown again.',
  };
}

export async function acceptChallengeJudgeInvitation(
  token,
  clerkId,
  body,
  db
) {
  if (
    typeof token !== 'string' ||
    token.length !== 64
  ) {
    return { error: 'Invalid or expired invitation', status: 400 };
  }

  const tokenHash = await hashJudgeInvitationToken(token);
  const now = nowISO();

  const judge = await db.prepare(`
    SELECT *
    FROM challenge_judges
    WHERE invitation_token_hash = ?
      AND invitation_status = 'pending'
      AND invitation_expires_at > ?
  `).bind(tokenHash, now).first();

  if (!judge) {
    return { error: 'Invalid or expired invitation', status: 404 };
  }

  if (judge.identity_type === 'member') {
    if (!clerkId) {
      return {
        error: 'Sign in to the invited AURUM account to accept this invitation',
        status: 401,
      };
    }

    const userId = await resolveUserId(clerkId, db);

    if (!userId || userId !== judge.judge_user_id) {
      return {
        error: 'This invitation belongs to a different AURUM account',
        status: 403,
      };
    }
  }

  if (judge.identity_type === 'external') {
    if (
      body?.professional_profile_url &&
      body.professional_profile_url !== judge.professional_profile_url
    ) {
      if (
        !validateProfessionalProfile(
          body.professional_profile_url,
          body.professional_summary || judge.professional_summary
        )
      ) {
        return {
          error: 'The updated professional profile details are invalid',
          status: 400,
        };
      }

      await db.prepare(`
        UPDATE challenge_judges
        SET professional_profile_url = ?,
            professional_summary = ?,
            updated_at = ?
        WHERE id = ?
          AND invitation_status = 'pending'
      `).bind(
        body.professional_profile_url.trim(),
        (body.professional_summary || judge.professional_summary).trim(),
        now,
        judge.id
      ).run();
    }
  }

const externalClaimExpiry = new Date(
    Date.now() + 30 * 24 * 60 * 60 * 1000
  ).toISOString();

  const result = await db.prepare(`
    UPDATE challenge_judges
    SET invitation_status = 'accepted',
        accepted_at = ?,
        invitation_token_hash = NULL,
        external_claim_token_hash = CASE
          WHEN identity_type = 'external' THEN ?
          ELSE NULL
        END,
        external_claim_expires_at = CASE
          WHEN identity_type = 'external' THEN ?
          ELSE NULL
        END,
        updated_at = ?
    WHERE id = ?
      AND invitation_status = 'pending'
      AND invitation_expires_at > ?
  `).bind(
    now,
    tokenHash,
    externalClaimExpiry,
    now,
    judge.id,
    now
  ).run();
  if (result.meta?.changes !== 1) {
    return {
      error: 'This invitation has already been used or expired',
      status: 409,
    };
  }

  const actorUserId = judge.judge_user_id || null;

  await recordChallengeJudgeEvent(
    db,
    judge.challenge_id,
    judge.id,
    actorUserId,
    'judge',
    'accepted',
    { identity_type: judge.identity_type }
  );

  return {
    accepted: true,
    judge_id: judge.id,
    verification_required: judge.identity_type === 'external',
    access_granted: judge.identity_type === 'member',
    message: judge.identity_type === 'external'
      ? 'Invitation accepted. AURUM must verify your professional identity before judging access is granted.'
      : 'Invitation accepted.',
  };
}

export async function getExternalJudgeInvitationStatus(token, db) {
  if (
    typeof token !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(token)
  ) {
    return { error: 'Invalid or expired judge access token', status: 400 };
  }

  const tokenHash = await hashJudgeInvitationToken(token);

  const judge = await db.prepare(`
    SELECT
      cj.id,
      cj.display_name,
      cj.judge_role,
      cj.invitation_status,
      cj.verification_status,
      cj.external_claim_expires_at,
	  cj.email_verified_at,
      c.id AS challenge_id,
      c.title AS challenge_title,
      w.status AS workspace_status
    FROM challenge_judges cj
    JOIN challenges c ON c.id = cj.challenge_id
    LEFT JOIN challenge_judging_workspaces w
      ON w.challenge_id = cj.challenge_id
    WHERE cj.external_claim_token_hash = ?
      AND cj.identity_type = 'external'
      AND cj.invitation_status = 'accepted'
      AND cj.external_claim_expires_at > ?
      AND cj.external_session_revoked_at IS NULL
      AND c.deleted_at IS NULL
  `).bind(tokenHash, nowISO()).first();

  if (!judge) {
    return {
      error: 'This judge access link is invalid or expired',
      status: 404,
    };
  }

  return {
    valid: true,
    judge: {
      id: judge.id,
      display_name: judge.display_name,
      judge_role: judge.judge_role,
    },
    challenge: {
      id: judge.challenge_id,
      title: judge.challenge_title,
    },
    email_verified: Boolean(judge.email_verified_at),
    email_verified_at: judge.email_verified_at || null,

    verification_status: judge.verification_status,

    workspace_ready:
      Boolean(judge.email_verified_at) &&
      judge.verification_status === 'verified' &&
      judge.workspace_status === 'open',

    workspace_status: judge.workspace_status || 'not_open',
    claim_expires_at: judge.external_claim_expires_at,
  };
}

export async function sendExternalJudgeEmailCode(token, env, db) {
  if (
    typeof token !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(token)
  ) {
    return { error: 'Invalid or expired judge access token', status: 400 };
  }

  if (!env.RESEND_API_KEY || !env.RESEND_FROM_EMAIL) {
    return {
      error: 'Email verification is temporarily unavailable.',
      status: 503,
    };
  }

  const tokenHash = await hashJudgeInvitationToken(token);
  const now = nowISO();

  const judge = await db.prepare(`
    SELECT
      cj.id,
      cj.email,
      cj.display_name,
      cj.email_verified_at,
      cj.verification_status,
      c.title AS challenge_title
    FROM challenge_judges cj
    JOIN challenges c ON c.id = cj.challenge_id
    WHERE cj.external_claim_token_hash = ?
      AND cj.identity_type = 'external'
      AND cj.invitation_status = 'accepted'
      AND cj.external_claim_expires_at > ?
      AND cj.external_session_revoked_at IS NULL
      AND c.deleted_at IS NULL
  `).bind(tokenHash, now).first();

  if (!judge) {
    return { error: 'Invalid or expired judge access link', status: 404 };
  }

  if (judge.email_verified_at) {
    return { email_verified: true, message: 'Email already verified.' };
  }

  if (judge.verification_status === 'rejected') {
    return {
      error: 'This judge appointment has been rejected.',
      status: 403,
    };
  }

  const existing = await db.prepare(`
    SELECT sent_at, sends_in_window, window_started_at
    FROM challenge_judge_email_verifications
    WHERE judge_id = ?
  `).bind(judge.id).first();

  const nowMs = Date.now();
  const windowStartMs = existing
    ? Date.parse(existing.window_started_at)
    : 0;

  const sameWindow =
    Number.isFinite(windowStartMs) &&
    nowMs - windowStartMs < 60 * 60 * 1000;

  if (
    existing &&
    Number.isFinite(Date.parse(existing.sent_at)) &&
    nowMs - Date.parse(existing.sent_at) < 60 * 1000
  ) {
    return {
      error: 'Please wait 60 seconds before requesting another code.',
      status: 429,
    };
  }

  if (sameWindow && existing.sends_in_window >= 5) {
    return {
      error: 'You have reached the email verification limit. Try again later.',
      status: 429,
    };
  }

  const code = generateJudgeEmailCode();
  const salt = generateJudgeEmailSalt();

  const codeHash = await hashJudgeInvitationToken(
    `${judge.id}:${salt}:${code}`
  );

  const expiresAt = new Date(
    nowMs + 10 * 60 * 1000
  ).toISOString();

  const windowStartedAt = sameWindow
    ? existing.window_started_at
    : now;

  const sendsInWindow = sameWindow
    ? existing.sends_in_window + 1
    : 1;

  const displayName = escapeJudgeEmailHtml(judge.display_name);
  const challengeTitle = escapeJudgeEmailHtml(judge.challenge_title);

  const emailResponse = await fetch(
    'https://api.resend.com/emails',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.RESEND_FROM_EMAIL,
        to: [judge.email],
        subject: 'Your AURUM judge verification code',
        text:
          `Hello ${judge.display_name},\n\n` +
          `Your verification code for judging "${judge.challenge_title}" is ${code}.\n\n` +
          `It expires in 10 minutes. If you did not request this code, ignore this email.`,
        html: `
          <div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:28px;color:#222">
            <h2 style="color:#b9953f">AURUM Judge Verification</h2>
            <p>Hello ${displayName},</p>
            <p>Use this code to verify your email for:</p>
            <p><strong>${challengeTitle}</strong></p>
            <div style="font-size:32px;font-weight:bold;letter-spacing:8px;padding:18px;background:#f5f1e7;text-align:center;border-radius:10px">
              ${code}
            </div>
            <p>This code expires in <strong>10 minutes</strong>.</p>
            <p>If you did not request this code, you can ignore this email.</p>
            <p style="color:#777;font-size:12px">AURUM · Independent Judging</p>
          </div>
        `,
      }),
    }
  );

  if (!emailResponse.ok) {
    console.error(
      'Resend judge verification failed:',
      emailResponse.status
    );

    return {
      error: 'Unable to send the verification email. Please try again later.',
      status: 502,
    };
  }

  await db.prepare(`
    INSERT INTO challenge_judge_email_verifications (
      judge_id,
      code_hash,
      code_salt,
      expires_at,
      attempts,
      sent_at,
      sends_in_window,
      window_started_at,
      consumed_at,
      created_at,
      updated_at
    )
    VALUES (?, ?, ?, ?, 0, ?, ?, ?, NULL, ?, ?)
    ON CONFLICT(judge_id) DO UPDATE SET
      code_hash = excluded.code_hash,
      code_salt = excluded.code_salt,
      expires_at = excluded.expires_at,
      attempts = 0,
      sent_at = excluded.sent_at,
      sends_in_window = excluded.sends_in_window,
      window_started_at = excluded.window_started_at,
      consumed_at = NULL,
      updated_at = excluded.updated_at
  `).bind(
    judge.id,
    codeHash,
    salt,
    expiresAt,
    now,
    sendsInWindow,
    windowStartedAt,
    now,
    now
  ).run();

  return {
    sent: true,
    email: maskJudgeEmail(judge.email),
    expires_at: expiresAt,
    message: 'Verification code sent.',
  };
}


export async function verifyExternalJudgeEmailCode(
  token,
  code,
  db
) {
  if (
    typeof token !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(token)
  ) {
    return { error: 'Invalid or expired judge access token', status: 400 };
  }

  if (
    typeof code !== 'string' ||
    !/^\d{6}$/.test(code)
  ) {
    return {
      error: 'Enter the six-digit verification code.',
      status: 400,
    };
  }

  const tokenHash = await hashJudgeInvitationToken(token);
  const now = nowISO();

  const judge = await db.prepare(`
    SELECT id, email_verified_at
    FROM challenge_judges
    WHERE external_claim_token_hash = ?
      AND identity_type = 'external'
      AND invitation_status = 'accepted'
      AND external_claim_expires_at > ?
      AND external_session_revoked_at IS NULL
  `).bind(tokenHash, now).first();

  if (!judge) {
    return { error: 'Invalid or expired judge access link', status: 404 };
  }

  if (judge.email_verified_at) {
    return {
      email_verified: true,
      message: 'Email already verified.',
    };
  }

  const record = await db.prepare(`
    SELECT code_hash, code_salt, expires_at, attempts, consumed_at
    FROM challenge_judge_email_verifications
    WHERE judge_id = ?
  `).bind(judge.id).first();

  if (
    !record ||
    record.consumed_at ||
    record.expires_at <= now ||
    record.attempts >= 5
  ) {
    return {
      error: 'The verification code is invalid or expired. Request a new code.',
      status: 400,
    };
  }

  const submittedHash = await hashJudgeInvitationToken(
    `${judge.id}:${record.code_salt}:${code}`
  );

  if (submittedHash !== record.code_hash) {
    await db.prepare(`
      UPDATE challenge_judge_email_verifications
      SET attempts = attempts + 1,
          updated_at = ?
      WHERE judge_id = ?
        AND consumed_at IS NULL
        AND attempts < 5
    `).bind(now, judge.id).run();

    return {
      error: 'Incorrect verification code.',
      status: 400,
    };
  }

  const consumed = await db.prepare(`
    UPDATE challenge_judge_email_verifications
    SET consumed_at = ?,
        attempts = attempts + 1,
        updated_at = ?
    WHERE judge_id = ?
      AND code_hash = ?
      AND consumed_at IS NULL
      AND expires_at > ?
      AND attempts < 5
  `).bind(
    now,
    now,
    judge.id,
    submittedHash,
    now
  ).run();

  if (consumed.meta?.changes !== 1) {
    return {
      error: 'The verification code has already been used or expired.',
      status: 409,
    };
  }

  await db.prepare(`
    UPDATE challenge_judges
    SET email_verified_at = ?,
        updated_at = ?
    WHERE id = ?
      AND email_verified_at IS NULL
  `).bind(now, now, judge.id).run();

  return {
    email_verified: true,
    message: 'Email ownership verified successfully.',
  };
}

export async function createExternalJudgeSession(token, db) {
  if (
    typeof token !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(token)
  ) {
    return { error: 'Invalid or expired judge access token', status: 400 };
  }

  const tokenHash = await hashJudgeInvitationToken(token);
  const now = nowISO();

  const judge = await db.prepare(`
    SELECT
      cj.id,
      cj.challenge_id,
      cj.display_name,
      cj.judge_role,
      cj.conflict_status,
      c.title AS challenge_title,
      w.status AS workspace_status
    FROM challenge_judges cj
    JOIN challenges c ON c.id = cj.challenge_id
    JOIN challenge_judging_workspaces w
      ON w.challenge_id = cj.challenge_id
    WHERE cj.external_claim_token_hash = ?
      AND cj.identity_type = 'external'
      AND cj.invitation_status = 'accepted'
      AND cj.verification_status = 'verified'
	  AND cj.email_verified_at IS NOT NULL
      AND cj.external_claim_expires_at > ?
      AND cj.external_session_revoked_at IS NULL
      AND w.status = 'open'
      AND c.deleted_at IS NULL
  `).bind(tokenHash, now).first();

  if (!judge) {
    return {
      error: 'External judge access is not available. Check verification and workspace status.',
      status: 403,
    };
  }

  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);

  const sessionToken = Array.from(bytes)
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');

  const sessionHash = await hashJudgeInvitationToken(sessionToken);
  const expiresAt = new Date(
    Date.now() + 12 * 60 * 60 * 1000
  ).toISOString();

  await db.prepare(`
    UPDATE challenge_judges
    SET external_session_token_hash = ?,
        external_session_expires_at = ?,
        external_session_revoked_at = NULL,
        external_session_last_seen_at = ?,
        updated_at = ?
    WHERE id = ?
      AND identity_type = 'external'
      AND invitation_status = 'accepted'
      AND verification_status = 'verified'
	  AND email_verified_at IS NOT NULL
  `).bind(
    sessionHash,
    expiresAt,
    now,
    now,
    judge.id
  ).run();

  await recordChallengeJudgeEvent(
    db,
    judge.challenge_id,
    judge.id,
    null,
    'system',
    'verified',
    { action: 'external_session_issued' }
  );

  return {
    authenticated: true,
    session_token: sessionToken,
    expires_at: expiresAt,
    judge: {
      id: judge.id,
      display_name: judge.display_name,
      judge_role: judge.judge_role,
    },
    challenge: {
      id: judge.challenge_id,
      title: judge.challenge_title,
    },
  };
}

export async function revokeChallengeJudge(
  challengeId,
  judgeId,
  clerkId,
  db
) {
  const creatorId = await resolveUserId(clerkId, db);

  if (!creatorId) return { error: 'User not found' };

  const judge = await db.prepare(`
    SELECT cj.id, cj.invitation_status
    FROM challenge_judges cj
    JOIN challenges c ON c.id = cj.challenge_id
    WHERE cj.id = ?
      AND cj.challenge_id = ?
      AND c.creator_id = ?
      AND c.status = 'draft'
      AND c.deleted_at IS NULL
  `).bind(judgeId, challengeId, creatorId).first();

  if (!judge) {
    return {
      error: 'Judge not found or appointments are locked',
      status: 404,
    };
  }

  if (!['pending', 'accepted'].includes(judge.invitation_status)) {
    return {
      error: 'This judge invitation can no longer be revoked',
      status: 409,
    };
  }

  const now = nowISO();

    await db.prepare(`
    UPDATE challenge_judges
    SET invitation_status = 'revoked',
        revoked_at = ?,
        invitation_token_hash = NULL,
        external_claim_token_hash = NULL,
        external_claim_expires_at = NULL,
        external_session_token_hash = NULL,
        external_session_expires_at = NULL,
        external_session_revoked_at = ?,
        updated_at = ?
    WHERE id = ?
  `).bind(
    now,
    now,
    now,
    judgeId
  ).run();
	
  await recordChallengeJudgeEvent(
    db,
    challengeId,
    judgeId,
    creatorId,
    'creator',
    'revoked'
  );

  return { revoked: true, judge_id: judgeId };
}

export async function reviewExternalJudgeVerification(
  challengeId,
  judgeId,
  adminClerkId,
  decision,
  notes,
  db
) {
  if (!['verified', 'rejected'].includes(decision)) {
    return {
      error: 'Decision must be verified or rejected',
      status: 400,
    };
  }

  const adminId = await resolveUserId(adminClerkId, db);

  if (!adminId) return { error: 'Admin account not found' };

  if (
    decision === 'rejected' &&
    (typeof notes !== 'string' || notes.trim().length < 10)
  ) {
    return {
      error: 'A clear reason is required when rejecting a judge',
      status: 400,
    };
  }

  const judge = await db.prepare(`
    SELECT
  id,
  identity_type,
  verification_status,
  email_verified_at
    FROM challenge_judges
    WHERE id = ?
      AND challenge_id = ?
  `).bind(judgeId, challengeId).first();

  if (!judge || judge.identity_type !== 'external') {
    return {
      error: 'External judge appointment not found',
      status: 404,
    };
  }

	  if (
    decision === 'verified' &&
    !judge.email_verified_at
  ) {
    return {
      error: 'The judge must verify ownership of their invited email address first.',
      status: 409,
    };
  }

  if (judge.verification_status !== 'pending') {
    return {
      error: 'This judge verification has already been reviewed',
      status: 409,
    };
  }

  const now = nowISO();

  await db.prepare(`
    UPDATE challenge_judges
    SET verification_status = ?,
        verification_notes = ?,
        verified_by_user_id = ?,
        verified_at = ?,
        updated_at = ?
    WHERE id = ?
      AND verification_status = 'pending'
  `).bind(
    decision,
    notes?.trim() || null,
    adminId,
    now,
    now,
    judgeId
  ).run();

  await recordChallengeJudgeEvent(
    db,
    challengeId,
    judgeId,
    adminId,
    'admin',
    decision === 'verified' ? 'verified' : 'verification_rejected',
    { decision }
  );

  return {
    reviewed: true,
    judge_id: judgeId,
    verification_status: decision,
  };
}


async function getJudgingWorkspaceAccess(challengeId, credential, db) {
  const challenge = await db.prepare(`
    SELECT id, creator_id, title, status, ends_at
    FROM challenges
    WHERE id = ?
      AND deleted_at IS NULL
  `).bind(challengeId).first();

  if (!challenge) {
    return { error: 'Challenge not found', status: 404 };
  }

  // External judges receive access only through their scoped session.
  if (
    credential &&
    typeof credential === 'object' &&
    typeof credential.externalToken === 'string'
  ) {
    const tokenHash = await hashJudgeInvitationToken(
      credential.externalToken
    );

    const judge = await db.prepare(`
      SELECT *
      FROM challenge_judges
      WHERE challenge_id = ?
        AND external_session_token_hash = ?
        AND identity_type = 'external'
        AND invitation_status = 'accepted'
		AND verification_status = 'verified'
		AND email_verified_at IS NOT NULL
		AND external_session_expires_at > ?
        AND external_session_revoked_at IS NULL
    `).bind(challengeId, tokenHash, nowISO()).first();

    if (!judge) {
      return {
        error: 'External judge session is invalid or expired',
        status: 401,
      };
    }

    const workspace = await db.prepare(`
      SELECT status
      FROM challenge_judging_workspaces
      WHERE challenge_id = ?
    `).bind(challengeId).first();

    if (!workspace || workspace.status !== 'open') {
      return {
        error: 'The judging workspace is no longer available',
        status: 403,
      };
    }

    await db.prepare(`
      UPDATE challenge_judges
      SET external_session_last_seen_at = ?
      WHERE id = ?
    `).bind(nowISO(), judge.id).run();

    return {
      userId: null,
      identityKey: `appointment:${judge.id}`,
      challenge,
      role: 'judge',
      judge,
      identityType: 'external',
    };
  }

  // Existing AURUM member authentication remains unchanged.
  const userId = await resolveUserId(credential, db);

  if (!userId) {
    return { error: 'User not found', status: 404 };
  }

  if (challenge.creator_id === userId) {
    return {
      userId,
      identityKey: `user:${userId}`,
      challenge,
      role: 'creator',
      judge: null,
      identityType: 'member',
    };
  }

  const judge = await db.prepare(`
    SELECT *
    FROM challenge_judges
    WHERE challenge_id = ?
      AND judge_user_id = ?
      AND invitation_status = 'accepted'
      AND verification_status IN ('not_required', 'verified')
  `).bind(challengeId, userId).first();

  if (!judge) {
    return {
      error: 'You do not have access to this judging workspace',
      status: 403,
    };
  }

  return {
    userId,
    identityKey: `user:${userId}`,
    challenge,
    role: 'judge',
    judge,
    identityType: 'member',
  };
}

async function recordJudgingEvent(
  db,
  challengeId,
  actorUserId,
  eventType,
  metadata = {},
  actorJudgeId = null
) {
  await db.prepare(`
    INSERT INTO challenge_judging_events (
      id,
      challenge_id,
      actor_user_id,
      actor_judge_id,
      event_type,
      metadata_json,
      created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(
    crypto.randomUUID(),
    challengeId,
    actorUserId || null,
    actorJudgeId,
    eventType,
    JSON.stringify(metadata),
    nowISO()
  ).run();
}
  
export async function openChallengeJudgingWorkspace(
  challengeId,
  clerkId,
  db
) {
  const access = await getJudgingWorkspaceAccess(
    challengeId,
    clerkId,
    db
  );

  if (access.error) return access;

  if (access.role !== 'creator') {
    return {
      error: 'Only the challenge creator can open the judging workspace',
      status: 403,
    };
  }

  if (
    !access.challenge.ends_at ||
    new Date(access.challenge.ends_at).getTime() > Date.now()
  ) {
    return {
      error: 'The judging workspace opens after the submission deadline',
      status: 409,
    };
  }

  if (['completed', 'cancelled'].includes(access.challenge.status)) {
    return {
      error: 'This challenge can no longer open a judging workspace',
      status: 409,
    };
  }

  const config = await db.prepare(`
    SELECT judging_mode
    FROM challenge_judging_config
    WHERE challenge_id = ?
  `).bind(challengeId).first();

  if (!config) {
    return {
      error: 'Judging configuration must be saved first',
      status: 409,
    };
  }

  const pending = await db.prepare(`
    SELECT COUNT(*) AS total
    FROM challenge_judges
    WHERE challenge_id = ?
      AND (
        invitation_status != 'accepted'
        OR (
          identity_type = 'external'
          AND verification_status != 'verified'
        )
      )
  `).bind(challengeId).first();

  if (pending.total > 0) {
    return {
      error: 'All appointed judges must accept and complete required verification before judging begins',
      status: 409,
      pending_judges: pending.total,
    };
  }

  const existing = await db.prepare(`
    SELECT status
    FROM challenge_judging_workspaces
    WHERE challenge_id = ?
  `).bind(challengeId).first();

  if (existing) {
    return {
      error: 'The judging workspace has already been opened',
      status: 409,
      workspace_status: existing.status,
    };
  }

  const now = nowISO();

  await db.prepare(`
    INSERT INTO challenge_judging_workspaces (
      challenge_id,
      status,
      opened_by_user_id,
      opened_at,
      created_at,
      updated_at
    )
    VALUES (?, 'open', ?, ?, ?, ?)
  `).bind(
    challengeId,
    access.userId,
    now,
    now,
    now
  ).run();

  await recordJudgingEvent(
    db,
    challengeId,
    access.userId,
    'workspace_opened'
  );

  return {
    opened: true,
    challenge_id: challengeId,
    workspace_status: 'open',
    opened_at: now,
  };
}

export async function getChallengeJudgingWorkspace(
  challengeId,
  clerkId,
  db
) {
  const access = await getJudgingWorkspaceAccess(
    challengeId,
    clerkId,
    db
  );

  if (access.error) return access;

  const workspace = await db.prepare(`
    SELECT status, opened_at, locked_at, closed_at
    FROM challenge_judging_workspaces
    WHERE challenge_id = ?
  `).bind(challengeId).first();

  if (!workspace) {
    return {
      challenge_id: challengeId,
      workspace: null,
      message: 'The judging workspace has not been opened yet.',
    };
  }

  const { results: submissions } = await db.prepare(`
    SELECT
      ce.id AS entry_id,
      ce.user_id,
      u.username,
      u.display_name,
      u.avatar_url,
      ce.submitted_at,
      ce.achievement_proof_urls,
      ce.proof_description
    FROM challenge_entries ce
    JOIN users u ON u.id = ce.user_id
    WHERE ce.challenge_id = ?
      AND ce.status = 'submitted'
    ORDER BY ce.submitted_at ASC, ce.id ASC
  `).bind(challengeId).all();

  const { results: ownScores } = await db.prepare(`
    SELECT
      entry_id,
      criterion_scores_json,
      score_total,
      private_notes,
      participant_feedback,
      status,
      submitted_at
    FROM challenge_judge_scores
    WHERE challenge_id = ?
      AND judge_identity_key = ?
    `).bind(challengeId, access.identityKey).all();

  const scoreMap = Object.fromEntries(
    ownScores.map(score => [
      score.entry_id,
      {
        ...score,
        criterion_scores: JSON.parse(score.criterion_scores_json),
      },
    ])
  );

  const progress = await db.prepare(`
    SELECT
      COUNT(*) AS submitted_scores,
      COUNT(DISTINCT entry_id) AS evaluated_entries
    FROM challenge_judge_scores
    WHERE challenge_id = ?
      AND judge_identity_key = ?
    `).bind(challengeId, access.identityKey).first();

  const judgingConfig = await db.prepare(`
    SELECT judging_mode, evaluation_method, scoring_method,
           score_scale, criteria_json, tie_break_method
    FROM challenge_judging_config
    WHERE challenge_id = ?
  `).bind(challengeId).first();

  const scoreLock = await db.prepare(`
    SELECT score_count, locked_at
    FROM challenge_judge_score_locks
    WHERE challenge_id = ?
      AND judge_identity_key = ?
  `).bind(challengeId, access.identityKey).first();

	  
  const consensusState = {};

  if (judgingConfig?.scoring_method === 'consensus') {
    const { results: allLockedScores } = await db.prepare(`
      SELECT entry_id, judge_identity_key, score_total
      FROM challenge_judge_scores
      WHERE challenge_id = ?
        AND status = 'locked'
    `).bind(challengeId).all();

    const { results: rounds } = await db.prepare(`
      SELECT id, entry_id, round_number, status
      FROM challenge_judging_consensus_rounds
      WHERE challenge_id = ?
      ORDER BY entry_id, round_number DESC
    `).bind(challengeId).all();

    const { results: votes } = await db.prepare(`
      SELECT round_id, judge_identity_key
      FROM challenge_judging_consensus_votes
      WHERE challenge_id = ?
    `).bind(challengeId).all();

    for (const submission of submissions) {
      const scores = allLockedScores.filter(
        item => item.entry_id === submission.entry_id
      );

      const values = scores.map(
        item => Number(item.score_total)
      );

      const latestRound = rounds.find(
        item => item.entry_id === submission.entry_id
      );

      const roundVotes = latestRound
        ? votes.filter(item => item.round_id === latestRound.id)
        : [];

      const disagreement =
        values.length > 1 &&
        Math.max(...values) - Math.min(...values) > 0.01;

      const agreed = latestRound?.status === 'agreed';
      const rejected = latestRound?.status === 'rejected';

      consensusState[submission.entry_id] = {
        required: disagreement && !agreed,

        round_number: rejected
          ? Number(latestRound.round_number) + 1
          : Number(latestRound?.round_number || 1),

        round_status: rejected
          ? 'ready'
          : latestRound?.status || 'not_started',

        votes_received: rejected ? 0 : roundVotes.length,

        eligible_judges: scores.length,

        submitted_by_me:
          latestRound?.status === 'active' &&
          roundVotes.some(
            item => item.judge_identity_key === access.identityKey
          ),
      };
    }
  }
	
    return {
    challenge_id: challengeId,
    challenge_title: access.challenge.title,
    role: access.role,
    judge_role: access.judge?.judge_role || null,
    judge_conflict_status: access.judge?.conflict_status || null,
    workspace,
		    score_lock: scoreLock
      ? {
          locked: true,
          score_count: scoreLock.score_count,
          locked_at: scoreLock.locked_at,
        }
      : null,
	config: judgingConfig
      ? {
          ...judgingConfig,
          criteria: JSON.parse(judgingConfig.criteria_json || '[]'),
        }
      : null,
    submissions: submissions.map(entry => ({
  ...entry,
  my_score: scoreMap[entry.entry_id] || null,
  consensus: consensusState[entry.entry_id] || null,
})),
    progress: {
      total_submissions: submissions.length,
      submitted_scores: progress?.submitted_scores || 0,
      evaluated_entries: progress?.evaluated_entries || 0,
    },
  };
}


export async function getChallengeJudgingResults(
  challengeId,
  clerkId,
  db
) {
  const access = await getJudgingWorkspaceAccess(
    challengeId,
    clerkId,
    db
  );

  if (access.error) return access;

  if (access.role !== 'creator') {
    return {
      error: 'Only the challenge creator can view official judging results',
      status: 403,
    };
  }

  const challenge = await db.prepare(`
    SELECT id, creator_id, status
    FROM challenges
    WHERE id = ?
      AND deleted_at IS NULL
  `).bind(challengeId).first();

  if (!challenge) {
    return { error: 'Challenge not found', status: 404 };
  }

  if (challenge.status === 'completed') {
    return {
      error: 'This challenge has already been finalized',
      status: 409,
    };
  }

  const config = await db.prepare(`
    SELECT judging_mode, scoring_method, tie_break_method
    FROM challenge_judging_config
    WHERE challenge_id = ?
  `).bind(challengeId).first();

  if (!config) {
    return { error: 'Judging configuration not found', status: 404 };
  }

  const workspace = await db.prepare(`
    SELECT status
    FROM challenge_judging_workspaces
    WHERE challenge_id = ?
  `).bind(challengeId).first();

  if (!workspace) {
    return {
      error: 'The judging workspace has not been opened',
      status: 409,
    };
  }

  const { results: entries } = await db.prepare(`
    SELECT
      id AS entry_id,
      user_id,
      submitted_at
    FROM challenge_entries
    WHERE challenge_id = ?
      AND status = 'submitted'
    ORDER BY submitted_at ASC, id ASC
  `).bind(challengeId).all();

  if (!entries.length) {
    return { error: 'There are no submitted entries to evaluate' };
  }

  const identities = [];

  const creatorParticipates = [
    'creator_only',
    'creator_and_panel',
    'hybrid',
  ].includes(config.judging_mode);

  if (creatorParticipates) {
    identities.push({
      identity_key: `user:${challenge.creator_id}`,
      role: 'creator',
      judge_role: null,
    });
  }

  const { results: judges } = await db.prepare(`
    SELECT
      id,
      judge_user_id,
      identity_type,
      judge_role,
      conflict_status,
      invitation_status,
      verification_status
    FROM challenge_judges
    WHERE challenge_id = ?
      AND invitation_status = 'accepted'
  `).bind(challengeId).all();

  for (const judge of judges) {
    if (judge.conflict_status === 'recused') continue;

    if (judge.conflict_status !== 'clear') {
      return {
        error: 'Every appointed judge must complete conflict-of-interest review before results can be calculated',
        status: 409,
      };
    }

    if (
      judge.identity_type === 'external' &&
      judge.verification_status !== 'verified'
    ) {
      return {
        error: 'An appointed external judge has not completed verification',
        status: 409,
      };
    }

    const identityKey = judge.identity_type === 'external'
      ? `appointment:${judge.id}`
      : `user:${judge.judge_user_id}`;

    identities.push({
      identity_key: identityKey,
      role: 'judge',
      judge_role: judge.judge_role,
      judge_id: judge.id,
    });
  }

    // One person must count as one judging identity, even if they
  // are both the creator and an appointed judge.
  const uniqueIdentities = new Map();

  for (const identity of identities) {
    identity.is_judge = identity.role === 'judge';

    const existing = uniqueIdentities.get(identity.identity_key);

    if (!existing) {
      uniqueIdentities.set(identity.identity_key, identity);
      continue;
    }

    existing.is_judge =
      existing.is_judge || identity.is_judge;

    existing.judge_role =
      existing.judge_role || identity.judge_role;
  }

  identities.splice(
    0,
    identities.length,
    ...uniqueIdentities.values()
  );

  if (!identities.length) {
    return {
      error: 'No eligible judges are available to determine the results',
      status: 409,
    };
  }

  const { results: locks } = await db.prepare(`
    SELECT judge_identity_key, score_count, locked_at
    FROM challenge_judge_score_locks
    WHERE challenge_id = ?
  `).bind(challengeId).all();

  const lockMap = new Map(
    locks.map(lock => [lock.judge_identity_key, lock])
  );

  for (const identity of identities) {
    const lock = lockMap.get(identity.identity_key);

    if (!lock) {
      return {
        error: 'All eligible judges must lock their evaluations before results can be calculated',
        status: 409,
        pending_identity: identity.identity_key,
      };
    }

    if (Number(lock.score_count) !== entries.length) {
      return {
        error: 'A judge lock does not cover every submitted entry. Results require reconciliation.',
        status: 409,
      };
    }
  }

    const { results: scores } = await db.prepare(`
    SELECT
      id,
      entry_id,
      judge_identity_key,
      score_total,
      status
    FROM challenge_judge_scores
    WHERE challenge_id = ?
  `).bind(challengeId).all();

  const { results: amendments } = await db.prepare(`
    SELECT score_id, amended_score
    FROM challenge_judging_score_amendments
    WHERE challenge_id = ?
  `).bind(challengeId).all();

  const amendmentMap = new Map(
    amendments.map(item => [
      item.score_id,
      Number(item.amended_score),
    ])
  );

  const scoreMap = new Map();

    for (const score of scores) {
    const key = `${score.entry_id}:${score.judge_identity_key}`;

    scoreMap.set(key, {
      ...score,
      score_total: amendmentMap.has(score.id)
        ? amendmentMap.get(score.id)
        : score.score_total,
    });
  }

  for (const entry of entries) {
    for (const identity of identities) {
      const score = scoreMap.get(
        `${entry.entry_id}:${identity.identity_key}`
      );

      if (!score || score.status !== 'locked') {
        return {
          error: 'Every eligible judge must have a locked score for every submitted entry',
          status: 409,
        };
      }
    }
  }

  let leadJudge = null;

  if (config.scoring_method === 'lead_judge_decision') {
        leadJudge = identities.find(
      identity =>
        identity.is_judge &&
        identity.judge_role === 'lead_judge'
    );

    if (!leadJudge) {
      return {
        error: 'Lead-judge scoring requires an appointed eligible lead judge',
        status: 409,
      };
    }
  }

	  const consensusScores = new Map();

  if (config.scoring_method === 'consensus') {
    const { results: agreedRounds } = await db.prepare(`
      SELECT r.entry_id, r.agreed_score
      FROM challenge_judging_consensus_rounds r
      WHERE r.challenge_id = ?
        AND r.status = 'agreed'
        AND r.round_number = (
          SELECT MAX(r2.round_number)
          FROM challenge_judging_consensus_rounds r2
          WHERE r2.challenge_id = r.challenge_id
            AND r2.entry_id = r.entry_id
        )
    `).bind(challengeId).all();

    for (const round of agreedRounds) {
      consensusScores.set(
        round.entry_id,
        Number(round.agreed_score)
      );
    }
  }

  const calculated = entries.map(entry => {
    const individualScores = identities.map(identity => ({
      identity_key: identity.identity_key,
      score: Number(
        scoreMap.get(
          `${entry.entry_id}:${identity.identity_key}`
        ).score_total
      ),
    }));

    let finalScore;

    if (config.scoring_method === 'lead_judge_decision') {
      finalScore = individualScores.find(
        item => item.identity_key === leadJudge.identity_key
      ).score;
    } else {
      const values = individualScores.map(item => item.score);

            if (config.scoring_method === 'consensus') {
        const agreedScore = consensusScores.get(entry.entry_id);

        if (agreedScore === undefined) {
          const lowest = Math.min(...values);
          const highest = Math.max(...values);

          if (highest - lowest > 0.01) {
            return {
              entry_id: entry.entry_id,
              user_id: entry.user_id,
              consensus_required: true,
              individual_scores: individualScores,
            };
          }

          finalScore = values[0];
        } else {
          finalScore = agreedScore;
        }
      } else {
        finalScore = values.reduce(
          (total, value) => total + value,
          0
        ) / values.length;
      }
    }

    return {
      entry_id: entry.entry_id,
      user_id: entry.user_id,
      final_score: Math.round(finalScore * 100) / 100,
      individual_scores: individualScores,
    };
  });

  if (calculated.some(result => result.consensus_required)) {
    return {
      ready: false,
      status: 'consensus_required',
      scoring_method: config.scoring_method,
      message: 'Judges must reach consensus before these results can be approved.',
      entries: calculated,
    };
  }

  calculated.sort((a, b) =>
    b.final_score - a.final_score ||
    a.entry_id.localeCompare(b.entry_id)
  );

  const highestScore = calculated[0].final_score;

  const tiedEntries = calculated.filter(
    entry => entry.final_score === highestScore
  );

    if (tiedEntries.length > 1) {
    const { results: votes } = await db.prepare(`
      SELECT entry_id, judge_identity_key, created_at
      FROM challenge_judging_tie_break_votes
      WHERE challenge_id = ?
    `).bind(challengeId).all();

    let eligibleVoters = [];

    if (config.tie_break_method === 'creator_review') {
      eligibleVoters = identities.filter(
        identity => identity.role === 'creator'
      );
    } else if (config.tie_break_method === 'lead_judge_review') {
            eligibleVoters = identities.filter(
        identity =>
          identity.is_judge &&
          identity.judge_role === 'lead_judge'
      );
    } else if (config.tie_break_method === 'additional_panel_review') {
      eligibleVoters = identities.filter(
        identity => identity.is_judge
      );
    }

    const voterKeys = new Set(
      eligibleVoters.map(voter => voter.identity_key)
    );

    const validVotes = votes.filter(
      vote => voterKeys.has(vote.judge_identity_key)
    );

    const completedVotes = validVotes.filter(
      vote => tiedEntries.some(
        entry => entry.entry_id === vote.entry_id
      )
    );

    const voteCounts = {};

    for (const vote of completedVotes) {
      voteCounts[vote.entry_id] =
        (voteCounts[vote.entry_id] || 0) + 1;
    }

    let tieBreakWinner = null;

    if (
      config.tie_break_method !== 'additional_panel_review' &&
      completedVotes.length > 0
    ) {
      tieBreakWinner = tiedEntries.find(
        entry => entry.entry_id === completedVotes[0].entry_id
      );
    }

    if (config.tie_break_method === 'additional_panel_review') {
      const totalVoters = eligibleVoters.length;
      const allVoted =
        totalVoters > 0 &&
        completedVotes.length === totalVoters;

      const rankedVotes = Object.entries(voteCounts)
        .sort((a, b) => b[1] - a[1]);

      if (
        allVoted &&
        rankedVotes.length > 0 &&
        rankedVotes[0][1] > totalVoters / 2
      ) {
        tieBreakWinner = tiedEntries.find(
          entry => entry.entry_id === rankedVotes[0][0]
        );
      }

      if (allVoted && !tieBreakWinner) {
        return {
          ready: false,
          status: 'tie_break_vote_tied',
          scoring_method: config.scoring_method,
          tie_break_method: config.tie_break_method,
          tied_entries: tiedEntries,
          vote_counts: voteCounts,
          total_voters: totalVoters,
          votes_received: completedVotes.length,
          message: 'The panel did not reach a majority. The tie-break remains unresolved.',
          entries: calculated,
        };
      }
    }

    if (tieBreakWinner) {
      return {
        ready: true,
        status: 'awaiting_final_approval',
        scoring_method: config.scoring_method,
        tie_break_method: config.tie_break_method,
        tie_break_resolved: true,
        tie_break_votes: voteCounts,
        winner: tieBreakWinner,
        entries: calculated,
        judge_count: identities.length,
        total_entries: entries.length,
      };
    }

    return {
      ready: false,
      status: 'tie_break_required',
      scoring_method: config.scoring_method,
      tie_break_method: config.tie_break_method,
      tied_entries: tiedEntries,
      vote_counts: voteCounts,
      total_voters: eligibleVoters.length,
      votes_received: completedVotes.length,
      entries: calculated,
    };
  }

  return {
    ready: true,
    status: 'awaiting_final_approval',
    scoring_method: config.scoring_method,
    tie_break_method: config.tie_break_method,
    winner: calculated[0],
    entries: calculated,
    judge_count: identities.length,
    total_entries: entries.length,
  };
}

export async function submitChallengeJudgingTieBreakVote(
  challengeId,
  credential,
  body,
  db
) {
  const access = await getJudgingWorkspaceAccess(
    challengeId,
    credential,
    db
  );

  if (access.error) return access;

    // Recalculate the tie from immutable locked scores directly.
  // This supports both AURUM members and external judge sessions.
  let tiedEntries = [];
  if (!tiedEntries.length) {
    const { results: entries } = await db.prepare(`
      SELECT
        ce.id AS entry_id,
        ce.user_id,
        ce.submitted_at
      FROM challenge_entries ce
      WHERE ce.challenge_id = ?
        AND ce.status = 'submitted'
      ORDER BY ce.submitted_at ASC, ce.id ASC
    `).bind(challengeId).all();

    const { results: scores } = await db.prepare(`
      SELECT
        entry_id,
        judge_identity_key,
        score_total,
        status
      FROM challenge_judge_scores
      WHERE challenge_id = ?
    `).bind(challengeId).all();

    const config = await db.prepare(`
      SELECT judging_mode, scoring_method, tie_break_method
      FROM challenge_judging_config
      WHERE challenge_id = ?
    `).bind(challengeId).first();

    if (!config || !entries.length) {
      return { error: 'Judging results are not available', status: 409 };
    }

    const { results: locks } = await db.prepare(`
      SELECT judge_identity_key
      FROM challenge_judge_score_locks
      WHERE challenge_id = ?
    `).bind(challengeId).all();

    const lockKeys = new Set(locks.map(row => row.judge_identity_key));

    const identities = [];

    if (['creator_only', 'creator_and_panel', 'hybrid'].includes(config.judging_mode)) {
      identities.push({
        identity_key: `user:${access.challenge.creator_id}`,
        role: 'creator',
      });
    }

    const { results: judges } = await db.prepare(`
      SELECT id, judge_user_id, identity_type, judge_role,
             conflict_status, verification_status
      FROM challenge_judges
      WHERE challenge_id = ?
        AND invitation_status = 'accepted'
        AND conflict_status = 'clear'
    `).bind(challengeId).all();

    for (const judge of judges) {
      if (
        judge.identity_type === 'external' &&
        judge.verification_status !== 'verified'
      ) continue;

      identities.push({
        identity_key: judge.identity_type === 'external'
          ? `appointment:${judge.id}`
          : `user:${judge.judge_user_id}`,
        role: 'judge',
        judge_role: judge.judge_role,
      });
    }

    if (!identities.every(identity => lockKeys.has(identity.identity_key))) {
      return {
        error: 'Every eligible judge must lock scores before tie-break voting',
        status: 409,
      };
    }

    const calculated = entries.map(entry => {
      const ownScores = identities.map(identity =>
        scores.find(score =>
          score.entry_id === entry.entry_id &&
          score.judge_identity_key === identity.identity_key &&
          score.status === 'locked'
        )
      );

      if (ownScores.some(score => !score)) return null;

      let finalScore;

      if (config.scoring_method === 'lead_judge_decision') {
        const lead = identities.find(
          identity => identity.judge_role === 'lead_judge'
        );

        if (!lead) return null;

        finalScore = Number(
          scores.find(score =>
            score.entry_id === entry.entry_id &&
            score.judge_identity_key === lead.identity_key
          )?.score_total
        );
      } else {
        const values = ownScores.map(score => Number(score.score_total));

        if (
          config.scoring_method === 'consensus' &&
          Math.max(...values) - Math.min(...values) > 0.01
        ) return null;

        finalScore = values.reduce((sum, value) => sum + value, 0) /
          values.length;
      }

      return {
        entry_id: entry.entry_id,
        user_id: entry.user_id,
        final_score: Math.round(finalScore * 100) / 100,
      };
    }).filter(Boolean);

    if (calculated.length !== entries.length) {
      return {
        error: 'Results are incomplete or consensus is unresolved',
        status: 409,
      };
    }

    calculated.sort((a, b) => b.final_score - a.final_score);

    const highest = calculated[0]?.final_score;

    tiedEntries = calculated.filter(
      entry => entry.final_score === highest
    );

    if (tiedEntries.length < 2) {
      return { error: 'There is no unresolved tie to vote on', status: 409 };
    }
  }

  if (!Array.isArray(tiedEntries) || tiedEntries.length < 2) {
    return { error: 'There is no unresolved tie to vote on', status: 409 };
  }

  if (
    typeof body?.entry_id !== 'string' ||
    !tiedEntries.some(entry => entry.entry_id === body.entry_id)
  ) {
    return {
      error: 'Your vote must select one of the tied submissions',
      status: 400,
    };
  }

  const config = await db.prepare(`
    SELECT tie_break_method
    FROM challenge_judging_config
    WHERE challenge_id = ?
  `).bind(challengeId).first();

  if (config.tie_break_method === 'creator_review') {
    if (access.role !== 'creator') {
      return { error: 'Only the challenge creator may decide this tie', status: 403 };
    }
  } else if (config.tie_break_method === 'lead_judge_review') {
    if (
      access.role !== 'judge' ||
      !access.judge ||
      access.judge.judge_role !== 'lead_judge' ||
      access.judge.conflict_status !== 'clear'
    ) {
      return { error: 'Only the eligible lead judge may decide this tie', status: 403 };
    }
  } else if (config.tie_break_method === 'additional_panel_review') {
    if (
      access.role !== 'judge' ||
      !access.judge ||
      access.judge.conflict_status !== 'clear'
    ) {
      return { error: 'Only eligible, non-recused panel judges may vote', status: 403 };
    }
  } else {
    return { error: 'Unsupported tie-break method', status: 409 };
  }

  const existing = await db.prepare(`
    SELECT id
    FROM challenge_judging_tie_break_votes
    WHERE challenge_id = ?
      AND judge_identity_key = ?
  `).bind(challengeId, access.identityKey).first();

  if (existing) {
    return {
      error: 'You have already submitted your tie-break decision',
      status: 409,
    };
  }

  const now = nowISO();

  await db.prepare(`
    INSERT INTO challenge_judging_tie_break_votes (
      id,
      challenge_id,
      entry_id,
      judge_identity_key,
      judge_id,
      voted_by_user_id,
      created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(
    crypto.randomUUID(),
    challengeId,
    body.entry_id,
    access.identityKey,
    access.judge?.id || null,
    access.userId,
    now
  ).run();

  return {
    submitted: true,
    challenge_id: challengeId,
    entry_id: body.entry_id,
    submitted_at: now,
  };
}


export async function submitChallengeJudgingConsensus(
  challengeId,
  credential,
  body,
  db
) {
  const access = await getJudgingWorkspaceAccess(
    challengeId,
    credential,
    db
  );

  if (access.error) return access;

  const score = Number(body?.proposed_score);
  const entryId = body?.entry_id;

  if (
    typeof entryId !== 'string' ||
    !Number.isFinite(score) ||
    score < 0 ||
    score > 100
  ) {
    return {
      error: 'Provide a valid submission and consensus score.',
      status: 400,
    };
  }

  const config = await db.prepare(`
    SELECT judging_mode, scoring_method
    FROM challenge_judging_config
    WHERE challenge_id = ?
  `).bind(challengeId).first();

  if (!config || config.scoring_method !== 'consensus') {
    return {
      error: 'This challenge does not use panel consensus scoring.',
      status: 409,
    };
  }

  const workspace = await db.prepare(`
    SELECT status
    FROM challenge_judging_workspaces
    WHERE challenge_id = ?
  `).bind(challengeId).first();

  if (!workspace || workspace.status !== 'open') {
    return {
      error: 'The judging workspace is not open.',
      status: 409,
    };
  }

  if (
    access.role === 'judge' &&
    access.judge?.conflict_status !== 'clear'
  ) {
    return {
      error: 'Only judges with a cleared conflict declaration may participate.',
      status: 403,
    };
  }

  const entry = await db.prepare(`
    SELECT id
    FROM challenge_entries
    WHERE id = ?
      AND challenge_id = ?
      AND status = 'submitted'
  `).bind(entryId, challengeId).first();

  if (!entry) {
    return { error: 'Submitted entry not found.', status: 404 };
  }

  const identities = [];

  if (
    ['creator_only', 'creator_and_panel', 'hybrid']
      .includes(config.judging_mode)
  ) {
    identities.push(`user:${access.challenge.creator_id}`);
  }

  const { results: judges } = await db.prepare(`
    SELECT id, judge_user_id, identity_type, conflict_status,
           verification_status
    FROM challenge_judges
    WHERE challenge_id = ?
      AND invitation_status = 'accepted'
      AND conflict_status = 'clear'
  `).bind(challengeId).all();

  for (const judge of judges) {
    if (
      judge.identity_type === 'external' &&
      judge.verification_status !== 'verified'
    ) continue;

    identities.push(
      judge.identity_type === 'external'
        ? `appointment:${judge.id}`
        : `user:${judge.judge_user_id}`
    );
  }

	  // Prevent one member from being counted multiple times
  // through duplicate appointments or creator/judge overlap.
  const uniqueConsensusIdentities = [...new Set(identities)];

  identities.splice(
    0,
    identities.length,
    ...uniqueConsensusIdentities
  );
	
  if (!identities.includes(access.identityKey)) {
    return {
      error: 'You are not an eligible consensus judge.',
      status: 403,
    };
  }

  const { results: locks } = await db.prepare(`
    SELECT judge_identity_key
    FROM challenge_judge_score_locks
    WHERE challenge_id = ?
  `).bind(challengeId).all();

  const lockedIdentities = new Set(
    locks.map(row => row.judge_identity_key)
  );

  if (!identities.every(key => lockedIdentities.has(key))) {
    return {
      error: 'All eligible judges must lock their independent scores first.',
      status: 409,
    };
  }

  const ownScore = await db.prepare(`
    SELECT score_total, status
    FROM challenge_judge_scores
    WHERE challenge_id = ?
      AND entry_id = ?
      AND judge_identity_key = ?
  `).bind(
    challengeId,
    entryId,
    access.identityKey
  ).first();

  if (!ownScore || ownScore.status !== 'locked') {
    return {
      error: 'Your independent score must be locked before consensus.',
      status: 409,
    };
  }

  const { results: initialScores } = await db.prepare(`
    SELECT score_total
    FROM challenge_judge_scores
    WHERE challenge_id = ?
      AND entry_id = ?
      AND status = 'locked'
  `).bind(challengeId, entryId).all();

  const initialValues = initialScores.map(
    row => Number(row.score_total)
  );

  if (
    initialValues.length !== identities.length ||
    Math.max(...initialValues) - Math.min(...initialValues) <= 0.01
  ) {
    return {
      error: 'This entry does not require consensus reconciliation.',
      status: 409,
    };
  }

  let round = await db.prepare(`
    SELECT *
    FROM challenge_judging_consensus_rounds
    WHERE challenge_id = ?
      AND entry_id = ?
    ORDER BY round_number DESC
    LIMIT 1
  `).bind(challengeId, entryId).first();

  if (!round || round.status === 'rejected') {
    const nextNumber = Number(round?.round_number || 0) + 1;

    round = {
      id: crypto.randomUUID(),
      challenge_id: challengeId,
      entry_id: entryId,
      round_number: nextNumber,
      status: 'active',
    };

    await db.prepare(`
      INSERT INTO challenge_judging_consensus_rounds (
        id, challenge_id, entry_id, round_number,
        status, created_at
      )
      VALUES (?, ?, ?, ?, 'active', ?)
    `).bind(
      round.id,
      challengeId,
      entryId,
      nextNumber,
      nowISO()
    ).run();
  }

  if (round.status !== 'active') {
    return {
      error: 'This consensus round has already been resolved.',
      status: 409,
    };
  }

  const existing = await db.prepare(`
    SELECT id
    FROM challenge_judging_consensus_votes
    WHERE round_id = ?
      AND judge_identity_key = ?
  `).bind(round.id, access.identityKey).first();

  if (existing) {
    return {
      error: 'You have already submitted your proposal for this round.',
      status: 409,
    };
  }

  const now = nowISO();

  await db.prepare(`
    INSERT INTO challenge_judging_consensus_votes (
      id, round_id, challenge_id, entry_id,
      judge_identity_key, proposed_score, submitted_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(
    crypto.randomUUID(),
    round.id,
    challengeId,
    entryId,
    access.identityKey,
    score,
    now
  ).run();

  const { results: votes } = await db.prepare(`
    SELECT proposed_score
    FROM challenge_judging_consensus_votes
    WHERE round_id = ?
  `).bind(round.id).all();

  let roundStatus = 'active';
  let agreedScore = null;

  if (votes.length === identities.length) {
    const values = votes.map(row => Number(row.proposed_score));
    const lowest = Math.min(...values);
    const highest = Math.max(...values);

    if (highest - lowest <= 0.01) {
      roundStatus = 'agreed';
      agreedScore = Math.round(
        values.reduce((sum, value) => sum + value, 0) /
        values.length * 100
      ) / 100;
    } else {
      roundStatus = 'rejected';
    }

    await db.prepare(`
      UPDATE challenge_judging_consensus_rounds
      SET status = ?,
          agreed_score = ?,
          resolved_at = ?
      WHERE id = ?
        AND status = 'active'
    `).bind(
      roundStatus,
      agreedScore,
      now,
      round.id
    ).run();
  }

  return {
    submitted: true,
    entry_id: entryId,
    round_number: round.round_number,
    round_status: roundStatus,
    votes_received: votes.length,
    eligible_judges: identities.length,
    agreed_score: agreedScore,
    message: roundStatus === 'agreed'
      ? 'The panel reached consensus.'
      : roundStatus === 'rejected'
        ? 'The panel did not agree. A new consensus round is available.'
        : 'Your proposal has been recorded. Waiting for the other judges.',
  };
}

export async function approveChallengeJudgingResults(
  challengeId,
  clerkId,
  db
) {
  const results = await getChallengeJudgingResults(
    challengeId,
    clerkId,
    db
  );

  if (results.error) return results;

  if (!results.ready || !results.winner?.entry_id) {
    return {
      error: 'Judging results are not ready for approval. Resolve consensus or tie-break requirements first.',
      status: 409,
    };
  }

  const existing = await db.prepare(`
    SELECT id
    FROM challenge_judging_result_approvals
    WHERE challenge_id = ?
  `).bind(challengeId).first();

  if (existing) {
    return {
      error: 'Judging results have already been approved',
      status: 409,
    };
  }

  const now = nowISO();

  await db.prepare(`
    INSERT INTO challenge_judging_result_approvals (
      id,
      challenge_id,
      winner_entry_id,
      winner_user_id,
      scoring_method,
      result_snapshot_json,
      approved_by_creator_id,
      approved_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    crypto.randomUUID(),
    challengeId,
    results.winner.entry_id,
    results.winner.user_id,
    results.scoring_method,
    JSON.stringify(results),
    clerkId,
    now
  ).run();

  return {
    approved: true,
    challenge_id: challengeId,
    winner_entry_id: results.winner.entry_id,
    winner_user_id: results.winner.user_id,
    approved_at: now,
  };
}



export async function declareChallengeJudgeConflict(
  challengeId,
  clerkId,
  body,
  db
) {
  const access = await getJudgingWorkspaceAccess(
    challengeId,
    clerkId,
    db
  );

  if (access.error) return access;

  if (access.role !== 'judge' || !access.judge) {
    return {
      error: 'Only an appointed judge can submit a conflict declaration',
      status: 403,
    };
  }

  if (!['clear', 'conflict'].includes(body?.decision)) {
    return {
      error: 'Choose either clear or conflict',
      status: 400,
    };
  }

	  if (
    access.judge.conflict_status === 'recused' &&
    body.decision === 'clear'
  ) {
    return {
      error: 'A recused judge cannot reinstate themselves. The challenge creator or an authorized administrator must review the declaration.',
      status: 409,
    };
	  }

  const details = typeof body.details === 'string'
    ? body.details.trim()
    : '';

  if (body.decision === 'conflict' && details.length < 10) {
    return {
      error: 'Describe the conflict in at least 10 characters',
      status: 400,
    };
  }

  if (body.decision === 'clear' && details.length > 1000) {
    return {
      error: 'Conflict details are too long',
      status: 400,
    };
  }

  const workspace = await db.prepare(`
    SELECT status
    FROM challenge_judging_workspaces
    WHERE challenge_id = ?
  `).bind(challengeId).first();

  if (!workspace || workspace.status !== 'open') {
    return {
      error: 'The judging workspace is not open',
      status: 409,
    };
  }

  const now = nowISO();
  const recused = body.decision === 'conflict';

  await db.prepare(`
    UPDATE challenge_judges
    SET conflict_status = ?,
        conflict_details = ?,
        conflict_declared_at = ?,
        updated_at = ?
    WHERE id = ?
      AND challenge_id = ?
  `).bind(
    recused ? 'recused' : 'clear',
    details || null,
    now,
    now,
    access.judge.id,
    challengeId
  ).run();

  await recordJudgingEvent(
  db,
  challengeId,
  access.userId,
  recused ? 'judge_recused' : 'conflict_cleared',
  { judge_id: access.judge.id },
  access.judge.id
);

  return {
    declared: true,
    conflict_status: recused ? 'recused' : 'clear',
  };
}

export async function submitChallengeJudgeScore(
  challengeId,
  entryId,
  clerkId,
  body,
  db
) {
  const access = await getJudgingWorkspaceAccess(
    challengeId,
    clerkId,
    db
  );

  if (access.error) return access;

  const workspace = await db.prepare(`
    SELECT status
    FROM challenge_judging_workspaces
    WHERE challenge_id = ?
  `).bind(challengeId).first();

  if (!workspace || workspace.status !== 'open') {
    return {
      error: 'The judging workspace is not open for scoring',
      status: 409,
    };
  }

  const config = await db.prepare(`
    SELECT judging_mode, score_scale, criteria_json
    FROM challenge_judging_config
    WHERE challenge_id = ?
  `).bind(challengeId).first();

  if (!config) {
    return { error: 'Judging configuration not found', status: 404 };
  }

  const isCreatorJudge =
    access.role === 'creator' &&
    ['creator_only', 'creator_and_panel', 'hybrid'].includes(
      config.judging_mode
    );

  if (access.role === 'creator' && !isCreatorJudge) {
    return {
      error: 'The selected judging mode does not permit creator scoring',
      status: 403,
    };
  }

  if (
    access.role === 'judge' &&
    access.judge.conflict_status !== 'clear'
  ) {
    return {
      error: 'Submit a clear conflict-of-interest declaration before scoring',
      status: 409,
    };
  }

  const entry = await db.prepare(`
    SELECT id
    FROM challenge_entries
    WHERE id = ?
      AND challenge_id = ?
      AND status = 'submitted'
  `).bind(entryId, challengeId).first();

  if (!entry) {
    return {
      error: 'Submitted entry not found',
      status: 404,
    };
  }

  let criteria;

  try {
    criteria = JSON.parse(config.criteria_json);
  } catch {
    return { error: 'Judging criteria are invalid' };
  }

  if (!Array.isArray(criteria) || criteria.length === 0) {
    return { error: 'Judging criteria have not been configured' };
  }

  const values = body?.criterion_scores;

  if (
    !values ||
    typeof values !== 'object' ||
    Array.isArray(values)
  ) {
    return {
      error: 'Provide a score for every judging criterion',
      status: 400,
    };
  }

  const scale = Number(config.score_scale);
  let weightedTotal = 0;

  for (const criterion of criteria) {
    const name = criterion.name;
    const value = values[name];

    if (
      typeof name !== 'string' ||
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      value < 0 ||
      value > scale
    ) {
      return {
        error: `A valid score between 0 and ${scale} is required for every criterion`,
        status: 400,
      };
    }

    weightedTotal += (value / scale) * Number(criterion.weight);
  }

  if (Object.keys(values).length !== criteria.length) {
    return {
      error: 'The submitted scores do not match the configured criteria',
      status: 400,
    };
  }

  const privateNotes = typeof body.private_notes === 'string'
    ? body.private_notes.trim()
    : '';

  const participantFeedback =
    typeof body.participant_feedback === 'string'
      ? body.participant_feedback.trim()
      : '';

  if (privateNotes.length > 3000 || participantFeedback.length > 2000) {
    return {
      error: 'Evaluation notes exceed the allowed length',
      status: 400,
    };
  }

  const judgeId = access.judge?.id || null;
  const now = nowISO();

  try {
        await db.prepare(`
      INSERT INTO challenge_judge_scores (
        id,
        challenge_id,
        entry_id,
        judge_id,
        judge_user_id,
        judge_identity_key,
        criterion_scores_json,
        score_total,
        private_notes,
        participant_feedback,
        status,
        submitted_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted', ?)
    `).bind(
      crypto.randomUUID(),
      challengeId,
      entryId,
      access.judge?.id || null,
      access.userId,
      access.identityKey,
      JSON.stringify(values),
      Math.round(weightedTotal * 100) / 100,
      privateNotes || null,
      participantFeedback || null,
      now
    ).run();
  } catch (error) {
    if (String(error?.message || '').includes('UNIQUE')) {
      return {
        error: 'You have already submitted an evaluation for this entry',
        status: 409,
      };
    }

    throw error;
  }

  await recordJudgingEvent(
  db,
  challengeId,
  access.userId,
  'score_submitted',
  {
    entry_id: entryId,
    score_total: Math.round(weightedTotal * 100) / 100,
    judge_id: access.judge?.id || null,
  },
  access.judge?.id || null
);

  return {
    submitted: true,
    entry_id: entryId,
    score_total: Math.round(weightedTotal * 100) / 100,
    message: 'Your evaluation has been submitted and cannot be silently changed.',
  };
}

export async function lockChallengeJudgeScores(
  challengeId,
  credential,
  db
) {
  const access = await getJudgingWorkspaceAccess(
    challengeId,
    credential,
    db
  );

  if (access.error) return access;

  const workspace = await db.prepare(`
    SELECT status
    FROM challenge_judging_workspaces
    WHERE challenge_id = ?
  `).bind(challengeId).first();

  if (!workspace || workspace.status !== 'open') {
    return {
      error: 'The judging workspace is not open',
      status: 409,
    };
  }

  const config = await db.prepare(`
    SELECT judging_mode
    FROM challenge_judging_config
    WHERE challenge_id = ?
  `).bind(challengeId).first();

  if (!config) {
    return {
      error: 'Judging configuration not found',
      status: 404,
    };
  }

  if (access.role === 'creator') {
    if (
      !['creator_only', 'creator_and_panel', 'hybrid']
        .includes(config.judging_mode)
    ) {
      return {
        error: 'The selected judging mode does not permit creator scoring',
        status: 403,
      };
    }
  } else if (
    !access.judge ||
    access.judge.conflict_status !== 'clear'
  ) {
    return {
      error: 'Only an eligible, non-recused judge can lock scores',
      status: 403,
    };
  }

  const existingLock = await db.prepare(`
    SELECT id
    FROM challenge_judge_score_locks
    WHERE challenge_id = ?
      AND judge_identity_key = ?
  `).bind(challengeId, access.identityKey).first();

  if (existingLock) {
    return {
      error: 'Your scores have already been locked',
      status: 409,
    };
  }

  const total = await db.prepare(`
    SELECT COUNT(*) AS total
    FROM challenge_entries
    WHERE challenge_id = ?
      AND status = 'submitted'
  `).bind(challengeId).first();

  const scored = await db.prepare(`
    SELECT COUNT(*) AS total
    FROM challenge_judge_scores
    WHERE challenge_id = ?
      AND judge_identity_key = ?
  `).bind(challengeId, access.identityKey).first();

  const expected = Number(total?.total || 0);
  const completed = Number(scored?.total || 0);

  if (expected === 0) {
    return {
      error: 'There are no submissions available to evaluate',
      status: 409,
    };
  }

  if (completed !== expected) {
    return {
      error: 'Evaluate every submitted entry before locking your scores',
      status: 409,
      expected,
      completed,
    };
  }

  const now = nowISO();
  const lockId = crypto.randomUUID();

  await db.batch([
  db.prepare(`
    UPDATE challenge_judge_scores
    SET status = 'locked',
        locked_at = ?
    WHERE challenge_id = ?
      AND judge_identity_key = ?
      AND status = 'submitted'
  `).bind(now, challengeId, access.identityKey),

  db.prepare(`
    INSERT INTO challenge_judge_score_locks (
      id,
      challenge_id,
      judge_id,
      judge_identity_key,
      locked_by_user_id,
      score_count,
      locked_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(
    lockId,
    challengeId,
    access.judge?.id || null,
    access.identityKey,
    access.userId || null,
    completed,
    now
  ),
]);

  return {
    locked: true,
    score_count: completed,
    locked_at: now,
    message: 'Your independent evaluations are permanently locked.',
  };
}


export async function getChallengeJudgeDiscussion(
  challengeId,
  clerkId,
  db
) {
  const access = await getJudgingWorkspaceAccess(
    challengeId,
    clerkId,
    db
  );

  if (access.error) return access;

  const workspace = await db.prepare(`
    SELECT status
    FROM challenge_judging_workspaces
    WHERE challenge_id = ?
  `).bind(challengeId).first();

  if (!workspace) {
    return {
      error: 'The judging workspace has not been opened',
      status: 409,
    };
  }

    const { results } = await db.prepare(`
    SELECT
      d.id,
      d.author_user_id,
      d.author_judge_id,
      COALESCE(
        d.author_display_name,
        u.display_name,
        j.display_name,
        'AURUM Judge'
      ) AS display_name,
      u.avatar_url,
      d.message,
      d.created_at
    FROM challenge_judge_discussions d
    LEFT JOIN users u ON u.id = d.author_user_id
    LEFT JOIN challenge_judges j ON j.id = d.author_judge_id
    WHERE d.challenge_id = ?
    ORDER BY d.created_at ASC
    LIMIT 200
  `).bind(challengeId).all();

  return { discussion: results };
}

export async function postChallengeJudgeDiscussion(
  challengeId,
  clerkId,
  body,
  db
) {
  const access = await getJudgingWorkspaceAccess(
    challengeId,
    clerkId,
    db
  );

  if (access.error) return access;

  const workspace = await db.prepare(`
    SELECT status
    FROM challenge_judging_workspaces
    WHERE challenge_id = ?
  `).bind(challengeId).first();

  if (!workspace || workspace.status !== 'open') {
    return {
      error: 'The judging workspace is not open for discussion',
      status: 409,
    };
  }

  const message = typeof body?.message === 'string'
    ? body.message.trim()
    : '';

  if (!message || message.length > 3000) {
    return {
      error: 'Discussion messages must contain 1–3000 characters',
      status: 400,
    };
  }

  const now = nowISO();
  const messageId = crypto.randomUUID();

    const authorDisplayName = access.judge?.display_name ||
    await (async () => {
      const user = await db.prepare(`
        SELECT display_name
        FROM users
        WHERE id = ?
      `).bind(access.userId).first();

      return user?.display_name || 'AURUM Judge';
    })();

  await db.prepare(`
    INSERT INTO challenge_judge_discussions (
      id,
      challenge_id,
      author_user_id,
      author_judge_id,
      author_display_name,
      message,
      created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(
    messageId,
    challengeId,
    access.userId,
    access.judge?.id || null,
    authorDisplayName,
    message,
    now
  ).run();

  await recordJudgingEvent(
    db,
    challengeId,
    access.userId,
    'discussion_posted',
    { message_id: messageId }
  );

  return {
    posted: true,
    message_id: messageId,
    created_at: now,
  };
}


export async function cancelChallenge(challengeId, clerkId, db) {
  const userId = await resolveUserId(clerkId, db);
  if (!userId) return { error: 'User not found' };

  const challenge = await db.prepare(`
    SELECT
      id,
      creator_id,
      status,
      starts_at,
      pool_funded_minor,
      financial_status,
      funding_status,
      prize_target_minor
    FROM challenges
    WHERE id = ?
      AND deleted_at IS NULL
  `).bind(challengeId).first();

  if (!challenge || challenge.creator_id !== userId) {
    return { error: 'Challenge not found' };
  }

  if (!['draft', 'open'].includes(challenge.status)) {
    return { error: 'This Challenge can no longer be cancelled' };
  }

  if (
    challenge.status === 'open' &&
    challenge.starts_at &&
    new Date(challenge.starts_at) <= new Date()
  ) {
    return { error: 'A Challenge that has started cannot be cancelled here' };
  }

  if (challenge.financial_status === 'settled') {
    return { error: 'A settled Challenge cannot be cancelled' };
  }

  if (Number(challenge.pool_funded_minor || 0) > 0) {
    if (!['funded', 'refunding'].includes(challenge.financial_status)) {
      return {
        error: 'Challenge funds require financial reconciliation before cancellation',
      };
    }

    const financial = new ChallengeFinancialService(db);

    await financial.refundChallenge({
      challengeId,
      moderatorId: userId,
      reason: 'Challenge cancelled by its creator',
    });
  }

  const now = nowISO();

  const result = await db.prepare(`
    UPDATE challenges
    SET
      status = 'cancelled',
      funding_status = CASE
        WHEN prize_target_minor > 0 THEN 'expired'
        ELSE funding_status
      END,
      updated_at = ?
    WHERE id = ?
      AND creator_id = ?
      AND status IN ('draft', 'open')
      AND deleted_at IS NULL
      AND (
        status = 'draft'
        OR starts_at > ?
      )
      AND financial_status IN (
        'pending', 'legacy', 'funded', 'refunded'
      )
  `).bind(now, challengeId, userId, now).run();

  if (result.meta?.changes !== 1) {
    return {
      error: 'Challenge cancellation requires financial reconciliation',
    };
  }

  const { results: sponsors = [] } = await db.prepare(`
    SELECT DISTINCT sponsor_user_id
    FROM challenge_sponsorships
    WHERE challenge_id = ?
      AND status = 'accepted'
  `).bind(challengeId).all();

  await db.prepare(`
    UPDATE challenge_sponsorships
    SET status = 'cancelled', updated_at = ?
    WHERE challenge_id = ?
      AND status IN ('proposed', 'accepted')
  `).bind(now, challengeId).run();

  for (const sponsor of sponsors) {
    try {
      await publishNotification(db, {
        recipientUserId: sponsor.sponsor_user_id,
        type: 'challenge_cancelled',
        title: 'Sponsored Challenge cancelled',
        body: 'The creator cancelled the Challenge. Any posted sponsorship contribution has been returned to your wallet.',
        actionUrl: `/arena?challenge=${challengeId}`,
      });
    } catch (error) {
      console.error('Challenge cancellation notification failed:', error);
    }
  }

  return {
    cancelled: true,
    challenge_id: challengeId,
    status: 'cancelled',
    financial_status: challenge.pool_funded_minor > 0
      ? 'refunded'
      : challenge.financial_status,
  };
}

// ── ARENA: ADMIN CHALLENGE MODERATION ────────────────────────

export async function reviewChallenge(
  challengeId,
  moderatorClerkId,
  decision,
  db
) {
  if (!['approve', 'reject'].includes(decision)) {
    return { error: 'Decision must be approve or reject' };
  }

  const moderatorId = await resolveUserId(moderatorClerkId, db);

  if (!moderatorId) {
    return { error: 'Moderator account not found' };
  }

  const challenge = await db.prepare(`
    SELECT id, status, moderation_status, prize_target_minor, funding_deadline_at, starts_at, ends_at
    FROM challenges
    WHERE id = ?
      AND deleted_at IS NULL
  `).bind(challengeId).first();

  if (!challenge) {
    return { error: 'Challenge not found' };
  }

  if (challenge.moderation_status !== 'pending') {
    return { error: 'This challenge has already been reviewed' };
  }

  if (decision === 'approve') {
    const now = new Date();

    if (new Date(challenge.ends_at) <= now) {
      return { error: 'Cannot approve a challenge that has already ended' };
    }

	  if (
  challenge.prize_target_minor > 0 &&
  (
    !challenge.funding_deadline_at ||
    new Date(challenge.funding_deadline_at) <= now
  )
) {
  return {
    error: 'The sponsorship funding deadline must still be in the future',
  };
}

const updateResult = await db.prepare(`
  UPDATE challenges
  SET
    status = CASE
      WHEN prize_target_minor > 0 THEN 'draft'
      ELSE 'open'
    END,
    funding_status = CASE
      WHEN prize_target_minor > 0 THEN 'seeking_sponsorship'
      ELSE 'not_required'
    END,
    moderation_status = 'approved',
    updated_at = ?
  WHERE id = ?
    AND moderation_status = 'pending'
    AND deleted_at IS NULL
`).bind(nowISO(), challengeId).run();
	  
    if (updateResult.meta?.changes !== 1) {
      return {
        error: 'This challenge has already been reviewed',
      };
    }

    return {
  reviewed: true,
  decision: 'approved',
  challenge_id: challengeId,
  status: challenge.prize_target_minor > 0 ? 'draft' : 'open',
  funding_status: challenge.prize_target_minor > 0
    ? 'seeking_sponsorship'
    : 'not_required',
};
  }

    const updateResult = await db.prepare(`
    UPDATE challenges
    SET status = 'draft',
        moderation_status = 'rejected',
        updated_at = ?
    WHERE id = ?
      AND moderation_status = 'pending'
      AND deleted_at IS NULL
  `).bind(nowISO(), challengeId).run();

  if (updateResult.meta?.changes !== 1) {
    return {
      error: 'This challenge has already been reviewed',
    };
  }

  return {
    reviewed: true,
    decision: 'rejected',
    challenge_id: challengeId,
    status: 'draft',
  };
}

// ── STAGE 2: JOIN AND FUND POOL ──────────────────────────────
// FIX: insert now uses entry_fee_paid_cents (real column) instead
// of entry_amount. status/created_at/updated_at rely on the
// table's own defaults ('entered', now(), now()).

export async function joinChallenge(
  challengeId,
  clerkId,
  db,
  options = {}
) {
  const userId = await resolveUserId(clerkId, db);

  if (!userId) {
    return { error: 'User not found' };
  }

  const challenge = await db.prepare(`
    SELECT *
    FROM challenges
    WHERE id = ?
  `).bind(challengeId).first();

  if (!challenge) {
    return { error: 'Challenge not found' };
  }


// All entry types must pass the same eligibility checks.
  if (
    challenge.moderation_status !== 'approved' ||
    challenge.deleted_at !== null
  ) {
    return { error: 'Challenge is not available for entry' };
  }

  if (challenge.status !== 'open') {
    return { error: 'Challenge is not open for entries' };
  }

	if (
  Number(challenge.prize_target_minor || 0) > 0 &&
  challenge.funding_status !== 'open_for_participation'
) {
  return {
    error: 'This Challenge is not open for participation until its required prize funding is secured',
  };
}

  const currentTime = new Date();
  const startsAt = challenge.starts_at
    ? new Date(challenge.starts_at)
    : null;

  if (startsAt && startsAt > currentTime) {
    return { error: 'Challenge has not started yet' };
  }

  if (
    !challenge.ends_at ||
    new Date(challenge.ends_at) <= currentTime
  ) {
    return { error: 'Challenge has expired' };
  }

  if (
    challenge.max_participants !== null &&
    challenge.participant_count >= challenge.max_participants
  ) {
    return { error: 'Challenge is full' };
  }

  if (challenge.financial_status === 'legacy') {
    return {
      error: 'This legacy Challenge is unavailable for new financial entries',
    };
  }

  if (
    !['pending', 'funding', 'funded'].includes(
      challenge.financial_status
    )
  ) {
    return { error: 'Challenge is not accepting entries' };
  }

  const existingEntry = await db.prepare(`
    SELECT id
    FROM challenge_entries
    WHERE challenge_id = ?
      AND user_id = ?
  `).bind(challengeId, userId).first();

  if (existingEntry) {
    return {
      error: 'You have already joined this Challenge',
      entry_id: existingEntry.id,
    };
  }
  

  if (userId === challenge.creator_id) {
    return {
      error: 'Challenge creators cannot enter their own challenge',
    };
  }

  
  

  const entryFeeMinor = challenge.entry_fee_minor ?? 0;

  if (!Number.isSafeInteger(entryFeeMinor) || entryFeeMinor < 0) {
    return { error: 'Challenge entry amount is invalid' };
  }

  // Paid entry: all wallet movement goes through the ledger.
  if (entryFeeMinor > 0) {
    const idempotencyKey = options.idempotencyKey;

    if (
      typeof idempotencyKey !== 'string' ||
      idempotencyKey.trim() === '' ||
      idempotencyKey.length > 128
    ) {
      return {
        error: 'A valid idempotency key is required for paid entry',
      };
    }

    const financial = new ChallengeFinancialService(db);

    try {
            const result = await financial.fundEntry({
        challengeId,
        userId,
        idempotencyKey: idempotencyKey.trim(),
      });

            if (!result.already_funded) {
        try {
          await publishNotification(db, {
          recipientUserId: challenge.creator_id,
          type: 'challenge_joined',
          title: 'New Challenge Participant',
          body: `A member has joined your challenge: ${challenge.title}.`,
          actionUrl: `/arena?challenge=${challengeId}`,
          preference: 'challenge_updates',
          actorType: 'member',
          actorId: userId,
          resourceType: 'challenge',
          resourceId: challengeId,
        });
      } catch (error) {
          console.error('[challenge-joined-notification]', error);
        }
      }
      return {
        joined: true,
        ...result,
      };
    } catch (error) {
      console.error('Challenge entry funding error:', error);

      return {
        error: error.message.includes('reconciliation')
          ? 'Challenge entry requires financial reconciliation'
          : error.message,
      };
    }
  }

const existing = await db.prepare(`
    SELECT id
    FROM challenge_entries
    WHERE challenge_id = ?
      AND user_id = ?
  `).bind(challengeId, userId).first();

  if (existing) {
    return {
      error: 'You have already joined this Challenge',
      entry_id: existing.id,
    };
	}
	if (challenge.status !== 'open') {
    return { error: 'Challenge is not open for entries' };
  }

	if (new Date(challenge.ends_at) <= new Date()) {
    return { error: 'Challenge has expired' };
	}

	if (
    challenge.max_participants !== null &&
    challenge.participant_count >= challenge.max_participants
  ) {
    return { error: 'Challenge is full' };
  }

	if (challenge.financial_status === 'legacy') {
    return {
      error: 'This legacy Challenge is unavailable for new financial entries',
    };
  }

  if (
    !['pending', 'funding', 'funded'].includes(
      challenge.financial_status
    )
  ) {
    return {
      error: 'Challenge is not accepting entries',
    };
  }
  // Free entry: no wallet movement and no ledger transaction.
  // Entry creation and participant count update are atomic.
  const now = nowISO();
  const entryId = crypto.randomUUID();

  try {
    await db.batch([
      db.prepare(`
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
          0,
          0
        FROM challenges c
         WHERE c.id = ?
          AND c.status = 'open'
          AND c.moderation_status = 'approved'
          AND c.deleted_at IS NULL
		  AND (
  c.prize_target_minor <= 0
  OR c.funding_status = 'open_for_participation'
)
          AND c.financial_status IN (
            'pending',
            'funding',
            'funded'
          )
          AND c.entry_fee_minor = 0
          AND c.ends_at > ?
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
        challengeId,
        now,
        userId
      ),

      db.prepare(`
        UPDATE challenges
        SET
          participant_count = participant_count + 1,
          updated_at = ?
        WHERE id = ?
          AND status = 'open'
          AND financial_status IN (
            'pending',
            'funding',
            'funded'
          )
          AND entry_fee_minor = 0
          AND ends_at > ?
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
        now,
        challengeId,
        now,
        entryId,
        userId
      ),
    ]);

    const confirmedEntry = await db.prepare(`
      SELECT id
      FROM challenge_entries
      WHERE challenge_id = ?
        AND user_id = ?
    `).bind(challengeId, userId).first();

    if (!confirmedEntry || confirmedEntry.id !== entryId) {
  return {
    error: confirmedEntry
      ? 'You have already joined this Challenge'
      : 'Unable to confirm Challenge entry',
    entry_id: confirmedEntry?.id,
  };
	}

        try {
      await publishNotification(db, {
        recipientUserId: challenge.creator_id,
        type: 'challenge_joined',
        title: 'New Challenge Participant',
        body: `A member has joined your challenge: ${challenge.title}.`,
        actionUrl: `/arena?challenge=${challengeId}`,
        preference: 'challenge_updates',
        actorType: 'member',
        actorId: userId,
        resourceType: 'challenge',
        resourceId: challengeId,
      });
    } catch (error) {
      console.error('[challenge-joined-notification]', error);
    }

    return {
      joined: true,
      entry_id: confirmedEntry.id,
      challenge_id: challengeId,
      entry_fee_minor: 0,
      currency_code: challenge.currency_code,
    };
  } catch (error) {
    console.error('Free Challenge entry error:', error);

    return {
      error: 'Unable to join this free Challenge',
    };
  }
}
// ── STAGE 3: SUBMIT ACHIEVEMENT PROOF ───────────────────────
// FIX: writes to the real columns — achievement_proof_urls,
// proof_description, submitted_at, proof_value — instead of a
// single nonexistent "achievement_proof" JSON blob column.
export async function submitProof(challengeId, clerkId, body, db) {
  const userId = await resolveUserId(clerkId, db);
  if (!userId) return { error: 'User not found' };

  const proofUrl = String(body?.proof_url || '').trim();
  const proofDescription = String(body?.proof_description || '').trim();

  if (!proofUrl && !proofDescription) {
    return { error: 'Provide a description or evidence link.' };
  }

  if (proofUrl.length > 2000) {
    return { error: 'Evidence link is too long.' };
  }

  if (proofDescription.length > 5000) {
    return { error: 'Submission description must not exceed 5,000 characters.' };
  }

  if (proofUrl) {
    try {
      const parsedUrl = new URL(proofUrl);

      if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
        return { error: 'Evidence link must use HTTP or HTTPS.' };
      }
    } catch {
      return { error: 'Enter a valid evidence link.' };
    }
  }

      const entry = await db.prepare(`
    SELECT
      ce.id,
      ce.status AS entry_status,
      ce.submitted_at,
      c.id AS challenge_id,
      c.creator_id,
      c.title AS challenge_title,
      c.status AS challenge_status,
      c.ends_at
    FROM challenge_entries ce
    JOIN challenges c ON c.id = ce.challenge_id
    WHERE ce.challenge_id = ?
      AND ce.user_id = ?
  `).bind(challengeId, userId).first();
  if (!entry) {
    return { error: 'You are not entered in this challenge.' };
  }

  if (entry.challenge_status !== 'open') {
    return { error: 'This challenge is no longer accepting submissions.' };
  }

  if (
    !entry.ends_at ||
    new Date(entry.ends_at).getTime() <= Date.now()
  ) {
    return { error: 'The submission deadline has passed.' };
  }

  if (
    ['verified', 'disqualified', 'won'].includes(entry.entry_status)
  ) {
    return { error: 'This entry can no longer be changed.' };
  }

  const submittedAt = nowISO();

  await db.prepare(`
    UPDATE challenge_entries
    SET
      achievement_proof_urls = ?,
      proof_description = ?,
      submitted_at = ?,
      status = 'submitted',
      updated_at = ?
    WHERE challenge_id = ?
      AND user_id = ?
  `).bind(
    proofUrl || null,
    proofDescription || null,
    submittedAt,
    submittedAt,
    challengeId,
    userId
  ).run();

    try {
    await publishNotification(db, {
      recipientUserId: entry.creator_id,
      type: 'challenge_submission_received',
      title: 'New Challenge Submission',
      body: `A participant submitted evidence for ${entry.challenge_title}.`,
      actionUrl: `/arena?challenge=${challengeId}`,
      preference: 'challenge_updates',
      actorType: 'member',
      actorId: userId,
      resourceType: 'challenge_entry',
      resourceId: entry.id,
      requestId: submittedAt,
    });
  } catch (error) {
    console.error('[challenge-submission-notification]', error);
  }

  return {
    submitted: true,
    challenge_id: challengeId,
    submitted_at: submittedAt,
    message: 'Your submission has been saved.'
  };
}

// ── STAGE 4: SCORE ENTRIES (admin) — unchanged, columns match ──

export async function scoreEntry(challengeId, entryUserId, score, db) {
  if (
    typeof score !== 'number' ||
    !Number.isFinite(score) ||
    score < 0 ||
    score > 100
  ) {
    return { error: 'Score must be a number between 0 and 100' };
  }

  const challenge = await db.prepare(`
    SELECT id, status, ends_at
    FROM challenges
    WHERE id = ?
      AND deleted_at IS NULL
  `).bind(challengeId).first();

  if (!challenge) {
    return { error: 'Challenge not found' };
  }

  if (challenge.status === 'completed') {
    return { error: 'This challenge has already been finalized' };
  }

  if (
    !challenge.ends_at ||
    new Date(challenge.ends_at).getTime() > Date.now()
  ) {
    return { error: 'Submissions cannot be scored before the challenge ends' };
  }

  const entry = await db.prepare(`
    SELECT id, status, score
    FROM challenge_entries
    WHERE challenge_id = ?
      AND user_id = ?
  `).bind(challengeId, entryUserId).first();

  if (!entry) {
    return { error: 'Entry not found' };
  }

  if (entry.status !== 'submitted') {
    return { error: 'Only submitted entries can be scored' };
  }

  if (entry.score !== null) {
    return { error: 'This entry has already been scored' };
  }

  const result = await db.prepare(`
    UPDATE challenge_entries
    SET score = ?,
        updated_at = ?
    WHERE challenge_id = ?
      AND user_id = ?
      AND status = 'submitted'
      AND score IS NULL
  `).bind(
    score,
    nowISO(),
    challengeId,
    entryUserId
  ).run();

  if (result.meta?.changes !== 1) {
    return { error: 'Entry changed while being scored. Refresh and try again.' };
  }

  return {
    scored: true,
    challenge_id: challengeId,
    user_id: entryUserId,
    score,
  };
}
// ── STAGE 5: RESOLVE WINNER (admin) ──────────────────────────
// FIX: removed ce.entry_amount from the SELECT — that column
// doesn't exist, and the returned value was never actually used
// anywhere in this function anyway (pool math comes from the
// challenges table, not per-entry amounts). Dead reference removed.


export async function resolveChallenge(challengeId, moderatorId, db) {
  const challenge = await db.prepare(`
    SELECT *
    FROM challenges
    WHERE id = ?
  `).bind(challengeId).first();

  if (!challenge) return { error: 'Challenge not found' };

  if (challenge.status === 'cancelled') {
    return { error: 'Challenge was cancelled' };
  }

  const judgingConfig = await db.prepare(`
    SELECT challenge_id
    FROM challenge_judging_config
    WHERE challenge_id = ?
  `).bind(challengeId).first();

  // Only submitted, eligible work can receive Arena recognition.
  const { results: entries = [] } = await db.prepare(`
    SELECT
      ce.id AS entry_id,
      ce.user_id,
      ce.score,
      ce.status AS entry_status,
      ce.submitted_at,
      ce.created_at,
      u.username
    FROM challenge_entries ce
    JOIN users u ON u.id = ce.user_id
    WHERE ce.challenge_id = ?
      AND ce.status IN ('submitted', 'verified', 'won')
    ORDER BY
      ce.score DESC,
      ce.submitted_at ASC,
      ce.created_at ASC,
      ce.user_id ASC
  `).bind(challengeId).all();

  if (!entries.length) {
    return { error: 'No eligible submitted entries to resolve' };
  }

      let winner;
  let approvedSnapshot = null;

  if (judgingConfig) {
    const approval = await db.prepare(`
      SELECT
        winner_entry_id,
        winner_user_id,
        result_snapshot_json
      FROM challenge_judging_result_approvals
      WHERE challenge_id = ?
    `).bind(challengeId).first();

    if (!approval) {
      return {
        error: 'The creator must approve the official judging results before this challenge can be resolved.',
      };
    }

    const amendment = await db.prepare(`
      SELECT
        amended_winner_entry_id,
        amended_winner_user_id
      FROM challenge_judging_result_amendments
      WHERE challenge_id = ?
    `).bind(challengeId).first();

    const winnerEntryId =
      amendment?.amended_winner_entry_id || approval.winner_entry_id;

    const winnerUserId =
      amendment?.amended_winner_user_id || approval.winner_user_id;

    winner = entries.find(entry =>
      entry.entry_id === winnerEntryId &&
      entry.user_id === winnerUserId
    );

    if (!winner) {
      return {
        error: 'The approved winner is no longer an eligible submitted entry. Resolution requires review.',
        status: 409,
      };
    }

    try {
      approvedSnapshot = JSON.parse(
        approval.result_snapshot_json
      );
    } catch {
      return {
        error: 'The approved judging snapshot is invalid. Resolution requires review.',
        status: 409,
      };
    }

    if (
      !approvedSnapshot ||
      !Array.isArray(approvedSnapshot.entries)
    ) {
      return {
        error: 'The approved judging snapshot has no ranked entries. Resolution requires review.',
        status: 409,
      };
    }
  } else {
    // Legacy challenges without the new judging configuration.
    winner = entries[0];
  }

  const prizeDistribution = normalizePrizeDistribution(
    JSON.parse(challenge.prize_distribution_json || '[]')
  );

  const maxPrizePlace = prizeDistribution.length
    ? Math.max(...prizeDistribution.map(item => item.place))
    : 1;

  const eligibleEntriesById = new Map(
    entries.map(entry => [entry.entry_id, entry])
  );

  let rankedEntries;

  if (approvedSnapshot) {
    // Preserve the order in the approved snapshot. It is the official
    // ranking and must not be replaced by a newly calculated ordering.
    rankedEntries = approvedSnapshot.entries.map(item => {
      if (
        !item ||
        typeof item.entry_id !== 'string' ||
        typeof item.user_id !== 'string' ||
        !Number.isFinite(Number(item.final_score)) ||
        !eligibleEntriesById.has(item.entry_id) ||
        eligibleEntriesById.get(item.entry_id).user_id !== item.user_id
      ) {
        return null;
      }

      return {
        entry_id: item.entry_id,
        user_id: item.user_id,
        final_score: Number(item.final_score),
      };
    });

    if (rankedEntries.some(item => item === null)) {
      return {
        error: 'The approved ranking contains an invalid or ineligible entry. Resolution requires review.',
        status: 409,
      };
    }

    const approvedWinner = rankedEntries[0];

    if (
      !approvedWinner ||
      approvedWinner.entry_id !== winner.entry_id ||
      approvedWinner.user_id !== winner.user_id
    ) {
      return {
        error: 'The approved first-place result does not match the approved winner. Resolution requires review.',
        status: 409,
      };
    }
  } else {
    rankedEntries = entries.map(item => ({
      entry_id: item.entry_id,
      user_id: item.user_id,
      final_score: Number(item.score),
    }));
  }

  if (rankedEntries.length < maxPrizePlace) {
    return {
      error: 'There are not enough eligible ranked participants for the configured prize positions. Resolution requires review.',
      status: 409,
    };
  }

  // A tie across configured prize positions must be resolved before payout.
  for (let index = 1; index < maxPrizePlace; index += 1) {
    if (
      Number.isFinite(rankedEntries[index - 1].final_score) &&
      Number.isFinite(rankedEntries[index].final_score) &&
      rankedEntries[index - 1].final_score ===
        rankedEntries[index].final_score
    ) {
      return {
        error: 'A judging tie affects the configured prize positions. Resolve the ranking before financial settlement.',
        status: 409,
      };
    }
  }

  const rankedWinners = prizeDistribution.length
    ? prizeDistribution.map(item => ({
        place: item.place,
        userId: rankedEntries[item.place - 1].user_id,
      }))
    : [{
        place: 1,
        userId: winner.user_id,
      }];

  const prizeWinnerIds = rankedWinners.map(item => item.userId);

  if (new Set(prizeWinnerIds).size !== prizeWinnerIds.length) {
    return {
      error: 'The same participant cannot receive multiple prize positions.',
      status: 409,
    };
  }
	
  const now = nowISO();
  const poolMinor = challenge.pool_funded_minor ?? 0;
  const entryFeeMinor = challenge.entry_fee_minor ?? 0;

  let settlement = null;

  // Financial settlement remains exclusively in Stage 2 infrastructure.
  if (poolMinor > 0 || entryFeeMinor > 0) {
    try {
      const financial = new ChallengeFinancialService(db);

            settlement = await financial.settleWinner({
        challengeId,
        winnerId: winner.user_id,
        moderatorId,
        rankedWinners,
      });
    } catch (error) {
      console.error('Challenge winner settlement failed:', error);

      return {
        error: 'Financial settlement failed',
        details: error.message,
      };
    }
  } else {
    const funding = await db.prepare(`
      SELECT
        COUNT(*) AS operation_count,
        COALESCE(SUM(amount_minor), 0) AS total_minor
      FROM challenge_financial_operations
      WHERE challenge_id = ?
        AND operation_type = 'entry_funding'
    `).bind(challengeId).first();

    if (
      poolMinor !== 0 ||
      funding.total_minor !== 0 ||
      funding.operation_count !== 0
    ) {
      return {
        error: 'Challenge financial records require reconciliation',
      };
    }
  }

  // Complete the challenge only after financial settlement succeeds.
  await db.prepare(`
    UPDATE challenges
    SET
      status = 'completed',
      financial_status = 'settled',
      winner_id = ?,
      winner_announced_at = ?,
      updated_at = ?
    WHERE id = ?
      AND status != 'cancelled'
      AND status != 'completed'
  `).bind(
    winner.user_id,
    now,
    now,
    challengeId
  ).run();

  const confirmed = await db.prepare(`
    SELECT status, winner_id, financial_status
    FROM challenges
    WHERE id = ?
  `).bind(challengeId).first();

  if (
    confirmed?.status !== 'completed' ||
    confirmed.winner_id !== winner.user_id ||
    confirmed.financial_status !== 'settled'
  ) {
    return {
      error: 'Challenge settlement succeeded but finalization requires reconciliation',
      settlement,
    };
  }
  // Stage 5.6 Task 2: preserve official placements for skill rankings.
  // INSERT OR IGNORE makes this safe during settlement reconciliation.
  try {
    await recordSkillCompetitionResults(
      challenge,
      rankedEntries,
      now,
      db
    );
  } catch (error) {
    console.error(
      'Skill competition result recording failed:',
      challengeId,
      error
    );

    return {
      error: 'Challenge completed, but skill ranking records require reconciliation.',
      status: 409,
      settlement,
    };
  }
  // Create immutable recognition records.
  // UNIQUE(challenge_id, user_id, recognition_type) prevents duplicates.
  const recordRecognition = async (
    userId,
    recognitionType,
    title,
    description
  ) => {
    await db.prepare(`
      INSERT OR IGNORE INTO arena_recognition_records (
        id,
        challenge_id,
        user_id,
        recognition_type,
        title,
        description,
        awarded_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).bind(
      crypto.randomUUID(),
      challengeId,
      userId,
      recognitionType,
      title,
      description,
      now
    ).run();
  };

    // Recognize every officially awarded prize position.
  const placementRecognition = {
    1: {
      type: 'winner',
      title: 'Arena Champion',
      notificationType: 'challenge_won',
      notificationTitle: 'Challenge Won!',
      notificationBody: `Congratulations! You won "${challenge.title}".`,
    },
    2: {
      type: 'second_place',
      title: 'Arena Runner-Up',
      notificationType: 'challenge_second_place',
      notificationTitle: 'Challenge Runner-Up',
      notificationBody: `You finished 2nd in "${challenge.title}". Congratulations on your achievement!`,
    },
    3: {
      type: 'third_place',
      title: 'Arena Third Place',
      notificationType: 'challenge_third_place',
      notificationTitle: 'Third Place Achievement',
      notificationBody: `You finished 3rd in "${challenge.title}". Congratulations on your achievement!`,
    },
  };

  for (const prizeWinner of rankedWinners) {
    const placement = placementRecognition[prizeWinner.place];

    if (!placement) continue;

    await recordRecognition(
      prizeWinner.userId,
      placement.type,
      placement.title,
      `Official ${prizeWinner.place}${prizeWinner.place === 1 ? 'st' : prizeWinner.place === 2 ? 'nd' : 'rd'}-place achievement in ${challenge.title}`
    );

    try {
      await publishNotification(db, {
        recipientUserId: prizeWinner.userId,
        type: placement.notificationType,
        title: placement.notificationTitle,
        body: placement.notificationBody,
        actionUrl: `/arena?challenge=${challengeId}`,
        preference: 'challenge_updates',
        actorType: 'platform_admin',
        actorId: moderatorId,
        resourceType: 'challenge',
        resourceId: challengeId,
      });
    } catch (error) {
      console.error(
        `Challenge ${prizeWinner.place}-place notification failed:`,
        error
      );
    }
  }

  // Every eligible submitted participant receives recognition,
  // including the winner.
  for (const entry of entries) {
    await recordRecognition(
      entry.user_id,
      'participant',
      'Arena Participant',
      `Submitted eligible work in ${challenge.title}`
    );
  }

  // Creator recognition.
  await recordRecognition(
    challenge.creator_id,
    'organizer',
    'Arena Organizer',
    `Organized ${challenge.title}`
  );

  // Recognize AURUM judges who actually locked scores.
  const { results: judges = [] } = await db.prepare(`
    SELECT DISTINCT judge_user_id
    FROM challenge_judge_scores
    WHERE challenge_id = ?
      AND status = 'locked'
      AND judge_user_id != ?
  `).bind(
    challengeId,
    challenge.creator_id
  ).all();

  for (const judge of judges) {
    if (!judge.judge_user_id) continue;

    await recordRecognition(
      judge.judge_user_id,
      'judge',
      'Verified Arena Judge',
      `Completed locked judging scores for ${challenge.title}`
    );
  }

      // Preserve the existing winner reputation policy.
  // Second- and third-place achievements are recorded through
  // placement recognition, without inventing new score values.
  try {
    await addScoreEvent(
      winner.user_id,
      'challenge_win',
      null,
      {
        event_id: `challenge:${challengeId}:winner:${winner.user_id}`,
        challenge_id: challengeId,
        note: `Won Arena challenge: ${challenge.title}`,
      },
      db
    );
  } catch (error) {
    console.error('Challenge winner score reward failed:', error);
  }
	
  // Participant reputation reward.
  // Do not rely on entries.slice(1): the official winner may not
  // be first in the legacy score ordering.
  for (const entry of entries) {
    if (entry.user_id === winner.user_id) continue;

    try {
      await addScoreEvent(
        entry.user_id,
        'verified_achievement_post',
        10,
        {
          event_id: `challenge:${challengeId}:participant:${entry.user_id}`,
          challenge_id: challengeId,
          note: `Participated in Arena challenge: ${challenge.title}`,
        },
        db
      );
    } catch (error) {
      console.error(
        'Challenge participant score reward failed:',
        entry.user_id,
        error
      );
    }
  }

	  // Stage 7.4: publish official Arena placements.
  // Only approved, non-deleted challenges enter the public Ledger.
  // Financial information and submitted proof are never included.
  if (
    challenge.moderation_status === 'approved' &&
    !challenge.deleted_at
  ) {
    for (const prizeWinner of rankedWinners) {
      const placement = placementRecognition[prizeWinner.place];

      if (!placement) continue;

      const placeLabel = prizeWinner.place === 1
        ? '1st'
        : prizeWinner.place === 2
          ? '2nd'
          : '3rd';

      await publishGeneralLedgerActivity(db, {
        eventId:
          `gl:challenge:${challengeId}:${prizeWinner.userId}:${prizeWinner.place}`,
        actorId: prizeWinner.userId,
        resourceType: 'challenge',
        resourceId: challengeId,
        activityType: 'challenge',
        title: placement.title,
        summary: `Achieved ${placeLabel} place in ${challenge.title}.`,
        metadata: {
          place: prizeWinner.place,
        },
      });
    }
  }

  return {
    resolved: true,
    challenge_id: challengeId,
    winner_id: winner.user_id,
    winner_username: winner.username,
    pool_amount_minor: poolMinor,
    currency_code: challenge.currency_code,
    total_entries: entries.length,
    recognition_records_created: true,
    settlement,
  };
}

// ── FEATURE 1: GOLD BUTTON (columns confirmed correct) ────────

export async function giveGoldButton(challengeId, clerkId, db) {
  const userId = await resolveUserId(clerkId, db);
  if (!userId) return { error: 'User not found' };

  const challenge = await db
    .prepare(`SELECT id, status FROM challenges WHERE id = ?`)
    .bind(challengeId)
    .first();

  if (!challenge)                  return { error: 'Challenge not found' };
  if (challenge.status !== 'open') return { error: 'Challenge is not open' };

  const existing = await db
    .prepare(`SELECT id FROM challenge_gold_buttons WHERE challenge_id = ? AND user_id = ?`)
    .bind(challengeId, userId)
    .first();

  if (existing) return { error: 'You have already given a gold button to this challenge' };

  await db
    .prepare(`
      INSERT INTO challenge_gold_buttons (id, challenge_id, user_id, created_at)
      VALUES (?, ?, ?, ?)
    `)
    .bind(crypto.randomUUID(), challengeId, userId, nowISO())
    .run();

  await addScoreEvent(
    userId, 'gold_button_given', null,
    { challenge_id: challengeId, note: 'Gave gold button to a challenge' },
    db,
  );

  return { gold_button: true, challenge_id: challengeId };
}

// ── FEATURE 2: CHALLENGE BOOST (columns confirmed correct) ────

export async function boostChallenge(challengeId, clerkId, body, db) {
  const userId = await resolveUserId(clerkId, db);
  if (!userId) return { error: 'User not found' };

  const { amount_usd } = body;

  if (!amount_usd || amount_usd <= 0) return { error: 'amount_usd is required and must be positive' };

  const challenge = await db
    .prepare(`SELECT id, status FROM challenges WHERE id = ?`)
    .bind(challengeId)
    .first();

  if (!challenge)                  return { error: 'Challenge not found' };
  if (challenge.status !== 'open') return { error: 'Challenge is not open' };

  // Check wallet
  const wallet = await db
    .prepare(`SELECT balance_usd FROM wallets WHERE user_id = ?`)
    .bind(userId)
    .first();

  if (!wallet || wallet.balance_usd < amount_usd) {
    return { error: `Insufficient wallet balance. Boost costs $${amount_usd.toFixed(2)}` };
  }

  const now       = nowISO();
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  await db.batch([
    db.prepare(`
      INSERT INTO challenge_boosts (id, challenge_id, user_id, amount_usd, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).bind(crypto.randomUUID(), challengeId, userId, amount_usd, expiresAt, now),

    db.prepare(`
      UPDATE wallets SET balance_usd = balance_usd - ?, updated_at = ?
      WHERE user_id = ?
    `).bind(amount_usd, now, userId),
  ]);

  await addScoreEvent(
    userId, 'challenge_boost_purchased', null,
    { challenge_id: challengeId, note: `Boosted challenge for $${amount_usd}` },
    db,
  );

  return {
    boosted:      true,
    challenge_id: challengeId,
    amount_usd,
    expires_at:   expiresAt,
  };
}


export async function getChallenges(
  limit,
  offset,
  db,
  status,
  type,
  skill,
  format,
  viewerClerkId = null,
  arenaCategory = null
) {
  const now = nowISO();

  const viewerUserId = viewerClerkId
    ? await resolveUserId(viewerClerkId, db)
    : null;

  const allowedTypes = new Set([
    'revenue',
    'deals_closed',
    'growth',
    'savings',
    'custom',
    'charity_brawl',
  ]);

	  const allowedArenaCategories = new Set([
    'technology_programming',
    'business_entrepreneurship',
    'design_creativity',
    'gaming',
    'education_knowledge',
    'sports_fitness',
    'social_impact',
    'other',
  ]);

  const normalizedArenaCategory =
    allowedArenaCategories.has(arenaCategory)
      ? arenaCategory
      : '';

  const normalizedType = allowedTypes.has(type) ? type : null;

  const normalizedSkill =
    typeof skill === 'string'
      ? skill.trim().slice(0, 80)
      : '';

  const normalizedFormat =
    typeof format === 'string' &&
    /^[a-z][a-z0-9_]{1,39}$/.test(format)
      ? format
      : '';

  const safeLimit = Math.min(
    50,
    Math.max(1, Number.parseInt(limit, 10) || 20)
  );

  const safeOffset = Math.max(
    0,
    Number.parseInt(offset, 10) || 0
  );

  let statusClause;
  const params = [];

  if (status === 'upcoming') {
    statusClause = `(
      (c.status = 'open' AND c.starts_at > ?)
      OR (
        c.status = 'draft'
        AND c.funding_status IN (
          'seeking_sponsorship',
          'funding_secured'
        )
      )
    )`;

    params.push(now);
  } else if (status === 'completed') {
    statusClause = `c.status = 'completed'`;
  } else {
    statusClause = `(
      (
        c.status = 'open'
        AND (c.starts_at IS NULL OR c.starts_at <= ?)
      )
      OR (
        c.status = 'draft'
        AND c.funding_status IN (
          'seeking_sponsorship',
          'funding_secured'
        )
      )
    )`;

    params.push(now);
  }

  let typeClause = '';

  if (normalizedType) {
    typeClause = `AND c.challenge_type = ?`;
    params.push(normalizedType);
  }

  let skillClause = '';

  if (normalizedSkill) {
    skillClause = `AND (
      LOWER(COALESCE(c.primary_skill, '')) LIKE ?
      OR LOWER(COALESCE(c.skill_tags, '')) LIKE ?
    )`;

    const searchTerm = `%${normalizedSkill.toLowerCase()}%`;
    params.push(searchTerm, searchTerm);
  }

  let formatClause = '';

  if (normalizedFormat) {
    formatClause = `AND c.competition_format = ?`;
    params.push(normalizedFormat);
  }

	  let categoryClause = '';

  if (normalizedArenaCategory) {
    categoryClause = `AND c.arena_category = ?`;
    params.push(normalizedArenaCategory);
  }

  const { results = [] } = await db.prepare(`
     SELECT
      c.id,
      c.creator_id,
	        creator.username AS creator_username,
      creator.display_name AS creator_display_name,
      creator.account_type AS creator_account_type,
      CASE
        WHEN creator.account_type = 'organization'
          THEN CASE
            WHEN creator_org.verification_status = 'verified' THEN 1
            ELSE 0
          END
        ELSE creator.is_verified
      END AS creator_verified,
      c.title,
      c.challenge_type AS type,
      c.primary_skill,
      c.skill_tags,
      c.competition_format,
	  c.arena_category,
      c.status,
      c.currency_code,
      c.financial_status,
      c.entry_fee_minor,
      c.pool_funded_minor,
      c.entry_fee_cents,
      c.pool_total_cents,
      c.starts_at,
      c.ends_at,
      c.participant_count AS entries,
      c.prize_target_minor,
      c.prize_distribution_json,
      c.funding_deadline_at,
      c.funding_status,
      c.created_at,
      fc.minor_unit_exponent,
      COUNT(DISTINCT cgb.id) AS gold_buttons,
      MAX(
        CASE WHEN cb.expires_at > ? THEN 1 ELSE 0 END
      ) AS is_boosted
        FROM challenges c

    JOIN financial_currencies fc
      ON fc.currency_code = c.currency_code

    LEFT JOIN users creator
      ON creator.id = c.creator_id

    LEFT JOIN organization_profiles creator_org
      ON creator_org.user_id = creator.id
    LEFT JOIN challenge_gold_buttons cgb
      ON cgb.challenge_id = c.id
    LEFT JOIN challenge_boosts cb
      ON cb.challenge_id = c.id
    WHERE c.moderation_status = 'approved'
      AND c.deleted_at IS NULL
      AND ${statusClause}
      ${typeClause}
      ${skillClause}
      ${formatClause}
	  ${categoryClause}
    GROUP BY c.id
    ORDER BY
      is_boosted DESC,
      gold_buttons DESC,
      c.created_at DESC
    LIMIT ? OFFSET ?
  `).bind(
    now,
    ...params,
    safeLimit,
    safeOffset
  ).all();

  return Promise.all(
    results.map(async challenge => {
      const exponent = validateMinorUnitExponent(
        challenge.minor_unit_exponent
      );

      const isCreator =
        Boolean(viewerUserId) &&
        viewerUserId === challenge.creator_id;

      const isLegacy =
        challenge.financial_status === 'legacy';

      const entryFee = isLegacy
        ? Number(challenge.entry_fee_cents || 0) / 100
        : fromMinorUnits(
            Number(challenge.entry_fee_minor || 0),
            exponent
          );

      const poolAmount = isLegacy
        ? Number(challenge.pool_total_cents || 0) / 100
        : fromMinorUnits(
            Number(challenge.pool_funded_minor || 0),
            exponent
          );

      const { results: submittedEntries = [] } =
        await db.prepare(`
          SELECT
            ce.id AS entry_id,
            u.username,
            u.display_name
          FROM challenge_entries ce
          JOIN users u ON u.id = ce.user_id
          WHERE ce.challenge_id = ?
            AND ce.status = 'submitted'
          ORDER BY ce.submitted_at ASC, ce.id ASC
        `).bind(challenge.id).all();

      const fundingPending = [
        'seeking_sponsorship',
        'funding_secured',
      ].includes(challenge.funding_status);

      return {
        ...challenge,
        entry_fee: entryFee,
        pool_amount: poolAmount,
        prize_target: fromMinorUnits(
          Number(challenge.prize_target_minor || 0),
          exponent
        ),
		  prize_distribution: normalizePrizeDistribution(
  JSON.parse(challenge.prize_distribution_json || '[]')
),
        submitted_entries: submittedEntries,

        starts_at: fundingPending && !isCreator
          ? null
          : challenge.starts_at,

        ends_at: fundingPending && !isCreator
          ? null
          : challenge.ends_at,

        funding_deadline_at: challenge.funding_deadline_at,
        funding_status: challenge.funding_status,
      };
    })
  );
}

// ── CREATOR: VIEW CHALLENGE SUBMISSIONS ──────────────────────

export async function getChallengeSubmissions(challengeId, clerkId, db) {
  const userId = await resolveUserId(clerkId, db);

  if (!userId) {
    return { error: 'User not found', status: 404 };
  }

  const challenge = await db.prepare(`
    SELECT id, creator_id
    FROM challenges
    WHERE id = ?
      AND deleted_at IS NULL
  `).bind(challengeId).first();

  if (!challenge) {
    return { error: 'Challenge not found', status: 404 };
  }

  if (challenge.creator_id !== userId) {
    return {
      error: 'Only the challenge creator can view submissions.',
      status: 403,
    };
  }

  const { results = [] } = await db.prepare(`
    SELECT
      ce.id AS entry_id,
      ce.user_id,
      u.username,
      u.display_name,
      u.avatar_url,
      ce.status,
      ce.created_at AS entered_at,
      ce.submitted_at,
      ce.achievement_proof_urls,
      ce.proof_description
    FROM challenge_entries ce
    JOIN users u ON u.id = ce.user_id
    WHERE ce.challenge_id = ?
    ORDER BY
      CASE WHEN ce.status = 'submitted' THEN 0 ELSE 1 END,
      ce.submitted_at DESC,
      ce.created_at DESC
  `).bind(challengeId).all();

  const submittedCount = results.filter(
    entry => entry.status !== 'entered'
  ).length;

  return {
    challenge_id: challengeId,
    total: results.length,
    submitted_count: submittedCount,
    pending_count: results.length - submittedCount,
    submissions: results,
  };
}

// ── GET SINGLE CHALLENGE ─────────────────────────────────────

export async function getChallengeById(
  challengeId,
  db,
  viewerClerkId = null,
  viewerIsAdmin = false
) {
  try {
    const challenge = await db.prepare(`
            SELECT
        c.*,
        fc.minor_unit_exponent,

        creator.username AS creator_username,
        creator.display_name AS creator_display_name,
        creator.account_type AS creator_account_type,

        CASE
          WHEN creator.account_type = 'organization'
            THEN CASE
              WHEN creator_org.verification_status = 'verified' THEN 1
              ELSE 0
            END
          ELSE creator.is_verified
        END AS creator_verified

      FROM challenges c

      JOIN financial_currencies fc
        ON fc.currency_code = c.currency_code

      LEFT JOIN users creator
        ON creator.id = c.creator_id

      LEFT JOIN organization_profiles creator_org
        ON creator_org.user_id = creator.id
      WHERE c.id = ?
        AND c.deleted_at IS NULL
    `).bind(challengeId).first();

    if (!challenge) return null;

        let isCreator = false;
    let userEntry = null;
	  let viewerUserId = null;

    if (viewerClerkId) {
      const internalUserId = await resolveUserId(viewerClerkId, db);
		viewerUserId = internalUserId || null;

      isCreator = Boolean(
        internalUserId &&
        internalUserId === challenge.creator_id
      );

if (internalUserId) {
 userEntry = await db.prepare(`
  SELECT
    id,
    status,
    submitted_at,
    achievement_proof_urls,
    proof_description
  FROM challenge_entries
  WHERE challenge_id = ?
    AND user_id = ?
`).bind(challengeId, internalUserId).first();
      }
    }
    const isApproved =
      challenge.moderation_status === 'approved';

    if (!isApproved && !isCreator && !viewerIsAdmin) {
      return null;
    }

    const exponent = validateMinorUnitExponent(
      challenge.minor_unit_exponent
    );
	  const sponsorships = await getChallengeSponsorships(
  challengeId,
  viewerUserId,
  isCreator,
  db,
  exponent
);

    const entryFeeMinor = Number(challenge.entry_fee_minor || 0);
    const poolMinor = Number(challenge.pool_funded_minor || 0);

    const goldButtons = await db.prepare(`
      SELECT COUNT(*) AS count
      FROM challenge_gold_buttons
      WHERE challenge_id = ?
    `).bind(challengeId).first();

	  const { results: submittedEntries = [] } = await db.prepare(`
  SELECT
    ce.id AS entry_id,
    u.username,
    u.display_name
  FROM challenge_entries ce
  JOIN users u ON u.id = ce.user_id
  WHERE ce.challenge_id = ?
    AND ce.status = 'submitted'
  ORDER BY ce.submitted_at ASC, ce.id ASC
`).bind(challengeId).all();

    return {
      ...challenge,
      entry_fee: fromMinorUnits(entryFeeMinor, exponent),
      pool_amount: fromMinorUnits(poolMinor, exponent),
      is_creator: isCreator,
      is_admin: Boolean(viewerIsAdmin),
      user_joined: Boolean(userEntry),
	  submitted_entries: submittedEntries,
      user_entry: userEntry,
      gold_buttons: goldButtons?.count ?? 0,
	  prize_target: fromMinorUnits(
  Number(challenge.prize_target_minor || 0),
  exponent
),
prize_distribution: normalizePrizeDistribution(
  JSON.parse(challenge.prize_distribution_json || '[]')
),		
funding_status: challenge.funding_status,
funding_deadline_at: challenge.funding_deadline_at,
sponsorships,
starts_at: (
  !isCreator &&
  ['seeking_sponsorship', 'funding_secured'].includes(
    challenge.funding_status
  )
) ? null : challenge.starts_at,
    };
  } catch (err) {
    console.error('getChallengeById error:', err);
    throw err;
  }
}

// ── FIX 7: EXPIRE CHALLENGES ──────────────────────────────────

export async function expireChallenges(db) {
const now = nowISO();

const { results: expired } = await db.prepare("SELECT id, entry_fee_minor, pool_funded_minor, financial_status FROM challenges WHERE status = 'open' AND ends_at <= ? ORDER BY ends_at ASC, id ASC").bind(now).all();

const summary = {
processed: 0,
refunded: 0,
completed: 0,
skipped: 0,
failed: 0,
};

	// Expire underfunded sponsorship Challenges separately.
// A secured Challenge is not subject to the funding deadline.
const { results: fundingExpired = [] } = await db.prepare(`
  SELECT
    id,
    pool_funded_minor,
    financial_status
  FROM challenges
  WHERE status = 'draft'
    AND funding_status = 'seeking_sponsorship'
    AND funding_deadline_at IS NOT NULL
    AND funding_deadline_at <= ?
  ORDER BY funding_deadline_at ASC, id ASC
`).bind(now).all();

for (const challenge of fundingExpired) {
  try {
    if (Number(challenge.pool_funded_minor || 0) > 0) {
      if (!['funded', 'refunding'].includes(challenge.financial_status)) {
        throw new Error(
          'Underfunded Challenge has funds but is not in a refundable financial state'
        );
      }

      const financial = new ChallengeFinancialService(db);

      await financial.refundChallenge({
        challengeId: challenge.id,
        moderatorId: 'system',
        reason: 'Sponsorship funding deadline expired before the prize target was secured',
      });

      summary.refunded++;
    }

    const nowValue = nowISO();

    await db.prepare(`
      UPDATE challenges
      SET
        status = 'cancelled',
        funding_status = 'expired',
        updated_at = ?
      WHERE id = ?
        AND status = 'draft'
        AND funding_status = 'seeking_sponsorship'
    `).bind(nowValue, challenge.id).run();

    const { results: sponsors = [] } = await db.prepare(`
      SELECT DISTINCT sponsor_user_id
      FROM challenge_sponsorships
      WHERE challenge_id = ?
        AND status = 'accepted'
    `).bind(challenge.id).all();

    await db.prepare(`
      UPDATE challenge_sponsorships
      SET status = 'cancelled', updated_at = ?
      WHERE challenge_id = ?
        AND status IN ('proposed', 'accepted')
    `).bind(nowValue, challenge.id).run();

    for (const sponsor of sponsors) {
      try {
        await publishNotification(db, {
          recipientUserId: sponsor.sponsor_user_id,
          type: 'challenge_funding_expired',
          title: 'Challenge funding period expired',
          body: 'The required prize target was not secured before the funding deadline. Any posted contribution has been refunded to your wallet.',
          actionUrl: `/arena?challenge=${challenge.id}`,
        });
      } catch (error) {
        console.error('Funding expiry notification failed:', error);
      }
    }

    summary.processed++;
  } catch (error) {
    console.error(
      '[Challenge funding expiry] Failed:',
      challenge.id,
      error
    );
    summary.failed++;
  }
}

for (const challenge of expired) {
try {
const financialStatus = challenge.financial_status;
const entryFeeMinor = challenge.entry_fee_minor ?? 0;
const poolMinor = challenge.pool_funded_minor ?? 0;

  // Legacy financial records must never be refunded
  // automatically through the new ledger.
  if (financialStatus === 'legacy') {
    await db.prepare(`
      UPDATE challenges
      SET status = 'completed',
          updated_at = ?
      WHERE id = ?
        AND status = 'open'
        AND financial_status = 'legacy'
    `).bind(now, challenge.id).run();

    summary.completed++;
    continue;
  }

  // A funded Challenge must be refunded before expiry
  // can be finalized.
  if (
    financialStatus === 'funded' ||
    financialStatus === 'refunding'
  ) {
    const financial = new ChallengeFinancialService(db);

    await financial.refundChallenge({
      challengeId: challenge.id,
      moderatorId: 'system',
      reason: 'Challenge expired before resolution',
    });

    const finalized = await db.prepare(`
      UPDATE challenges
      SET status = 'completed',
          updated_at = ?
      WHERE id = ?
        AND status = 'open'
        AND financial_status = 'refunded'
    `).bind(nowISO(), challenge.id).run();

    const confirmed = await db.prepare(`
      SELECT status, financial_status
      FROM challenges
      WHERE id = ?
    `).bind(challenge.id).first();

    if (
      confirmed?.status !== 'completed' ||
      confirmed?.financial_status !== 'refunded'
    ) {
      throw new Error(
        'Refund succeeded but Challenge expiry finalization failed'
      );
    }

    summary.refunded++;
    summary.completed++;
    summary.processed++;
    continue;
  }

  // Pending/free Challenges can expire only when no
  // financial funding operation or funded pool exists.
  if (
    ['pending', 'funding'].includes(financialStatus) &&
    entryFeeMinor >= 0 &&
    poolMinor === 0
  ) {
    const operations = await db.prepare(`
      SELECT COUNT(*) AS operation_count
      FROM challenge_financial_operations
      WHERE challenge_id = ?
    `).bind(challenge.id).first();

    if ((operations?.operation_count ?? 0) !== 0) {
      console.error(
        '[Challenge expiry] Pending financial operations require reconciliation:',
        challenge.id
      );
      summary.skipped++;
      continue;
    }

    await db.prepare(`
      UPDATE challenges
      SET status = 'completed',
          updated_at = ?
         WHERE id = ?
          AND status = 'open'
          AND moderation_status = 'approved'
          AND deleted_at IS NULL
          AND financial_status IN (
        AND pool_funded_minor = 0
    `).bind(nowISO(), challenge.id).run();

    summary.completed++;
    summary.processed++;
    continue;
  }

  // Settled/refunded records should not be silently
  // reprocessed. Any other financial state needs review.
  if (
    financialStatus === 'settled' ||
    financialStatus === 'refunded'
  ) {
    await db.prepare(`
      UPDATE challenges
      SET status = 'completed',
          updated_at = ?
      WHERE id = ?
        AND status = 'open'
        AND financial_status = ?
    `).bind(nowISO(), challenge.id, financialStatus).run();

    summary.completed++;
    summary.processed++;
    continue;
  }

  console.error(
    '[Challenge expiry] Financial state requires reconciliation:',
    challenge.id,
    financialStatus
  );
  summary.skipped++;
} catch (error) {
  console.error(
    '[Challenge expiry] Failed:',
    challenge.id,
    error?.message || error
  );
  summary.failed++;
}

}

console.log('[Challenge expiry] Summary:', summary);

return summary;
		}


export async function submitChallengeJudgingCorrection(
  challengeId,
  credential,
  body,
  db
) {
  const correctionType = body?.correction_type;
  const reason = typeof body?.reason === 'string'
    ? body.reason.trim()
    : '';

  if (!['score', 'result'].includes(correctionType)) {
    return { error: 'Choose score or result correction', status: 400 };
  }

  if (reason.length < 20 || reason.length > 3000) {
    return {
      error: 'Provide a correction reason between 20 and 3000 characters',
      status: 400,
    };
  }

  const evidence = Array.isArray(body?.evidence_urls)
    ? body.evidence_urls
    : [];

  if (
    evidence.length > 5 ||
    evidence.some(url =>
      typeof url !== 'string' ||
      url.length > 1000 ||
      !/^https:\/\/\S+$/i.test(url)
    )
  ) {
    return { error: 'Evidence must contain up to five valid HTTPS links', status: 400 };
  }

  const access = await getJudgingWorkspaceAccess(
    challengeId,
    credential,
    db
  );

  const userId = access.error
    ? await resolveUserId(credential, db)
    : access.userId;

  const challenge = await db.prepare(`
    SELECT id, creator_id, status
    FROM challenges
    WHERE id = ?
      AND deleted_at IS NULL
  `).bind(challengeId).first();

  if (!challenge) return { error: 'Challenge not found', status: 404 };

  if (challenge.status === 'completed' || challenge.status === 'cancelled') {
    return {
      error: 'Completed or cancelled challenges cannot use this correction process',
      status: 409,
    };
  }

  let requesterRole = null;
  let requesterJudgeId = null;
  let identityKey = null;

  if (!access.error) {
    requesterRole = access.role;
    requesterJudgeId = access.judge?.id || null;
    identityKey = access.identityKey;
  } else if (userId) {
    const participant = await db.prepare(`
      SELECT id
      FROM challenge_entries
      WHERE challenge_id = ?
        AND user_id = ?
    `).bind(challengeId, userId).first();

    if (!participant) {
      return {
        error: 'Only a participant, appointed judge or challenge creator can request a correction',
        status: 403,
      };
    }

    requesterRole = 'participant';
    identityKey = `user:${userId}`;
  } else {
    return access;
  }

  let targetEntryId = null;
  let targetScoreId = null;
  let originalValue;
  let proposedValue;

  if (correctionType === 'score') {
    targetScoreId = body?.score_id;
    const proposedScore = Number(body?.proposed_score);

    if (
      typeof targetScoreId !== 'string' ||
      !targetScoreId ||
      !Number.isFinite(proposedScore) ||
      proposedScore < 0 ||
      proposedScore > 100
    ) {
      return {
        error: 'A valid locked score ID and proposed score between 0 and 100 are required',
        status: 400,
      };
    }

    const approval = await db.prepare(`
      SELECT id
      FROM challenge_judging_result_approvals
      WHERE challenge_id = ?
    `).bind(challengeId).first();

    if (approval) {
      return {
        error: 'Score corrections must be approved before the creator approves official results. Submit a winner correction if the approved outcome is disputed.',
        status: 409,
      };
    }

    const score = await db.prepare(`
      SELECT id, entry_id, score_total, status
      FROM challenge_judge_scores
      WHERE id = ?
        AND challenge_id = ?
    `).bind(targetScoreId, challengeId).first();

    if (!score || score.status !== 'locked') {
      return { error: 'The specified locked judge score was not found', status: 404 };
    }

    targetEntryId = score.entry_id;
    originalValue = { score: Number(score.score_total) };
    proposedValue = { score: proposedScore };
  } else {
    const approval = await db.prepare(`
      SELECT winner_entry_id, winner_user_id
      FROM challenge_judging_result_approvals
      WHERE challenge_id = ?
    `).bind(challengeId).first();

    if (!approval) {
      return {
        error: 'There is no creator-approved result to correct',
        status: 409,
      };
    }

    const proposedEntryId = body?.proposed_winner_entry_id;

    if (
      typeof proposedEntryId !== 'string' ||
      !proposedEntryId ||
      proposedEntryId === approval.winner_entry_id
    ) {
      return { error: 'Choose a different proposed winner entry', status: 400 };
    }

    const proposedEntry = await db.prepare(`
      SELECT id, user_id
      FROM challenge_entries
      WHERE id = ?
        AND challenge_id = ?
        AND status = 'submitted'
    `).bind(proposedEntryId, challengeId).first();

    if (!proposedEntry) {
      return {
        error: 'The proposed winner must be an eligible submitted entry',
        status: 400,
      };
    }

    targetEntryId = approval.winner_entry_id;
    originalValue = {
      winner_entry_id: approval.winner_entry_id,
      winner_user_id: approval.winner_user_id,
    };
    proposedValue = {
      winner_entry_id: proposedEntry.id,
      winner_user_id: proposedEntry.user_id,
    };
  }

  const id = crypto.randomUUID();
  const now = nowISO();

  await db.prepare(`
    INSERT INTO challenge_judging_correction_cases (
      id,
      challenge_id,
      correction_type,
      target_entry_id,
      target_score_id,
      original_value_json,
      proposed_value_json,
      reason,
      evidence_urls_json,
      requested_by_user_id,
      requested_by_judge_id,
      requester_identity_key,
      status,
      created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
  `).bind(
    id,
    challengeId,
    correctionType,
    targetEntryId,
    targetScoreId,
    JSON.stringify(originalValue),
    JSON.stringify(proposedValue),
    reason,
    JSON.stringify(evidence),
    userId || null,
    requesterJudgeId,
    identityKey,
    now
  ).run();

  return {
    submitted: true,
    case_id: id,
    correction_type: correctionType,
    status: 'pending',
    message: 'Your correction request has been submitted for administrator review.',
  };
}


export async function getJudgingCorrectionQueue(db, status = 'pending') {
  const allowed = ['pending', 'approved', 'rejected', 'all'];

  if (!allowed.includes(status)) {
    return { error: 'Invalid correction status filter', status: 400 };
  }

  const filter = status === 'all' ? '' : 'WHERE c.status = ?';

  const result = await db.prepare(`
    SELECT
      c.*,
      ch.title AS challenge_title,
      requester.username AS requester_username
    FROM challenge_judging_correction_cases c
    JOIN challenges ch ON ch.id = c.challenge_id
    LEFT JOIN users requester ON requester.id = c.requested_by_user_id
    ${filter}
    ORDER BY
      CASE WHEN c.status = 'pending' THEN 0 ELSE 1 END,
      c.created_at ASC
    LIMIT 100
  `).bind(...(status === 'all' ? [] : [status])).all();

  return {
    cases: (result.results || []).map(item => ({
      ...item,
      original_value: JSON.parse(item.original_value_json),
      proposed_value: JSON.parse(item.proposed_value_json),
      evidence_urls: JSON.parse(item.evidence_urls_json || '[]'),
    })),
  };
}


export async function reviewJudgingCorrection(
  caseId,
  adminId,
  body,
  db
) {
  const decision = body?.decision;
  const reviewReason = typeof body?.review_reason === 'string'
    ? body.review_reason.trim()
    : '';

  if (!['approved', 'rejected'].includes(decision)) {
    return { error: 'Choose approved or rejected', status: 400 };
  }

  if (reviewReason.length < 20 || reviewReason.length > 3000) {
    return {
      error: 'Provide an administrator review reason between 20 and 3000 characters',
      status: 400,
    };
  }

  const correction = await db.prepare(`
    SELECT *
    FROM challenge_judging_correction_cases
    WHERE id = ?
  `).bind(caseId).first();

  if (!correction) return { error: 'Correction case not found', status: 404 };

  if (correction.status !== 'pending') {
    return { error: 'This correction case has already been reviewed', status: 409 };
  }

  const challenge = await db.prepare(`
    SELECT id, status, financial_status
    FROM challenges
    WHERE id = ?
  `).bind(correction.challenge_id).first();

    if (
    !challenge ||
    challenge.status === 'completed' ||
    challenge.status === 'cancelled' ||
    challenge.financial_status === 'settled'
  ) {
    return {
      error: 'The challenge has already been finalized or financially settled. Use the formal dispute and financial reconciliation process instead.',
      status: 409,
    };
  }

  const originalValue = JSON.parse(correction.original_value_json);
  const proposedValue = JSON.parse(correction.proposed_value_json);
  const now = nowISO();
  const decisionId = crypto.randomUUID();

  if (decision === 'approved') {
    if (correction.correction_type === 'score') {
      const approval = await db.prepare(`
        SELECT id
        FROM challenge_judging_result_approvals
        WHERE challenge_id = ?
      `).bind(correction.challenge_id).first();

      if (approval) {
        return {
          error: 'The creator has already approved official results. This score correction can no longer be applied.',
          status: 409,
        };
      }

      const score = await db.prepare(`
        SELECT id, entry_id, score_total, status
        FROM challenge_judge_scores
        WHERE id = ?
          AND challenge_id = ?
      `).bind(correction.target_score_id, correction.challenge_id).first();

      if (
        !score ||
        score.status !== 'locked' ||
        Number(score.score_total) !== Number(originalValue.score)
      ) {
        return {
          error: 'The original locked score no longer matches this request. Manual reconciliation is required.',
          status: 409,
        };
      }

      await db.batch([
        db.prepare(`
          INSERT INTO challenge_judging_correction_decisions (
            id, case_id, decision, reviewed_by_admin_id, review_reason, reviewed_at
          ) VALUES (?, ?, 'approved', ?, ?, ?)
        `).bind(decisionId, caseId, adminId, reviewReason, now),

        db.prepare(`
          INSERT INTO challenge_judging_score_amendments (
            id, case_id, challenge_id, entry_id, score_id,
            original_score, amended_score, approved_by_admin_id, approved_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(
          crypto.randomUUID(),
          caseId,
          correction.challenge_id,
          correction.target_entry_id,
          correction.target_score_id,
          originalValue.score,
          proposedValue.score,
          adminId,
          now
        ),

        db.prepare(`
          UPDATE challenge_judging_correction_cases
          SET status = 'approved'
          WHERE id = ? AND status = 'pending'
        `).bind(caseId),
      ]);
    } else {
      const approval = await db.prepare(`
        SELECT winner_entry_id, winner_user_id
        FROM challenge_judging_result_approvals
        WHERE challenge_id = ?
      `).bind(correction.challenge_id).first();

      if (
        !approval ||
        approval.winner_entry_id !== originalValue.winner_entry_id ||
        approval.winner_user_id !== originalValue.winner_user_id
      ) {
        return {
          error: 'The original approved winner no longer matches this request. Manual reconciliation is required.',
          status: 409,
        };
      }

      const proposedEntry = await db.prepare(`
        SELECT id, user_id
        FROM challenge_entries
        WHERE id = ?
          AND challenge_id = ?
          AND status = 'submitted'
      `).bind(
        proposedValue.winner_entry_id,
        correction.challenge_id
      ).first();

      if (!proposedEntry || proposedEntry.user_id !== proposedValue.winner_user_id) {
        return {
          error: 'The proposed winner is no longer eligible',
          status: 409,
        };
      }

      await db.batch([
        db.prepare(`
          INSERT INTO challenge_judging_correction_decisions (
            id, case_id, decision, reviewed_by_admin_id, review_reason, reviewed_at
          ) VALUES (?, ?, 'approved', ?, ?, ?)
        `).bind(decisionId, caseId, adminId, reviewReason, now),

        db.prepare(`
          INSERT INTO challenge_judging_result_amendments (
            id, case_id, challenge_id, original_winner_entry_id,
            amended_winner_entry_id, amended_winner_user_id,
            approved_by_admin_id, approved_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(
          crypto.randomUUID(),
          caseId,
          correction.challenge_id,
          originalValue.winner_entry_id,
          proposedValue.winner_entry_id,
          proposedValue.winner_user_id,
          adminId,
          now
        ),

        db.prepare(`
          UPDATE challenge_judging_correction_cases
          SET status = 'approved'
          WHERE id = ? AND status = 'pending'
        `).bind(caseId),
      ]);
    }
  } else {
    await db.batch([
      db.prepare(`
        INSERT INTO challenge_judging_correction_decisions (
          id, case_id, decision, reviewed_by_admin_id, review_reason, reviewed_at
        ) VALUES (?, ?, 'rejected', ?, ?, ?)
      `).bind(decisionId, caseId, adminId, reviewReason, now),

      db.prepare(`
        UPDATE challenge_judging_correction_cases
        SET status = 'rejected'
        WHERE id = ? AND status = 'pending'
      `).bind(caseId),
    ]);
  }

  return {
    reviewed: true,
    case_id: caseId,
    decision,
    reviewed_at: now,
  };
}


export async function getMyArenaRecognition(userId, db) {
  const { results = [] } = await db.prepare(`
    SELECT
      r.id,
      r.challenge_id,
      r.recognition_type,
      r.title,
      r.description,
      r.awarded_at,
      c.title AS challenge_title
    FROM arena_recognition_records r
    JOIN challenges c ON c.id = r.challenge_id
    WHERE r.user_id = ?
    ORDER BY r.awarded_at DESC, r.id DESC
    LIMIT 100
  `).bind(userId).all();

  return { records: results };
}


export async function getMyArenaHistory(userId, db, limit = 50, offset = 0) {
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
  const safeOffset = Math.max(0, Number(offset) || 0);

  const { results = [] } = await db.prepare(`
    SELECT
      c.id AS challenge_id,
      c.title AS challenge_title,
      c.primary_skill,
      c.status AS challenge_status,
      c.created_at,
      c.ends_at,
      c.creator_id,
      ce.status AS entry_status,
      ce.submitted_at,
      CASE
        WHEN c.creator_id = ? AND ce.user_id IS NOT NULL
          THEN 'creator_and_participant'
        WHEN c.creator_id = ?
          THEN 'creator'
        ELSE 'participant'
      END AS relationship,
      sr.best_place,
      sr.skills AS recorded_skills
    FROM challenges c
    LEFT JOIN challenge_entries ce
      ON ce.challenge_id = c.id
      AND ce.user_id = ?
    LEFT JOIN (
      SELECT
        challenge_id,
        user_id,
        MIN(place) AS best_place,
        GROUP_CONCAT(DISTINCT skill_key) AS skills
      FROM skill_competition_results
      GROUP BY challenge_id, user_id
    ) sr
      ON sr.challenge_id = c.id
      AND sr.user_id = ?
    WHERE c.status = 'completed'
      AND c.moderation_status = 'approved'
      AND c.deleted_at IS NULL
      AND (
        c.creator_id = ?
        OR ce.user_id IS NOT NULL
      )
    ORDER BY
      COALESCE(c.ends_at, c.created_at) DESC,
      c.id DESC
    LIMIT ? OFFSET ?
  `).bind(
    userId,
    userId,
    userId,
    userId,
    userId,
    safeLimit,
    safeOffset
  ).all();

  return {
    history: results,
    limit: safeLimit,
    offset: safeOffset,
  };
}

// ── MY ARENA ACTIVITIES ─────────────────────────────────────

export async function getMyArenaActivities(userId, db) {
  const { results: challenges = [] } = await db.prepare(`
    SELECT
      c.id,
      c.title,
      c.description,
      c.primary_skill,
      c.challenge_type,
      c.category,
      c.status,
      c.moderation_status,
      c.funding_status,
      c.currency_code,
      c.pool_funded_minor,
      c.created_at,
      c.starts_at,
      c.ends_at,
      c.creator_id,

      ce.status AS entry_status,
      ce.submitted_at,

      CASE
        WHEN c.creator_id = ? AND ce.user_id IS NOT NULL
          THEN 'creator_and_participant'
        WHEN c.creator_id = ?
          THEN 'creator'
        ELSE 'participant'
      END AS relationship,

      (
        SELECT COUNT(*)
        FROM challenge_entries count_entries
        WHERE count_entries.challenge_id = c.id
      ) AS participant_count

    FROM challenges c

    LEFT JOIN challenge_entries ce
      ON ce.challenge_id = c.id
      AND ce.user_id = ?

    WHERE c.deleted_at IS NULL
      AND (
        c.creator_id = ?
        OR ce.user_id IS NOT NULL
      )

    ORDER BY c.created_at DESC
    LIMIT 100
  `).bind(
    userId,
    userId,
    userId,
    userId
  ).all();

    const { results: duels = [] } = await db.prepare(`
    SELECT
      d.*,

      uc.username AS challenger_username,
      uc.avatar_url AS challenger_avatar_url,

      ut.username AS target_username,
      ut.avatar_url AS target_avatar_url,

      uw.username AS winner_username,

      CASE
        WHEN d.challenger_id = ? THEN 1
        ELSE 0
      END AS is_challenger,

      CASE
        WHEN d.target_id = ? THEN 1
        ELSE 0
      END AS is_opponent,

      CASE
        WHEN d.winner_id = ? THEN 1
        ELSE 0
      END AS is_winner,

      CASE
        WHEN d.winner_id IS NOT NULL
          AND d.winner_id != ?
        THEN 1
        ELSE 0
      END AS is_loser

    FROM duels d

    JOIN users uc
      ON uc.id = d.challenger_id

    JOIN users ut
      ON ut.id = d.target_id

    LEFT JOIN users uw
      ON uw.id = d.winner_id

    WHERE d.challenger_id = ?
       OR d.target_id = ?

    ORDER BY d.created_at DESC
    LIMIT 100
  `).bind(
    userId,
    userId,
    userId,
    userId,
    userId,
    userId
  ).all();

  return {
    challenges,
    duels,
    totals: {
      challenges: challenges.length,
      duels: duels.length,
    },
  };
}
