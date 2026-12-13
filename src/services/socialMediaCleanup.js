// ============================================================
// AURUM — SOCIAL MEDIA STORAGE CLEANUP
//
// Removes abandoned uploads and storage objects belonging
// to media records already marked as removed.
//
// Attached media is never selected for cleanup.
// ============================================================

const ABANDONED_UPLOAD_AGE_MS =
  7 * 24 * 60 * 60 * 1000;

const CLEANUP_BATCH_SIZE = 50;

const MAX_RETRY_DELAY_MS =
  24 * 60 * 60 * 1000;

function retryDelay(attempts) {
  const exponent = Math.min(
    Math.max(Number(attempts) || 0, 0),
    10
  );

  return Math.min(
    60 * 1000 * (2 ** exponent),
    MAX_RETRY_DELAY_MS
  );
}

export async function cleanupSocialMedia(db, bucket) {
  if (!db || !bucket) {
    throw new Error(
      'Social media cleanup requires D1 and R2 bindings.'
    );
  }

  const now = new Date();
  const nowIso = now.toISOString();

  const abandonedBefore = new Date(
    now.getTime() - ABANDONED_UPLOAD_AGE_MS
  ).toISOString();

  const { results = [] } = await db.prepare(`
    SELECT
      id,
      object_key,
      status,
      cleanup_attempts
    FROM post_media_assets
    WHERE storage_deleted_at IS NULL
      AND (
        status = 'removed'
        OR (
          status = 'uploaded'
          AND created_at <= ?
          AND post_id IS NULL
        )
      )
      AND (
        cleanup_after IS NULL
        OR cleanup_after <= ?
      )
    ORDER BY
      CASE WHEN status = 'removed' THEN 0 ELSE 1 END,
      created_at ASC
    LIMIT ?
  `).bind(
    abandonedBefore,
    nowIso,
    CLEANUP_BATCH_SIZE
  ).all();

  const summary = {
    examined: results.length,
    deleted: 0,
    failed: 0,
  };

  for (const asset of results) {
    try {
      // R2 deletion is safe to retry if the object is
      // already absent.
      await bucket.delete(asset.object_key);

      await db.prepare(`
        UPDATE post_media_assets
        SET
          status = 'removed',
          post_id = NULL,
          storage_deleted_at = ?,
          cleanup_after = NULL
        WHERE id = ?
          AND storage_deleted_at IS NULL
          AND status IN ('uploaded', 'removed')
      `).bind(
        nowIso,
        asset.id
      ).run();

      summary.deleted++;

    } catch (error) {
      summary.failed++;

      const attempts =
        Number(asset.cleanup_attempts || 0) + 1;

      const nextAttempt = new Date(
        now.getTime() + retryDelay(attempts)
      ).toISOString();

      try {
        await db.prepare(`
          UPDATE post_media_assets
          SET
            cleanup_attempts = ?,
            cleanup_after = ?
          WHERE id = ?
            AND storage_deleted_at IS NULL
        `).bind(
          attempts,
          nextAttempt,
          asset.id
        ).run();

      } catch (trackingError) {
        console.error(
          '[Social Media Cleanup] Retry tracking failed:',
          trackingError?.name
        );
      }

      console.error(
        '[Social Media Cleanup] Object deletion failed:',
        {
          assetId: asset.id,
          error: error?.name || 'StorageError',
          attempts,
        }
      );
    }
  }

  if (summary.examined > 0) {
    console.log(
      '[Social Media Cleanup] Summary:',
      summary
    );
  }

  return summary;
}
