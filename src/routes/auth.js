// ============================================================
// AURUM Auth Routes
// POST /auth/register
// GET  /auth/me
// FIX: GET /api/auth/me was missing profile_visibility,
// hide_aurum_score, and hide_league in its SELECT — settings.html
// reads these to set toggle states on page load, so without them
// the Public Profile / Hide Aurum Score / Hide League toggles could
// never reflect what was actually saved, regardless of what the
// save side does. Added below.
// ============================================================

import { requireAuth } from "../middleware/auth.js";
import { PaymentService } from "../services/payments.js";
import { jsonResponse } from '../http.js';

const REFERRAL_SIGNUP_POINTS = 50;
const TERMS_VERSION = '2026-12-16';
const PRIVACY_VERSION = '2026-12-16';

function validateLegalAcceptance(body) {
  return (
    body?.age_confirmed === true &&
    body?.terms_accepted === true &&
    body?.privacy_accepted === true
  );
}

async function generateReferralCode(env) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no ambiguous chars
  for (let attempt = 0; attempt < 5; attempt++) {
    let code = "";
    for (let i = 0; i < 7; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    const existing = await env.DB
      .prepare(`SELECT id FROM users WHERE referral_code = ?`)
      .bind(code)
      .first();
    if (!existing) return code;
  }
  throw new Error("Could not generate unique referral code");
}

async function ensureUserWallet(env, userId, now) {
  const walletId = crypto.randomUUID();

  await env.DB
    .prepare(`
      INSERT OR IGNORE INTO wallets
        (id, user_id, balance_usd, total_deposited_usd,
         total_withdrawn_usd, total_tips_sent_usd,
         total_tips_received_usd, currency_preference,
         created_at, updated_at)
      VALUES (?, ?, 0, 0, 0, 0, 0, 'USD', ?, ?)
    `)
    .bind(walletId, userId, now, now)
    .run();
}

export async function handleAuthRoutes(pathname, request, env) {
	  // Record explicit acceptance by an existing authenticated user.
  if (
    pathname === '/api/auth/legal-acceptance' &&
    request.method === 'POST'
  ) {
    const auth = await requireAuth(request, env);
    if (auth.error) return jsonResponse({ error: auth.error }, 401);

    let body;

    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: 'Invalid acceptance data.' }, 400);
    }

        if (!validateLegalAcceptance(body)) {
      return jsonResponse({
        error: 'Confirm that you are 18 or older and accept both documents.'
      }, 400);
    }

    const now = new Date().toISOString();

    const result = await env.DB.prepare(`
      UPDATE users
      SET
        age_confirmed_at = ?,
        terms_accepted_version = ?,
        terms_accepted_at = ?,
        privacy_accepted_version = ?,
        privacy_accepted_at = ?,
        updated_at = ?
      WHERE clerk_id = ?
        AND deleted_at IS NULL
    `).bind(
      now,
      TERMS_VERSION,
      now,
      PRIVACY_VERSION,
      now,
      now,
      auth.id
    ).run();

    if (!result.meta?.changes) {
      return jsonResponse({ error: 'AURUM account not found.' }, 404);
    }

    return jsonResponse({
      success: true,
      terms_version: TERMS_VERSION,
      privacy_version: PRIVACY_VERSION
    });
  }
	  // ============================================================
  // ORGANIZATION APPLICATION
  // Organizations must be approved before an AURUM account
  // is created and activated.
  // ============================================================

  if (
    pathname === "/api/organizations/apply" &&
    request.method === "POST"
  ) {
    const auth = await requireAuth(request, env);
    if (auth.error) return jsonResponse({ error: auth.error }, 401);

    let body;

    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: "Invalid application data." }, 400);
    }

    const {
      username,
      email,
      legal_name,
      registration_number,
      country,
      industry,
      website_url,
      description,
      evidence_url
    } = body || {};

    const clean = value =>
      typeof value === "string" ? value.trim() : "";

    const values = {
      username: clean(username),
      email: clean(email).toLowerCase(),
      legal_name: clean(legal_name),
      registration_number: clean(registration_number),
      country: clean(country),
      industry: clean(industry),
      website_url: clean(website_url),
      description: clean(description),
      evidence_url: clean(evidence_url)
    };

    if (
      !values.username ||
      !values.email ||
      !values.legal_name ||
      !values.country ||
      !values.industry ||
      !values.description ||
      !values.evidence_url
    ) {
      return jsonResponse({
        error: "Complete all required organization details."
      }, 400);
    }

    if (
      values.username.length < 3 ||
      values.username.length > 30 ||
      values.legal_name.length > 160 ||
      values.country.length > 100 ||
      values.industry.length > 100 ||
      values.description.length > 2000 ||
      values.registration_number.length > 100
    ) {
      return jsonResponse({
        error: "One or more application fields exceed the allowed length."
      }, 400);
    }

    for (const field of ["website_url", "evidence_url"]) {
      try {
        const url = new URL(values[field]);

        if (!["http:", "https:"].includes(url.protocol)) {
          throw new Error("Invalid URL");
        }
      } catch {
        return jsonResponse({
          error: `${field} must be a valid HTTP or HTTPS URL.`
        }, 400);
      }
    }

	      if (!validateLegalAcceptance(body)) {
      return jsonResponse({
        error: 'Confirm that you are 18 or older and accept both documents.'
      }, 400);
    }

    const legalAcceptedAt = new Date().toISOString();

    try {
      const existingAccount = await env.DB.prepare(`
        SELECT id
        FROM users
        WHERE clerk_id = ?
      `).bind(auth.id).first();

      if (existingAccount) {
        return jsonResponse({
          error: "This sign-in identity already belongs to an AURUM account."
        }, 409);
      }

      const existingApplication = await env.DB.prepare(`
        SELECT id, status
        FROM organization_applications
        WHERE clerk_id = ?
      `).bind(auth.id).first();

      if (existingApplication) {
        return jsonResponse({
          message: "Organization application already exists.",
          application_id: existingApplication.id,
          status: existingApplication.status
        });
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();

      await env.DB.prepare(`
        INSERT INTO organization_applications (
          id,
          clerk_id,
          username,
          email,
          legal_name,
          registration_number,
          country,
          industry,
          website_url,
          description,
          evidence_url,
		  age_confirmed_at,
          terms_accepted_version,
          terms_accepted_at,
          privacy_accepted_version,
          privacy_accepted_at,
          status,
          created_at,
          updated_at
        )
                VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          'pending', ?, ?
        )
      `).bind(
        id,
        auth.id,
        values.username,
        values.email,
        values.legal_name,
        values.registration_number || null,
        values.country,
        values.industry,
        values.website_url || null,
        values.description,
        values.evidence_url,
        legalAcceptedAt,
        TERMS_VERSION,
        legalAcceptedAt,
        PRIVACY_VERSION,
        legalAcceptedAt,
        now,
        now
      ).run();

      return jsonResponse({
        message: "Organization application submitted successfully.",
        application_id: id,
        status: "pending"
      }, 201);
		    
    } catch (err) {
      console.error("Organization application error:", err);

      if (err.message?.includes("UNIQUE constraint failed")) {
        return jsonResponse({
          error: "That username or email is already in use."
        }, 409);
      }

      return jsonResponse({
        error: "Unable to submit organization application."
      }, 500);
    }
  }


  // ============================================================
  // ORGANIZATION APPLICATION STATUS
  // Allows applicants to check their approval status.
  // ============================================================

  if (
    pathname === "/api/organizations/status" &&
    request.method === "GET"
  ) {
    const auth = await requireAuth(request, env);
    if (auth.error) return jsonResponse({ error: auth.error }, 401);

    const account = await env.DB.prepare(`
      SELECT id, account_type
      FROM users
      WHERE clerk_id = ?
        AND deleted_at IS NULL
    `).bind(auth.id).first();

    if (account) {
      return jsonResponse({
        status: "active",
        account_type: account.account_type || "individual"
      });
    }

    const application = await env.DB.prepare(`
      SELECT status, review_note, created_at
      FROM organization_applications
      WHERE clerk_id = ?
    `).bind(auth.id).first();

    if (!application) {
      return jsonResponse({ status: "not_found" });
    }

    return jsonResponse({
      status: application.status,
      review_note: application.review_note,
      submitted_at: application.created_at
    });
		  }

  // ── POST /auth/register ─────────────────────────────────────
  if (pathname === "/api/auth/register" && request.method === "POST") {
    const auth = await requireAuth(request, env);
    if (auth.error) return jsonResponse({ error: auth.error }, 401);

        const clerkUserId = auth.id;
    const body = await request.json();
	      if (!validateLegalAcceptance(body)) {
      return jsonResponse({
        error: 'Confirm that you are 18 or older and accept both documents.'
      }, 400);
    }

    const legalAcceptedAt = new Date().toISOString();
    const { email, username, display_name, ref_code } = body;

    if (!email || !username) {
      return jsonResponse({ error: "email and username are required" }, 400);
    }

    try {
            // Idempotent registration with account-provisioning recovery.
      // An existing user may still be missing a wallet if an earlier
      // registration attempt failed partway through.

      const existing = await env.DB
        .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
        .bind(clerkUserId)
        .first();

            if (existing) {
        await env.DB.prepare(`
          UPDATE users
          SET
            age_confirmed_at = ?,
            terms_accepted_version = ?,
            terms_accepted_at = ?,
            privacy_accepted_version = ?,
            privacy_accepted_at = ?,
            updated_at = ?
          WHERE id = ?
        `).bind(
          legalAcceptedAt,
          TERMS_VERSION,
          legalAcceptedAt,
          PRIVACY_VERSION,
          legalAcceptedAt,
          legalAcceptedAt,
          existing.id
        ).run();

        await ensureUserWallet(env, existing.id, new Date().toISOString());

        return jsonResponse({
          message: "User account verified successfully",
          user_id: existing.id,
          already_registered: true,
          wallet_provisioned: true
        });
			}

            const now    = new Date().toISOString();
      const userId = crypto.randomUUID();
      const newReferralCode = await generateReferralCode(env);

      // Resolve referrer (if a valid ref_code was passed) BEFORE insert,
      // so a bad/unknown code never blocks registration
            let referrerId = null;
      if (ref_code) {
        const referrer = await env.DB
          .prepare(`SELECT id FROM users WHERE referral_code = ? AND deleted_at IS NULL`)
          .bind(ref_code)
          .first();
        // Guard: a referrer can never be the same account as the new signup
        if (referrer && referrer.id !== userId) referrerId = referrer.id;
      }

            // Insert the new user with explicit legal acceptance records.
      await env.DB
        .prepare(`
          INSERT INTO users
            (
              id,
              clerk_id,
              email,
              username,
              display_name,
              tier,
              league,
              aurum_score,
              referral_code,
              referred_by,
              age_confirmed_at,
              terms_accepted_version,
              terms_accepted_at,
              privacy_accepted_version,
              privacy_accepted_at,
              created_at,
              updated_at
            )
          VALUES (
            ?, ?, ?, ?, ?,
            'explorer', 'bronze', 0,
            ?, ?, ?, ?, ?, ?, ?, ?, ?
          )
        `)
        .bind(
          userId,
          clerkUserId,
          email,
          username,
          display_name || username,
          newReferralCode,
          referrerId,
          legalAcceptedAt,
          TERMS_VERSION,
          legalAcceptedAt,
          PRIVACY_VERSION,
          legalAcceptedAt,
          now,
          now
        )
        .run();

      // Log referral + award points to referrer (non-blocking, failure is safe)
      if (referrerId) {
        try {
          await env.DB
            .prepare(`
              INSERT INTO referrals (id, referrer_id, referred_id, points_awarded, created_at)
              VALUES (?, ?, ?, ?, ?)
            `)
            .bind(crypto.randomUUID(), referrerId, userId, REFERRAL_SIGNUP_POINTS, now)
            .run();

          await env.DB
            .prepare(`UPDATE users SET aurum_score = aurum_score + ? WHERE id = ?`)
            .bind(REFERRAL_SIGNUP_POINTS, referrerId)
            .run();
        } catch (err) {
          console.error("Referral logging failed (non-fatal):", err.message);
        }
      }
		        await env.DB.prepare(`
          UPDATE users
          SET
            age_confirmed_at = ?,
            terms_accepted_version = ?,
            terms_accepted_at = ?,
            privacy_accepted_version = ?,
            privacy_accepted_at = ?,
            updated_at = ?
          WHERE id = ?
        `).bind(
          legalAcceptedAt,
          TERMS_VERSION,
          legalAcceptedAt,
          PRIVACY_VERSION,
          legalAcceptedAt,
          legalAcceptedAt,
          existing.id
        ).run();
            // Ensure wallet exists for the newly registered user.
      await ensureUserWallet(env, userId, now);

      // Create Paystack customer — non-blocking, failure is safe
      try {
        const payments = new PaymentService(env);
        await payments.createCustomer({
          email,
          firstName: display_name || username,
          lastName:  "",
          userId,
        });
      } catch (err) {
        console.error("Paystack customer creation failed (non-fatal):", err.message);
      }

      return jsonResponse(
        { message: "User registered successfully", user_id: userId },
        201
      );
    } catch (err) {
      console.error("Register error:", err);

      // Surface duplicate username/email constraint errors clearly
      if (err.message?.includes("UNIQUE constraint failed")) {
        if (err.message.includes("username")) {
          return jsonResponse({ error: "Username already taken" }, 409);
        }
        if (err.message.includes("email")) {
          return jsonResponse({ error: "Email already registered" }, 409);
        }
      }

      return jsonResponse({ error: "Registration failed. Please try again." }, 500);
    }
  }

  // ── GET /auth/me ────────────────────────────────────────────
  if (pathname === "/api/auth/me" && request.method === "GET") {
    const auth = await requireAuth(request, env);
   if (auth.error) return jsonResponse({ error: auth.error }, 401);
    try {
      const user = await env.DB
        .prepare(`
                              SELECT
            id, username, display_name, email, avatar_url, bio,
            tier, league, aurum_score,
            streak_current, streak_longest,
            total_tips_sent_cents, total_tips_received_cents,
            total_challenges_won, stealth_mode,
            is_verified, is_founding_member,
            kyc_status, created_at,
            profile_visibility, hide_aurum_score, hide_league,
            referral_code,
            age_confirmed_at,
            terms_accepted_version,
            terms_accepted_at,
            privacy_accepted_version,
            privacy_accepted_at
          FROM users
          WHERE clerk_id = ? AND deleted_at IS NULL
        `)
        .bind(auth.id)
        .first();

            if (!user) return jsonResponse({ error: "User not found" }, 404);
		      user.legal_acceptance_required = (
        user.age_confirmed_at == null ||
        user.terms_accepted_version !== TERMS_VERSION ||
        user.privacy_accepted_version !== PRIVACY_VERSION
      );

      // Lazy-backfill: users created before the referral system shipped
      // won't have a referral_code yet. Generate one on first load.
      if (!user.referral_code) {
        try {
          const code = await generateReferralCode(env);
          await env.DB
            .prepare(`UPDATE users SET referral_code = ? WHERE id = ?`)
            .bind(code, user.id)
            .run();
          user.referral_code = code;
        } catch (err) {
          console.error("Referral code backfill failed (non-fatal):", err.message);
        }
      }

      const preferences = await env.DB
        .prepare(`SELECT tips_received, challenge_updates, duel_challenges, league_promotions, badge_awards, weekly_summary, messages, crew_updates FROM notification_preferences WHERE user_id = ?`)
        .bind(user.id)
        .first();
      user.notifications = {
        tips_received: preferences ? !!preferences.tips_received : true,
        challenge_updates: preferences ? !!preferences.challenge_updates : true,
        duel_challenges: preferences ? !!preferences.duel_challenges : true,
        league_promotions: preferences ? !!preferences.league_promotions : true,
        badge_awards: preferences ? !!preferences.badge_awards : true,
        weekly_summary: preferences ? !!preferences.weekly_summary : true,
        messages: preferences ? !!preferences.messages : true,
        crew_updates: preferences ? !!preferences.crew_updates : true,
      };
      return jsonResponse({ user });
    } catch (err) {
      console.error("Auth me error:", err);
      return jsonResponse({ error: "Unable to load profile. Please try again." }, 500);
    }
  }

  return null;
}
