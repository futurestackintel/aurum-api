import { requireAuth, optionalAuth } from '../middleware/auth.js';

const PLACEMENTS = new Set([
  'opening',
  'lower_third',
  'side_panel',
  'intermission',
  'scoreboard',
  'closing',
]);

const VIDEO_TYPES = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
};

const IMAGE_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_ASSETS_PER_SPONSORSHIP = 5;

function response(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
  });
}

async function resolveUser(clerkId, db) {
  return db.prepare(`
    SELECT id, username
    FROM users
    WHERE clerk_id = ?
      AND deleted_at IS NULL
  `).bind(clerkId).first();
}

async function recordEvent(
  db,
  assetId,
  challengeId,
  actorUserId,
  eventType,
  eventData = {}
) {
  await db.prepare(`
    INSERT INTO challenge_sponsor_asset_events (
      id,
      asset_id,
      challenge_id,
      actor_user_id,
      event_type,
      event_json,
      created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(
    crypto.randomUUID(),
    assetId,
    challengeId,
    actorUserId || null,
    eventType,
    JSON.stringify(eventData),
    new Date().toISOString()
  ).run();
}

function assetPayload(row) {
  return {
    id: row.id,
    challenge_id: row.challenge_id,
    sponsorship_id: row.sponsorship_id,
    sponsor_user_id: row.sponsor_user_id,
    sponsor_username: row.username || null,
    original_name: row.original_name,
    media_type: row.media_type,
    mime_type: row.mime_type,
    size_bytes: row.size_bytes,
    status: row.status,
    placements: JSON.parse(row.placement_json || '[]'),
    rejection_reason: row.rejection_reason || null,
    impression_count: row.impression_count,
    created_at: row.created_at,
    updated_at: row.updated_at,
    media_url: `/api/arena/sponsor-media/${encodeURIComponent(row.id)}`,
  };
}

async function getAsset(db, challengeId, assetId) {
  return db.prepare(`
    SELECT
      a.*,
      u.username
    FROM challenge_sponsor_assets a
    JOIN users u ON u.id = a.sponsor_user_id
    WHERE a.id = ?
      AND a.challenge_id = ?
  `).bind(assetId, challengeId).first();
}

async function validateImageOrVideo(file, mimeType, mediaType) {
  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());

  if (mediaType === 'image') {
    if (mimeType === 'image/jpeg') {
      return bytes[0] === 0xff && bytes[1] === 0xd8 &&
        bytes[2] === 0xff;
    }

    if (mimeType === 'image/png') {
      return bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47;
    }

    if (mimeType === 'image/webp') {
      return String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
        String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP';
    }
  }

  if (mediaType === 'video') {
    if (mimeType === 'video/webm') {
      return bytes[0] === 0x1a &&
        bytes[1] === 0x45 &&
        bytes[2] === 0xdf &&
        bytes[3] === 0xa3;
    }

    if (mimeType === 'video/mp4') {
      return String.fromCharCode(...bytes.slice(4, 8)) === 'ftyp';
    }
  }

  return false;
}

function allowedPlacements(value) {
  if (!Array.isArray(value) || value.length > PLACEMENTS.size) {
    throw new Error('Invalid sponsor placements');
  }

  const unique = [...new Set(value)];

  if (unique.some(item => !PLACEMENTS.has(item))) {
    throw new Error('Unsupported sponsor placement');
  }

  return unique;
}

async function uploadSponsorAsset(challengeId, request, env) {
  const contentType = request.headers.get('Content-Type') || '';
  const contentLength = Number(
    request.headers.get('Content-Length') || 0
  );

  const maximumRequestBytes = MAX_VIDEO_BYTES + 1024 * 1024;

  if (!contentType.toLowerCase().startsWith('multipart/form-data;')) {
    return response({ error: 'Multipart form upload required' }, 415);
  }

  if (
    !Number.isFinite(contentLength) ||
    contentLength <= 0 ||
    contentLength > maximumRequestBytes
  ) {
    return response({
      error: 'Upload request is missing a valid size or exceeds the upload limit',
    }, 413);
	}
	const auth = await requireAuth(request, env);

  if (auth.error) {
    return response({ error: auth.error }, 401);
  }

  if (!env.SPONSOR_MEDIA) {
    return response({ error: 'Sponsor media storage is unavailable' }, 503);
  }

  const db = env.DB;
  const user = await resolveUser(auth.id, db);

  if (!user) {
    return response({ error: 'User not found' }, 404);
  }

  const challenge = await db.prepare(`
    SELECT id, creator_id, status, moderation_status
    FROM challenges
    WHERE id = ?
      AND deleted_at IS NULL
  `).bind(challengeId).first();

  if (!challenge) {
    return response({ error: 'Challenge not found' }, 404);
  }

  if (
    challenge.moderation_status !== 'approved' ||
    !['draft', 'upcoming', 'open', 'live'].includes(challenge.status)
  ) {
    return response({
      error: 'Sponsor media cannot be uploaded for this Challenge',
    }, 409);
  }

  let form;

  try {
    form = await request.formData();
  } catch {
    return response({ error: 'Invalid multipart upload' }, 400);
  }

  const sponsorshipId = String(form.get('sponsorship_id') || '');
  const file = form.get('file');

  if (!sponsorshipId || !file || typeof file.arrayBuffer !== 'function') {
    return response({
      error: 'Sponsorship and media file are required',
    }, 400);
  }

  const sponsorship = await db.prepare(`
    SELECT id, sponsor_user_id, status
    FROM challenge_sponsorships
    WHERE id = ?
      AND challenge_id = ?
  `).bind(sponsorshipId, challengeId).first();

  if (
    !sponsorship ||
    sponsorship.status !== 'accepted' ||
    sponsorship.sponsor_user_id !== user.id
  ) {
    return response({
      error: 'You must have an accepted sponsorship to upload media',
    }, 403);
  }

  const mimeType = String(file.type || '').toLowerCase();

  const mediaType = VIDEO_TYPES[mimeType]
    ? 'video'
    : IMAGE_TYPES[mimeType]
      ? 'image'
      : null;

  if (!mediaType) {
    return response({
      error: 'Only MP4, WebM, JPEG, PNG and WebP files are supported',
    }, 415);
  }

  const maxBytes = mediaType === 'video'
    ? MAX_VIDEO_BYTES
    : MAX_IMAGE_BYTES;

  if (!file.size || file.size > maxBytes) {
    return response({
      error: mediaType === 'video'
        ? 'Video files must not exceed 100 MB'
        : 'Image files must not exceed 8 MB',
    }, 413);
  }

  if (!await validateImageOrVideo(file, mimeType, mediaType)) {
    return response({
      error: 'The uploaded file content does not match its declared type',
    }, 415);
  }

  const existing = await db.prepare(`
    SELECT COUNT(*) AS total
    FROM challenge_sponsor_assets
    WHERE sponsorship_id = ?
      AND status != 'removed'
  `).bind(sponsorshipId).first();

  if (Number(existing?.total || 0) >= MAX_ASSETS_PER_SPONSORSHIP) {
    return response({
      error: 'This sponsorship has reached its five-media upload limit',
    }, 409);
  }

  const id = crypto.randomUUID();
  const extension = VIDEO_TYPES[mimeType] || IMAGE_TYPES[mimeType];
  const objectKey = `challenges/${challengeId}/sponsors/${id}.${extension}`;
  const now = new Date().toISOString();

  try {
    await env.SPONSOR_MEDIA.put(objectKey, file.stream(), {
      httpMetadata: {
        contentType: mimeType,
        cacheControl: 'public, max-age=300',
      },
      customMetadata: {
        challengeId,
        sponsorshipId,
        assetId: id,
        mediaType,
      },
    });

    await db.prepare(`
      INSERT INTO challenge_sponsor_assets (
        id,
        challenge_id,
        sponsorship_id,
        sponsor_user_id,
        uploaded_by,
        object_key,
        original_name,
        mime_type,
        media_type,
        size_bytes,
        status,
        placement_json,
        created_at,
        updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', '[]', ?, ?)
    `).bind(
      id,
      challengeId,
      sponsorshipId,
      user.id,
      user.id,
      objectKey,
      String(file.name || 'sponsor-media').slice(0, 180),
      mimeType,
      mediaType,
      file.size,
      now,
      now
    ).run();

    await recordEvent(
      db,
      id,
      challengeId,
      user.id,
      'uploaded',
      { mediaType, sizeBytes: file.size }
    );

    return response({
      uploaded: true,
      asset_id: id,
      status: 'pending',
      message: 'Your media is awaiting Challenge creator approval.',
    }, 201);
  } catch (error) {
    await env.SPONSOR_MEDIA.delete(objectKey).catch(() => {});
    console.error('[sponsorMedia] Upload failed:', error);

    return response({
      error: 'Unable to save sponsor media',
    }, 500);
  }
}

async function listSponsorAssets(challengeId, request, env) {
  const db = env.DB;
  const viewer = await optionalAuth(request, env);

  if (viewer?.error) {
    return response({ error: viewer.error }, 401);
  }

  const challenge = await db.prepare(`
    SELECT creator_id
    FROM challenges
    WHERE id = ?
      AND deleted_at IS NULL
  `).bind(challengeId).first();

  if (!challenge) {
    return response({ error: 'Challenge not found' }, 404);
  }

  let viewerId = null;

  if (viewer?.id) {
    const user = await resolveUser(viewer.id, db);
    viewerId = user?.id || null;
  }

  const isCreator = viewerId === challenge.creator_id;

  const rows = await db.prepare(`
    SELECT
      a.*,
      u.username
    FROM challenge_sponsor_assets a
    JOIN users u ON u.id = a.sponsor_user_id
    WHERE a.challenge_id = ?
      AND (
        a.status = 'approved'
        OR (? = 1)
        OR a.sponsor_user_id = ?
      )
    ORDER BY
      CASE WHEN a.status = 'approved' THEN 0 ELSE 1 END,
      a.created_at DESC
  `).bind(
    challengeId,
    isCreator ? 1 : 0,
    viewerId || ''
  ).all();

  return response({
    assets: (rows.results || []).map(assetPayload),
  });
}

async function moderateSponsorAsset(
  challengeId,
  assetId,
  request,
  env
) {
  const auth = await requireAuth(request, env);

  if (auth.error) {
    return response({ error: auth.error }, 401);
  }

  const db = env.DB;
  const user = await resolveUser(auth.id, db);

  if (!user) {
    return response({ error: 'User not found' }, 404);
  }

  const challenge = await db.prepare(`
    SELECT creator_id
    FROM challenges
    WHERE id = ?
      AND deleted_at IS NULL
  `).bind(challengeId).first();

  if (!challenge) {
    return response({ error: 'Challenge not found' }, 404);
  }

  if (challenge.creator_id !== user.id) {
    return response({
      error: 'Only the Challenge creator can moderate sponsor media',
    }, 403);
  }

  const asset = await getAsset(db, challengeId, assetId);

  if (!asset || asset.status === 'removed') {
    return response({ error: 'Sponsor asset not found' }, 404);
  }

  let body;

  try {
    body = await request.json();
  } catch {
    return response({ error: 'Invalid JSON body' }, 400);
  }

  const action = body.action;
  const now = new Date().toISOString();

  if (!['approve', 'reject', 'pause'].includes(action)) {
    return response({ error: 'Unsupported moderation action' }, 400);
  }

  if (action === 'approve') {
    let placements;

    try {
      placements = allowedPlacements(body.placements || []);
    } catch (error) {
      return response({ error: error.message }, 400);
    }

    if (!placements.length) {
      return response({
        error: 'Select at least one sponsor placement',
      }, 400);
    }

    await db.prepare(`
      UPDATE challenge_sponsor_assets
      SET
        status = 'approved',
        placement_json = ?,
        reviewed_by = ?,
        reviewed_at = ?,
        rejection_reason = NULL,
        updated_at = ?
      WHERE id = ?
        AND challenge_id = ?
    `).bind(
      JSON.stringify(placements),
      user.id,
      now,
      now,
      assetId,
      challengeId
    ).run();
  }

  if (action === 'reject') {
    const reason = typeof body.reason === 'string'
      ? body.reason.trim().slice(0, 500)
      : '';

    if (!reason) {
      return response({
        error: 'Provide a reason for rejecting the media',
      }, 400);
    }

    await db.prepare(`
      UPDATE challenge_sponsor_assets
      SET
        status = 'rejected',
        reviewed_by = ?,
        reviewed_at = ?,
        rejection_reason = ?,
        updated_at = ?
      WHERE id = ?
        AND challenge_id = ?
    `).bind(
      user.id,
      now,
      reason,
      now,
      assetId,
      challengeId
    ).run();
  }

  if (action === 'pause') {
    await db.prepare(`
      UPDATE challenge_sponsor_assets
      SET status = 'paused',
          reviewed_by = ?,
          reviewed_at = ?,
          updated_at = ?
      WHERE id = ?
        AND challenge_id = ?
        AND status = 'approved'
    `).bind(
      user.id,
      now,
      now,
      assetId,
      challengeId
    ).run();
  }

  await recordEvent(
    db,
    assetId,
    challengeId,
    user.id,
    `moderation_${action}`,
    action === 'approve'
      ? { placements: body.placements }
      : { reason: body.reason || null }
  );

  return response({
    updated: true,
    status: action === 'approve'
      ? 'approved'
      : action === 'reject'
        ? 'rejected'
        : 'paused',
  });
}

async function removeSponsorAsset(
  challengeId,
  assetId,
  request,
  env
) {
  const auth = await requireAuth(request, env);

  if (auth.error) {
    return response({ error: auth.error }, 401);
  }

  const db = env.DB;
  const user = await resolveUser(auth.id, db);

  if (!user) {
    return response({ error: 'User not found' }, 404);
  }

  const asset = await getAsset(db, challengeId, assetId);

  if (!asset || asset.status === 'removed') {
    return response({ error: 'Sponsor asset not found' }, 404);
  }

  const challenge = await db.prepare(`
    SELECT creator_id
    FROM challenges
    WHERE id = ?
  `).bind(challengeId).first();

  if (
    asset.sponsor_user_id !== user.id &&
    challenge?.creator_id !== user.id
  ) {
    return response({ error: 'Not authorised to remove this asset' }, 403);
  }

  const now = new Date().toISOString();

  await db.prepare(`
    UPDATE challenge_sponsor_assets
    SET status = 'removed',
        updated_at = ?
    WHERE id = ?
      AND challenge_id = ?
  `).bind(now, assetId, challengeId).run();

  await recordEvent(
    db,
    assetId,
    challengeId,
    user.id,
    'removed'
  );

  // Keep the R2 object for audit/recovery.
  // It is no longer accessible through the public delivery route.

  return response({ removed: true });
}

async function serveSponsorAsset(assetId, request, env) {
  if (!env.SPONSOR_MEDIA) {
    return new Response('Media storage unavailable', { status: 503 });
  }

  const asset = await env.DB.prepare(`
    SELECT object_key, mime_type, media_type, size_bytes
    FROM challenge_sponsor_assets
    WHERE id = ?
      AND status = 'approved'
  `).bind(assetId).first();

  if (!asset) {
    return new Response('Media not found', { status: 404 });
  }

  const object = await env.SPONSOR_MEDIA.get(
    asset.object_key,
    request.headers.has('Range')
      ? { range: request.headers }
      : {}
  );

  if (!object) {
    return new Response('Media not found', { status: 404 });
  }

  const headers = new Headers();

  object.writeHttpMetadata(headers);

  headers.set('Content-Type', asset.mime_type);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Cache-Control', 'public, max-age=300');
  headers.set('Content-Disposition', 'inline');
  headers.set('Accept-Ranges', 'bytes');

  if (object.range) {
    const range = object.range;
    headers.set(
      'Content-Range',
      `bytes ${range.offset}-${range.offset + range.length - 1}/${object.size}`
    );
  }

  return new Response(object.body, {
    status: object.range ? 206 : 200,
    headers,
  });
}

async function trackSponsorImpression(assetId, request, env) {
  const impressionKey = request.headers.get('X-Aurum-Impression-ID');

  if (
    !impressionKey ||
    !/^[a-f0-9-]{36}$/i.test(impressionKey)
  ) {
    return response({
      error: 'A valid impression ID is required',
    }, 400);
  }

  const asset = await env.DB.prepare(`
    SELECT id, challenge_id
    FROM challenge_sponsor_assets
    WHERE id = ?
      AND status = 'approved'
  `).bind(assetId).first();

  if (!asset) {
    return response({
      error: 'Approved sponsor asset not found',
    }, 404);
  }

  const now = new Date().toISOString();

  try {
    await env.DB.prepare(`
      INSERT INTO challenge_sponsor_impressions (
        id,
        asset_id,
        challenge_id,
        impression_key,
        created_at
      )
      VALUES (?, ?, ?, ?, ?)
    `).bind(
      crypto.randomUUID(),
      assetId,
      asset.challenge_id,
      impressionKey,
      now
    ).run();
  } catch (error) {
    if (
      String(error.message || '').toLowerCase().includes('unique')
    ) {
      return response({ tracked: true, duplicate: true });
    }

    throw error;
  }

  await env.DB.prepare(`
    UPDATE challenge_sponsor_assets
    SET impression_count = impression_count + 1,
        updated_at = ?
    WHERE id = ?
      AND status = 'approved'
  `).bind(now, assetId).run();

  return response({ tracked: true });
}

async function trackSponsorDisplayDuration(
  assetId,
  request,
  env
) {
  const displayEventId = request.headers.get(
    'X-Aurum-Display-ID'
  );

  if (
    !displayEventId ||
    !/^[a-f0-9-]{36}$/i.test(displayEventId)
  ) {
    return response({
      error: 'A valid display event ID is required',
    }, 400);
  }

  let body;

  try {
    body = await request.json();
  } catch {
    return response({ error: 'Invalid JSON body' }, 400);
  }

  const durationMs = Number(body.duration_ms);

  if (
    !Number.isInteger(durationMs) ||
    durationMs < 1000 ||
    durationMs > 10000
  ) {
    return response({
      error: 'Display duration must be between 1000 and 10000 milliseconds',
    }, 400);
  }

  const asset = await env.DB.prepare(`
    SELECT id
    FROM challenge_sponsor_assets
    WHERE id = ?
      AND status = 'approved'
  `).bind(assetId).first();

  if (!asset) {
    return response({
      error: 'Approved sponsor asset not found',
    }, 404);
  }

  const now = new Date().toISOString();

  const result = await env.DB.prepare(`
    INSERT INTO challenge_sponsor_display_events (
      id,
      asset_id,
      display_event_id,
      duration_ms,
      created_at
    )
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(asset_id, display_event_id) DO NOTHING
  `).bind(
    crypto.randomUUID(),
    assetId,
    displayEventId,
    durationMs,
    now
  ).run();

  const inserted = Number(result.meta?.changes || 0) > 0;

  if (!inserted) {
    return response({
      tracked: true,
      duplicate: true,
    });
  }

  await env.DB.prepare(`
    UPDATE challenge_sponsor_assets
    SET
      display_ms = display_ms + ?,
      updated_at = ?
    WHERE id = ?
      AND status = 'approved'
  `).bind(durationMs, now, assetId).run();

  return response({
    tracked: true,
    duration_ms: durationMs,
  });
}

export async function handleSponsorMediaRoutes(
  path,
  method,
  request,
  env
) {
  let match;

  if (
    (match = path.match(/^\/api\/arena\/sponsor-media\/([^/]+)$/)) &&
    method === 'GET'
  ) {
    return serveSponsorAsset(
      decodeURIComponent(match[1]),
      request,
      env
    );
  }

  if (
    (match = path.match(/^\/api\/arena\/sponsor-media\/([^/]+)\/impression$/)) &&
    method === 'POST'
  ) {
    return trackSponsorImpression(
      decodeURIComponent(match[1]),
      request,
      env
    );
  }

	if (
  (match = path.match(
    /^\/api\/arena\/sponsor-media\/([^/]+)\/display-duration$/
  )) &&
  method === 'POST'
) {
  return trackSponsorDisplayDuration(
    decodeURIComponent(match[1]),
    request,
    env
  );
}

  if (
    (match = path.match(/^\/api\/challenges\/([^/]+)\/sponsor-media$/))
  ) {
    const challengeId = decodeURIComponent(match[1]);

    if (method === 'GET') {
      return listSponsorAssets(challengeId, request, env);
    }

    if (method === 'POST') {
      return uploadSponsorAsset(challengeId, request, env);
    }
  }

  if (
    (match = path.match(
      /^\/api\/challenges\/([^/]+)\/sponsor-media\/([^/]+)$/
    ))
  ) {
    const challengeId = decodeURIComponent(match[1]);
    const assetId = decodeURIComponent(match[2]);

    if (method === 'PATCH') {
      return moderateSponsorAsset(
        challengeId,
        assetId,
        request,
        env
      );
    }

    if (method === 'DELETE') {
      return removeSponsorAsset(
        challengeId,
        assetId,
        request,
        env
      );
    }
  }

  return null;
                        }
