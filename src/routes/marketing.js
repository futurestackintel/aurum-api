import { requireAuth } from '../middleware/auth.js';

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function getAccount(db, clerkId) {
  return db.prepare(`
    SELECT id, referral_code
    FROM users
    WHERE clerk_id = ?
      AND deleted_at IS NULL
  `).bind(clerkId).first();
}

export async function handleMarketingRoutes(pathname, request, env) {
  const supportedPaths = new Set([
    '/api/marketer/dashboard',
    '/api/marketer/apply',
    '/api/marketer/payouts/request',
  ]);

  if (!supportedPaths.has(pathname)) return null;

  const auth = await requireAuth(request, env);
  if (auth.error) return json({ error: auth.error }, 401);

  const db = env.DB;

  try {
    const user = await getAccount(db, auth.id);
    if (!user) return json({ error: 'AURUM account not found.' }, 404);

    if (pathname === '/api/marketer/dashboard' && request.method === 'GET') {
            const [application, marketer, commissions, payouts, payoutSettings] =
        await Promise.all([
          db.prepare(`
            SELECT id, status, promotion_channels_json,
                   audience_description, application_note,
                   review_note, created_at, reviewed_at
            FROM marketer_applications
            WHERE user_id = ?
            ORDER BY created_at DESC
            LIMIT 1
          `).bind(user.id).first(),

          db.prepare(`
            SELECT status, approved_at
            FROM marketers
            WHERE user_id = ?
          `).bind(user.id).first(),

          db.prepare(`
            SELECT
              rc.id,
              rc.currency_code,
              fc.minor_unit_exponent,
              rc.deposit_amount_minor,
              rc.commission_rate_bps,
              rc.commission_amount_minor,
              rc.status,
              rc.created_at
            FROM referral_commissions rc
            JOIN financial_currencies fc
              ON fc.currency_code = rc.currency_code
            WHERE rc.marketer_id = ?
            ORDER BY rc.created_at DESC
            LIMIT 100
          `).bind(user.id).all(),

          db.prepare(`
            SELECT
              id, currency_code, amount_minor, status,
              requested_at, payment_due_at, paid_at,
              external_payment_reference, admin_note
            FROM marketer_payout_requests
            WHERE marketer_id = ?
            ORDER BY requested_at DESC
            LIMIT 50
          `).bind(user.id).all(),

          db.prepare(`
            SELECT
              rcs.currency_code,
              rcs.commission_rate_bps,
              rcs.minimum_payout_minor,
              fc.minor_unit_exponent
            FROM referral_commission_settings rcs
            JOIN financial_currencies fc
              ON fc.currency_code = rcs.currency_code
            WHERE rcs.is_enabled = 1
            ORDER BY rcs.currency_code
          `).bind().all(),
        ]);
      const totals = await db.prepare(`
        SELECT
          currency_code,
          SUM(CASE WHEN status = 'eligible' THEN commission_amount_minor ELSE 0 END)
            AS eligible_minor,
          SUM(CASE WHEN status = 'paid' THEN commission_amount_minor ELSE 0 END)
            AS paid_minor
        FROM referral_commissions
        WHERE marketer_id = ?
        GROUP BY currency_code
        ORDER BY currency_code
      `).bind(user.id).all();

      let channels = [];
      if (application?.promotion_channels_json) {
        try {
          channels = JSON.parse(application.promotion_channels_json);
        } catch {
          channels = [];
        }
      }

      return json({
        referral_code: user.referral_code,
        referral_link: user.referral_code
          ? `https://tryaurum.store/register?ref=${encodeURIComponent(user.referral_code)}`
          : null,
        application: application ? {
          ...application,
          promotion_channels: channels,
        } : null,
        marketer: marketer || null,
                currency_totals: totals.results || [],
        commissions: commissions.results || [],
        payouts: payouts.results || [],
        payout_settings: payoutSettings.results || [],
      });
    }

    if (pathname === '/api/marketer/apply' && request.method === 'POST') {
      const body = await request.json();
      const channels = Array.isArray(body.promotion_channels)
        ? [...new Set(body.promotion_channels
            .filter(value => typeof value === 'string')
            .map(value => value.trim())
            .filter(Boolean))]
        : [];
      const audience = typeof body.audience_description === 'string'
        ? body.audience_description.trim()
        : '';
      const note = typeof body.application_note === 'string'
        ? body.application_note.trim()
        : '';

      if (
        channels.length === 0 ||
        channels.length > 10 ||
        channels.some(value => value.length > 60) ||
        audience.length < 20 ||
        audience.length > 1500 ||
        note.length > 1500
      ) {
        return json({
          error: 'Provide at least one valid promotion channel and an audience description of 20–1,500 characters.',
        }, 400);
      }

      const existingMarketer = await db.prepare(`
        SELECT status FROM marketers WHERE user_id = ?
      `).bind(user.id).first();

      if (existingMarketer?.status === 'active') {
        return json({ error: 'You are already an approved marketer.' }, 409);
      }

      const existingApplication = await db.prepare(`
        SELECT id, status
        FROM marketer_applications
        WHERE user_id = ?
          AND status IN ('pending', 'approved')
        LIMIT 1
      `).bind(user.id).first();

      if (existingApplication) {
        return json({
          error: existingApplication.status === 'pending'
            ? 'Your marketer application is already awaiting review.'
            : 'Your marketer application has already been approved.',
          application_id: existingApplication.id,
          status: existingApplication.status,
        }, 409);
      }

      const now = new Date().toISOString();
      const applicationId = crypto.randomUUID();

      await db.prepare(`
        INSERT INTO marketer_applications (
          id, user_id, promotion_channels_json,
          audience_description, application_note,
          status, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)
      `).bind(
        applicationId,
        user.id,
        JSON.stringify(channels),
        audience,
        note || null,
        now,
        now
      ).run();

      return json({
        success: true,
        application_id: applicationId,
        status: 'pending',
        message: 'Your marketer application has been submitted for review.',
      }, 201);
    }

    if (pathname === '/api/marketer/payouts/request' && request.method === 'POST') {
      const body = await request.json();
      const currencyCode = typeof body.currency_code === 'string'
        ? body.currency_code.trim().toUpperCase()
        : '';

      if (!/^[A-Z]{3}$/.test(currencyCode)) {
        return json({ error: 'A valid three-letter currency_code is required.' }, 400);
      }

      const marketer = await db.prepare(`
        SELECT status FROM marketers WHERE user_id = ?
      `).bind(user.id).first();

      if (marketer?.status !== 'active') {
        return json({ error: 'Only approved, active marketers can request payouts.' }, 403);
      }

      const setting = await db.prepare(`
        SELECT minimum_payout_minor
        FROM referral_commission_settings
        WHERE currency_code = ?
      `).bind(currencyCode).first();

      if (!setting) {
        return json({ error: `Payouts are not configured for ${currencyCode}.` }, 400);
      }

      const { results: eligible } = await db.prepare(`
        SELECT rc.id, rc.commission_amount_minor
        FROM referral_commissions rc
        LEFT JOIN marketer_payout_items mpi
          ON mpi.commission_id = rc.id
        WHERE rc.marketer_id = ?
          AND rc.currency_code = ?
          AND rc.status = 'eligible'
          AND mpi.commission_id IS NULL
        ORDER BY rc.created_at ASC, rc.id ASC
      `).bind(user.id, currencyCode).all();

      const totalMinor = (eligible || []).reduce(
        (sum, row) => sum + Number(row.commission_amount_minor),
        0
      );

      if (!Number.isSafeInteger(totalMinor) || totalMinor <= 0) {
        return json({ error: 'There are no eligible commissions available for this currency.' }, 400);
      }

      if (totalMinor < Number(setting.minimum_payout_minor)) {
        return json({
          error: 'Your eligible balance has not reached the minimum payout threshold.',
          eligible_amount_minor: totalMinor,
          minimum_payout_minor: Number(setting.minimum_payout_minor),
          currency_code: currencyCode,
        }, 400);
      }

      const now = new Date();
      const requestedAt = now.toISOString();
      const paymentDueAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
      const payoutId = crypto.randomUUID();

      const statements = [
        db.prepare(`
          INSERT INTO marketer_payout_requests (
            id, marketer_id, currency_code, amount_minor,
            status, requested_at, payment_due_at,
            created_at, updated_at
          )
          VALUES (?, ?, ?, ?, 'requested', ?, ?, ?, ?)
        `).bind(
          payoutId, user.id, currencyCode, totalMinor,
          requestedAt, paymentDueAt, requestedAt, requestedAt
        ),
        ...(eligible || []).map(row => db.prepare(`
          INSERT INTO marketer_payout_items (
            payout_request_id, commission_id, amount_minor, created_at
          )
          VALUES (?, ?, ?, ?)
        `).bind(
          payoutId,
          row.id,
          Number(row.commission_amount_minor),
          requestedAt
        )),
      ];

      await db.batch(statements);

      return json({
        success: true,
        payout_request_id: payoutId,
        currency_code: currencyCode,
        amount_minor: totalMinor,
        status: 'requested',
        requested_at: requestedAt,
        payment_due_at: paymentDueAt,
        message: 'Your payout request has been submitted. AURUM will communicate payment within 7 days.',
      }, 201);
    }

    return null;
  } catch (error) {
    console.error('Marketer route error:', error);
    if (String(error.message || '').includes('UNIQUE constraint failed')) {
      return json({ error: 'Some commissions are already attached to another payout request. Refresh your dashboard and try again.' }, 409);
    }
    return json({ error: 'Unable to complete this marketer request. Please try again.' }, 500);
  }
}

/**
 * Records a commission only for the first successfully settled deposit
 * made by a user referred by an active marketer. This function never
 * creates a wallet credit or financial ledger transaction.
 */
export async function recordFirstDepositReferralCommission(db, operationId) {
  const operation = await db.prepare(`
    SELECT id, user_id, amount_minor, currency_code, completed_at
    FROM financial_payment_operations
    WHERE id = ?
      AND operation_type = 'deposit'
      AND status = 'succeeded'
  `).bind(operationId).first();

  if (!operation) return { created: false, reason: 'deposit_not_succeeded' };

  const firstDeposit = await db.prepare(`
    SELECT id
    FROM financial_payment_operations
    WHERE user_id = ?
      AND operation_type = 'deposit'
      AND status = 'succeeded'
    ORDER BY completed_at ASC, id ASC
    LIMIT 1
  `).bind(operation.user_id).first();

  if (firstDeposit?.id !== operation.id) {
    return { created: false, reason: 'not_first_successful_deposit' };
  }

    const referral = await db.prepare(`
    SELECT
      u.referred_by AS marketer_id,
      m.status AS marketer_status
    FROM users u
    LEFT JOIN marketers m
      ON m.user_id = u.referred_by
    WHERE u.id = ?
      AND u.referred_by IS NOT NULL
  `).bind(operation.user_id).first();

  if (referral?.marketer_id === operation.user_id) {
    return {
      created: false,
      reason: 'self_referral_blocked',
    };
	}

  if (!referral?.marketer_id || referral.marketer_status !== 'active') {
    return { created: false, reason: 'no_active_referring_marketer' };
  }

  const setting = await db.prepare(`
    SELECT commission_rate_bps
    FROM referral_commission_settings
    WHERE currency_code = ?
      AND is_enabled = 1
  `).bind(operation.currency_code).first();

  const rateBps = Number(setting?.commission_rate_bps || 0);
  if (!Number.isInteger(rateBps) || rateBps <= 0 || rateBps > 10000) {
    return { created: false, reason: 'commission_not_enabled' };
  }

  const depositMinor = Number(operation.amount_minor);
  const commissionMinor = Math.floor(depositMinor * rateBps / 10000);

  if (
    !Number.isSafeInteger(depositMinor) ||
    depositMinor <= 0 ||
    !Number.isSafeInteger(commissionMinor) ||
    commissionMinor <= 0
  ) {
    return { created: false, reason: 'commission_amount_below_one_minor_unit' };
  }

  const now = new Date().toISOString();
  const result = await db.prepare(`
    INSERT OR IGNORE INTO referral_commissions (
      id, marketer_id, referred_user_id, deposit_operation_id,
      currency_code, deposit_amount_minor, commission_rate_bps,
      commission_amount_minor, status, created_at, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'eligible', ?, ?)
  `).bind(
    crypto.randomUUID(),
    referral.marketer_id,
    operation.user_id,
    operation.id,
    operation.currency_code,
    depositMinor,
    rateBps,
    commissionMinor,
    now,
    now
  ).run();

  return {
    created: result.meta?.changes === 1,
    reason: result.meta?.changes === 1 ? 'commission_recorded' : 'already_recorded',
  };
        }
