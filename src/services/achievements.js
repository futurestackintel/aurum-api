// ============================================================
// AURUM STAGE 8.2 — ACHIEVEMENT ENGINE
//
// Awards:
// - Completed Work milestones
// - Verified five-star Work reviews
// - Verified professional skills
//
// IMPORTANT:
// - No Aurum Score modifications.
// - No League modifications.
// - No duplicate Arena recognition.
// - All awards are idempotent.
// ============================================================

import { publishNotification } from './notificationPublisher.js';

const WORK_MILESTONES = [
  'first_completed_work',
  'work_completions_5',
  'work_completions_10',
];

const REVIEW_MILESTONES = [
  'first_five_star_review',
  'five_star_reviews_5',
];

const SKILL_MILESTONES = [
  'first_verified_skill',
  'verified_skills_5',
];

async function awardAchievement(
  userId,
  achievementKey,
  sourceType,
  db,
) {
  const definition = await db.prepare(`
    SELECT
      achievement_key,
      title,
      description,
      category
    FROM achievement_definitions
    WHERE achievement_key = ?
      AND is_active = 1
      AND is_legacy = 0
    LIMIT 1
  `).bind(achievementKey).first();

  if (!definition) return { awarded: false };

  const timestamp = new Date().toISOString();
  const achievementId = crypto.randomUUID();

  const result = await db.prepare(`
    INSERT OR IGNORE INTO professional_achievements (
      id,
      user_id,
      achievement_key,
      title,
      description,
      category,
      source_type,
      source_id,
      visibility,
      awarded_at,
      created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 'public', ?, ?)
  `).bind(
    achievementId,
    userId,
    definition.achievement_key,
    definition.title,
    definition.description,
    definition.category,
    sourceType,
    timestamp,
    timestamp,
  ).run();

  if (!Number(result.meta?.changes || 0)) {
    return { awarded: false };
  }

  try {
    await publishNotification(db, {
      recipientUserId: userId,
      type: 'achievement_awarded',
      title: `Achievement unlocked: ${definition.title}`,
      body: definition.description,
      actionUrl: '/?view=achievements',
      preference: 'achievement_awards',
      actorType: 'system',
      resourceType: 'professional_achievement',
      resourceId: achievementId,
      requestId: `achievement:${achievementId}`,
    });
  } catch (error) {
    console.error(
      '[achievement-notification]',
      error?.name || 'NotificationError',
    );
  }

  return {
    awarded: true,
    achievement_id: achievementId,
    achievement_key: achievementKey,
  };
}


async function awardMilestones(
  userId,
  total,
  milestones,
  sourceType,
  db,
) {
  const awarded = [];

  for (const milestone of milestones) {
    const definition = await db.prepare(`
      SELECT achievement_key
      FROM achievement_definitions
      WHERE achievement_key = ?
        AND is_active = 1
        AND is_legacy = 0
      LIMIT 1
    `).bind(milestone).first();

    if (!definition) continue;

    const threshold = {
      first_completed_work: 1,
      work_completions_5: 5,
      work_completions_10: 10,

      first_five_star_review: 1,
      five_star_reviews_5: 5,

      first_verified_skill: 1,
      verified_skills_5: 5,
    }[milestone];

    if (total < threshold) continue;

    const result = await awardAchievement(
      userId,
      milestone,
      sourceType,
      db,
    );

    if (result.awarded) {
      awarded.push(result);
    }
  }

  return awarded;
}


// ============================================================
// COMPLETED WORK
// Only genuine completed engagements count.
// ============================================================

export async function awardWorkCompletionAchievements(
  engagementId,
  db,
) {
  const engagement = await db.prepare(`
    SELECT
      id,
      provider_type,
      provider_user_id,
      provider_crew_id
    FROM work_engagements
    WHERE id = ?
      AND status = 'completed'
    LIMIT 1
  `).bind(engagementId).first();

  if (!engagement) return [];

  let userIds = [];

  if (
    engagement.provider_type === 'individual' &&
    engagement.provider_user_id
  ) {
    userIds = [engagement.provider_user_id];
  }

  if (
    engagement.provider_type === 'crew' &&
    engagement.provider_crew_id
  ) {
    const participants = await db.prepare(`
      SELECT DISTINCT p.user_id
      FROM work_engagement_participants p
      JOIN users u ON u.id = p.user_id
      WHERE p.engagement_id = ?
        AND p.status = 'accepted'
        AND u.account_deleted = 0
        AND u.deleted_at IS NULL
        AND u.is_suspended = 0
    `).bind(engagementId).all();

    userIds = (participants.results || []).map(row => row.user_id);
  }

  const awarded = [];

  for (const userId of userIds) {
    const activeUser = await db.prepare(`
      SELECT id
      FROM users
      WHERE id = ?
        AND account_deleted = 0
        AND deleted_at IS NULL
        AND is_suspended = 0
      LIMIT 1
    `).bind(userId).first();

    if (!activeUser) continue;

    const count = await db.prepare(`
      SELECT COUNT(*) AS total
      FROM work_engagements e
      WHERE e.status = 'completed'
        AND (
          (
            e.provider_type = 'individual'
            AND e.provider_user_id = ?
          )
          OR
          (
            e.provider_type = 'crew'
            AND EXISTS (
              SELECT 1
              FROM work_engagement_participants p
              WHERE p.engagement_id = e.id
                AND p.user_id = ?
                AND p.status = 'accepted'
            )
          )
        )
    `).bind(userId, userId).first();

    const results = await awardMilestones(
      userId,
      Number(count?.total || 0),
      WORK_MILESTONES,
      'work',
      db,
    );

    awarded.push(...results);
  }

  return awarded;
}


// ============================================================
// FIVE-STAR WORK REVIEWS
// Reviews are only created for completed engagements.
// ============================================================

export async function evaluateFiveStarReviewAchievements(
  userId,
  db,
) {
  const user = await db.prepare(`
    SELECT id
    FROM users
    WHERE id = ?
      AND account_deleted = 0
      AND deleted_at IS NULL
      AND is_suspended = 0
    LIMIT 1
  `).bind(userId).first();

  if (!user) return [];

  const count = await db.prepare(`
    SELECT COUNT(*) AS total
    FROM work_reviews
    WHERE reviewee_type = 'user'
      AND reviewee_user_id = ?
      AND rating = 5
  `).bind(userId).first();

  return awardMilestones(
    userId,
    Number(count?.total || 0),
    REVIEW_MILESTONES,
    'work',
    db,
  );
}


// ============================================================
// VERIFIED PROFESSIONAL SKILLS
// Only distinct admin-verified skills count.
// ============================================================

export async function evaluateVerifiedSkillAchievements(
  userId,
  db,
) {
  const user = await db.prepare(`
    SELECT id
    FROM users
    WHERE id = ?
      AND account_deleted = 0
      AND deleted_at IS NULL
      AND is_suspended = 0
    LIMIT 1
  `).bind(userId).first();

  if (!user) return [];

  const count = await db.prepare(`
    SELECT COUNT(DISTINCT skill_key) AS total
    FROM skill_evidence
    WHERE user_id = ?
      AND status = 'verified'
  `).bind(userId).first();

  return awardMilestones(
    userId,
    Number(count?.total || 0),
    SKILL_MILESTONES,
    'admin',
    db,
  );
                                          }
