// ============================================================
// ADMIN ROUTES — Chat 6
// All routes require admin Clerk ID in env.ADMIN_USER_IDS
//
// Badge requests:
//   GET  /api/admin/badge-requests           — pending queue
//   GET  /api/admin/badge-requests/:id       — single request detail
//   POST /api/admin/badge-requests/:id/approve
//   POST /api/admin/badge-requests/:id/reject
//
// Disputes (Proof of Stake):
//   GET  /api/admin/disputes                 — dispute queue
//   GET  /api/admin/disputes/:postId         — single dispute detail
//   POST /api/admin/disputes/:postId/verify
//   POST /api/admin/disputes/:postId/slash
//
// Moderation queue:
//   GET  /api/admin/flags                    — pending flags
//   POST /api/admin/flags/:id/resolve        — action or dismiss
//
// User report (authenticated users):
//   POST /api/report                         — submit a flag
//
// Badge requests (authenticated users):
//   POST /api/badge-requests                 — submit a badge request
//
// Analytics:
//   GET  /api/admin/analytics/summary
//   GET  /api/admin/analytics/dau
//   GET  /api/admin/analytics/dau/trend
//   GET  /api/admin/analytics/treasury
//   GET  /api/admin/analytics/revenue
//   GET  /api/admin/analytics/top-performers
//
// User management:
//   POST /api/admin/users/:userId/ban
//   POST /api/admin/users/:userId/unban
//   POST /api/admin/users/:userId/tier
//   POST /api/admin/users/:userId/score
// ============================================================

import { requireAuth, requireAdmin }      from '../middleware/auth.js';
import { addScoreEvent }                  from '../services/aurumScore.js';
import {
  submitBadgeRequest,
  getPendingBadgeRequests,
  getBadgeRequest,
  approveBadgeRequest,
  rejectBadgeRequest,
}                                          from '../services/achievementVerification.js';
import {
  getDisputeQueue,
  getDisputeDetail,
  verifyDisputedPost,
  slashDisputedPost,
  decideAppeal,
}                                          from '../services/disputeResolution.js';
import {
  submitUserFlag,
  getPendingFlags,
  resolveFlag,
}                                          from '../services/fraudDetection.js';
import {
  getUnscoredEntries,
  getResolvableChallenges,
  getDisputedDuels,
  getDisputedCrewBattles,
  getFlaggedCrewSpends,
}                                          from '../services/adminQueue.js';
import {
  getPlatformSummary,
  getDailyActiveUsers,
  getDauTrend,
  getTreasuryStats,
  getRevenueBreakdown,
  getTopPerformers,
}                                          from '../services/analytics.js';
import { resolveCrewSpendFlag }           from '../services/crew.js';
import { recordSecurityEvent } from '../services/securityAudit.js';
import {
  getJudgingCorrectionQueue,
  reviewJudgingCorrection,
} from '../services/dropCircle.js';
import {
  getSkillEvidenceQueue,
  reviewSkillEvidence,
} from '../services/skillRankings.js';

async function auditAdminAction(request, env, admin, action, resourceType, resourceId) {
  await recordSecurityEvent(env, {
    actorId: admin.id,
    actorType: 'platform_admin',
    action,
    resourceType,
    resourceId: String(resourceId),
    outcome: 'success',
    request,
  });
}

export async function handleAdminRoutes(path, method, request, env) {

  // ── POST /api/badge-requests ─────────────────────────────
  // Authenticated user submits a badge verification request
  if (path === '/api/badge-requests' && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return json({ error: user.error }, 401);

    const { badge_type, evidence_url, notes } = await request.json();
    if (!badge_type || !evidence_url) {
      return json({ error: 'badge_type and evidence_url are required' }, 400);
    }

    try {
      const result = await submitBadgeRequest(user.id, badge_type, evidence_url, notes ?? null, env);
      return json(result, 201);
    } catch (err) {
      return json({ error: err.message }, err.status ?? 400);
    }
  }

  // ── POST /api/report ─────────────────────────────────────
  // Authenticated user submits a moderation flag
  if (path === '/api/report' && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return json({ error: user.error }, 401);

    const { target_type, target_id, reason, notes } = await request.json();
    if (!target_type || !target_id || !reason) {
      return json({ error: 'target_type, target_id and reason are required' }, 400);
    }

    try {
      const result = await submitUserFlag(
        { reporterId: user.id, targetType: target_type, targetId: target_id, reason, notes },
        env
      );
      return json(result, 201);
    } catch (err) {
      return json({ error: err.message }, 400);
    }
  }

  // ── ADMIN GUARD ──────────────────────────────────────────
  // Everything below this point requires admin access.
  // We check once here and reuse the result.
  if (!path.startsWith('/api/admin/')) return null;

  const admin = await requireAdmin(request, env);
  if (admin.error) return json({ error: admin.error }, 403);
	  // ============================================================
  // MARKETER ADMINISTRATION
  // ============================================================

  // GET /api/admin/marketers/applications
  if (path === '/api/admin/marketers/applications' && method === 'GET') {
    const url = new URL(request.url);
    const status = url.searchParams.get('status') || 'pending';

    if (!['pending', 'approved', 'rejected', 'all'].includes(status)) {
      return json({ error: 'Invalid application status.' }, 400);
    }

    try {
      const { results } = await env.DB.prepare(`
        SELECT
          ma.id,
          ma.user_id,
          u.username,
          u.display_name,
          u.email,
          u.referral_code,
          ma.promotion_channels_json,
          ma.audience_description,
          ma.application_note,
          ma.status,
          ma.review_note,
          ma.reviewed_by,
          ma.reviewed_at,
          ma.created_at
        FROM marketer_applications ma
        INNER JOIN users u ON u.id = ma.user_id
        WHERE (? = 'all' OR ma.status = ?)
        ORDER BY ma.created_at DESC
        LIMIT 200
      `).bind(status, status).all();

      const applications = (results || []).map(row => {
        let channels = [];
        try {
          channels = JSON.parse(row.promotion_channels_json || '[]');
        } catch {
          channels = [];
        }

        return {
          ...row,
          promotion_channels_json: undefined,
          promotion_channels: channels,
        };
      });

      return json({ applications });
    } catch (err) {
      console.error('Marketer applications retrieval failed:', err);
      return json({ error: 'Unable to retrieve marketer applications.' }, 500);
    }
  }

  // POST /api/admin/marketers/applications/:id/approve|reject
  const marketerApplicationMatch = path.match(
    /^\/api\/admin\/marketers\/applications\/([^/]+)\/(approve|reject)$/
  );

  if (marketerApplicationMatch && method === 'POST') {
    const applicationId = marketerApplicationMatch[1];
    const decision = marketerApplicationMatch[2];

    let body = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }

    const reviewNote = String(body.review_note || '').trim();

    if (decision === 'reject' && reviewNote.length < 10) {
      return json({
        error: 'A rejection reason of at least 10 characters is required.',
      }, 400);
    }

    try {
      const application = await env.DB.prepare(`
        SELECT id, user_id, status
        FROM marketer_applications
        WHERE id = ?
          AND status = 'pending'
      `).bind(applicationId).first();

      if (!application) {
        return json({ error: 'Pending marketer application not found.' }, 404);
      }

      const now = new Date().toISOString();

      if (decision === 'reject') {
        const result = await env.DB.prepare(`
          UPDATE marketer_applications
          SET
            status = 'rejected',
            review_note = ?,
            reviewed_by = ?,
            reviewed_at = ?,
            updated_at = ?
          WHERE id = ?
            AND status = 'pending'
        `).bind(
          reviewNote,
          admin.id,
          now,
          now,
          applicationId
        ).run();

        if (result.meta?.changes !== 1) {
          return json({ error: 'This application has already been reviewed.' }, 409);
        }

        await auditAdminAction(
          request, env, admin,
          'marketer.application_rejected',
          'marketer_application',
          applicationId
        );

        return json({ success: true, status: 'rejected' });
      }

      const statements = [
        env.DB.prepare(`
          UPDATE marketer_applications
          SET
            status = 'approved',
            review_note = ?,
            reviewed_by = ?,
            reviewed_at = ?,
            updated_at = ?
          WHERE id = ?
            AND status = 'pending'
        `).bind(
          reviewNote || 'Application approved.',
          admin.id,
          now,
          now,
          applicationId
        ),

        env.DB.prepare(`
          INSERT INTO marketers (
            user_id,
            status,
            approved_by,
            approved_at,
            created_at,
            updated_at
          )
          SELECT
            user_id,
            'active',
            ?,
            ?,
            ?,
            ?
          FROM marketer_applications
          WHERE id = ?
            AND status = 'approved'
          ON CONFLICT(user_id) DO UPDATE SET
            status = 'active',
            approved_by = excluded.approved_by,
            approved_at = excluded.approved_at,
            updated_at = excluded.updated_at
        `).bind(
          admin.id,
          now,
          now,
          now,
          applicationId
        ),
      ];

      await env.DB.batch(statements);

      const activated = await env.DB.prepare(`
        SELECT
          ma.status AS application_status,
          m.status AS marketer_status
        FROM marketer_applications ma
        LEFT JOIN marketers m ON m.user_id = ma.user_id
        WHERE ma.id = ?
      `).bind(applicationId).first();

      if (
        activated?.application_status !== 'approved' ||
        activated?.marketer_status !== 'active'
      ) {
        return json({ error: 'Marketer approval could not be confirmed.' }, 500);
      }

      await auditAdminAction(
        request, env, admin,
        'marketer.application_approved',
        'marketer_application',
        applicationId
      );

      return json({ success: true, status: 'approved' });

    } catch (err) {
      console.error('Marketer application review failed:', err);
      return json({ error: 'Unable to review this marketer application.' }, 500);
    }
  }

  // GET /api/admin/marketers/settings
  if (path === '/api/admin/marketers/settings' && method === 'GET') {
    try {
      const { results } = await env.DB.prepare(`
        SELECT
          fc.currency_code,
          fc.minor_unit_exponent,
          COALESCE(rcs.commission_rate_bps, 0) AS commission_rate_bps,
          COALESCE(rcs.minimum_payout_minor, 0) AS minimum_payout_minor,
          COALESCE(rcs.is_enabled, 0) AS is_enabled,
          rcs.updated_by,
          rcs.updated_at
        FROM financial_currencies fc
        LEFT JOIN referral_commission_settings rcs
          ON rcs.currency_code = fc.currency_code
        ORDER BY fc.currency_code
      `).all();

      return json({ settings: results || [] });
    } catch (err) {
      console.error('Marketer settings retrieval failed:', err);
      return json({ error: 'Unable to retrieve commission settings.' }, 500);
    }
  }

  // PUT /api/admin/marketers/settings/:currencyCode
  const marketerSettingMatch = path.match(
    /^\/api\/admin\/marketers\/settings\/([A-Za-z]{3})$/
  );

  if (marketerSettingMatch && method === 'PUT') {
    let body;

    try {
      body = await request.json();
    } catch {
      return json({ error: 'Invalid request body.' }, 400);
    }

    const currencyCode = marketerSettingMatch[1].toUpperCase();
    const rateBps = body.commission_rate_bps;
    const minimumPayoutMinor = body.minimum_payout_minor;
    const enabled = body.is_enabled;

    if (
      !Number.isInteger(rateBps) ||
      rateBps < 0 ||
      rateBps > 10000 ||
      !Number.isSafeInteger(minimumPayoutMinor) ||
      minimumPayoutMinor < 0 ||
      typeof enabled !== 'boolean'
    ) {
      return json({
        error: 'Provide a valid commission rate, minimum payout and enabled setting.',
      }, 400);
    }

    if (enabled && (rateBps <= 0 || minimumPayoutMinor <= 0)) {
      return json({
        error: 'A positive commission rate and minimum payout are required before enabling commissions.',
      }, 400);
    }

    try {
      const currency = await env.DB.prepare(`
        SELECT currency_code
        FROM financial_currencies
        WHERE currency_code = ?
      `).bind(currencyCode).first();

      if (!currency) {
        return json({ error: 'Unsupported AURUM settlement currency.' }, 400);
      }

      const now = new Date().toISOString();

      await env.DB.prepare(`
        INSERT INTO referral_commission_settings (
          currency_code,
          commission_rate_bps,
          minimum_payout_minor,
          is_enabled,
          updated_by,
          created_at,
          updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(currency_code) DO UPDATE SET
          commission_rate_bps = excluded.commission_rate_bps,
          minimum_payout_minor = excluded.minimum_payout_minor,
          is_enabled = excluded.is_enabled,
          updated_by = excluded.updated_by,
          updated_at = excluded.updated_at
      `).bind(
        currencyCode,
        rateBps,
        minimumPayoutMinor,
        enabled ? 1 : 0,
        admin.id,
        now,
        now
      ).run();

      await auditAdminAction(
        request, env, admin,
        'marketer.commission_settings_updated',
        'currency',
        currencyCode
      );

      return json({
        success: true,
        currency_code: currencyCode,
        commission_rate_bps: rateBps,
        minimum_payout_minor: minimumPayoutMinor,
        is_enabled: enabled,
      });

    } catch (err) {
      console.error('Marketer settings update failed:', err);
      return json({ error: 'Unable to update commission settings.' }, 500);
    }
  }

  // GET /api/admin/marketers/payouts
  if (path === '/api/admin/marketers/payouts' && method === 'GET') {
    const url = new URL(request.url);
    const status = url.searchParams.get('status') || 'requested';

    if (!['requested', 'approved', 'paid', 'rejected', 'cancelled', 'all'].includes(status)) {
      return json({ error: 'Invalid payout status.' }, 400);
    }

    try {
      const { results } = await env.DB.prepare(`
        SELECT
          p.id,
          p.marketer_id,
          u.username,
          u.display_name,
          u.email,
          u.referral_code,
          p.currency_code,
          fc.minor_unit_exponent,
          p.amount_minor,
          p.status,
          p.requested_at,
          p.payment_due_at,
          p.reviewed_by,
          p.reviewed_at,
          p.paid_by,
          p.paid_at,
          p.external_payment_reference,
          p.admin_note,
          COUNT(pi.commission_id) AS commission_count
        FROM marketer_payout_requests p
        INNER JOIN users u ON u.id = p.marketer_id
        INNER JOIN financial_currencies fc
          ON fc.currency_code = p.currency_code
        LEFT JOIN marketer_payout_items pi
          ON pi.payout_request_id = p.id
        WHERE (? = 'all' OR p.status = ?)
        GROUP BY p.id
        ORDER BY
          CASE WHEN p.status IN ('requested', 'approved') THEN 0 ELSE 1 END,
          p.requested_at ASC
        LIMIT 200
      `).bind(status, status).all();

      return json({ payouts: results || [] });
    } catch (err) {
      console.error('Marketer payouts retrieval failed:', err);
      return json({ error: 'Unable to retrieve marketer payout requests.' }, 500);
    }
  }

  // POST /api/admin/marketers/payouts/:id/approve|paid|reject
  const marketerPayoutMatch = path.match(
    /^\/api\/admin\/marketers\/payouts\/([^/]+)\/(approve|paid|reject)$/
  );

  if (marketerPayoutMatch && method === 'POST') {
    const payoutId = marketerPayoutMatch[1];
    const action = marketerPayoutMatch[2];

    let body = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }

    const now = new Date().toISOString();

    try {
      const payout = await env.DB.prepare(`
        SELECT id, status
        FROM marketer_payout_requests
        WHERE id = ?
      `).bind(payoutId).first();

      if (!payout) {
        return json({ error: 'Payout request not found.' }, 404);
      }

      if (action === 'approve') {
        if (payout.status !== 'requested') {
          return json({ error: 'Only requested payouts can be approved.' }, 409);
        }

        const result = await env.DB.prepare(`
          UPDATE marketer_payout_requests
          SET
            status = 'approved',
            reviewed_by = ?,
            reviewed_at = ?,
            admin_note = ?,
            updated_at = ?
          WHERE id = ?
            AND status = 'requested'
        `).bind(
          admin.id,
          now,
          String(body.admin_note || '').trim() || null,
          now,
          payoutId
        ).run();

        if (result.meta?.changes !== 1) {
          return json({ error: 'Payout status changed. Refresh and try again.' }, 409);
        }

        await auditAdminAction(
          request, env, admin,
          'marketer.payout_approved',
          'marketer_payout',
          payoutId
        );

        return json({ success: true, status: 'approved' });
      }

      if (action === 'paid') {
        if (payout.status !== 'approved') {
          return json({ error: 'Only approved payouts can be marked as paid.' }, 409);
        }

        const paymentReference = String(
          body.external_payment_reference || ''
        ).trim();

        if (paymentReference.length < 3 || paymentReference.length > 200) {
          return json({
            error: 'A valid external payment reference is required.',
          }, 400);
        }

        const result = await env.DB.prepare(`
          UPDATE marketer_payout_requests
          SET
            status = 'paid',
            paid_by = ?,
            paid_at = ?,
            external_payment_reference = ?,
            admin_note = ?,
            updated_at = ?
          WHERE id = ?
            AND status = 'approved'
        `).bind(
          admin.id,
          now,
          paymentReference,
          String(body.admin_note || '').trim() || null,
          now,
          payoutId
        ).run();

        if (result.meta?.changes !== 1) {
          return json({ error: 'Payout status changed. Refresh and try again.' }, 409);
        }

        await auditAdminAction(
          request, env, admin,
          'marketer.payout_marked_paid',
          'marketer_payout',
          payoutId
        );

        return json({
          success: true,
          status: 'paid',
          external_payment_reference: paymentReference,
        });
      }

      // Rejection releases attached commissions for a future request.
      if (!['requested', 'approved'].includes(payout.status)) {
        return json({
          error: 'Only requested or approved payouts can be rejected.',
        }, 409);
      }

      const rejectionNote = String(body.admin_note || '').trim();

      if (rejectionNote.length < 10) {
        return json({
          error: 'A rejection reason of at least 10 characters is required.',
        }, 400);
      }

      await env.DB.batch([
        env.DB.prepare(`
          UPDATE marketer_payout_requests
          SET
            status = 'rejected',
            reviewed_by = ?,
            reviewed_at = ?,
            admin_note = ?,
            updated_at = ?
          WHERE id = ?
            AND status IN ('requested', 'approved')
        `).bind(
          admin.id,
          now,
          rejectionNote,
          now,
          payoutId
        ),

        env.DB.prepare(`
          DELETE FROM marketer_payout_items
          WHERE payout_request_id = ?
            AND EXISTS (
              SELECT 1
              FROM marketer_payout_requests
              WHERE id = ?
                AND status = 'rejected'
            )
        `).bind(payoutId, payoutId),
      ]);

      const rejected = await env.DB.prepare(`
        SELECT status
        FROM marketer_payout_requests
        WHERE id = ?
      `).bind(payoutId).first();

      if (rejected?.status !== 'rejected') {
        return json({ error: 'Payout rejection could not be confirmed.' }, 409);
      }

      await auditAdminAction(
        request, env, admin,
        'marketer.payout_rejected',
        'marketer_payout',
        payoutId
      );

      return json({ success: true, status: 'rejected' });

    } catch (err) {
      console.error('Marketer payout action failed:', err);
      return json({ error: 'Unable to update this payout request.' }, 500);
    }
		  }
	  // ============================================================
  // ORGANIZATION VERIFICATION QUEUE
  // ============================================================

  if (
    path === '/api/admin/organizations' &&
    method === 'GET'
  ) {
    const { results } = await env.DB.prepare(`
      SELECT
        id,
        username,
        email,
        legal_name,
        registration_number,
        country,
        industry,
        website_url,
        description,
        evidence_url,
        status,
        created_at
      FROM organization_applications
      WHERE status = 'pending'
      ORDER BY created_at ASC
    `).all();

    return json({ applications: results || [] });
  }


  const organizationReviewMatch = path.match(
    /^\/api\/admin\/organizations\/([^/]+)\/(approve|reject)$/
  );

  if (organizationReviewMatch && method === 'POST') {
    const applicationId = organizationReviewMatch[1];
    const decision = organizationReviewMatch[2];

    let body = {};

    try {
      body = await request.json();
    } catch {
      body = {};
    }

    const reviewNote = String(body.review_note || '').trim();

    if (
      decision === 'reject' &&
      reviewNote.length < 10
    ) {
      return json({
        error: 'Please provide a rejection reason of at least 10 characters.'
      }, 400);
    }

    const application = await env.DB.prepare(`
      SELECT *
      FROM organization_applications
      WHERE id = ?
        AND status = 'pending'
    `).bind(applicationId).first();

    if (!application) {
      return json({
        error: 'Pending organization application not found.'
      }, 404);
    }

    const now = new Date().toISOString();

    if (decision === 'reject') {
      const rejection = await env.DB.prepare(`
        UPDATE organization_applications
        SET
          status = 'rejected',
          review_note = ?,
          reviewed_by = ?,
          reviewed_at = ?,
          updated_at = ?
        WHERE id = ?
          AND status = 'pending'
      `).bind(
        reviewNote,
        admin.id,
        now,
        now,
        applicationId
      ).run();

      if (!rejection.meta?.changes) {
        return json({
          error: 'This application has already been reviewed.'
        }, 409);
      }

      await auditAdminAction(
        request,
        env,
        admin,
        'organization.application_rejected',
        'organization_application',
        applicationId
      );

      return json({
        success: true,
        status: 'rejected'
      });
    }

    const existing = await env.DB.prepare(`
      SELECT id
      FROM users
      WHERE clerk_id = ?
         OR username = ?
         OR email = ?
    `).bind(
      application.clerk_id,
      application.username,
      application.email
    ).first();

    if (existing) {
      return json({
        error: 'The applicant identity, username or email is already associated with an AURUM account.'
      }, 409);
    }

    const userId = crypto.randomUUID();

    /*
     * The application is claimed first.
     *
     * Every subsequent INSERT is conditional on that exact
     * application having been claimed by this approval.
     *
     * D1 batch execution is transactional. If provisioning
     * fails, the application claim is rolled back as well.
     */

    const statements = [

      env.DB.prepare(`
        UPDATE organization_applications
        SET
          status = 'approved',
          review_note = ?,
          reviewed_by = ?,
          reviewed_at = ?,
          organization_user_id = ?,
          updated_at = ?
        WHERE id = ?
          AND status = 'pending'
      `).bind(
        reviewNote || 'Organization verified.',
        admin.id,
        now,
        userId,
        now,
        applicationId
      ),

      env.DB.prepare(`
        INSERT INTO users (
          id,
          clerk_id,
          email,
          username,
          display_name,
          account_type,
		  age_confirmed_at,
          terms_accepted_version,
          terms_accepted_at,
          privacy_accepted_version,
          privacy_accepted_at,
          is_verified,
          tier,
          league,
          aurum_score,
          created_at,
          updated_at
        )
        SELECT
          ?,
          a.clerk_id,
          a.email,
          a.username,
          a.legal_name,
          'organization',
		  a.age_confirmed_at,
          a.terms_accepted_version,
          a.terms_accepted_at,
          a.privacy_accepted_version,
          a.privacy_accepted_at,
          1,
          'explorer',
          'bronze',
          0,
          ?,
          ?
        FROM organization_applications a
        WHERE a.id = ?
          AND a.status = 'approved'
          AND a.organization_user_id = ?
      `).bind(
        userId,
        now,
        now,
        applicationId,
        userId
      ),

      env.DB.prepare(`
        INSERT INTO organization_profiles (
          user_id,
          legal_name,
          registration_number,
          country,
          industry,
          website_url,
          description,
          verification_status,
          verified_at,
          created_at,
          updated_at
        )
        SELECT
          u.id,
          a.legal_name,
          a.registration_number,
          a.country,
          a.industry,
          a.website_url,
          a.description,
          'verified',
          ?,
          ?,
          ?
        FROM organization_applications a
        INNER JOIN users u
          ON u.id = a.organization_user_id
        WHERE a.id = ?
          AND a.status = 'approved'
          AND a.organization_user_id = ?
          AND u.account_type = 'organization'
      `).bind(
        now,
        now,
        now,
        applicationId,
        userId
      ),

      env.DB.prepare(`
        INSERT INTO wallets (
          id,
          user_id,
          balance_usd,
          total_deposited_usd,
          total_withdrawn_usd,
          total_tips_sent_usd,
          total_tips_received_usd,
          currency_preference,
          created_at,
          updated_at
        )
        SELECT
          ?,
          u.id,
          0,
          0,
          0,
          0,
          0,
          'USD',
          ?,
          ?
        FROM users u
        WHERE u.id = ?
          AND u.account_type = 'organization'
      `).bind(
        crypto.randomUUID(),
        now,
        now,
        userId
      )
    ];

    try {
      await env.DB.batch(statements);

      const activated = await env.DB.prepare(`
        SELECT
          a.status,
          a.organization_user_id,
          u.account_type,
          op.verification_status,
          w.id AS wallet_id
        FROM organization_applications a
        LEFT JOIN users u
          ON u.id = a.organization_user_id
        LEFT JOIN organization_profiles op
          ON op.user_id = u.id
        LEFT JOIN wallets w
          ON w.user_id = u.id
        WHERE a.id = ?
      `).bind(applicationId).first();

      if (
        activated?.status !== 'approved' ||
        activated?.organization_user_id !== userId ||
        activated?.account_type !== 'organization' ||
        activated?.verification_status !== 'verified' ||
        !activated?.wallet_id
      ) {
        return json({
          error: 'Organization activation could not be confirmed.'
        }, 500);
      }

      await auditAdminAction(
        request,
        env,
        admin,
        'organization.application_approved',
        'organization_application',
        applicationId
      );

      return json({
        success: true,
        status: 'approved',
        organization_user_id: userId
      });

    } catch (err) {
      console.error('Organization approval failed:', err);

      return json({
        error: 'Organization approval failed. No activation was confirmed.'
      }, 500);
	}
  }

	  // ============================================================
  // ORGANIZATION ACHIEVEMENTS
  // ============================================================

  // List verified organizations and their achievements.
  if (
    path === '/api/admin/organization-achievements' &&
    method === 'GET'
  ) {
    try {
      const { results } = await env.DB.prepare(`
        SELECT
          u.id AS organization_id,
          u.username,
          u.display_name,
          op.legal_name,
          op.industry,
          oa.id AS achievement_id,
          oa.achievement_key,
          oa.title,
          oa.description,
          oa.category,
          oa.awarded_at,
          oa.revoked_at
        FROM users u
        INNER JOIN organization_profiles op
          ON op.user_id = u.id
        LEFT JOIN organization_achievements oa
          ON oa.user_id = u.id
        WHERE u.account_type = 'organization'
          AND u.is_verified = 1
          AND op.verification_status = 'verified'
        ORDER BY
          op.legal_name ASC,
          oa.awarded_at DESC
      `).all();

      return json({ organizations: results || [] });

    } catch (err) {
      console.error('Organization achievements retrieval failed:', err);
      return json({
        error: 'Unable to retrieve organization achievements.'
      }, 500);
    }
  }

  // Award an achievement to a verified organization.
  const organizationAchievementMatch = path.match(
    /^\/api\/admin\/organizations\/([^/]+)\/achievements$/
  );

  if (
    organizationAchievementMatch &&
    method === 'POST'
  ) {
    const organizationId = organizationAchievementMatch[1];

    let body;

    try {
      body = await request.json();
    } catch {
      return json({ error: 'Invalid request body.' }, 400);
    }

    const title = String(body.title || '').trim();
    const description = String(body.description || '').trim();
    const category = String(body.category || '').trim();

    const allowedCategories = [
      'credibility',
      'sponsorship',
      'impact',
      'team',
      'work',
      'milestone',
      'special'
    ];

    if (
      title.length < 2 ||
      title.length > 160 ||
      description.length < 2 ||
      description.length > 2000 ||
      !allowedCategories.includes(category)
    ) {
      return json({
        error: 'Provide a valid title, description and achievement category.'
      }, 400);
    }

    try {
      const organization = await env.DB.prepare(`
        SELECT u.id
        FROM users u
        INNER JOIN organization_profiles op
          ON op.user_id = u.id
        WHERE u.id = ?
          AND u.account_type = 'organization'
          AND u.is_verified = 1
          AND op.verification_status = 'verified'
      `).bind(organizationId).first();

      if (!organization) {
        return json({
          error: 'Verified organization not found.'
        }, 404);
      }

      const now = new Date().toISOString();
      const achievementId = crypto.randomUUID();
      const achievementKey =
        `org:${category}:${crypto.randomUUID()}`;

      await env.DB.prepare(`
        INSERT INTO organization_achievements (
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
        VALUES (?, ?, ?, ?, ?, ?, 'admin', NULL, 'public', ?, ?)
      `).bind(
        achievementId,
        organizationId,
        achievementKey,
        title,
        description,
        category,
        now,
        now
      ).run();

      await auditAdminAction(
        request,
        env,
        admin,
        'organization.achievement_awarded',
        'organization_achievement',
        achievementId
      );

      return json({
        success: true,
        achievement_id: achievementId
      }, 201);

    } catch (err) {
      console.error('Organization achievement award failed:', err);

      return json({
        error: 'Unable to award organization achievement.'
      }, 500);
    }
  }

  // Revoke an existing organization achievement.
  const organizationAchievementRevokeMatch = path.match(
    /^\/api\/admin\/organizations\/([^/]+)\/achievements\/([^/]+)\/revoke$/
  );

  if (
    organizationAchievementRevokeMatch &&
    method === 'POST'
  ) {
    const organizationId = organizationAchievementRevokeMatch[1];
    const achievementId = organizationAchievementRevokeMatch[2];

    let body;

    try {
      body = await request.json();
    } catch {
      return json({ error: 'Invalid request body.' }, 400);
    }

    const reason = String(body.reason || '').trim();

    if (reason.length < 10 || reason.length > 1000) {
      return json({
        error: 'A revocation reason of 10–1000 characters is required.'
      }, 400);
    }

    try {
      const now = new Date().toISOString();

      const result = await env.DB.prepare(`
        UPDATE organization_achievements
        SET
          revoked_at = ?,
          revoked_by = ?,
          revocation_reason = ?
        WHERE id = ?
          AND user_id = ?
          AND revoked_at IS NULL
          AND EXISTS (
            SELECT 1
            FROM users
            WHERE users.id = organization_achievements.user_id
              AND users.account_type = 'organization'
          )
      `).bind(
        now,
        admin.id,
        reason,
        achievementId,
        organizationId
      ).run();

      if (!result.meta?.changes) {
        return json({
          error: 'Active organization achievement not found.'
        }, 404);
      }

      await auditAdminAction(
        request,
        env,
        admin,
        'organization.achievement_revoked',
        'organization_achievement',
        achievementId
      );

      return json({ success: true });

    } catch (err) {
      console.error('Organization achievement revocation failed:', err);

      return json({
        error: 'Unable to revoke organization achievement.'
      }, 500);
    }
  }
	  // ── Stage 5.6 Task 2: Skill evidence verification ───────

  if (path === '/api/admin/skill-evidence' && method === 'GET') {
    const url = new URL(request.url);
    const status = url.searchParams.get('status') || 'pending';
    const limit = Number(url.searchParams.get('limit') || 50);
    const offset = Number(url.searchParams.get('offset') || 0);

    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100 ||
      !Number.isInteger(offset) ||
      offset < 0
    ) {
      return json(
        { error: 'Invalid pagination parameters' },
        400
      );
    }

    try {
      const result = await getSkillEvidenceQueue(
        env.DB,
        status,
        limit,
        offset
      );

      if (result.error) {
        return json(
          { error: result.error },
          result.status || 400
        );
      }

      return json(result);
    } catch (error) {
      console.error('Skill evidence queue error:', error);
      return json(
        { error: 'Unable to retrieve skill evidence queue' },
        500
      );
    }
  }

  const skillEvidenceReviewMatch = path.match(
    /^\/api\/admin\/skill-evidence\/([^/]+)\/review$/
  );

  if (skillEvidenceReviewMatch && method === 'POST') {
    try {
      const body = await request.json();

      const result = await reviewSkillEvidence(
        skillEvidenceReviewMatch[1],
        admin.id,
        body,
        env.DB
      );

      if (result.error) {
        return json(
          { error: result.error },
          result.status || 400
        );
      }

      await auditAdminAction(
        request,
        env,
        admin,
        `skill_evidence.${body.decision}`,
        'skill_evidence',
        skillEvidenceReviewMatch[1]
      );

      return json(result);
    } catch (error) {
      console.error('Skill evidence review error:', error);
      return json(
        { error: 'Unable to review skill evidence' },
        500
      );
    }
  }
	  // ── Stage 5.3: Judging correction administration ─────────
  if (path === '/api/admin/judging-corrections' && method === 'GET') {
    const status = new URL(request.url).searchParams.get('status') || 'pending';

    try {
      const result = await getJudgingCorrectionQueue(env.DB, status);

      if (result.error) {
        return json({ error: result.error }, result.status || 400);
      }

      return json(result);
    } catch (err) {
      console.error('Judging correction queue error:', err);
      return json({ error: 'Unable to load judging correction requests' }, 500);
    }
  }

  const judgingCorrectionReviewMatch = path.match(
    /^\/api\/admin\/judging-corrections\/([^/]+)\/review$/
  );

  if (judgingCorrectionReviewMatch && method === 'POST') {
    try {
      const body = await request.json();

      const result = await reviewJudgingCorrection(
        judgingCorrectionReviewMatch[1],
        admin.id,
        body,
        env.DB
      );

      if (result.error) {
        return json({ error: result.error }, result.status || 400);
      }

      await auditAdminAction(
        request,
        env,
        admin,
        'judging_correction_reviewed',
        'judging_correction',
        judgingCorrectionReviewMatch[1]
      );

      return json(result);
    } catch (err) {
      console.error('Judging correction review error:', err);
      return json({ error: 'Unable to review judging correction request' }, 500);
    }
  }
    // ── GET /api/admin/event-deliveries/dead-letter ──────────
  // Platform-admin-only, read-only inspection of failed event deliveries.
  if (path === '/api/admin/event-deliveries/dead-letter' && method === 'GET') {
    const url = new URL(request.url);
    const rawLimit = Number(url.searchParams.get('limit') ?? 50);
    const rawOffset = Number(url.searchParams.get('offset') ?? 0);

    if (
      !Number.isInteger(rawLimit) ||
      rawLimit < 1 ||
      rawLimit > 100 ||
      !Number.isInteger(rawOffset) ||
      rawOffset < 0
    ) {
      return json({ error: 'Invalid pagination parameters' }, 400);
    }

    try {
      const countResult = await env.DB.prepare(`
        SELECT COUNT(*) AS total
        FROM domain_event_deliveries
        WHERE status = 'dead_letter'
      `).first();

      const result = await env.DB.prepare(`
        SELECT
          d.id AS delivery_id,
          d.event_id,
          e.event_type,
          d.consumer_key,
          d.attempts,
          d.last_error,
          d.available_at,
          d.processed_at,
          d.created_at,
          d.updated_at
        FROM domain_event_deliveries d
        INNER JOIN domain_events e
          ON e.event_id = d.event_id
        WHERE d.status = 'dead_letter'
        ORDER BY d.updated_at DESC, d.id DESC
        LIMIT ? OFFSET ?
      `).bind(rawLimit, rawOffset).all();

      return json({
        dead_letters: result.results ?? [],
        total: countResult?.total ?? 0,
        limit: rawLimit,
        offset: rawOffset,
      });
    } catch (err) {
      console.error(
        '[admin] Dead-letter retrieval failed:',
        err?.name || 'DatabaseError',
      );
      return json({ error: 'Unable to retrieve dead-letter deliveries' }, 500);
    }
  }
    // ── GET /api/admin/audit-log ──────────────────────────────
  // Platform-admin-only, read-only security audit history.
  if (path === '/api/admin/audit-log' && method === 'GET') {
    const url = new URL(request.url);

    const rawLimit = Number(url.searchParams.get('limit') ?? 50);
    const rawOffset = Number(url.searchParams.get('offset') ?? 0);

    if (
      !Number.isInteger(rawLimit) ||
      rawLimit < 1 ||
      rawLimit > 100 ||
      !Number.isInteger(rawOffset) ||
      rawOffset < 0
    ) {
      return json({ error: 'Invalid pagination parameters' }, 400);
    }

    const filters = [
      ['action', 'action'],
      ['actor_type', 'actor_type'],
      ['actor_id', 'actor_id'],
      ['outcome', 'outcome'],
      ['resource_type', 'resource_type'],
      ['request_id', 'request_id'],
    ];

    const conditions = [];
    const values = [];

    for (const [parameter, column] of filters) {
      const value = url.searchParams.get(parameter)?.trim();

      if (value) {
        if (value.length > 120) {
          return json({ error: `Invalid ${parameter} filter` }, 400);
        }

        conditions.push(`${column} = ?`);
        values.push(value);
      }
    }

    const whereClause = conditions.length
      ? `WHERE ${conditions.join(' AND ')}`
      : '';

    try {
      const countResult = await env.DB.prepare(`
        SELECT COUNT(*) AS total
        FROM security_audit_log
        ${whereClause}
      `).bind(...values).first();

      const result = await env.DB.prepare(`
        SELECT
          id,
          actor_id,
          actor_type,
          action,
          resource_type,
          resource_id,
          outcome,
          request_id,
          metadata_json,
          created_at
        FROM security_audit_log
        ${whereClause}
        ORDER BY created_at DESC, id DESC
        LIMIT ? OFFSET ?
      `).bind(...values, rawLimit, rawOffset).all();

      const events = (result.results ?? []).map(event => {
        let metadata = null;

        if (event.metadata_json) {
          try {
            metadata = JSON.parse(event.metadata_json);
          } catch {
            metadata = null;
          }
        }

        return {
          id: event.id,
          actor_id: event.actor_id,
          actor_type: event.actor_type,
          action: event.action,
          resource_type: event.resource_type,
          resource_id: event.resource_id,
          outcome: event.outcome,
          request_id: event.request_id,
          metadata,
          created_at: event.created_at,
        };
      });

      return json({
        events,
        total: countResult?.total ?? 0,
        limit: rawLimit,
        offset: rawOffset,
      });
    } catch (err) {
      console.error('Audit log retrieval failed:', err);
      return json({ error: 'Unable to retrieve audit log' }, 500);
    }
  }

  // ── GET /api/admin/check — frontend admin-status probe ───
  if (path === '/api/admin/check' && method === 'GET') {
    return json({ is_admin: true });
  }
	
  // ── GET /api/admin/badge-requests ────────────────────────
  if (path === '/api/admin/badge-requests' && method === 'GET') {
    const url    = new URL(request.url);
    const limit  = parseInt(url.searchParams.get('limit')  ?? '50');
    const offset = parseInt(url.searchParams.get('offset') ?? '0');

    try {
      const requests = await getPendingBadgeRequests(env, limit, offset);
      return json({ requests });
    } catch (err) {
      console.error(err); return json({ error: "Something went wrong" }, 500);
    }
  }

  // ── GET /api/admin/badge-requests/:id ────────────────────
  const badgeReqMatch = path.match(/^\/api\/admin\/badge-requests\/([^/]+)$/);
  if (badgeReqMatch && method === 'GET') {
    try {
      const result = await getBadgeRequest(badgeReqMatch[1], env);
      return json(result);
    } catch (err) {
      return json({ error: err.message }, 404);
    }
  }

    // ── POST /api/admin/badge-requests/:id/approve ───────────
  const badgeApproveMatch = path.match(/^\/api\/admin\/badge-requests\/([^/]+)\/approve$/);
  if (badgeApproveMatch && method === 'POST') {
    try {
      const result = await approveBadgeRequest(badgeApproveMatch[1], admin.id, env);

      await auditAdminAction(request, env, admin, 'badge_request.approved', 'badge_request', badgeApproveMatch[1]);

      return json(result);
    } catch (err) {
      return json({ error: err.message }, 400);
    }
  }

  // ── POST /api/admin/badge-requests/:id/reject ────────────
  const badgeRejectMatch = path.match(/^\/api\/admin\/badge-requests\/([^/]+)\/reject$/);
  if (badgeRejectMatch && method === 'POST') {
    const { reason } = await request.json();
    try {
      const result = await rejectBadgeRequest(badgeRejectMatch[1], admin.id, reason, env);

      await auditAdminAction(request, env, admin, 'badge_request.rejected', 'badge_request', badgeRejectMatch[1]);

      return json(result);
    } catch (err) {
      return json({ error: err.message }, 400);
    }
  }

  // ── GET /api/admin/disputes ──────────────────────────────
  if (path === '/api/admin/disputes' && method === 'GET') {
    const url    = new URL(request.url);
    const limit  = parseInt(url.searchParams.get('limit')  ?? '50');
    const offset = parseInt(url.searchParams.get('offset') ?? '0');

    try {
      const disputes = await getDisputeQueue(env, limit, offset);
      return json({ disputes });
    } catch (err) {
      console.error(err); return json({ error: "Something went wrong" }, 500);
    }
  }

  // ── GET /api/admin/disputes/:postId ──────────────────────
  const disputeDetailMatch = path.match(/^\/api\/admin\/disputes\/([^/]+)$/);
  if (disputeDetailMatch && method === 'GET') {
    try {
      const result = await getDisputeDetail(disputeDetailMatch[1], env);
      return json(result);
    } catch (err) {
      return json({ error: err.message }, 404);
    }
  }

  // ── POST /api/admin/disputes/:postId/verify ──────────────
  const disputeVerifyMatch = path.match(/^\/api\/admin\/disputes\/([^/]+)\/verify$/);
  if (disputeVerifyMatch && method === 'POST') {
    try {
      const result = await verifyDisputedPost(disputeVerifyMatch[1], admin.id, env);
	  await auditAdminAction(request, env, admin, 'dispute.verified', 'post', disputeVerifyMatch[1]);
      return json(result);
    } catch (err) {
      return json({ error: err.message }, 400);
    }
  }

  // ── POST /api/admin/disputes/:postId/slash ───────────────
  const disputeSlashMatch = path.match(/^\/api\/admin\/disputes\/([^/]+)\/slash$/);
  if (disputeSlashMatch && method === 'POST') {
    const { reason } = await request.json();
    try {
      const result = await slashDisputedPost(disputeSlashMatch[1], admin.id, reason, env);
      await auditAdminAction(request, env, admin, 'dispute.slashed', 'post', disputeSlashMatch[1]);
      return json(result);
    } catch (err) {
      return json({ error: err.message }, 400);
    }
  }

	// ── POST /api/admin/disputes/:postId/appeal-decision ─────
  const appealDecisionMatch = path.match(/^\/api\/admin\/disputes\/([^/]+)\/appeal-decision$/);
  if (appealDecisionMatch && method === 'POST') {
    const { decision } = await request.json();
    if (!['upheld', 'rejected'].includes(decision)) {
      return json({ error: 'decision must be upheld or rejected' }, 400);
    }
    try {
      const result = await decideAppeal(appealDecisionMatch[1], decision, admin.id, env);
	  await auditAdminAction(request, env, admin, 'dispute.appeal_decided', 'post', appealDecisionMatch[1]);
      return json(result);
    } catch (err) {
      return json({ error: err.message }, 400);
    }
  }
	
  // ── GET /api/admin/flags ─────────────────────────────────
  if (path === '/api/admin/flags' && method === 'GET') {
    const url    = new URL(request.url);
    const limit  = parseInt(url.searchParams.get('limit')  ?? '50');
    const offset = parseInt(url.searchParams.get('offset') ?? '0');

    try {
      const flags = await getPendingFlags(env, limit, offset);
      return json({ flags });
    } catch (err) {
      console.error(err); return json({ error: "Something went wrong" }, 500);
    }
  }

  // ── POST /api/admin/flags/:id/resolve ────────────────────
  const flagResolveMatch = path.match(/^\/api\/admin\/flags\/([^/]+)\/resolve$/);
  if (flagResolveMatch && method === 'POST') {
    const { decision, action_taken } = await request.json();
    try {
      const result = await resolveFlag(flagResolveMatch[1], admin.id, decision, action_taken, env);
	  await auditAdminAction(request, env, admin, 'moderation.flag_resolved', 'moderation_flag', flagResolveMatch[1]);
      return json(result);
    } catch (err) {
      return json({ error: err.message }, 400);
    }
  }

// ── GET /api/admin/challenge-entries/unscored ───────────
  if (path === '/api/admin/challenge-entries/unscored' && method === 'GET') {
    const url    = new URL(request.url);
    const limit  = parseInt(url.searchParams.get('limit')  ?? '50');
    const offset = parseInt(url.searchParams.get('offset') ?? '0');
    try {
      const entries = await getUnscoredEntries(env, limit, offset);
      return json({ entries });
    } catch (err) {
      console.error(err); return json({ error: "Something went wrong" }, 500);
    }
  }

  // ── GET /api/admin/challenges/resolvable ─────────────────
  if (path === '/api/admin/challenges/resolvable' && method === 'GET') {
    const url    = new URL(request.url);
    const limit  = parseInt(url.searchParams.get('limit')  ?? '50');
    const offset = parseInt(url.searchParams.get('offset') ?? '0');
    try {
      const challenges = await getResolvableChallenges(env, limit, offset);
      return json({ challenges });
    } catch (err) {
      console.error(err); return json({ error: "Something went wrong" }, 500);
    }
  }

  // ── GET /api/admin/duels/disputes ────────────────────────
  if (path === '/api/admin/duels/disputes' && method === 'GET') {
    const url    = new URL(request.url);
    const limit  = parseInt(url.searchParams.get('limit')  ?? '50');
    const offset = parseInt(url.searchParams.get('offset') ?? '0');
    try {
      const duels = await getDisputedDuels(env, limit, offset);
      return json({ duels });
    } catch (err) {
      console.error(err); return json({ error: "Something went wrong" }, 500);
    }
  }

  // ── GET /api/admin/crew-battles/disputes ─────────────────
  if (path === '/api/admin/crew-battles/disputes' && method === 'GET') {
    const url    = new URL(request.url);
    const limit  = parseInt(url.searchParams.get('limit')  ?? '50');
    const offset = parseInt(url.searchParams.get('offset') ?? '0');
    try {
      const battles = await getDisputedCrewBattles(env, limit, offset);
      return json({ battles });
    } catch (err) {
      console.error(err); return json({ error: "Something went wrong" }, 500);
    }
  }

  // ── GET /api/admin/crew-spends/flags ─────────────────────
  if (path === '/api/admin/crew-spends/flags' && method === 'GET') {
    const url    = new URL(request.url);
    const limit  = parseInt(url.searchParams.get('limit')  ?? '50');
    const offset = parseInt(url.searchParams.get('offset') ?? '0');
    try {
      const flags = await getFlaggedCrewSpends(env, limit, offset);
      return json({ flags });
    } catch (err) {
      console.error(err); return json({ error: "Something went wrong" }, 500);
    }
  }

  // ── POST /api/admin/crew-spends/flags/:id/resolve ────────
  const spendFlagResolveMatch = path.match(/^\/api\/admin\/crew-spends\/flags\/([^/]+)\/resolve$/);
  if (spendFlagResolveMatch && method === 'POST') {
    const { decision, admin_notes } = await request.json();
    try {
      const result = await resolveCrewSpendFlag(spendFlagResolveMatch[1], admin.id, decision, admin_notes, env.DB);
      if (result.error) return json({ error: result.error }, 400);

await auditAdminAction(request, env, admin, 'crew_spend.flag_resolved', 'crew_spend_flag', spendFlagResolveMatch[1]);

return json(result);
    } catch (err) {
      console.error(err); return json({ error: "Something went wrong" }, 500);
    }
  }
	
  // ── GET /api/admin/analytics/summary ────────────────────
  if (path === '/api/admin/analytics/summary' && method === 'GET') {
    try {
      const summary = await getPlatformSummary(env);
      return json(summary);
    } catch (err) {
      console.error(err); return json({ error: "Something went wrong" }, 500);
    }
  }

  // ── GET /api/admin/analytics/dau ────────────────────────
  if (path === '/api/admin/analytics/dau' && method === 'GET') {
    try {
      const dau = await getDailyActiveUsers(env);
      return json(dau);
    } catch (err) {
      console.error(err); return json({ error: "Something went wrong" }, 500);
    }
  }

  // ── GET /api/admin/analytics/dau/trend ──────────────────
  if (path === '/api/admin/analytics/dau/trend' && method === 'GET') {
    const url  = new URL(request.url);
    const days = parseInt(url.searchParams.get('days') ?? '30');
    try {
      const trend = await getDauTrend(env, days);
      return json({ trend });
    } catch (err) {
      console.error(err); return json({ error: "Something went wrong" }, 500);
    }
  }

  // ── GET /api/admin/analytics/treasury ───────────────────
  if (path === '/api/admin/analytics/treasury' && method === 'GET') {
    try {
      const stats = await getTreasuryStats(env);
      return json(stats);
    } catch (err) {
      console.error(err); return json({ error: "Something went wrong" }, 500);
    }
  }

  // ── GET /api/admin/analytics/revenue ────────────────────
  if (path === '/api/admin/analytics/revenue' && method === 'GET') {
    const url    = new URL(request.url);
    const period = url.searchParams.get('period') ?? 'month';
    try {
      const revenue = await getRevenueBreakdown(env, period);
      return json(revenue);
    } catch (err) {
      console.error(err); return json({ error: "Something went wrong" }, 500);
    }
  }

  // ── GET /api/admin/analytics/top-performers ─────────────
  if (path === '/api/admin/analytics/top-performers' && method === 'GET') {
    const url   = new URL(request.url);
    const limit = parseInt(url.searchParams.get('limit') ?? '10');
    try {
      const performers = await getTopPerformers(env, limit);
      return json(performers);
    } catch (err) {
      console.error(err); return json({ error: "Something went wrong" }, 500);
    }
  }

  // ── POST /api/admin/users/:userId/ban ────────────────────
  const banMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/ban$/);
  if (banMatch && method === 'POST') {
    const { reason } = await request.json();
    try {
      await env.DB.prepare(`
        UPDATE users SET is_suspended = 1, suspension_reason = ?
        WHERE id = ?
      `).bind(reason ?? null, banMatch[1]).run();

await auditAdminAction(request, env, admin, 'user.banned', 'user', banMatch[1]);

return json({ success: true, userId: banMatch[1], action: 'banned' });
    } catch (err) {
      console.error(err); return json({ error: "Something went wrong" }, 500);
    }
  }

  // ── POST /api/admin/users/:userId/unban ──────────────────
  const unbanMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/unban$/);
  if (unbanMatch && method === 'POST') {
    try {
      await env.DB.prepare(`
        UPDATE users SET is_suspended = 0, suspension_reason = NULL
        WHERE id = ?
      `).bind(unbanMatch[1]).run();

await auditAdminAction(request, env, admin, 'user.unbanned', 'user', unbanMatch[1]);

return json({ success: true, userId: unbanMatch[1], action: 'unbanned' });
    } catch (err) {
      console.error(err); return json({ error: "Something went wrong" }, 500);
    }
  }

  // ── POST /api/admin/users/:userId/tier ───────────────────
  // Fix 8 — tier change to sovereign must create or validate subscription record
  const tierMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/tier$/);
  if (tierMatch && method === 'POST') {
    const { tier } = await request.json();
    const allowed  = ['explorer', 'contender', 'sovereign'];
    if (!allowed.includes(tier)) {
      return json({ error: `tier must be one of: ${allowed.join(', ')}` }, 400);
    }

    const userId = tierMatch[1];

    try {
      // Fix 8 — if setting sovereign, ensure an active subscription record exists
      if (tier === 'sovereign') {
        const existingSub = await env.DB.prepare(`
          SELECT id, status FROM subscriptions
          WHERE user_id = ? AND tier = 'sovereign'
          ORDER BY created_at DESC
          LIMIT 1
        `).bind(userId).first();

        const now       = new Date().toISOString();
        const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

        if (!existingSub) {
          // No subscription record at all — create one marked as admin-granted
          await env.DB.prepare(`
            INSERT INTO subscriptions
              (user_id, tier, status, payment_reference, activated_at, expires_at, created_at)
            VALUES (?, 'sovereign', 'active', ?, ?, ?, ?)
          `).bind(userId, `admin:${admin.id}:${crypto.randomUUID()}`, now, expiresAt, now).run();
        } else if (existingSub.status !== 'active') {
          // Record exists but is not active — reactivate it
          await env.DB.prepare(`
            UPDATE subscriptions
            SET status       = 'active',
                activated_at = ?,
                expires_at   = ?
            WHERE user_id = ? AND tier = 'sovereign'
          `).bind(now, expiresAt, userId).run();
        }
        // If already active — leave it untouched
      }

      await env.DB.prepare(`
        UPDATE users SET tier = ? WHERE id = ?
      `).bind(tier, userId).run();
		await auditAdminAction(request, env, admin, 'user.tier_changed', 'user', userId);

      return json({ success: true, userId, tier });
    } catch (err) {
      console.error(err); return json({ error: "Something went wrong" }, 500);
    }
  }

  // ── POST /api/admin/users/:userId/score ──────────────────
  // Fix 7 — uses addScoreEvent instead of raw SQL update
  const scoreMatch = path.match(/^\/api\/admin\/users\/([^/]+)\/score$/);
  if (scoreMatch && method === 'POST') {
    const { delta, reason } = await request.json();
    if (typeof delta !== 'number') {
      return json({ error: 'delta must be a number (positive or negative)' }, 400);
    }

    const userId = scoreMatch[1];

    try {
      const user = await env.DB.prepare(`
        SELECT aurum_score FROM users WHERE id = ?
      `).bind(userId).first();

      if (!user) return json({ error: 'User not found' }, 404);

      // Fix 7 — route through score engine, never raw SQL
      // addScoreEvent handles the update, league reassignment, and badge checks
      const newScore = await addScoreEvent(
        userId,
        'admin_adjustment',
        delta,
        { note: reason ? `Admin adjustment: ${reason}` : `Admin adjustment by ${admin.id}` },
        env.DB,
      );
		await auditAdminAction(request, env, admin, 'user.score_adjusted', 'user', userId);

      return json({ success: true, userId, delta, newScore });
    } catch (err) {
      console.error(err); return json({ error: "Something went wrong" }, 500);
    }
  }

  return null;
}

// ── Helper ────────────────────────────────────────────────────────────────────
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
