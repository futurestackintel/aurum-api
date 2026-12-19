// ============================================================
// CREW PROFESSIONAL PROFILE SERVICE
// Public identity, portfolio and verified Work reputation.
// ============================================================
import {
  publishGeneralLedgerActivity,
} from './generalLedgerActivityPublisher.js';

function nowISO() {
  return new Date().toISOString();
}

function parseJSON(value, fallback = []) {
  try {
    return typeof value === 'string'
      ? JSON.parse(value)
      : (value ?? fallback);
  } catch {
    return fallback;
  }
}

function cleanText(value, maxLength, required = false) {
  if (typeof value !== 'string') return required ? null : null;

  const cleaned = value.trim();

  if (required && !cleaned) return null;
  if (cleaned.length > maxLength) return null;

  return cleaned || null;
}

function validURL(value) {
  if (!value) return null;

  try {
    const url = new URL(value);

    if (!['https:', 'http:'].includes(url.protocol)) {
      return undefined;
    }

    return url.toString();
  } catch {
    return undefined;
  }
}

function cleanList(value, maxItems = 12, maxLength = 60) {
  if (!Array.isArray(value)) return null;

  const items = value
    .filter(item => typeof item === 'string')
    .map(item => item.trim())
    .filter(Boolean)
    .slice(0, maxItems);

  if (items.some(item => item.length > maxLength)) {
    return null;
  }

  return [...new Set(items)];
}

async function resolveMember(crewId, clerkId, db) {
  const user = await db.prepare(`
    SELECT id
    FROM users
    WHERE clerk_id = ?
  `).bind(clerkId).first();

  if (!user) return { error: 'User not found' };

  const member = await db.prepare(`
    SELECT role
    FROM crew_members
    WHERE crew_id = ?
      AND user_id = ?
  `).bind(crewId, user.id).first();

  if (!member) {
    return { error: 'You are not a member of this Crew' };
  }

  return { user, member };
}

export async function getPublicCrewProfile(
  crewId,
  db,
  clerkId = null
) {
  const crew = await db.prepare(`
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
      c.name,
      c.description,
      c.member_count,
      c.created_at,
      c.recruitment_mode,
      p.tagline,
      p.logo_url,
      p.banner_url,
      p.website_url,
      p.location,
      p.expertise_json,
      p.services_json,
      p.is_public
        FROM crews c

    LEFT JOIN users creator
      ON creator.id = c.creator_id

    LEFT JOIN organization_profiles creator_org
      ON creator_org.user_id = creator.id

    LEFT JOIN crew_professional_profiles p
      ON p.crew_id = c.id
    WHERE c.id = ?
  `).bind(crewId).first();

  if (!crew) return { error: 'Crew not found' };

let viewerRole = null;

if (clerkId) {
  const viewerAccess = await resolveMember(crewId, clerkId, db);

  if (!viewerAccess.error) {
    viewerRole = viewerAccess.member.role;
  }
}

if (crew.is_public === 0) {
  if (
    !['captain', 'vice_captain'].includes(viewerRole)
  ) {
    return { error: 'This Crew profile is not public' };
  }
}
    if (!clerkId) {
      return { error: 'This Crew profile is not public' };
    }

    const access = await resolveMember(crewId, clerkId, db);

    if (
      access.error ||
      !['captain', 'vice_captain'].includes(access.member.role)
    ) {
      return { error: 'This Crew profile is not public' };
    }
	}

  const [projectsResult, membersResult, reputation, completed] =
    await Promise.all([
      db.prepare(`
        SELECT
          id,
          title,
          description,
          cover_image_url,
          project_url,
          technologies_json,
          outcome,
          created_at
        FROM crew_portfolio_projects
        WHERE crew_id = ?
        ORDER BY position ASC, created_at DESC
      `).bind(crewId).all(),

      db.prepare(`
        SELECT
          u.username,
          cm.role,
          cm.joined_at
        FROM crew_members cm
        JOIN users u ON u.id = cm.user_id
        WHERE cm.crew_id = ?
        ORDER BY
          CASE cm.role
            WHEN 'captain' THEN 0
            WHEN 'vice_captain' THEN 1
            ELSE 2
          END,
          cm.joined_at ASC
      `).bind(crewId).all(),

      db.prepare(`
        SELECT
          COUNT(*) AS review_count,
          ROUND(AVG(r.rating), 2) AS average_rating
        FROM work_reviews r
        JOIN work_engagements e
          ON e.id = r.engagement_id
        WHERE r.reviewee_type = 'crew'
          AND r.reviewee_crew_id = ?
          AND r.direction = 'client_to_provider'
          AND e.status = 'completed'
      `).bind(crewId).first(),

      db.prepare(`
        SELECT COUNT(*) AS completed_projects
        FROM work_engagements
        WHERE provider_type = 'crew'
          AND provider_crew_id = ?
          AND status = 'completed'
      `).bind(crewId).first(),
    ]);

  return {
    profile: {
      ...crew,
      expertise: parseJSON(crew.expertise_json),
      services: parseJSON(crew.services_json),
      projects: (projectsResult.results || []).map(project => ({
        ...project,
        technologies: parseJSON(project.technologies_json),
      })),
      members: membersResult.results || [],
      reputation: {
        completed_projects: Number(completed?.completed_projects || 0),
        review_count: Number(reputation?.review_count || 0),
        average_rating: reputation?.average_rating == null
          ? null
          : Number(reputation.average_rating),
		  viewer_role: viewerRole,
      },
    },
  };
}

export async function updateCrewProfessionalProfile(
  crewId,
  clerkId,
  body,
  db
) {
  const access = await resolveMember(crewId, clerkId, db);
  if (access.error) return access;

  if (!['captain', 'vice_captain'].includes(access.member.role)) {
    return {
      error: 'Only the Captain or Vice Captain can edit the professional profile',
    };
  }

  const tagline = cleanText(body.tagline, 160);
  const location = cleanText(body.location, 120);

  const logoUrl = validURL(body.logo_url);
  const bannerUrl = validURL(body.banner_url);
  const websiteUrl = validURL(body.website_url);

  if (
    logoUrl === undefined ||
    bannerUrl === undefined ||
    websiteUrl === undefined
  ) {
    return { error: 'Profile URLs must be valid HTTP or HTTPS URLs' };
  }

  const expertise = cleanList(body.expertise);
  const services = cleanList(body.services);

  if (!expertise || !services) {
    return {
      error: 'Expertise and services must be valid lists of short text values',
    };
  }

  if (
    typeof body.is_public !== 'undefined' &&
    typeof body.is_public !== 'boolean'
  ) {
    return { error: 'is_public must be a boolean' };
  }

  const isPublic = body.is_public === false ? 0 : 1;
  const now = nowISO();

  await db.prepare(`
    INSERT INTO crew_professional_profiles (
      crew_id,
      tagline,
      logo_url,
      banner_url,
      website_url,
      location,
      expertise_json,
      services_json,
      is_public,
      created_at,
      updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)

    ON CONFLICT(crew_id) DO UPDATE SET
      tagline = excluded.tagline,
      logo_url = excluded.logo_url,
      banner_url = excluded.banner_url,
      website_url = excluded.website_url,
      location = excluded.location,
      expertise_json = excluded.expertise_json,
      services_json = excluded.services_json,
      is_public = excluded.is_public,
      updated_at = excluded.updated_at
  `).bind(
    crewId,
    tagline,
    logoUrl,
    bannerUrl,
    websiteUrl,
    location,
    JSON.stringify(expertise),
    JSON.stringify(services),
    isPublic,
    now,
    now
  ).run();

  return {
    success: true,
    message: 'Professional Crew profile updated',
  };
}

export async function createCrewPortfolioProject(
  crewId,
  clerkId,
  body,
  db
) {
  const access = await resolveMember(crewId, clerkId, db);
  if (access.error) return access;

  if (!['captain', 'vice_captain'].includes(access.member.role)) {
    return {
      error: 'Only the Captain or Vice Captain can manage the Crew portfolio',
    };
  }

  const title = cleanText(body.title, 100, true);
  const description = cleanText(body.description, 3000, true);
  const outcome = cleanText(body.outcome, 500);

  if (!title || title.length < 2) {
    return { error: 'Project title must contain at least 2 characters' };
  }

  if (!description || description.length < 10) {
    return { error: 'Project description must contain at least 10 characters' };
  }

  const coverImage = validURL(body.cover_image_url);
  const projectUrl = validURL(body.project_url);

  if (coverImage === undefined || projectUrl === undefined) {
    return { error: 'Project URLs must be valid HTTP or HTTPS URLs' };
  }

  const technologies = cleanList(body.technologies, 15, 40);

  if (!technologies) {
    return { error: 'Technologies must be a valid list' };
  }

  const existing = await db.prepare(`
    SELECT COUNT(*) AS total
    FROM crew_portfolio_projects
    WHERE crew_id = ?
  `).bind(crewId).first();

  if (Number(existing?.total || 0) >= 50) {
    return { error: 'This Crew has reached its portfolio project limit' };
  }

  const id = crypto.randomUUID();
  const now = nowISO();

  await db.prepare(`
    INSERT INTO crew_portfolio_projects (
      id,
      crew_id,
      title,
      description,
      cover_image_url,
      project_url,
      technologies_json,
      outcome,
      created_at,
      updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    crewId,
    title,
    description,
    coverImage,
    projectUrl,
    JSON.stringify(technologies),
    outcome,
    now,
    now
  ).run();

    // Stage 7.4: share newly added projects from public Crew portfolios.
  const crewProfile = await db.prepare(`
    SELECT COALESCE(p.is_public, 1) AS is_public
    FROM crews c
    LEFT JOIN crew_professional_profiles p
      ON p.crew_id = c.id
    WHERE c.id = ?
  `).bind(crewId).first();

  if (crewProfile?.is_public === 1) {
    await publishGeneralLedgerActivity(db, {
      eventId: `gl:crew-project:${id}`,
      actorId: access.user.id,
      resourceType: 'crew_project',
      resourceId: id,
      activityType: 'crew',
      title: `New Crew Project: ${title}`,
      summary: description,
      metadata: {
        crewId,
      },
    });
  }

  return {
    success: true,
    project_id: id,
    message: 'Portfolio project added',
  };
}

export async function updateCrewPortfolioProject(
  projectId,
  clerkId,
  body,
  db
) {
  const project = await db.prepare(`
    SELECT crew_id
    FROM crew_portfolio_projects
    WHERE id = ?
  `).bind(projectId).first();

  if (!project) return { error: 'Portfolio project not found' };

  const access = await resolveMember(project.crew_id, clerkId, db);
  if (access.error) return access;

  if (!['captain', 'vice_captain'].includes(access.member.role)) {
    return { error: 'You cannot edit this Crew portfolio' };
  }

  const current = await db.prepare(`
    SELECT *
    FROM crew_portfolio_projects
    WHERE id = ?
  `).bind(projectId).first();

  const title = body.title === undefined
    ? current.title
    : cleanText(body.title, 100, true);

  const description = body.description === undefined
    ? current.description
    : cleanText(body.description, 3000, true);

  const outcome = body.outcome === undefined
    ? current.outcome
    : cleanText(body.outcome, 500);

  const coverImage = body.cover_image_url === undefined
    ? current.cover_image_url
    : validURL(body.cover_image_url);

  const projectUrl = body.project_url === undefined
    ? current.project_url
    : validURL(body.project_url);

  const technologies = body.technologies === undefined
    ? parseJSON(current.technologies_json)
    : cleanList(body.technologies, 15, 40);

  if (
    !title || title.length < 2 ||
    !description || description.length < 10 ||
    coverImage === undefined ||
    projectUrl === undefined ||
    !technologies
  ) {
    return { error: 'Please check the project details and URLs' };
  }

  await db.prepare(`
    UPDATE crew_portfolio_projects
    SET
      title = ?,
      description = ?,
      outcome = ?,
      cover_image_url = ?,
      project_url = ?,
      technologies_json = ?,
      updated_at = ?
    WHERE id = ?
  `).bind(
    title,
    description,
    outcome,
    coverImage,
    projectUrl,
    JSON.stringify(technologies),
    nowISO(),
    projectId
  ).run();

  return { success: true, message: 'Portfolio project updated' };
}

export async function deleteCrewPortfolioProject(
  projectId,
  clerkId,
  db
) {
  const project = await db.prepare(`
    SELECT crew_id
    FROM crew_portfolio_projects
    WHERE id = ?
  `).bind(projectId).first();

  if (!project) return { error: 'Portfolio project not found' };

  const access = await resolveMember(project.crew_id, clerkId, db);
  if (access.error) return access;

  if (!['captain', 'vice_captain'].includes(access.member.role)) {
    return { error: 'You cannot delete this Crew portfolio project' };
  }

  await db.prepare(`
    DELETE FROM crew_portfolio_projects
    WHERE id = ?
  `).bind(projectId).run();

  return { success: true, message: 'Portfolio project deleted' };
        }
