import {
  evaluateVerifiedSkillAchievements,
} from './achievements.js';

function nowISO() {
  return new Date().toISOString();
}

export function normalizeSkill(value) {
  if (typeof value !== 'string') return null;

  const name = value.trim().replace(/\s+/g, ' ');

  if (!name || name.length > 80) return null;

  const key = name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

  if (!key || key.length > 80) return null;

  return { key, name };
}

async function resolveUserId(clerkId, db) {
  const user = await db.prepare(`
    SELECT id
    FROM users
        WHERE clerk_id = ?
      AND account_deleted = 0
      AND deleted_at IS NULL
      AND is_suspended = 0
  `).bind(clerkId).first();

  return user?.id ?? null;
}

export async function recordSkillCompetitionResults(
  challenge,
  rankedEntries,
  awardedAt,
  db
) {
  const skills = new Map();

  const primary = normalizeSkill(challenge.primary_skill);

  if (primary) {
    skills.set(primary.key, primary);
  }

  let tags = [];

  try {
    tags = JSON.parse(challenge.skill_tags || '[]');
  } catch {
    tags = [];
  }

  if (Array.isArray(tags)) {
    for (const tag of tags) {
      const skill = normalizeSkill(tag);

      if (skill) {
        skills.set(skill.key, skill);
      }
    }
  }

  if (!skills.size || !Array.isArray(rankedEntries)) {
    return { recorded: 0 };
  }

  let recorded = 0;

  for (const [index, entry] of rankedEntries.entries()) {
    if (!entry?.user_id) continue;

    const place = index + 1;

    for (const skill of skills.values()) {
      const result = await db.prepare(`
        INSERT OR IGNORE INTO skill_competition_results (
          id,
          challenge_id,
          user_id,
          skill_key,
          skill_name,
          place,
          final_score,
          awarded_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        crypto.randomUUID(),
        challenge.id,
        entry.user_id,
        skill.key,
        skill.name,
        place,
        Number.isFinite(Number(entry.final_score))
          ? Number(entry.final_score)
          : null,
        awardedAt
      ).run();

      recorded += result.meta?.changes ?? 0;
    }
  }

  return { recorded };
}

export async function submitSkillEvidence(
  clerkId,
  body,
  db
) {
  const userId = await resolveUserId(clerkId, db);

  if (!userId) {
    return { error: 'User not found', status: 404 };
  }

  const skill = normalizeSkill(body?.skill);
  const evidenceType = body?.evidence_type;
  const title = typeof body?.title === 'string'
    ? body.title.trim()
    : '';
  const evidenceUrl = typeof body?.evidence_url === 'string'
    ? body.evidence_url.trim()
    : '';
  const description = typeof body?.description === 'string'
    ? body.description.trim()
    : '';

  if (!skill) {
    return { error: 'Provide a valid skill name', status: 400 };
  }

  if (!['work_sample', 'credential'].includes(evidenceType)) {
    return {
      error: 'Evidence type must be work_sample or credential',
      status: 400,
    };
  }

  if (title.length < 3 || title.length > 120) {
    return {
      error: 'Evidence title must be between 3 and 120 characters',
      status: 400,
    };
  }

  if (evidenceUrl.length > 1000) {
    return { error: 'Evidence URL is too long', status: 400 };
  }

  let parsedUrl;

  try {
    parsedUrl = new URL(evidenceUrl);
  } catch {
    return { error: 'Provide a valid evidence URL', status: 400 };
  }

  if (parsedUrl.protocol !== 'https:') {
    return {
      error: 'Evidence links must use HTTPS',
      status: 400,
    };
  }

  if (description.length > 1000) {
    return {
      error: 'Description cannot exceed 1,000 characters',
      status: 400,
    };
  }

  const id = crypto.randomUUID();

  await db.prepare(`
    INSERT INTO skill_evidence (
      id,
      user_id,
      skill_key,
      skill_name,
      evidence_type,
      title,
      evidence_url,
      description,
      status,
      submitted_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
  `).bind(
    id,
    userId,
    skill.key,
    skill.name,
    evidenceType,
    title,
    parsedUrl.toString(),
    description || null,
    nowISO()
  ).run();

  return {
    success: true,
    evidence_id: id,
    status: 'pending',
    message: 'Your skill evidence has been submitted for review.',
  };
}

export async function getSkillCategories(db) {
  const { results } = await db.prepare(`
    SELECT skill_key, MAX(skill_name) AS skill_name
    FROM (
      SELECT skill_key, skill_name
      FROM skill_competition_results

      UNION ALL

      SELECT skill_key, skill_name
      FROM skill_evidence
      WHERE status = 'verified'
    )
    GROUP BY skill_key
    ORDER BY skill_name COLLATE NOCASE ASC
  `).all();

  return { skills: results ?? [] };
}

export async function getSkillRankings(
  skillValue,
  db,
  limit = 50,
  offset = 0
) {
  const skill = normalizeSkill(skillValue);

  if (!skill) {
    return { error: 'A valid skill is required', status: 400 };
  }

  const { results } = await db.prepare(`
    WITH competition AS (
      SELECT
        user_id,
        SUM(CASE WHEN place = 1 THEN 1 ELSE 0 END) AS first_places,
        SUM(CASE WHEN place = 2 THEN 1 ELSE 0 END) AS second_places,
        SUM(CASE WHEN place = 3 THEN 1 ELSE 0 END) AS third_places
      FROM skill_competition_results
      WHERE skill_key = ?
      GROUP BY user_id
    ),

    evidence AS (
      SELECT
        user_id,
        SUM(
          CASE WHEN evidence_type = 'work_sample'
            THEN 1 ELSE 0 END
        ) AS verified_work,
        SUM(
          CASE WHEN evidence_type = 'credential'
            THEN 1 ELSE 0 END
        ) AS verified_credentials
      FROM skill_evidence
      WHERE skill_key = ?
        AND status = 'verified'
      GROUP BY user_id
    ),

    combined AS (
      SELECT
        u.id AS user_id,
u.username,
CASE
  WHEN COALESCE(upd.profile_photo_visible, 1) = 0 THEN NULL
  WHEN upd.profile_photo_media_id IS NULL THEN NULL
  ELSE '/api/profile/media/' || upd.profile_photo_media_id
END AS profile_photo_url,
        COALESCE(c.first_places, 0) AS first_places,
        COALESCE(c.second_places, 0) AS second_places,
        COALESCE(c.third_places, 0) AS third_places,
        COALESCE(e.verified_work, 0) AS verified_work,
        COALESCE(e.verified_credentials, 0) AS verified_credentials
      FROM users u
			LEFT JOIN user_profile_details upd
  ON upd.user_id = u.id
      LEFT JOIN competition c ON c.user_id = u.id
      LEFT JOIN evidence e ON e.user_id = u.id
            WHERE u.account_deleted = 0
        AND u.deleted_at IS NULL
        AND u.is_suspended = 0
        AND (
          c.user_id IS NOT NULL
          OR e.user_id IS NOT NULL
        )
    ),

    ranked AS (
      SELECT
        ROW_NUMBER() OVER (
          ORDER BY
            first_places DESC,
            second_places DESC,
            third_places DESC,
            verified_work DESC,
            verified_credentials DESC,
            user_id ASC
        ) AS rank,
        *
      FROM combined
    )

    SELECT *
    FROM ranked
    ORDER BY rank ASC
    LIMIT ? OFFSET ?
  `).bind(
    skill.key,
    skill.key,
    limit,
    offset
  ).all();

    const total = await db.prepare(`
    SELECT COUNT(*) AS total
    FROM users u
    WHERE u.account_deleted = 0
      AND u.deleted_at IS NULL
      AND u.is_suspended = 0
      AND (
        EXISTS (
          SELECT 1
          FROM skill_competition_results r
          WHERE r.user_id = u.id
            AND r.skill_key = ?
        )
        OR EXISTS (
          SELECT 1
          FROM skill_evidence e
          WHERE e.user_id = u.id
            AND e.skill_key = ?
            AND e.status = 'verified'
        )
      )
  `).bind(skill.key, skill.key).first();
  return {
    skill: skill.name,
    rankings: results ?? [],
    total: total?.total ?? 0,
    limit,
    offset,
    ranking_method: [
      'Official first-place results',
      'Official second-place results',
      'Official third-place results',
      'Verified practical work',
      'Verified credentials',
    ],
  };
}

export async function getSkillEvidenceQueue(
  db,
  status = 'pending',
  limit = 50,
  offset = 0
) {
  if (!['pending', 'verified', 'rejected'].includes(status)) {
    return { error: 'Invalid evidence status', status: 400 };
  }

  const { results } = await db.prepare(`
    SELECT
      e.*,
      u.username,
      u.avatar_url
    FROM skill_evidence e
    JOIN users u ON u.id = e.user_id
    WHERE e.status = ?
    ORDER BY e.submitted_at ASC, e.id ASC
    LIMIT ? OFFSET ?
  `).bind(status, limit, offset).all();

  const count = await db.prepare(`
    SELECT COUNT(*) AS total
    FROM skill_evidence
    WHERE status = ?
  `).bind(status).first();

  return {
    evidence: results ?? [],
    total: count?.total ?? 0,
    limit,
    offset,
  };
}

export async function reviewSkillEvidence(
  evidenceId,
  adminId,
  body,
  db
) {
  const decision = body?.decision;
  const reviewNote = typeof body?.review_note === 'string'
    ? body.review_note.trim()
    : '';

  if (!['verified', 'rejected'].includes(decision)) {
    return {
      error: 'Decision must be verified or rejected',
      status: 400,
    };
  }

  if (reviewNote.length > 1000) {
    return {
      error: 'Review note cannot exceed 1,000 characters',
      status: 400,
    };
  }

  const result = await db.prepare(`
    UPDATE skill_evidence
    SET
      status = ?,
      reviewed_at = ?,
      reviewed_by = ?,
      review_note = ?
    WHERE id = ?
      AND status = 'pending'
  `).bind(
    decision,
    nowISO(),
    adminId,
    reviewNote || null,
    evidenceId
  ).run();

  if (!result.meta?.changes) {
    return {
      error: 'Evidence was not found or has already been reviewed',
      status: 409,
    };
  }

	  // Stage 8.2: only approved skill evidence can unlock achievements.
  if (decision === 'verified') {
    const evidence = await db.prepare(`
      SELECT user_id
      FROM skill_evidence
      WHERE id = ?
      LIMIT 1
    `).bind(evidenceId).first();

    if (evidence) {
      try {
        await evaluateVerifiedSkillAchievements(
          evidence.user_id,
          db,
        );
      } catch (error) {
        console.error(
          '[skill-achievements]',
          error?.name || 'AchievementError',
        );
      }
    }
  }

  return {
    success: true,
    evidence_id: evidenceId,
    status: decision,
  };
}
