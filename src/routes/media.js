import { requireAuth, optionalAuth } from '../middleware/auth.js';
import { canViewPost } from '../services/proofOfStake.js';
import { jsonResponse } from '../http.js';

const IMAGE_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const VIDEO_TYPES = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
};

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_VIDEO_BYTES = 40 * 1024 * 1024;

const MAX_UPLOADS_PER_POST = 4;

function mediaResponse(data, status = 200) {
  return jsonResponse(data, status);
}

async function resolveActiveUser(clerkId, db) {
  return db.prepare(`
    SELECT id, league, is_suspended
    FROM users
    WHERE clerk_id = ?
      AND account_deleted = 0
      AND deleted_at IS NULL
      AND is_suspended = 0
  `).bind(clerkId).first();
}

async function validateMediaFile(file, mimeType, mediaType) {
  const bytes = new Uint8Array(
    await file.slice(0, 16).arrayBuffer()
  );

  if (mediaType === 'image') {
    if (mimeType === 'image/jpeg') {
      return (
        bytes[0] === 0xff &&
        bytes[1] === 0xd8 &&
        bytes[2] === 0xff
      );
    }

    if (mimeType === 'image/png') {
      return (
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47
      );
    }

    if (mimeType === 'image/webp') {
      return (
        String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
        String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP'
      );
    }
  }

  if (mediaType === 'video') {
    if (mimeType === 'video/webm') {
      return (
        bytes[0] === 0x1a &&
        bytes[1] === 0x45 &&
        bytes[2] === 0xdf &&
        bytes[3] === 0xa3
      );
    }

    if (mimeType === 'video/mp4') {
      return (
        String.fromCharCode(...bytes.slice(4, 8)) === 'ftyp'
      );
    }
  }

  return false;
}

function mediaPayload(row) {
  return {
    id: row.id,
    media_type: row.media_type,
    mime_type: row.mime_type,
    size_bytes: row.size_bytes,
    original_name: row.original_name,
    media_url: `/api/media/${encodeURIComponent(row.id)}`,
  };
}

export async function handleMediaRoutes(
  path,
  method,
  request,
  env
) {
  const db = env.DB;
  const bucket = env.AURUM_MEDIA;

  // ----------------------------------------------------------
  // POST /api/media/uploads
  // Authenticated multipart upload
  // ----------------------------------------------------------

  if (path === '/api/media/uploads' && method === 'POST') {
    if (!bucket) {
      return mediaResponse({
        error: 'Media storage is not configured.'
      }, 503);
    }

    const session = await requireAuth(request, env);

    if (session.error) {
      return mediaResponse({
        error: session.error
      }, 401);
    }

    const user = await resolveActiveUser(session.id, db);

    if (!user) {
      return mediaResponse({
        error: 'User not found.'
      }, 404);
    }

    const contentType = request.headers.get('Content-Type') || '';

    if (!contentType.toLowerCase().includes('multipart/form-data')) {
      return mediaResponse({
        error: 'A multipart media upload is required.'
      }, 415);
    }

    let form;

    try {
      form = await request.formData();
    } catch {
      return mediaResponse({
        error: 'Unable to read the uploaded file.'
      }, 400);
    }

    const file = form.get('file');

    if (!file || typeof file.arrayBuffer !== 'function') {
      return mediaResponse({
        error: 'Select an image or video to upload.'
      }, 400);
    }

    const mimeType = String(file.type || '').toLowerCase();

    const mediaType = IMAGE_TYPES[mimeType]
      ? 'image'
      : VIDEO_TYPES[mimeType]
        ? 'video'
        : null;

    if (!mediaType) {
      return mediaResponse({
        error: 'Supported formats are JPEG, PNG, WebP, MP4 and WebM.'
      }, 415);
    }

    const maxBytes = mediaType === 'video'
      ? MAX_VIDEO_BYTES
      : MAX_IMAGE_BYTES;

    if (!file.size || file.size > maxBytes) {
      return mediaResponse({
        error: mediaType === 'video'
          ? 'Videos must not exceed 40 MB.'
          : 'Images must not exceed 8 MB.'
      }, 413);
    }

    if (!await validateMediaFile(file, mimeType, mediaType)) {
      return mediaResponse({
        error: 'The uploaded file does not match its declared format.'
      }, 415);
    }

    // Limit the number of unattached uploads per account.
    const pending = await db.prepare(`
      SELECT COUNT(*) AS total
      FROM post_media_assets
      WHERE owner_id = ?
        AND status = 'uploaded'
    `).bind(user.id).first();

    if (Number(pending?.total || 0) >= 12) {
      return mediaResponse({
        error: 'You have too many pending uploads. Remove unused media and try again.'
      }, 429);
    }

    const id = crypto.randomUUID();
    const extension = IMAGE_TYPES[mimeType] || VIDEO_TYPES[mimeType];
    const objectKey = `social/${user.id}/${id}.${extension}`;
    const now = new Date().toISOString();

    try {
      await bucket.put(objectKey, file.stream(), {
        httpMetadata: {
          contentType: mimeType,
          cacheControl: 'private, no-store',
          contentDisposition: 'inline',
          xContentTypeOptions: 'nosniff',
        },

        customMetadata: {
          assetId: id,
          ownerId: user.id,
          mediaType,
        },
      });

      try {
        await db.prepare(`
          INSERT INTO post_media_assets (
            id,
            owner_id,
            object_key,
            original_name,
            mime_type,
            media_type,
            size_bytes,
            status,
            created_at,
            updated_at
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, 'uploaded', ?, ?)
        `).bind(
          id,
          user.id,
          objectKey,
          String(file.name || 'media').slice(0, 180),
          mimeType,
          mediaType,
          file.size,
          now,
          now
        ).run();

      } catch (dbError) {
        // Avoid leaving an object behind when its database
        // record could not be created.
        try {
          await bucket.delete(objectKey);
        } catch (cleanupError) {
          console.error(
            'Social media orphan cleanup failed:',
            cleanupError?.name
          );
        }

        throw dbError;
      }

      return mediaResponse({
        asset: {
          id,
          media_type: mediaType,
          mime_type: mimeType,
          size_bytes: file.size,
          original_name: String(file.name || 'media').slice(0, 180),
          media_url: `/api/media/${encodeURIComponent(id)}`,
        }
      }, 201);

    } catch (error) {
      console.error(
        'Social media upload failed:',
        error?.name
      );

      return mediaResponse({
        error: 'Unable to upload this media. Please try again.'
      }, 500);
    }
  }

  // ----------------------------------------------------------
  // GET /api/media/:id
  // Private media delivery with post visibility checks
  // ----------------------------------------------------------

  const mediaMatch = path.match(/^\/api\/media\/([^/]+)$/);

  if (mediaMatch && (method === 'GET' || method === 'HEAD')) {
  if (!bucket) {
    return mediaResponse({
      error: 'Media storage is not configured.'
    }, 503);
  }

  const assetId = decodeURIComponent(mediaMatch[1]);

  const asset = await db.prepare(`
    SELECT
      id,
      owner_id,
      post_id,
      object_key,
      mime_type,
      media_type,
      size_bytes,
      status
    FROM post_media_assets
    WHERE id = ?
  `).bind(assetId).first();

  if (!asset || asset.status !== 'attached' || !asset.post_id) {
    return mediaResponse({
      error: 'Media not found.'
    }, 404);
  }

  const session = await optionalAuth(request, env);

  const viewer = session.id
    ? await resolveActiveUser(session.id, db)
    : null;

  const canView = await canViewPost(
    asset.post_id,
    db,
    viewer
  );

  if (!canView) {
    return mediaResponse({
      error: 'Media not found.'
    }, 404);
  }

  // If-Range means the client should receive the full
  // representation when its validator no longer matches.
  const rangeHeaders = request.headers.has('If-Range')
    ? undefined
    : request.headers;

  let object;

  try {
    object = await bucket.get(asset.object_key, {
      range: rangeHeaders,
    });
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.endsWith('(10039)')
    ) {
      const head = await bucket.head(asset.object_key);

      if (!head) {
        return mediaResponse({
          error: 'Media not found.'
        }, 404);
      }

      return new Response(null, {
        status: 416,
        headers: {
          'Content-Range': `bytes */${head.size}`,
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'private, no-store',
        },
      });
    }

    throw error;
  }

  if (!object) {
    return mediaResponse({
      error: 'Media not found.'
    }, 404);
  }

  const headers = new Headers();

  object.writeHttpMetadata(headers);

  headers.set('Content-Type', asset.mime_type);
  headers.set('Cache-Control', 'private, no-store');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Content-Disposition', 'inline');
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Vary', 'Authorization, Cookie');

  if (object.httpEtag) {
    headers.set('ETag', object.httpEtag);
  }

  const range = object.range;

  const isPartialResponse = Boolean(
    range &&
    typeof range.offset === 'number' &&
    typeof range.length === 'number' &&
    range.length > 0 &&
    range.length < object.size
  );

  if (isPartialResponse) {
    const end = range.offset + range.length - 1;

    headers.set(
      'Content-Range',
      `bytes ${range.offset}-${end}/${object.size}`
    );

    headers.set(
      'Content-Length',
      String(range.length)
    );
  } else {
    headers.set(
      'Content-Length',
      String(object.size)
    );
  }

  return new Response(
    request.method === 'HEAD' ? null : object.body,
    {
      status: isPartialResponse ? 206 : 200,
      headers,
    }
  );
}

  // ----------------------------------------------------------
  // DELETE /api/media/:id
  // Only unattached uploads can be deleted here.
  // ----------------------------------------------------------

  if (mediaMatch && method === 'DELETE') {
    if (!bucket) {
      return mediaResponse({
        error: 'Media storage is not configured.'
      }, 503);
    }

    const session = await requireAuth(request, env);

    if (session.error) {
      return mediaResponse({
        error: session.error
      }, 401);
    }

    const user = await resolveActiveUser(session.id, db);

    if (!user) {
      return mediaResponse({
        error: 'User not found.'
      }, 404);
    }

    const assetId = decodeURIComponent(mediaMatch[1]);

        const asset = await db.prepare(`
      SELECT id, object_key
      FROM post_media_assets
      WHERE id = ?
        AND owner_id = ?
        AND status = 'uploaded'
        AND post_id IS NULL
    `).bind(assetId, user.id).first();

    if (!asset) {
      return mediaResponse({
        error: 'Pending media not found.'
      }, 404);
    }

    const now = new Date();
    const nowIso = now.toISOString();

    const expiredClaimBefore = new Date(
      now.getTime() - 15 * 60 * 1000
    ).toISOString();

    let claimed = false;

    try {
      // Claim the asset before touching R2.
      const claim = await db.prepare(`
        UPDATE post_media_assets
SET
  status = 'removed',
  cleanup_claimed_at = ?,
  updated_at = ?
WHERE id = ?
          AND owner_id = ?
          AND status = 'uploaded'
          AND post_id IS NULL
          AND storage_deleted_at IS NULL
          AND (
            cleanup_claimed_at IS NULL
            OR cleanup_claimed_at <= ?
          )
            `).bind(
        nowIso,
        nowIso,
        assetId,
        user.id,
        expiredClaimBefore
      ).run();
		
      if (Number(claim.meta?.changes || 0) !== 1) {
        return mediaResponse({
          error: 'This media is currently being processed. Please try again.'
        }, 409);
      }

      claimed = true;

      // The post attachment route now cannot attach this asset.
      await bucket.delete(asset.object_key);

      const finalized = await db.prepare(`
        UPDATE post_media_assets
        SET
          status = 'removed',
          post_id = NULL,
          storage_deleted_at = ?,
          cleanup_after = NULL,
          cleanup_claimed_at = NULL,
          updated_at = ?
        WHERE id = ?
          AND owner_id = ?
          AND status = 'removed'
          AND post_id IS NULL
          AND cleanup_claimed_at = ?
          AND storage_deleted_at IS NULL
      `).bind(
        nowIso,
        nowIso,
        assetId,
        user.id,
        nowIso
      ).run();

      if (Number(finalized.meta?.changes || 0) !== 1) {
        throw new Error(
          'Unable to finalize media deletion.'
        );
      }

      claimed = false;

      return mediaResponse({
        deleted: true,
        id: assetId,
      });

    } catch (error) {
      // Release our claim so the user or cleanup worker
      // can safely retry the deletion.
      if (claimed) {
        try {
          await db.prepare(`
            UPDATE post_media_assets
            SET
              cleanup_attempts = cleanup_attempts + 1,
              cleanup_after = ?,
              cleanup_claimed_at = NULL
            WHERE id = ?
              AND owner_id = ?
              AND cleanup_claimed_at = ?
              AND storage_deleted_at IS NULL
          `).bind(
            new Date(
              Date.now() + 5 * 60 * 1000
            ).toISOString(),
            assetId,
            user.id,
            nowIso
          ).run();

        } catch (trackingError) {
          console.error(
            'Social media deletion retry tracking failed:',
            trackingError?.name
          );
        }
      }

      console.error(
        'Social media deletion failed:',
        error?.name
      );

      return mediaResponse({
        error: 'Unable to remove this upload. Please try again.'
      }, 500);
		}
  }

  return null;
  }
