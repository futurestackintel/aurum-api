// ============================================================
// AURUM STAGE 8.2 — WEALTH PASSPORT ROUTES
//
// Credentials are not badges.
// Achievements are not credentials.
// Work reputation is based on completed Work reviews.
//
// Public data always respects profile visibility.
// Owner-only data includes pending and rejected credentials.
// Admin decisions are retained in review history.
// ============================================================

import {
  requireAuth,
  requireAdmin,
  optionalAuth,
} from '../middleware/auth.js';

import { publishNotification } from '../services/notificationPublisher.js';

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const now = () => new Date().toISOString();

function cleanString(value, min, max) {
  if (typeof value !== 'string') return null;

  const result = value.trim();

  if (result.length < min || result.length > max) return null;

  return result;
}

function validURL(value) {
  if (typeof value !== 'string' || value.length > 2048) {
    return false;
  }

  try {
    const url = new URL(value);

    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

function validDateOnly(value) {
  if (typeof value !== 'string') return false;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

async function getOwner(request, env) {
  const session = await requireAuth(request, env);

  if (session.error) {
    return { error: json({ error: session.error }, 401) };
  }

  const user = await env.DB.prepare(`
    SELECT id, username, is_suspended
    FROM users
    WHERE clerk_id = ?
      AND account_deleted = 0
      AND deleted_at IS NULL
    LIMIT 1
  `).bind(session.id).first();

  if (!user || user.is_suspended) {
    return { error: json({ error: 'User not found.' }, 404) };
  }

  return { user };
}

async function getPublicViewer(request, env) {
  const session = await optionalAuth(request, env);

  if (!session.id) return { id: null };

  const user = await env.DB.prepare(`
    SELECT id, is_suspended
    FROM users
    WHERE clerk_id = ?
      AND account_deleted = 0
      AND deleted_at IS NULL
    LIMIT 1
  `).bind(session.id).first();

  return {
    id: user && !user.is_suspended ? user.id : null,
  };
}

async function getVisiblePassportUser(username, viewerId, db) {
  const user = await db.prepare(`
    SELECT
      id,
      username,
      profile_visibility,
      stealth_mode,
      is_suspended
    FROM users
    WHERE username = ?
      AND account_deleted = 0
      AND deleted_at IS NULL
    LIMIT 1
  `).bind(username).first();

  if (!user || user.is_suspended) return null;

  const owner = viewerId === user.id;

  if (user.stealth_mode && !owner) return null;

  const visibility = user.profile_visibility || 'members';

  if (visibility === 'private' && !owner) return null;

  if (visibility === 'members' && !viewerId && !owner) {
    return null;
  }

  return { ...user, is_owner: owner };
}


// ============================================================
// CREDENTIALS — OWNER
// ============================================================

async function listMyCredentials(userId, db) {
  const { results } = await db.prepare(`
    SELECT
      c.id,
      c.credential_name,
      c.credential_type,
      c.issuing_organization,
      c.credential_reference,
      c.description,
      c.issued_on,
      c.expires_on,
      c.credential_url,
      c.status,
      c.visibility,
      c.submitted_at,
      c.reviewed_at,
      c.review_note,
      c.revoked_at,
      c.revocation_reason,
      c.created_at,
      c.updated_at
    FROM professional_credentials c
    WHERE c.user_id = ?
    ORDER BY c.created_at DESC
  `).bind(userId).all();

  for (const credential of results) {
    const evidence = await db.prepare(`
      SELECT
        id,
        evidence_type,
        evidence_url,
        description,
        submitted_at
      FROM credential_evidence
      WHERE credential_id = ?
      ORDER BY submitted_at ASC
    `).bind(credential.id).all();

    credential.evidence = evidence.results || [];
  }

  return results;
}

// ============================================================
// CREDENTIAL VISIBILITY
// Owners can publish only verified, valid credentials.
// ============================================================

async function updateCredentialVisibility(
  request,
  credentialId,
  user,
  env
) {
  let body;

  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid request body.' }, 400);
  }

  if (!['public', 'private'].includes(body.visibility)) {
    return json({ error: 'Invalid visibility setting.' }, 400);
  }

  const credential = await env.DB.prepare(`
    SELECT id, status, expires_on
    FROM professional_credentials
    WHERE id = ?
      AND user_id = ?
    LIMIT 1
  `).bind(credentialId, user.id).first();

  if (!credential) {
    return json({ error: 'Credential not found.' }, 404);
  }

  if (
    body.visibility === 'public' &&
    (
      credential.status !== 'verified' ||
      credential.expires_on &&
      credential.expires_on < new Date().toISOString().slice(0, 10)
    )
  ) {
    return json({
      error: 'Only verified, valid credentials can be made public.',
    }, 409);
  }

  await env.DB.prepare(`
    UPDATE professional_credentials
    SET visibility = ?,
        updated_at = ?
    WHERE id = ?
      AND user_id = ?
  `).bind(
    body.visibility,
    now(),
    credentialId,
    user.id
  ).run();

  return json({
    success: true,
    credential_id: credentialId,
    visibility: body.visibility,
  });
}

async function createCredential(request, user, env) {
  let body;

  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid request body.' }, 400);
  }

  const name = cleanString(body.credential_name, 2, 160);
  const issuer = cleanString(body.issuing_organization, 2, 180);
  const description = body.description == null
    ? null
    : cleanString(body.description, 0, 3000);

  const allowedTypes = [
    'academic',
    'professional',
    'technical',
    'industry',
    'licence',
    'other',
  ];

  if (!name || !issuer) {
    return json({
      error: 'Credential name and issuing organization are required.',
    }, 400);
  }

  if (!allowedTypes.includes(body.credential_type)) {
    return json({ error: 'Invalid credential type.' }, 400);
  }

  if (body.description != null && description === null) {
    return json({ error: 'Credential description is too long.' }, 400);
  }

  if (
    body.credential_reference != null &&
    (
      typeof body.credential_reference !== 'string' ||
      body.credential_reference.length > 160
    )
  ) {
    return json({ error: 'Invalid credential reference.' }, 400);
  }

  if (body.credential_url && !validURL(body.credential_url)) {
    return json({ error: 'Credential URL must be a valid HTTP or HTTPS URL.' }, 400);
  }

  if (body.issued_on && !validDateOnly(body.issued_on)) {
  return json({ error: 'Invalid issue date.' }, 400);
}

  if (body.expires_on && !validDateOnly(body.expires_on)) {
  return json({ error: 'Invalid expiry date.' }, 400);
  }
  if (
    body.issued_on &&
    body.expires_on &&
    body.expires_on < body.issued_on
  ) {
    return json({ error: 'Expiry date cannot precede issue date.' }, 400);
  }

  const id = crypto.randomUUID();
  const timestamp = now();

  await env.DB.prepare(`
    INSERT INTO professional_credentials (
      id,
      user_id,
      credential_name,
      credential_type,
      issuing_organization,
      credential_reference,
      description,
      issued_on,
      expires_on,
      credential_url,
      status,
      visibility,
      submitted_at,
      created_at,
      updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 'private', ?, ?, ?)
  `).bind(
    id,
    user.user.id,
    name,
    body.credential_type,
    issuer,
    body.credential_reference || null,
    description,
    body.issued_on || null,
    body.expires_on || null,
    body.credential_url || null,
    timestamp,
    timestamp,
    timestamp,
  ).run();

  return json({
    success: true,
    message: 'Credential submitted for verification.',
    credential_id: id,
    status: 'pending',
  }, 201);
}


// ============================================================
// CREDENTIAL EVIDENCE
// ============================================================

async function addCredentialEvidence(
  request,
  credentialId,
  user,
  env
) {
  let body;

  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid request body.' }, 400);
  }

  const credential = await env.DB.prepare(`
    SELECT id, status
    FROM professional_credentials
    WHERE id = ?
      AND user_id = ?
    LIMIT 1
  `).bind(credentialId, user.id).first();

  if (!credential) {
    return json({ error: 'Credential not found.' }, 404);
  }

  if (credential.status !== 'pending') {
    return json({
      error: 'Evidence can only be added while verification is pending.',
    }, 409);
  }

  const allowedEvidence = [
    'certificate',
    'issuer_verification',
    'portfolio',
    'document',
    'other',
  ];

  if (!allowedEvidence.includes(body.evidence_type)) {
    return json({ error: 'Invalid evidence type.' }, 400);
  }

  if (!validURL(body.evidence_url)) {
    return json({ error: 'A valid evidence URL is required.' }, 400);
  }

  const description = body.description == null
    ? null
    : cleanString(body.description, 0, 1000);

  if (body.description != null && description === null) {
    return json({ error: 'Evidence description is too long.' }, 400);
  }

  const count = await env.DB.prepare(`
    SELECT COUNT(*) AS total
    FROM credential_evidence
    WHERE credential_id = ?
  `).bind(credentialId).first();

  if ((count?.total || 0) >= 10) {
    return json({ error: 'A credential can have up to 10 evidence items.' }, 400);
  }

  await env.DB.prepare(`
    INSERT INTO credential_evidence (
      id,
      credential_id,
      evidence_type,
      evidence_url,
      description,
      submitted_at
    )
    VALUES (?, ?, ?, ?, ?, ?)
  `).bind(
    crypto.randomUUID(),
    credentialId,
    body.evidence_type,
    body.evidence_url,
    description,
    now(),
  ).run();

  return json({ success: true }, 201);
}


// ============================================================
// ACHIEVEMENTS — OWNER VIEW
// ============================================================

async function listMyAchievements(userId, db) {
  const { results } = await db.prepare(`
    SELECT
      id,
      achievement_key,
      title,
      description,
      category,
      source_type,
      source_id,
      visibility,
      awarded_at,
      revoked_at,
      revocation_reason
    FROM professional_achievements
    WHERE user_id = ?
    ORDER BY awarded_at DESC
  `).bind(userId).all();

  return results || [];
}

async function updateAchievementVisibility(
  request,
  achievementId,
  user,
  env
) {
  let body;

  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid request body.' }, 400);
  }

  if (!['public', 'private'].includes(body.visibility)) {
    return json({ error: 'Invalid visibility setting.' }, 400);
  }

  const achievement = await env.DB.prepare(`
    SELECT id, revoked_at
    FROM professional_achievements
    WHERE id = ?
      AND user_id = ?
    LIMIT 1
  `).bind(achievementId, user.id).first();

  if (!achievement) {
    return json({ error: 'Achievement not found.' }, 404);
  }

  if (body.visibility === 'public' && achievement.revoked_at) {
    return json({
      error: 'Revoked achievements cannot be made public.',
    }, 409);
  }

  await env.DB.prepare(`
    UPDATE professional_achievements
    SET visibility = ?
    WHERE id = ?
      AND user_id = ?
  `).bind(
    body.visibility,
    achievementId,
    user.id
  ).run();

  return json({
    success: true,
    achievement_id: achievementId,
    visibility: body.visibility,
  });
}
// ============================================================
// PUBLIC CREDENTIALS
// Only verified, public, unexpired, non-revoked records.
// ============================================================

async function listPublicCredentials(userId, db) {
  const { results } = await db.prepare(`
    SELECT
      id,
      credential_name,
      credential_type,
      issuing_organization,
      credential_reference,
      description,
      issued_on,
      expires_on,
      credential_url,
      reviewed_at
    FROM professional_credentials
    WHERE user_id = ?
      AND status = 'verified'
      AND visibility = 'public'
      AND revoked_at IS NULL
      AND (expires_on IS NULL OR expires_on >= date('now'))
    ORDER BY reviewed_at DESC
  `).bind(userId).all();

  return results || [];
}


// ============================================================
// PUBLIC ACHIEVEMENTS
// ============================================================

async function listPublicAchievements(userId, db) {
  const { results } = await db.prepare(`
    SELECT
      achievement_key,
      title,
      description,
      category,
      source_type,
      awarded_at
    FROM professional_achievements
    WHERE user_id = ?
      AND visibility = 'public'
      AND revoked_at IS NULL
    ORDER BY awarded_at DESC
  `).bind(userId).all();

  return results || [];
}


// ============================================================
// REPUTATION — VERIFIED WORK REVIEWS
//
// No engagement IDs, private Work details or reviewer IDs
// are returned from this public endpoint.
// Crew reviews are excluded from individual reputation.
// ============================================================

async function getPublicReputation(userId, db) {
  const summary = await db.prepare(`
    SELECT
      COUNT(*) AS review_count,
      ROUND(AVG(r.rating), 2) AS average_rating
    FROM work_reviews r
    JOIN work_engagements e
      ON e.id = r.engagement_id
    JOIN users reviewer
      ON reviewer.id = r.reviewer_user_id
    WHERE r.reviewee_type = 'user'
      AND r.reviewee_user_id = ?
      AND e.status = 'completed'
      AND reviewer.is_suspended = 0
      AND reviewer.account_deleted = 0
      AND reviewer.deleted_at IS NULL
  `).bind(userId).first();

  return {
    review_count: Number(summary?.review_count || 0),
    average_rating: summary?.average_rating == null
      ? null
      : Number(summary.average_rating),
  };
}

// ============================================================
// ADMIN — CREDENTIAL VERIFICATION QUEUE
// ============================================================

async function getCredentialQueue(status, db) {
  const allowed = ['pending', 'verified', 'rejected', 'revoked'];

  if (!allowed.includes(status)) {
    return { error: 'Invalid credential status.' };
  }

  const { results } = await db.prepare(`
    SELECT
      c.id,
      c.user_id,
      u.username,
      c.credential_name,
      c.credential_type,
      c.issuing_organization,
      c.credential_reference,
      c.description,
      c.issued_on,
      c.expires_on,
      c.credential_url,
      c.status,
      c.submitted_at
    FROM professional_credentials c
    JOIN users u ON u.id = c.user_id
    WHERE c.status = ?
    ORDER BY c.submitted_at ASC
    LIMIT 100
  `).bind(status).all();

  for (const credential of results) {
    const evidence = await db.prepare(`
      SELECT
        id,
        evidence_type,
        evidence_url,
        description,
        submitted_at
      FROM credential_evidence
      WHERE credential_id = ?
      ORDER BY submitted_at ASC
    `).bind(credential.id).all();

    credential.evidence = evidence.results || [];
  }

  return { credentials: results || [] };
}


// ============================================================
// ADMIN — REVIEW / REVOKE
// ============================================================
async function reviewCredential(
  credentialId,
  admin,
  body,
  env
) {
  // Resolve the Clerk administrator ID to AURUM's internal user ID.
  const reviewer = await env.DB.prepare(`
    SELECT id
    FROM users
    WHERE clerk_id = ?
      AND account_deleted = 0
      AND deleted_at IS NULL
      AND is_suspended = 0
    LIMIT 1
  `).bind(admin.id).first();

  if (!reviewer) {
    return {
      error: 'Administrator account could not be resolved.',
      status: 403,
    };
  }

  const decision = body.decision;

  if (!['verified', 'rejected', 'revoked'].includes(decision)) {
    return { error: 'Invalid verification decision.', status: 400 };
  }

  const note = cleanString(body.note || '', 0, 2000);

  if (body.note && note === null) {
    return { error: 'Review note is too long.', status: 400 };
  }

  if (decision === 'rejected' && (!note || note.length < 10)) {
    return {
      error: 'A rejection reason of at least 10 characters is required.',
      status: 400,
    };
  }

  if (decision === 'revoked' && (!note || note.length < 10)) {
    return {
      error: 'A revocation reason of at least 10 characters is required.',
      status: 400,
    };
  }

  const credential = await env.DB.prepare(`
    SELECT id, user_id, status, credential_name
    FROM professional_credentials
    WHERE id = ?
    LIMIT 1
  `).bind(credentialId).first();

  if (!credential) {
    return { error: 'Credential not found.', status: 404 };
  }

  if (
    decision === 'revoked' &&
    credential.status !== 'verified'
  ) {
    return {
      error: 'Only verified credentials can be revoked.',
      status: 409,
    };
  }

  if (
    decision !== 'revoked' &&
    credential.status !== 'pending'
  ) {
    return {
      error: 'This credential is no longer awaiting review.',
      status: 409,
    };
  }

  const timestamp = now();

  const statements = [
    env.DB.prepare(`
      UPDATE professional_credentials
      SET
        status = ?,
        reviewed_at = ?,
        reviewed_by = ?,
        review_note = ?,
        revoked_at = ?,
        revoked_by = ?,
        revocation_reason = ?,
        updated_at = ?
      WHERE id = ?
    `).bind(
      decision,
      timestamp,
      reviewer.id,
      note || null,
      decision === 'revoked' ? timestamp : null,
      decision === 'revoked' ? reviewer.id : null,
      decision === 'revoked' ? note : null,
      timestamp,
      credentialId,
    ),

    env.DB.prepare(`
      INSERT INTO credential_review_history (
        id,
        credential_id,
        reviewer_id,
        decision,
        decision_note,
        created_at
      )
      VALUES (?, ?, ?, ?, ?, ?)
    `).bind(
      crypto.randomUUID(),
      credentialId,
      reviewer.id,
      decision,
      note || null,
      timestamp,
    ),
  ];

  await env.DB.batch(statements);

  const notification = {
    recipientUserId: credential.user_id,
    type: decision === 'verified'
      ? 'credential_verified'
      : decision === 'rejected'
        ? 'credential_rejected'
        : 'credential_revoked',
    title: decision === 'verified'
      ? 'Credential verified'
      : decision === 'rejected'
        ? 'Credential review update'
        : 'Credential revoked',
    body: decision === 'verified'
      ? `${credential.credential_name} has been verified by AURUM.`
      : decision === 'rejected'
        ? `${credential.credential_name} was not approved. Review the reason in your Credentials Centre.`
        : `${credential.credential_name} has been revoked. Review the details in your Credentials Centre.`,
    actionUrl: '/?view=credentials',
    preference: 'credential_updates',
    actorType: 'platform_admin',
    actorId: reviewer.id,
    resourceType: 'professional_credential',
    resourceId: credentialId,
  };

  try {
    await publishNotification(env.DB, notification);
  } catch (error) {
    console.error('Credential notification failed:', error);
  }

  return { success: true, status: decision };
}

// ============================================================
// ADMIN — ACHIEVEMENT REVIEW AND REVOCATION
// ============================================================

async function getAchievementQueue(status, db) {
  if (!['active', 'revoked'].includes(status)) {
    return { error: 'Invalid achievement status.' };
  }

  const { results } = await db.prepare(`
    SELECT
      a.id,
      a.user_id,
      u.username,
      a.achievement_key,
      a.title,
      a.description,
      a.category,
      a.source_type,
      a.source_id,
      a.awarded_at,
      a.revoked_at,
      a.revocation_reason
    FROM professional_achievements a
    JOIN users u ON u.id = a.user_id
    WHERE ${
      status === 'active'
        ? 'a.revoked_at IS NULL'
        : 'a.revoked_at IS NOT NULL'
    }
    ORDER BY a.awarded_at DESC
    LIMIT 100
  `).all();

  return { achievements: results || [] };
}


async function revokeAchievement(
  achievementId,
  admin,
  body,
  env,
) {
  const reviewer = await env.DB.prepare(`
    SELECT id
    FROM users
    WHERE clerk_id = ?
      AND account_deleted = 0
      AND deleted_at IS NULL
      AND is_suspended = 0
    LIMIT 1
  `).bind(admin.id).first();

  if (!reviewer) {
    return {
      error: 'Administrator account could not be resolved.',
      status: 403,
    };
  }

  const note = cleanString(body.note || '', 10, 2000);

  if (!note) {
    return {
      error: 'A revocation reason of at least 10 characters is required.',
      status: 400,
    };
  }

  const achievement = await env.DB.prepare(`
    SELECT id, user_id, title, revoked_at
    FROM professional_achievements
    WHERE id = ?
    LIMIT 1
  `).bind(achievementId).first();

  if (!achievement) {
    return { error: 'Achievement not found.', status: 404 };
  }

  if (achievement.revoked_at) {
    return {
      error: 'This achievement has already been revoked.',
      status: 409,
    };
  }

  const timestamp = now();

  await env.DB.batch([
    env.DB.prepare(`
      UPDATE professional_achievements
      SET
        revoked_at = ?,
        revoked_by = ?,
        revocation_reason = ?
      WHERE id = ?
        AND revoked_at IS NULL
    `).bind(
      timestamp,
      reviewer.id,
      note,
      achievementId,
    ),

    env.DB.prepare(`
      INSERT INTO achievement_review_history (
        id,
        achievement_id,
        reviewer_id,
        decision,
        decision_note,
        created_at
      )
      SELECT ?, ?, ?, 'revoked', ?, ?
      WHERE EXISTS (
        SELECT 1
        FROM professional_achievements
        WHERE id = ?
          AND revoked_at = ?
          AND revoked_by = ?
      )
    `).bind(
      crypto.randomUUID(),
      achievementId,
      reviewer.id,
      note,
      timestamp,
      achievementId,
      timestamp,
      reviewer.id,
    ),
  ]);

  const revoked = await env.DB.prepare(`
    SELECT id
    FROM professional_achievements
    WHERE id = ?
      AND revoked_at = ?
      AND revoked_by = ?
  `).bind(
    achievementId,
    timestamp,
    reviewer.id,
  ).first();

  if (!revoked) {
    return {
      error: 'Achievement revocation could not be confirmed.',
      status: 409,
    };
  }

  try {
    await publishNotification(env.DB, {
      recipientUserId: achievement.user_id,
      type: 'achievement_awarded',
      title: 'Achievement review update',
      body: `Your ${achievement.title} achievement has been revoked. Reason: ${note}`,
      actionUrl: '/?view=achievements',
      preference: 'achievement_awards',
      actorType: 'platform_admin',
      actorId: reviewer.id,
      resourceType: 'professional_achievement',
      resourceId: achievementId,
    });
  } catch (error) {
    console.error(
      '[achievement-revocation-notification]',
      error?.name || 'NotificationError',
    );
  }

  return {
    success: true,
    achievement_id: achievementId,
    status: 'revoked',
  };
}

// ============================================================
// MAIN ROUTER
// ============================================================

export async function handlePassportRoutes(path, method, request, env) {
  const db = env.DB;
  // ----------------------------------------------------------
  // OWNER: GET CREDENTIALS
  // ----------------------------------------------------------

  if (path === '/api/credentials/me' && method === 'GET') {
    const owner = await getOwner(request, env);
    if (owner.error) return owner.error;

    const credentials = await listMyCredentials(owner.user.id, db);

    return json({ credentials });
  }

  // ----------------------------------------------------------
  // OWNER: SUBMIT CREDENTIAL
  // ----------------------------------------------------------

  if (path === '/api/credentials' && method === 'POST') {
    const owner = await getOwner(request, env);
    if (owner.error) return owner.error;

    return createCredential(request, owner, env);
  }

	  // ----------------------------------------------------------
  // OWNER: UPDATE CREDENTIAL VISIBILITY
  // ----------------------------------------------------------

  const visibilityMatch = path.match(
    /^\/api\/credentials\/([^/]+)\/visibility$/
  );

  if (visibilityMatch && method === 'PATCH') {
    const owner = await getOwner(request, env);
    if (owner.error) return owner.error;

    return updateCredentialVisibility(
      request,
      decodeURIComponent(visibilityMatch[1]),
      owner.user,
      env
    );
	}
	
  // ----------------------------------------------------------
  // OWNER: ADD EVIDENCE
  // ----------------------------------------------------------

  const evidenceMatch = path.match(
    /^\/api\/credentials\/([^/]+)\/evidence$/
  );

  if (evidenceMatch && method === 'POST') {
    const owner = await getOwner(request, env);
    if (owner.error) return owner.error;

    return addCredentialEvidence(
      request,
      decodeURIComponent(evidenceMatch[1]),
      owner.user,
      env
    );
  }

  // ----------------------------------------------------------
  // OWNER: ACHIEVEMENTS
  // ----------------------------------------------------------

  if (path === '/api/achievements/me' && method === 'GET') {
    const owner = await getOwner(request, env);
    if (owner.error) return owner.error;

    const achievements = await listMyAchievements(owner.user.id, db);

    return json({ achievements });
  }

	  const achievementVisibilityMatch = path.match(
    /^\/api\/achievements\/([^/]+)\/visibility$/
  );

  if (achievementVisibilityMatch && method === 'PATCH') {
    const owner = await getOwner(request, env);
    if (owner.error) return owner.error;

    return updateAchievementVisibility(
      request,
      decodeURIComponent(achievementVisibilityMatch[1]),
      owner.user,
      env
    );
  }
  // ----------------------------------------------------------
  // PUBLIC: CREDENTIALS / ACHIEVEMENTS / REPUTATION
  // ----------------------------------------------------------

  const publicMatch = path.match(
    /^\/api\/passport\/([^/]+)\/(credentials|achievements|reputation)$/
  );

  if (publicMatch && method === 'GET') {
    const viewer = await getPublicViewer(request, env);

    const username = decodeURIComponent(publicMatch[1]);
    const section = publicMatch[2];

    const user = await getVisiblePassportUser(
      username,
      viewer.id,
      db
    );

    if (!user) {
      return json({ error: 'User not found.' }, 404);
    }

    if (section === 'credentials') {
      const credentials = await listPublicCredentials(user.id, db);
      return json({ credentials });
    }

    if (section === 'achievements') {
      const achievements = await listPublicAchievements(user.id, db);
      return json({ achievements });
    }

    const reputation = await getPublicReputation(user.id, db);

    return json({ reputation });
  }

  // ----------------------------------------------------------
  // ADMIN: CREDENTIAL QUEUE
  // ----------------------------------------------------------

  if (path === '/api/admin/credentials' && method === 'GET') {
    const admin = await requireAdmin(request, env);
    if (admin.error) return json({ error: admin.error }, 403);

    const status = new URL(request.url).searchParams.get('status') || 'pending';
    const result = await getCredentialQueue(status, db);

    return result.error
      ? json({ error: result.error }, 400)
      : json(result);
  }

  // ----------------------------------------------------------
  // ADMIN: REVIEW CREDENTIAL
  // ----------------------------------------------------------

  const reviewMatch = path.match(
    /^\/api\/admin\/credentials\/([^/]+)\/review$/
  );

  if (reviewMatch && method === 'POST') {
    const admin = await requireAdmin(request, env);
    if (admin.error) return json({ error: admin.error }, 403);

    let body;

    try {
      body = await request.json();
    } catch {
      return json({ error: 'Invalid request body.' }, 400);
    }

    const result = await reviewCredential(
      decodeURIComponent(reviewMatch[1]),
      admin,
      body,
      env
    );

    return result.error
      ? json({ error: result.error }, result.status || 400)
      : json(result);
  }

	  // ----------------------------------------------------------
  // ADMIN: ACHIEVEMENT QUEUE
  // ----------------------------------------------------------

  if (path === '/api/admin/achievements' && method === 'GET') {
    const admin = await requireAdmin(request, env);
    if (admin.error) return json({ error: admin.error }, 403);

    const status =
      new URL(request.url).searchParams.get('status') || 'active';

    const result = await getAchievementQueue(status, db);

    return result.error
      ? json({ error: result.error }, 400)
      : json(result);
  }


  // ----------------------------------------------------------
  // ADMIN: REVOKE ACHIEVEMENT
  // ----------------------------------------------------------

  const achievementRevokeMatch = path.match(
    /^\/api\/admin\/achievements\/([^/]+)\/revoke$/
  );

  if (achievementRevokeMatch && method === 'POST') {
    const admin = await requireAdmin(request, env);
    if (admin.error) return json({ error: admin.error }, 403);

    let body;

    try {
      body = await request.json();
    } catch {
      return json({ error: 'Invalid request body.' }, 400);
    }

    const result = await revokeAchievement(
      decodeURIComponent(achievementRevokeMatch[1]),
      admin,
      body,
      env,
    );

    return result.error
      ? json({ error: result.error }, result.status || 400)
      : json(result);
  }

  return null;
    }
