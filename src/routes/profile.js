import { requireAuth, optionalAuth } from '../middleware/auth.js';

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
  });

const IMAGE_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

function parseJSON(value, fallback) {
  try {
    const parsed = JSON.parse(value || '');
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function cleanText(value, maxLength) {
  if (typeof value !== 'string') return null;

  const result = value.trim();

  if (result.length > maxLength) return null;

  return result;
}

function cleanList(value, maximum = 20, maxLength = 40) {
  if (!Array.isArray(value)) return null;

  const result = [...new Set(
    value
      .filter(item => typeof item === 'string')
      .map(item => item.trim())
      .filter(Boolean)
      .map(item => item.slice(0, maxLength))
  )].slice(0, maximum);

  return result;
}

function validWebURL(value) {
  if (!value) return true;

  try {
    const url = new URL(value);

    return (
      url.protocol === 'https:' ||
      url.protocol === 'http:'
    );
  } catch {
    return false;
  }
}

async function resolveViewer(request, env, required = false) {
  const session = required
    ? await requireAuth(request, env)
    : await optionalAuth(request, env);

  if (session.error) {
    return {
      error: json({ error: session.error }, 401),
    };
  }

  if (!session.id) {
    return { id: null };
  }

  const user = await env.DB.prepare(`
    SELECT id, username, is_suspended
    FROM users
    WHERE clerk_id = ?
      AND account_deleted = 0
      AND deleted_at IS NULL
  `).bind(session.id).first();

  if (!user || user.is_suspended) {
    return required
      ? { error: json({ error: 'Account unavailable.' }, 403) }
      : { id: null };
  }

  return {
    id: user.id,
    username: user.username,
  };
}

async function getVisibleUser(db, username, viewerId) {
  const user = await db.prepare(`
        SELECT
      id,
      username,
      display_name,
      bio,
      avatar_url,
      account_type,
      league,
      aurum_score,
      hide_aurum_score,
      hide_league,
      profile_visibility,
      stealth_mode,
      is_verified,
      is_suspended,
      total_challenges_won,
      streak_current,
      total_tips_sent_cents,
      created_at
    FROM users
    WHERE username = ?
      AND account_deleted = 0
      AND deleted_at IS NULL
  `).bind(username).first();

  if (!user || user.is_suspended) return null;

  const isOwner = viewerId === user.id;
  const visibility = user.profile_visibility || 'members';

  if (!isOwner && user.stealth_mode) return null;
  if (!isOwner && visibility === 'private') return null;
  if (!isOwner && visibility === 'members' && !viewerId) return null;

  return {
    ...user,
    is_owner: isOwner,
  };
}

function profileMediaURL(id) {
  return id
    ? `/api/profile/media/${encodeURIComponent(id)}`
    : null;
}

async function profileDetails(db, userId) {
  return db.prepare(`
    SELECT *
    FROM user_profile_details
    WHERE user_id = ?
  `).bind(userId).first();
}

async function cleanupUnreferencedProfileMedia(env, mediaId, ownerId) {
  if (!mediaId || !env.AURUM_MEDIA) return;

  try {
    const asset = await env.DB.prepare(`
      SELECT object_key
      FROM profile_media_assets
      WHERE id = ?
        AND owner_id = ?
    `).bind(mediaId, ownerId).first();

    if (!asset) return;

    const references = await env.DB.prepare(`
      SELECT
        EXISTS (
          SELECT 1
          FROM user_profile_details
          WHERE user_id = ?
            AND (
              profile_photo_media_id = ?
              OR cover_media_id = ?
            )
        ) AS profile_reference,

        EXISTS (
          SELECT 1
          FROM portfolio_projects
          WHERE owner_id = ?
            AND cover_media_id = ?
        ) AS project_reference
    `).bind(
      ownerId,
      mediaId,
      mediaId,
      ownerId,
      mediaId
    ).first();

    if (
      references?.profile_reference ||
      references?.project_reference
    ) {
      return;
    }

    await env.AURUM_MEDIA.delete(asset.object_key);

    await env.DB.prepare(`
      DELETE FROM profile_media_assets
      WHERE id = ?
        AND owner_id = ?
    `).bind(mediaId, ownerId).run();

  } catch (error) {
    console.warn(
      'Profile media cleanup deferred:',
      mediaId,
      error
    );
  }
}

async function mediaFileIsValid(file, mimeType) {
  const bytes = new Uint8Array(
    await file.slice(0, 16).arrayBuffer()
  );

  if (mimeType === 'image/jpeg') {
    return bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff;
  }

  if (mimeType === 'image/png') {
    return bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47;
  }

  if (mimeType === 'image/webp') {
    return (
      String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
      String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP'
    );
  }

  return false;
}

async function getPortfolio(db, userId, includePrivate = false) {
  const query = includePrivate
    ? `
      SELECT *
      FROM portfolio_projects
      WHERE owner_id = ?
      ORDER BY sort_order ASC, created_at DESC
    `
    : `
      SELECT *
      FROM portfolio_projects
      WHERE owner_id = ?
        AND visibility = 'public'
      ORDER BY sort_order ASC, created_at DESC
    `;

  const { results } = await db.prepare(query)
    .bind(userId)
    .all();

  return results.map(project => ({
    id: project.id,
    title: project.title,
    summary: project.summary,
    description: project.description,
    role: project.role,
    technologies: parseJSON(project.technologies_json, []),
    project_url: project.project_url,
    repository_url: project.repository_url,
    outcome: project.outcome,
    started_on: project.started_on,
    completed_on: project.completed_on,
    visibility: project.visibility,
    sort_order: project.sort_order,
	  cover_media_id: project.cover_media_id,
    cover_image_url: profileMediaURL(project.cover_media_id),
    created_at: project.created_at,
  }));
}

async function publicProfile(pathUsername, request, env) {
  const viewer = await resolveViewer(request, env);

  if (viewer.error) return viewer.error;

  const user = await getVisibleUser(
    env.DB,
    pathUsername,
    viewer.id
  );

  if (!user) {
    return json({ error: 'Profile not found.' }, 404);
  }

    const details = await profileDetails(env.DB, user.id);

  const isOrganization = user.account_type === 'organization';

  const organization = isOrganization
    ? await env.DB.prepare(`
        SELECT
          legal_name,
          registration_number,
          country,
          industry,
          website_url,
          description,
          logo_url,
          cover_url,
          verification_status,
          verified_at
        FROM organization_profiles
        WHERE user_id = ?
      `).bind(user.id).first()
    : null;

    const { results: achievements } = isOrganization
    ? await env.DB.prepare(`
        SELECT
          id,
          achievement_key,
          title,
          description,
          category,
          awarded_at
        FROM organization_achievements
        WHERE user_id = ?
          AND visibility = 'public'
          AND revoked_at IS NULL
        ORDER BY awarded_at DESC
      `).bind(user.id).all()
    : await env.DB.prepare(`
        SELECT
          id,
          achievement_key,
          title,
          description,
          category,
          awarded_at
        FROM professional_achievements
        WHERE user_id = ?
          AND visibility = 'public'
          AND revoked_at IS NULL
        ORDER BY awarded_at DESC
      `).bind(user.id).all();

  const projects = await getPortfolio(
    env.DB,
    user.id,
    user.is_owner
  );

  const organizationVerified =
    isOrganization &&
    organization?.verification_status === 'verified';

  const profile = {
    username: user.username,

    display_name: isOrganization
      ? organization?.legal_name || user.display_name
      : user.display_name,

    bio: isOrganization
      ? organization?.description || user.bio
      : user.bio,

    account_type: user.account_type || 'individual',

    organization: isOrganization && organization
      ? {
          legal_name: organization.legal_name,
          registration_number: organization.registration_number,
          country: organization.country,
          industry: organization.industry,
          website_url: organization.website_url,
          description: organization.description,
          logo_url: organization.logo_url,
          cover_url: organization.cover_url,
          verification_status: organization.verification_status,
          verified_at: organization.verified_at,
        }
      : null,

    headline: details?.headline || null,

    location: isOrganization
      ? organization?.country || null
      : details?.location || null,

    skills: parseJSON(details?.skills_json, []),
    interests: parseJSON(details?.interests_json, []),
    social_links: parseJSON(details?.social_links_json, {}),

    website_url: isOrganization
      ? organization?.website_url || null
      : details?.website_url || null,

    profile_photo_url: isOrganization
      ? organization?.logo_url || null
      : (
          user.is_owner || details?.profile_photo_visible !== 0
            ? profileMediaURL(details?.profile_photo_media_id)
            : null
        ),

    cover_image_url: isOrganization
      ? organization?.cover_url || null
      : profileMediaURL(details?.cover_media_id),

    profile_photo_media_id:
      details?.profile_photo_media_id || null,

    cover_media_id:
      details?.cover_media_id || null,

    profile_photo_visible:
      details?.profile_photo_visible !== 0,

    profile_visibility:
      user.profile_visibility || 'members',

    verified: !!user.is_verified,

    organization_verified: organizationVerified,

    aurum_score: user.hide_aurum_score
      ? null
      : user.aurum_score,

    league: user.hide_league
      ? null
      : user.league,

    challenge_wins: user.total_challenges_won || 0,

    streak: user.streak_current || 0,

    total_tips_given:
      (user.total_tips_sent_cents || 0) / 100,

    member_since: user.created_at,

        achievements: achievements || [],

    projects,

    is_owner: user.is_owner,
  };

  return json({ profile });
}

async function updateProfile(request, env) {
  const viewer = await resolveViewer(request, env, true);
  if (viewer.error) return viewer.error;

  let body;

  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid request body.' }, 400);
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return json({ error: 'Invalid request body.' }, 400);
  }

  const allowedText = {
    headline: 120,
    location: 100,
    website_url: 2048,
  };

  const values = {};

  for (const [field, maximum] of Object.entries(allowedText)) {
    if (body[field] === undefined) continue;

    const value = cleanText(body[field], maximum);

    if (value === null) {
      return json({ error: `Invalid ${field}.` }, 400);
    }

    values[field] = value || null;
  }

  if (values.website_url && !validWebURL(values.website_url)) {
    return json({
      error: 'Website URL must use HTTP or HTTPS.',
    }, 400);
  }

  for (const field of ['skills', 'interests']) {
    if (body[field] === undefined) continue;

    const cleaned = cleanList(body[field], 20, 40);

    if (!cleaned) {
      return json({ error: `Invalid ${field} list.` }, 400);
    }

    values[`${field}_json`] = JSON.stringify(cleaned);
  }

  if (body.social_links !== undefined) {
    const links = body.social_links;

    if (!links || typeof links !== 'object' || Array.isArray(links)) {
      return json({ error: 'Invalid professional links.' }, 400);
    }

    const cleanLinks = {};

    for (const key of [
      'linkedin',
      'github',
      'x',
      'instagram',
      'website',
    ]) {
      const value = links[key];

      if (!value) continue;

      if (
        typeof value !== 'string' ||
        value.length > 2048 ||
        !validWebURL(value)
      ) {
        return json({ error: `Invalid ${key} link.` }, 400);
      }

      cleanLinks[key] = value.trim();
    }

    values.social_links_json = JSON.stringify(cleanLinks);
  }

  if (body.profile_photo_visible !== undefined) {
    if (typeof body.profile_photo_visible !== 'boolean') {
      return json({
        error: 'Photo visibility must be a boolean.',
      }, 400);
    }

    values.profile_photo_visible = body.profile_photo_visible ? 1 : 0;
  }

  // Only media owned by this member and uploaded for the correct
  // purpose can become a profile photo or cover image.
  for (const [field, purpose] of [
    ['profile_photo_media_id', 'photo'],
    ['cover_media_id', 'cover'],
  ]) {
    if (body[field] === undefined) continue;

    const mediaId = body[field] || null;

    if (mediaId !== null) {
      const media = await env.DB.prepare(`
        SELECT id
        FROM profile_media_assets
        WHERE id = ?
          AND owner_id = ?
          AND purpose = ?
      `).bind(mediaId, viewer.id, purpose).first();

      if (!media) {
        return json({
          error: `Invalid ${field.replaceAll('_', ' ')}.`,
        }, 400);
      }
    }

    values[field] = mediaId;
  }

  const now = new Date().toISOString();
  const current = await profileDetails(env.DB, viewer.id);

  const merged = {
    headline: current?.headline || null,
    location: current?.location || null,
    website_url: current?.website_url || null,
    skills_json: current?.skills_json || '[]',
    interests_json: current?.interests_json || '[]',
    social_links_json: current?.social_links_json || '{}',
    profile_photo_media_id: current?.profile_photo_media_id || null,
    cover_media_id: current?.cover_media_id || null,
    profile_photo_visible: current?.profile_photo_visible ?? 1,
    ...values,
  };

  await env.DB.prepare(`
    INSERT INTO user_profile_details (
      user_id,
      headline,
      location,
      website_url,
      skills_json,
      interests_json,
      social_links_json,
      profile_photo_media_id,
      cover_media_id,
      profile_photo_visible,
      created_at,
      updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      headline = excluded.headline,
      location = excluded.location,
      website_url = excluded.website_url,
      skills_json = excluded.skills_json,
      interests_json = excluded.interests_json,
      social_links_json = excluded.social_links_json,
      profile_photo_media_id = excluded.profile_photo_media_id,
      cover_media_id = excluded.cover_media_id,
      profile_photo_visible = excluded.profile_photo_visible,
      updated_at = excluded.updated_at
  `).bind(
    viewer.id,
    merged.headline,
    merged.location,
    merged.website_url,
    merged.skills_json,
    merged.interests_json,
    merged.social_links_json,
    merged.profile_photo_media_id,
    merged.cover_media_id,
    merged.profile_photo_visible,
    now,
    now
    ).run();

  const replacedMediaIds = [
    current?.profile_photo_media_id !== merged.profile_photo_media_id
      ? current?.profile_photo_media_id
      : null,

    current?.cover_media_id !== merged.cover_media_id
      ? current?.cover_media_id
      : null,
  ].filter(Boolean);

  for (const mediaId of replacedMediaIds) {
    await cleanupUnreferencedProfileMedia(
      env,
      mediaId,
      viewer.id
    );
  }

  return json({ success: true });
	  }

async function uploadProfileMedia(request, env) {
  const viewer = await resolveViewer(request, env, true);

  if (viewer.error) return viewer.error;

  const bucket = env.AURUM_MEDIA;

  if (!bucket) {
    return json({ error: 'Media storage unavailable.' }, 503);
  }

  let form;

  try {
    form = await request.formData();
  } catch {
    return json({ error: 'Invalid upload request.' }, 400);
  }

  const file = form.get('file');
  const purpose = form.get('purpose');

  if (!file || typeof file.arrayBuffer !== 'function') {
    return json({ error: 'Select an image to upload.' }, 400);
  }

  if (!['photo', 'cover', 'project'].includes(purpose)) {
    return json({ error: 'Invalid image purpose.' }, 400);
  }

  if (!IMAGE_TYPES[file.type]) {
    return json({
      error: 'Only JPEG, PNG and WebP images are supported.',
    }, 400);
  }

  if (file.size <= 0 || file.size > MAX_IMAGE_BYTES) {
    return json({
      error: 'Images must be larger than 0 bytes and no larger than 8 MB.',
    }, 400);
  }

  const validImage = await mediaFileIsValid(file, file.type);

  if (!validImage) {
    return json({
      error: 'The uploaded file is not a valid image.',
    }, 400);
  }

  const id = crypto.randomUUID();
  const extension = IMAGE_TYPES[file.type];

  const objectKey =
    `profile/${viewer.id}/${purpose}/${id}.${extension}`;

  const now = new Date().toISOString();

  try {
    await bucket.put(objectKey, file, {
      httpMetadata: {
        contentType: file.type,
        cacheControl: 'private, no-store',
      },
      customMetadata: {
        ownerId: viewer.id,
        purpose,
      },
    });

    try {
      await env.DB.prepare(`
        INSERT INTO profile_media_assets (
          id,
          owner_id,
          object_key,
          purpose,
          mime_type,
          size_bytes,
          created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).bind(
        id,
        viewer.id,
        objectKey,
        purpose,
        file.type,
        file.size,
        now
      ).run();
    } catch (error) {
      await bucket.delete(objectKey).catch(() => {});
      throw error;
    }

    return json({
      success: true,
      asset: {
        id,
        purpose,
        mime_type: file.type,
        size_bytes: file.size,
        media_url: profileMediaURL(id),
      },
    }, 201);

  } catch (error) {
    console.error('Profile media upload failed:', error);

    return json({
      error: 'Unable to upload this image. Please try again.',
    }, 500);
  }
}

async function serveProfileMedia(id, request, env) {
  const bucket = env.AURUM_MEDIA;

  if (!bucket) {
    return json({ error: 'Media storage unavailable.' }, 503);
  }

  const asset = await env.DB.prepare(`
    SELECT *
    FROM profile_media_assets
    WHERE id = ?
  `).bind(id).first();

  if (!asset) {
    return json({ error: 'Image not found.' }, 404);
  }

  const viewer = await resolveViewer(request, env);

  if (viewer.error) return viewer.error;

  const isOwner = viewer.id === asset.owner_id;

  if (!isOwner) {
    const user = await env.DB.prepare(`
      SELECT username, profile_visibility, stealth_mode, is_suspended
      FROM users
      WHERE id = ?
        AND account_deleted = 0
        AND deleted_at IS NULL
    `).bind(asset.owner_id).first();

    if (!user || user.is_suspended || user.stealth_mode) {
      return json({ error: 'Image not found.' }, 404);
    }

    const visibility = user.profile_visibility || 'members';

    if (visibility === 'private') {
      return json({ error: 'Image not found.' }, 404);
    }

    if (visibility === 'members' && !viewer.id) {
      return json({ error: 'Image not found.' }, 404);
    }

    const details = await profileDetails(env.DB, asset.owner_id);

    if (asset.purpose === 'photo' && details?.profile_photo_visible === 0) {
      return json({ error: 'Image not found.' }, 404);
    }

    if (asset.purpose === 'photo' &&
        details?.profile_photo_media_id !== asset.id) {
      return json({ error: 'Image not found.' }, 404);
    }

    if (asset.purpose === 'cover' &&
        details?.cover_media_id !== asset.id) {
      return json({ error: 'Image not found.' }, 404);
    }

    if (asset.purpose === 'project') {
      const project = await env.DB.prepare(`
        SELECT id
        FROM portfolio_projects
        WHERE owner_id = ?
          AND cover_media_id = ?
          AND visibility = 'public'
      `).bind(asset.owner_id, asset.id).first();

      if (!project) {
        return json({ error: 'Image not found.' }, 404);
      }
    }
  }

  const object = await bucket.get(asset.object_key);

  if (!object) {
    return json({ error: 'Image not found.' }, 404);
  }

  const headers = new Headers();

  object.writeHttpMetadata(headers);

  headers.set('Content-Type', asset.mime_type);
  headers.set('Cache-Control', 'private, no-store');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Content-Disposition', 'inline');

  return new Response(
    request.method === 'HEAD' ? null : object.body,
    {
      status: 200,
      headers,
    }
  );
}

async function deleteProfileMedia(id, request, env) {
  const viewer = await resolveViewer(request, env, true);

  if (viewer.error) return viewer.error;

  const asset = await env.DB.prepare(`
    SELECT *
    FROM profile_media_assets
    WHERE id = ?
      AND owner_id = ?
  `).bind(id, viewer.id).first();

  if (!asset) {
    return json({ error: 'Image not found.' }, 404);
  }

  const references = await env.DB.prepare(`
    SELECT
      EXISTS (
        SELECT 1 FROM user_profile_details
        WHERE profile_photo_media_id = ?
           OR cover_media_id = ?
      ) AS profile_reference,
      EXISTS (
        SELECT 1 FROM portfolio_projects
        WHERE cover_media_id = ?
      ) AS project_reference
  `).bind(id, id, id).first();

  if (references?.profile_reference || references?.project_reference) {
    return json({
      error: 'This image is still being used. Replace or remove it first.',
    }, 409);
  }

  try {
    await env.AURUM_MEDIA.delete(asset.object_key);

    await env.DB.prepare(`
      DELETE FROM profile_media_assets
      WHERE id = ?
        AND owner_id = ?
    `).bind(id, viewer.id).run();

    return json({ success: true });
  } catch {
    return json({ error: 'Could not remove this image.' }, 500);
  }
}

function validateProject(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return 'Invalid project details.';
  }

  if (
    typeof body.title !== 'string' ||
    !body.title.trim() ||
    body.title.trim().length > 100
  ) {
    return 'Project title is required and must be 100 characters or fewer.';
  }

  if (
    typeof body.summary !== 'string' ||
    !body.summary.trim() ||
    body.summary.trim().length > 240
  ) {
    return 'Project summary is required and must be 240 characters or fewer.';
  }

  for (const field of ['description', 'role', 'outcome']) {
    if (
      body[field] !== undefined &&
      body[field] !== null &&
      (typeof body[field] !== 'string' || body[field].length > 5000)
    ) {
      return `Invalid ${field}.`;
    }
  }

  if (
    body.project_url && !validWebURL(body.project_url)
  ) return 'Invalid project URL.';

  if (
    body.repository_url && !validWebURL(body.repository_url)
  ) return 'Invalid repository URL.';

  if (
    body.visibility !== undefined &&
    !['public', 'private'].includes(body.visibility)
  ) return 'Invalid project visibility.';

  if (
    body.technologies !== undefined &&
    !cleanList(body.technologies, 20, 40)
  ) return 'Invalid project technologies.';

  return null;
}

async function saveProject(request, env, projectId = null) {
  const viewer = await resolveViewer(request, env, true);

  if (viewer.error) return viewer.error;

  let body;

  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid project details.' }, 400);
  }

  const validation = validateProject(body);

  if (validation) {
    return json({ error: validation }, 400);
  }

  const coverId = body.cover_media_id || null;

  if (coverId) {
    const media = await env.DB.prepare(`
      SELECT id
      FROM profile_media_assets
      WHERE id = ?
        AND owner_id = ?
        AND purpose = 'project'
    `).bind(coverId, viewer.id).first();

    if (!media) {
      return json({ error: 'Project image not found.' }, 400);
    }
  }

  const technologies = cleanList(body.technologies || [], 20, 40);
  const now = new Date().toISOString();

  const fields = [
    body.title.trim(),
    body.summary.trim(),
    body.description?.trim() || null,
    body.role?.trim() || null,
    JSON.stringify(technologies),
    body.project_url?.trim() || null,
    body.repository_url?.trim() || null,
    body.outcome?.trim() || null,
    body.started_on || null,
    body.completed_on || null,
    body.visibility || 'public',
    Number.isInteger(body.sort_order) ? body.sort_order : 0,
    coverId,
  ];

  if (projectId) {
	      const existingProject = await env.DB.prepare(`
      SELECT cover_media_id
      FROM portfolio_projects
      WHERE id = ?
        AND owner_id = ?
    `).bind(projectId, viewer.id).first();

    if (!existingProject) {
      return json({ error: 'Project not found.' }, 404);
    }

    const previousCoverId = existingProject.cover_media_id;
    const result = await env.DB.prepare(`
      UPDATE portfolio_projects
      SET
        title = ?,
        summary = ?,
        description = ?,
        role = ?,
        technologies_json = ?,
        project_url = ?,
        repository_url = ?,
        outcome = ?,
        started_on = ?,
        completed_on = ?,
        visibility = ?,
        sort_order = ?,
        cover_media_id = ?,
        updated_at = ?
      WHERE id = ?
        AND owner_id = ?
    `).bind(
      ...fields,
      now,
      projectId,
      viewer.id
    ).run();

    if (!result.meta?.changes) {
      return json({ error: 'Project not found.' }, 404);
    }

        if (
      previousCoverId &&
      previousCoverId !== coverId
    ) {
      await cleanupUnreferencedProfileMedia(
        env,
        previousCoverId,
        viewer.id
      );
    }

    return json({ success: true, id: projectId });
  }

  const id = crypto.randomUUID();

  await env.DB.prepare(`
    INSERT INTO portfolio_projects (
      id,
      owner_id,
      title,
      summary,
      description,
      role,
      technologies_json,
      project_url,
      repository_url,
      outcome,
      started_on,
      completed_on,
      visibility,
      sort_order,
      cover_media_id,
      created_at,
      updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    viewer.id,
    ...fields,
    now,
    now
  ).run();

  return json({ success: true, id }, 201);
}

async function deleteProject(id, request, env) {
  const viewer = await resolveViewer(request, env, true);

  if (viewer.error) return viewer.error;

  const project = await env.DB.prepare(`
    SELECT cover_media_id
    FROM portfolio_projects
    WHERE id = ?
      AND owner_id = ?
  `).bind(id, viewer.id).first();

  if (!project) {
    return json({ error: 'Project not found.' }, 404);
  }

  const result = await env.DB.prepare(`
    DELETE FROM portfolio_projects
    WHERE id = ?
      AND owner_id = ?
  `).bind(id, viewer.id).run();

  if (!result.meta?.changes) {
    return json({ error: 'Project not found.' }, 404);
  }

  if (project.cover_media_id) {
    await cleanupUnreferencedProfileMedia(
      env,
      project.cover_media_id,
      viewer.id
    );
  }

  return json({ success: true });
}

export async function handleProfileRoutes(path, method, request, env) {
  if (path === '/api/users/me/profile' && method === 'GET') {
    const viewer = await resolveViewer(request, env, true);

    if (viewer.error) return viewer.error;

    const user = await env.DB.prepare(`
      SELECT username, display_name, bio
      FROM users
      WHERE id = ?
    `).bind(viewer.id).first();

    const details = await profileDetails(env.DB, viewer.id);

    return json({
      profile: {
        ...user,
        headline: details?.headline || '',
        location: details?.location || '',
        website_url: details?.website_url || '',
        skills: parseJSON(details?.skills_json, []),
        interests: parseJSON(details?.interests_json, []),
        social_links: parseJSON(details?.social_links_json, {}),
                profile_photo_url: profileMediaURL(
          details?.profile_photo_media_id
        ),

cover_image_url: profileMediaURL(details?.cover_media_id),

profile_photo_media_id:
  details?.profile_photo_media_id || null,

cover_media_id:
  details?.cover_media_id || null,

profile_photo_visible:
  details?.profile_photo_visible !== 0,

projects: await getPortfolio(env.DB, viewer.id, true),
      },
    });
  }

  if (path === '/api/users/me/profile' && method === 'PATCH') {
    return updateProfile(request, env);
  }

  if (path === '/api/profile/media' && method === 'POST') {
    return uploadProfileMedia(request, env);
  }

  const mediaMatch = path.match(/^\/api\/profile\/media\/([^/]+)$/);

  if (mediaMatch) {
    const id = decodeURIComponent(mediaMatch[1]);

    if (method === 'GET' || method === 'HEAD') {
      return serveProfileMedia(id, request, env);
    }

    if (method === 'DELETE') {
      return deleteProfileMedia(id, request, env);
    }
  }

  const publicMatch = path.match(/^\/api\/profiles\/([^/]+)$/);

  if (publicMatch && method === 'GET') {
    return publicProfile(
      decodeURIComponent(publicMatch[1]),
      request,
      env
    );
  }

  if (path === '/api/users/me/portfolio' && method === 'POST') {
    return saveProject(request, env);
  }

  const projectMatch = path.match(/^\/api\/users\/me\/portfolio\/([^/]+)$/);

  if (projectMatch) {
    const id = decodeURIComponent(projectMatch[1]);

    if (method === 'PATCH') {
      return saveProject(request, env, id);
    }

    if (method === 'DELETE') {
      return deleteProject(id, request, env);
    }
  }

  return null;
																}
