// ============================================================
// AURUM — SOCIAL MEDIA STORAGE CLEANUP
//
// Removes abandoned uploads and storage objects belonging
// to media records already marked as removed.
//
// Safety:
// - Claims assets before deleting R2 objects.
// - Never claims attached media.
// - Prevents post creation from attaching claimed assets.
// - Recovers abandoned claims after 15 minutes.
// - Retries failed deletions with exponential backoff.
// ============================================================

const ABANDONED_UPLOAD_AGE_MS =
  7 * 24 * 60 * 60 * 1000;

const CLEANUP_BATCH_SIZE = 50;

const CLAIM_LEASE_MS =
  15 * 60 * 1000;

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

  const claimExpiredBefore = new Date(
    now.getTime() - CLAIM_LEASE_MS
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
      AND (
        cleanup_claimed_at IS NULL
        OR cleanup_claimed_at <= ?
      )
    ORDER BY
      CASE WHEN status = 'removed' THEN 0 ELSE 1 END,
      created_at ASC
    LIMIT ?
  `).bind(
    abandonedBefore,
    nowIso,
    claimExpiredBefore,
    CLEANUP_BATCH_SIZE
  ).all();


  const summary = {
    examined: results.length,
    claimed: 0,
    deleted: 0,
    failed: 0,
    skipped: 0,
  };


  for (const asset of results) {
    let claimed = false;

    try {

      // ------------------------------------------------------
      // STEP 1: Atomically claim the asset.
      //
      // Post creation also checks cleanup_claimed_at IS NULL.
      // Therefore, whichever operation claims the database
      // record first prevents the other from proceeding.
      // ------------------------------------------------------

      const claimResult = await db.prepare(`
        UPDATE post_media_assets
        SET cleanup_claimed_at = ?
        WHERE id = ?
          AND storage_deleted_at IS NULL
          AND (
            status = 'removed'
            OR (
              status = 'uploaded'
              AND post_id IS NULL
              AND created_at <= ?
            )
          )
          AND (
            cleanup_after IS NULL
            OR cleanup_after <= ?
          )
          AND (
            cleanup_claimed_at IS NULL
            OR cleanup_claimed_at <= ?
          )
      `).bind(
        nowIso,
        asset.id,
        abandonedBefore,
        nowIso,
        claimExpiredBefore
      ).run();


      if (Number(claimResult.meta?.changes || 0) !== 1) {
        summary.skipped++;
        continue;
      }

      claimed = true;
      summary.claimed++;


      // ------------------------------------------------------
      // STEP 2: Delete the claimed object from private R2.
      //
      // R2 deletion is safe to retry if the object is absent.
      // ------------------------------------------------------

      await bucket.delete(asset.object_key);


      // ------------------------------------------------------
      // STEP 3: Record successful deletion.
      //
      // Only the current claim holder can finalize this record.
      // ------------------------------------------------------

      const finalized = await db.prepare(`
        UPDATE post_media_assets
        SET
          status = 'removed',
          post_id = NULL,
          storage_deleted_at = ?,
          cleanup_after = NULL,
          cleanup_claimed_at = NULL
        WHERE id = ?
          AND cleanup_claimed_at = ?
          AND storage_deleted_at IS NULL
          AND status IN ('uploaded', 'removed')
      `).bind(
        nowIso,
        asset.id,
        nowIso
      ).run();


      if (Number(finalized.meta?.changes || 0) !== 1) {
        throw new Error(
          'Unable to finalize social media cleanup.'
        );
      }

      claimed = false;

      summary.deleted++;


    } catch (error) {

      summary.failed++;

      const attempts =
        Number(asset.cleanup_attempts || 0) + 1;

      const nextAttempt = new Date(
        Date.now() + retryDelay(attempts)
      ).toISOString();


      // ------------------------------------------------------
      // STEP 4: Release the claim and schedule another attempt.
      //
      // If R2 deletion succeeded but D1 finalization failed,
      // the next attempt safely repeats the deletion.
      // ------------------------------------------------------

      if (claimed) {
        try {
          await db.prepare(`
            UPDATE post_media_assets
            SET
              cleanup_attempts = ?,
              cleanup_after = ?,
              cleanup_claimed_at = NULL
            WHERE id = ?
              AND cleanup_claimed_at = ?
              AND storage_deleted_at IS NULL
          `).bind(
            attempts,
            nextAttempt,
            asset.id,
            nowIso
          ).run();

        } catch (trackingError) {
          console.error(
            '[Social Media Cleanup] Retry tracking failed:',
            trackingError?.name
          );

          // The existing claim expires after 15 minutes.
          // Another cleanup execution can then recover it.
        }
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
