// ============================================================
// CREW ROUTES — Module Chat F Feature 6
// GET  /api/crews                     — list all crews
// POST /api/crews                     — create a crew
// GET  /api/crews/:id                 — get single crew + members
// POST /api/crews/:id/join            — join a crew
// POST /api/crews/:id/battle          — challenge another crew
// POST /api/crew-battles/:id/resolve  — admin: resolve battle
// ============================================================

import {
  createCrew,
  joinCrew,
  joinCrewByCode,
  pinCrewMessage,
  unpinCrewMessage,
  getPinnedCrewMessages,
  createCrewBattle,
  acceptCrewBattle,
  declineCrewBattle,
  resolveCrewBattle,
  decideCrewBattleDispute,
  getCrewById,
  getCrews,
  cosignCrewSpend,
  vetoCrewSpend,
  inviteToCrew,
  requestToJoinCrew,
  respondToJoinRequest,
  getMyPendingCrewInvites,
  getPendingJoinRequestsForCrew,
  leaveCrew,
  kickMember,
  setCrewLocked,
  setCrewMemberRole,
  disbandCrew,
  setCrewRules,
  muteMember,
  castCrewBattleVote,
  reportCrewBattleDispute,
  freezeCrew,
  unfreezeCrew,
  flagCrewSpend,
  isMemberMuted,
  deleteCrewMessage,
  getCrewMessages,
  getCrewWalletTransactions,
  getActiveCrewBattle,
  getCrewRoleDelegations,
  grantCrewRoleDelegation,
  revokeCrewRoleDelegation,
   updateCrewRecruitment,
} from '../services/crew.js';
import { notificationEnabled } from '../services/notifications.js';
import { setReaction, removeReaction, getReactionsForMessages } from '../services/reactions.js';
import { requireAuth, requireAdmin, requireAuthFromQuery, optionalAuth } from '../middleware/auth.js';
import { jsonResponse } from '../http.js';

import {
  getCrewGovernanceWorkspace,
  proposeCrewOfficerAppointment,
  respondToCrewOfficerAppointment,
  getCrewGovernanceHistory,
} from '../services/crewGovernance.js';


import {
  getCrewTreasury,
  getCrewTreasuryAuditHistory,
  createCrewSpendRequest,
  approveCrewSpendRequest,
  cosignCrewTreasurySpend,
  vetoCrewTreasurySpend,
  disburseCrewTreasuryAdvance,
  submitCrewTreasuryAdvanceEvidence,
  reconcileCrewTreasuryAdvance,
  createCrewSubscription,
  updateCrewSubscription,
  createCrewAsset,
  updateCrewAsset,
  createCrewEarningsDistribution,
  cancelCrewEarningsDistribution,
  approveCrewEarningsDistribution,
  createCrewTreasuryContribution,
} from '../services/crewTreasury.js';

import {
  getPublicCrewProfile,
  updateCrewProfessionalProfile,
  createCrewPortfolioProject,
  updateCrewPortfolioProject,
  deleteCrewPortfolioProject,
} from '../services/crewProfile.js';


export async function handleCrewRoutes(path, method, request, env) {
  const db = env.DB;

	  // ==========================================================
  // CREW BRANDING — LOGO AND COVER IMAGE UPLOAD
  // Captain / Vice Captain only.
  // Images are stored separately from post attachments.
  // ==========================================================

  const crewBrandingUploadMatch = path.match(
    /^\/api\/crews\/([A-Za-z0-9_-]+)\/branding$/
  );

  if (crewBrandingUploadMatch && method === 'POST') {
    const crewId = crewBrandingUploadMatch[1];
    const bucket = env.AURUM_MEDIA;

    if (!bucket) {
      return jsonResponse({
        error: 'Crew image storage is unavailable.'
      }, 503);
    }

    const session = await requireAuth(request, env);

    if (session.error) {
      return jsonResponse({ error: session.error }, 401);
    }

    const manager = await db.prepare(`
      SELECT cm.role
      FROM users u
      JOIN crew_members cm
        ON cm.user_id = u.id
      WHERE u.clerk_id = ?
        AND cm.crew_id = ?
        AND cm.role IN ('captain', 'vice_captain')
        AND u.account_deleted = 0
        AND u.deleted_at IS NULL
        AND u.is_suspended = 0
      LIMIT 1
    `).bind(session.id, crewId).first();

    if (!manager) {
      return jsonResponse({
        error: 'Only the Captain or Vice Captain can upload Crew images.'
      }, 403);
    }

    let form;

    try {
      form = await request.formData();
    } catch {
      return jsonResponse({
        error: 'Unable to read the uploaded image.'
      }, 400);
    }

    const file = form.get('file');
    const purpose = String(form.get('purpose') || '');

    if (!file || typeof file.arrayBuffer !== 'function') {
      return jsonResponse({
        error: 'Select an image to upload.'
      }, 400);
    }

    if (!['logo', 'banner', 'project-cover'].includes(purpose)) {
  return jsonResponse({
    error: 'Choose a Crew logo, cover image or project cover.'
  }, 400);
}

    const mimeType = String(file.type || '').toLowerCase();

    const extensions = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp'
    };

    const extension = extensions[mimeType];

    if (!extension) {
      return jsonResponse({
        error: 'Use JPEG, PNG or WebP images.'
      }, 415);
    }

    if (!file.size || file.size > 8 * 1024 * 1024) {
      return jsonResponse({
        error: 'Crew images must not exceed 8 MB.'
      }, 413);
    }

    const bytes = new Uint8Array(
      await file.slice(0, 12).arrayBuffer()
    );

    const validImage =
      mimeType === 'image/jpeg'
        ? bytes[0] === 0xff &&
          bytes[1] === 0xd8 &&
          bytes[2] === 0xff
        : mimeType === 'image/png'
          ? bytes[0] === 0x89 &&
            bytes[1] === 0x50 &&
            bytes[2] === 0x4e &&
            bytes[3] === 0x47
          : String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
            String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP';

    if (!validImage) {
      return jsonResponse({
        error: 'The uploaded file does not match its image format.'
      }, 415);
    }

    const assetId = crypto.randomUUID();
    const objectKey =
      `crew-branding/${crewId}/${assetId}.${extension}`;

    try {
      await bucket.put(objectKey, file.stream(), {
        httpMetadata: {
          contentType: mimeType,
          contentDisposition: 'inline'
        },
        customMetadata: {
          crewId,
          purpose,
          uploadedBy: session.id
        }
      });

      const mediaUrl = new URL(
        `/api/crews/${encodeURIComponent(crewId)}/branding/${assetId}.${extension}`,
        request.url
      ).toString();

      return jsonResponse({
        asset: {
          id: assetId,
          purpose,
          media_url: mediaUrl
        }
      }, 201);

    } catch (error) {
      console.error('[crew-branding-upload]', error);

      return jsonResponse({
        error: 'Unable to upload this Crew image.'
      }, 500);
    }
  }

  // ==========================================================
  // PUBLIC CREW BRANDING IMAGE DELIVERY
  // Private profiles: Captain / Vice Captain only.
  // ==========================================================

  const crewBrandingImageMatch = path.match(
    /^\/api\/crews\/([A-Za-z0-9_-]+)\/branding\/([a-f0-9-]{36})\.(jpg|png|webp)$/
  );

  if (
    crewBrandingImageMatch &&
    (method === 'GET' || method === 'HEAD')
  ) {
    const crewId = crewBrandingImageMatch[1];
    const assetId = crewBrandingImageMatch[2];
    const extension = crewBrandingImageMatch[3];
    const bucket = env.AURUM_MEDIA;

    if (!bucket) {
      return jsonResponse({
        error: 'Crew image storage is unavailable.'
      }, 503);
    }

    const crew = await db.prepare(`
      SELECT COALESCE(p.is_public, 1) AS is_public
      FROM crews c
      LEFT JOIN crew_professional_profiles p
        ON p.crew_id = c.id
      WHERE c.id = ?
      LIMIT 1
    `).bind(crewId).first();

    if (!crew) {
      return jsonResponse({ error: 'Image not found.' }, 404);
    }

    const isPublic = Number(crew.is_public) === 1;

    if (!isPublic) {
      const viewer = await optionalAuth(request, env);

      const manager = viewer?.id
        ? await db.prepare(`
            SELECT cm.role
            FROM users u
            JOIN crew_members cm
              ON cm.user_id = u.id
            WHERE u.clerk_id = ?
              AND cm.crew_id = ?
              AND cm.role IN ('captain', 'vice_captain')
            LIMIT 1
          `).bind(viewer.id, crewId).first()
        : null;

      if (!manager) {
        return jsonResponse({ error: 'Image not found.' }, 404);
      }
    }

    const objectKey =
      `crew-branding/${crewId}/${assetId}.${extension}`;

    const object = method === 'HEAD'
      ? await bucket.head(objectKey)
      : await bucket.get(objectKey);

    if (!object) {
      return jsonResponse({ error: 'Image not found.' }, 404);
    }

    const headers = new Headers();

    object.writeHttpMetadata(headers);

    headers.set(
      'Content-Type',
      extension === 'jpg'
        ? 'image/jpeg'
        : `image/${extension}`
    );

    headers.set(
      'Cache-Control',
      isPublic
        ? 'public, max-age=86400'
        : 'private, no-store'
    );

    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Content-Disposition', 'inline');

    return new Response(
      method === 'HEAD' ? null : object.body,
      { status: 200, headers }
    );
  }

	  // ==========================================================
  // CREW PROFESSIONAL IDENTITY — BATCH 4.4
  // Public profile and portfolio management.
  // ==========================================================

  const publicProfileMatch = path.match(
    /^\/api\/crews\/([^/]+)\/public-profile$/
  );

    if (publicProfileMatch && method === 'GET') {
    try {
      const user = await optionalAuth(request, env);

      const result = await getPublicCrewProfile(
        publicProfileMatch[1],
        db,
        user?.id || null
      );
		
      if (result.error) {
        return jsonResponse({ error: result.error }, 404);
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Public Crew profile error:', err);
      return jsonResponse({
        error: 'Unable to load this Crew profile.',
      }, 500);
    }
  }

	  // ==========================================================
  // CREW — EXTERNAL SHARE PREVIEW
  // GET /api/crews/:id/share-preview
  //
  // Returns teaser information only.
  // Full professional profile remains inside AURUM.
  // ==========================================================

  const crewSharePreviewMatch = path.match(
    /^\/api\/crews\/([^/]+)\/share-preview$/
  );

  if (crewSharePreviewMatch && method === 'GET') {
    try {
      const crewId = crewSharePreviewMatch[1];

      if (
        !crewId ||
        crewId.length > 100 ||
        !/^[A-Za-z0-9_-]+$/.test(crewId)
      ) {
        return jsonResponse({
          error: 'Invalid Crew reference.'
        }, 400);
      }

      const preview = await db.prepare(`
        SELECT
          c.id,
          c.name,
          c.description,
          c.member_count,

          p.tagline,
          p.logo_url,
          p.banner_url,
          p.is_public,

          creator.username AS creator_username,
          creator.display_name AS creator_display_name

        FROM crews c

        LEFT JOIN crew_professional_profiles p
          ON p.crew_id = c.id

        LEFT JOIN users creator
          ON creator.id = c.creator_id

        WHERE c.id = ?

          AND COALESCE(p.is_public, 1) = 1

                    AND creator.deleted_at IS NULL
          AND creator.is_suspended = 0

        LIMIT 1
      `).bind(crewId).first();

      if (!preview) {
        return jsonResponse({
          error: 'This Crew is unavailable or not publicly shareable.'
        }, 404);
      }

      const description = String(
        preview.description || preview.tagline || ''
      ).trim();

      return jsonResponse({
        preview: {
          id: preview.id,
          name: preview.name,
          tagline: preview.tagline || '',
          excerpt: description.slice(0, 180),
          member_count: Number(preview.member_count || 0),
          logo_url: preview.logo_url || null,
          banner_url: preview.banner_url || null,
          creator_name:
            preview.creator_display_name ||
            preview.creator_username ||
            'AURUM Member'
        }
      });

    } catch (err) {
      console.error('Crew share preview error:', err);

      return jsonResponse({
        error: 'Unable to prepare this Crew preview.'
      }, 500);
    }
  }

  if (publicProfileMatch && method === 'PUT') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();

      const result = await updateCrewProfessionalProfile(
        publicProfileMatch[1],
        user.id,
        body,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Update Crew professional profile error:', err);
      return jsonResponse({
        error: 'Unable to update the Crew profile.',
      }, 500);
    }
  }

  const portfolioCollectionMatch = path.match(
    /^\/api\/crews\/([^/]+)\/portfolio$/
  );

  if (portfolioCollectionMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();

      const result = await createCrewPortfolioProject(
        portfolioCollectionMatch[1],
        user.id,
        body,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result, 201);
    } catch (err) {
      console.error('Create Crew portfolio project error:', err);
      return jsonResponse({
        error: 'Unable to add this portfolio project.',
      }, 500);
    }
  }

  const portfolioProjectMatch = path.match(
    /^\/api\/crew-portfolio-projects\/([^/]+)$/
  );

  if (portfolioProjectMatch && method === 'PATCH') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();

      const result = await updateCrewPortfolioProject(
        portfolioProjectMatch[1],
        user.id,
        body,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Update Crew portfolio project error:', err);
      return jsonResponse({
        error: 'Unable to update this portfolio project.',
      }, 500);
    }
  }

  if (portfolioProjectMatch && method === 'DELETE') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const result = await deleteCrewPortfolioProject(
        portfolioProjectMatch[1],
        user.id,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Delete Crew portfolio project error:', err);
      return jsonResponse({
        error: 'Unable to delete this portfolio project.',
      }, 500);
    }
  }

  // ── GET /api/crews ──────────────────────────────────────
  if (path === '/api/crews' && method === 'GET') {
    try {
      const user   = await optionalAuth(request, env);
      const url    = new URL(request.url);
      const limit  = parseInt(url.searchParams.get('limit')  ?? '20');
      const offset = parseInt(url.searchParams.get('offset') ?? '0');
      const crews  = await getCrews(limit, offset, user.id, db);
      return jsonResponse({ crews });
    } catch (err) {
      console.error('Get crews error:', err);
      return jsonResponse({ error: 'Unable to load crews. Please try again.' }, 500);
    }
  }

  // ── POST /api/crews ─────────────────────────────────────
  if (path === '/api/crews' && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body   = await request.json();
      const result = await createCrew(user.id, body, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result, 201);
    } catch (err) {
      console.error('Create crew error:', err);
      return jsonResponse({ error: 'Unable to create crew. Please try again.' }, 500);
    }
  }

  const singleMatch = path.match(/^\/api\/crews\/([^/]+)$/);
  if (singleMatch && method === 'GET') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const userRow = await db.prepare(`SELECT id FROM users WHERE clerk_id = ?`).bind(user.id).first();
      if (!userRow) return jsonResponse({ error: 'User not found' }, 404);
      const member = await db
        .prepare(`SELECT id FROM crew_members WHERE crew_id = ? AND user_id = ?`)
        .bind(singleMatch[1], userRow.id)
        .first();
      if (!member) return jsonResponse({ error: 'You must be a member of this crew to view it' }, 403);

      const crew = await getCrewById(singleMatch[1], db);
      if (!crew) return jsonResponse({ error: 'Crew not found' }, 404);
      return jsonResponse({ crew });
    } catch (err) {
      console.error('Get crew error:', err);
      return jsonResponse({ error: 'Unable to load crew. Please try again.' }, 500);
    }
  }

  // ── POST /api/crews/:id/join ────────────────────────────
  const joinMatch = path.match(/^\/api\/crews\/([^/]+)\/join$/);
  if (joinMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const result = await joinCrew(joinMatch[1], user.id, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Join crew error:', err);
      return jsonResponse({ error: 'Unable to join crew. Please try again.' }, 500);
    }
  }

    // ── POST /api/crews/join-by-code — instant join via invite link ──
  if (path === '/api/crews/join-by-code' && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();
      if (!body.invite_code) return jsonResponse({ error: 'invite_code is required' }, 400);
      const result = await joinCrewByCode(body.invite_code, user.id, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Join crew by code error:', err);
      return jsonResponse({ error: 'Unable to join crew. Please try again.' }, 500);
    }
  }

  // ── POST /api/crews/:id/battle ──────────────────────────
  const battleMatch = path.match(/^\/api\/crews\/([^/]+)\/battle$/);
  if (battleMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body   = await request.json();
      const result = await createCrewBattle(battleMatch[1], user.id, body, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result, 201);
    } catch (err) {
      console.error('Create crew battle error:', err);
      return jsonResponse({ error: 'Unable to create crew battle. Please try again.' }, 500);
    }
  }

    // ── POST /api/crew-battles/:id/accept — target crew's captain ──
  const battleAcceptMatch = path.match(/^\/api\/crew-battles\/([^/]+)\/accept$/);
  if (battleAcceptMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const result = await acceptCrewBattle(battleAcceptMatch[1], user.id, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Accept crew battle error:', err);
      return jsonResponse({ error: 'Unable to accept crew battle. Please try again.' }, 500);
    }
  }

  // ── POST /api/crew-battles/:id/decline — target crew's captain ──
  const battleDeclineMatch = path.match(/^\/api\/crew-battles\/([^/]+)\/decline$/);
  if (battleDeclineMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const result = await declineCrewBattle(battleDeclineMatch[1], user.id, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Decline crew battle error:', err);
      return jsonResponse({ error: 'Unable to decline crew battle. Please try again.' }, 500);
    }
  }

  // ── GET /api/crews/:id/battle/active — current battle + live tally ──
  const activeBattleMatch = path.match(/^\/api\/crews\/([^/]+)\/battle\/active$/);
  if (activeBattleMatch && method === 'GET') {
    try {
      const user   = await optionalAuth(request, env);
      const result = await getActiveCrewBattle(activeBattleMatch[1], user.id, db);
      return jsonResponse(result);
    } catch (err) {
      console.error('Get active crew battle error:', err);
      return jsonResponse({ error: 'Unable to load battle. Please try again.' }, 500);
    }
  }

    // ── POST /api/crew-battles/:id/decide-dispute — admin only ──
  const battleDecideMatch = path.match(/^\/api\/crew-battles\/([^/]+)\/decide-dispute$/);
  if (battleDecideMatch && method === 'POST') {
    const admin = await requireAdmin(request, env);
    if (admin.error) return jsonResponse({ error: admin.error }, 403);

    try {
      const body = await request.json();
      const result = await decideCrewBattleDispute(
        battleDecideMatch[1],
        body.decision ?? null,
        admin.id,
        db,
        body.winner_crew_id ?? null,
      );
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Decide crew battle dispute error:', err);
      return jsonResponse({ error: 'Unable to decide dispute. Please try again.' }, 500);
    }
  }

  // ── POST /api/crews/:id/freeze — admin only ─────────────
  const resolveMatch = path.match(/^\/api\/crew-battles\/([^/]+)\/resolve$/);
  if (resolveMatch && method === 'POST') {
    const admin = await requireAdmin(request, env);
    if (admin.error) return jsonResponse({ error: admin.error }, 403);

    try {
      const body = await request.json();
      if (!body.winner_crew_id) return jsonResponse({ error: 'winner_crew_id is required' }, 400);
      const result = await resolveCrewBattle(resolveMatch[1], body.winner_crew_id, admin.id, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Resolve crew battle error:', err);
      return jsonResponse({ error: 'Unable to resolve crew battle. Please try again.' }, 500);
    }
  }

  // ── POST /api/crews/:id/freeze — admin only ─────────────
  const freezeMatch = path.match(/^\/api\/crews\/([^/]+)\/freeze$/);
  if (freezeMatch && method === 'POST') {
    const admin = await requireAdmin(request, env);
    if (admin.error) return jsonResponse({ error: admin.error }, 403);

    try {
      const body = await request.json();
      if (!body.reason) return jsonResponse({ error: 'reason is required' }, 400);
      const result = await freezeCrew(freezeMatch[1], admin.id, body.reason, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Freeze crew error:', err);
      return jsonResponse({ error: 'Unable to freeze crew. Please try again.' }, 500);
    }
  }

  // ── POST /api/crews/:id/unfreeze — admin only ───────────
  const unfreezeMatch = path.match(/^\/api\/crews\/([^/]+)\/unfreeze$/);
  if (unfreezeMatch && method === 'POST') {
    const admin = await requireAdmin(request, env);
    if (admin.error) return jsonResponse({ error: admin.error }, 403);

    try {
      const result = await unfreezeCrew(unfreezeMatch[1], admin.id, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Unfreeze crew error:', err);
      return jsonResponse({ error: 'Unable to unfreeze crew. Please try again.' }, 500);
    }
  }

  // ── POST /api/crew-spends/:id/flag — member flags a spend ───
  const spendFlagMatch = path.match(/^\/api\/crew-spends\/([^/]+)\/flag$/);
  if (spendFlagMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();
      if (!body.reason) return jsonResponse({ error: 'reason is required' }, 400);
      const result = await flagCrewSpend(spendFlagMatch[1], user.id, body.reason, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result, 201);
    } catch (err) {
      console.error('Flag crew spend error:', err);
      return jsonResponse({ error: 'Unable to flag spend. Please try again.' }, 500);
    }
  }

	
  // ── GET /api/crews/:id/treasury ──────────────────────────
  const crewTreasuryMatch = path.match(
    /^\/api\/crews\/([^/]+)\/treasury$/
  );

  if (crewTreasuryMatch && method === 'GET') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const result = await getCrewTreasury(
        crewTreasuryMatch[1],
        user.id,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 403);
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Get Crew Treasury error:', err);
      return jsonResponse({
        error: 'Unable to load Crew Treasury.',
      }, 500);
    }
  }

  // ── GET /api/crews/:id/treasury/audit ────────────────────
  const crewTreasuryAuditMatch = path.match(
    /^\/api\/crews\/([^/]+)\/treasury\/audit$/
  );

  if (crewTreasuryAuditMatch && method === 'GET') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const url = new URL(request.url);
      const result = await getCrewTreasuryAuditHistory(
        crewTreasuryAuditMatch[1],
        user.id,
        Number(url.searchParams.get('limit') || 50),
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 403);
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Get Crew Treasury audit history error:', err);
      return jsonResponse({
        error: 'Unable to load Treasury audit history.',
      }, 500);
    }
  }

  // ── POST /api/crews/:id/spend ────────────────────────────
  // New ledger-backed spending request. Legacy USD spend creation
  // is no longer used by this route.
  const crewSpendRequestMatch = path.match(
    /^\/api\/crews\/([^/]+)\/spend$/
  );

  if (crewSpendRequestMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();
      const result = await createCrewSpendRequest(
        crewSpendRequestMatch[1],
        user.id,
        body,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result, 201);
    } catch (err) {
      console.error('Create Crew spending request error:', err);
      return jsonResponse({
        error: 'Unable to create the spending request.',
      }, 500);
    }
  }

  // ── POST /api/crew-treasury-spends/:id/approve ───────────
  const treasuryApproveMatch = path.match(
    /^\/api\/crew-treasury-spends\/([^/]+)\/approve$/
  );

  if (treasuryApproveMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const result = await approveCrewSpendRequest(
        treasuryApproveMatch[1],
        user.id,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Approve Crew spending request error:', err);
      return jsonResponse({
        error: 'Unable to approve this spending request.',
      }, 500);
    }
  }

  // ── POST /api/crew-treasury-spends/:id/cosign ────────────
  const treasuryCosignMatch = path.match(
    /^\/api\/crew-treasury-spends\/([^/]+)\/cosign$/
  );

  if (treasuryCosignMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const result = await cosignCrewTreasurySpend(
        treasuryCosignMatch[1],
        user.id,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Co-sign Crew spending request error:', err);
      return jsonResponse({
        error: 'Unable to co-sign this spending request.',
      }, 500);
    }
  }

  // ── POST /api/crew-treasury-spends/:id/veto ──────────────
  const treasuryVetoMatch = path.match(
    /^\/api\/crew-treasury-spends\/([^/]+)\/veto$/
  );

  if (treasuryVetoMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();
      const result = await vetoCrewTreasurySpend(
        treasuryVetoMatch[1],
        user.id,
        body.reason,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Veto Crew spending request error:', err);
      return jsonResponse({
        error: 'Unable to veto this spending request.',
      }, 500);
    }
  }

	
  // ── GET /api/crews/:id/wallet/transactions — spend history ──
  const walletTxnMatch = path.match(/^\/api\/crews\/([^/]+)\/wallet\/transactions$/);
  if (walletTxnMatch && method === 'GET') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const userRow = await db.prepare(`SELECT id FROM users WHERE clerk_id = ?`).bind(user.id).first();
      if (!userRow) return jsonResponse({ error: 'User not found' }, 404);
      const member = await db
        .prepare(`SELECT id FROM crew_members WHERE crew_id = ? AND user_id = ?`)
        .bind(walletTxnMatch[1], userRow.id)
        .first();
      if (!member) return jsonResponse({ error: 'You are not a member of this crew' }, 403);

      const url = new URL(request.url);
      const limit = parseInt(url.searchParams.get('limit') ?? '30');
      const transactions = await getCrewWalletTransactions(walletTxnMatch[1], limit, db);
      return jsonResponse({ transactions });
    } catch (err) {
      console.error('Get crew wallet transactions error:', err);
      return jsonResponse({ error: 'Unable to load transactions. Please try again.' }, 500);
    }
  }

  // ── POST /api/crew-spends/:id/cosign — moderator co-signs ──
  const cosignMatch = path.match(/^\/api\/crew-spends\/([^/]+)\/cosign$/);
  if (cosignMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const result = await cosignCrewSpend(cosignMatch[1], user.id, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Cosign crew spend error:', err);
      return jsonResponse({ error: 'Unable to co-sign spend. Please try again.' }, 500);
    }
  }

  // ── POST /api/crew-spends/:id/veto — moderator vetoes ──────
  const vetoMatch = path.match(/^\/api\/crew-spends\/([^/]+)\/veto$/);
  if (vetoMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body   = await request.json().catch(() => ({}));
      const result = await vetoCrewSpend(vetoMatch[1], user.id, body, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Veto crew spend error:', err);
      return jsonResponse({ error: 'Unable to veto spend. Please try again.' }, 500);
    }
  }

    // ── GET /api/crews/invites/pending — my pending invites ────
  if (path === '/api/crews/invites/pending' && method === 'GET') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const result = await getMyPendingCrewInvites(user.id, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Get pending crew invites error:', err);
      return jsonResponse({ error: 'Unable to load invites. Please try again.' }, 500);
    }
  }

  // ── GET /api/crews/:id/requests/pending — captain views requests ──
  const pendingRequestsMatch = path.match(/^\/api\/crews\/([^/]+)\/requests\/pending$/);
  if (pendingRequestsMatch && method === 'GET') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const result = await getPendingJoinRequestsForCrew(pendingRequestsMatch[1], user.id, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Get pending join requests error:', err);
      return jsonResponse({ error: 'Unable to load join requests. Please try again.' }, 500);
    }
  }

    // ── POST /api/crews/:id/invite — captain invites a user ────
  const inviteMatch = path.match(/^\/api\/crews\/([^/]+)\/invite$/);
  if (inviteMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();
      if (!body.target_username) return jsonResponse({ error: 'target_username is required' }, 400);
      const result = await inviteToCrew(inviteMatch[1], user.id, body.target_username, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result, 201);
    } catch (err) {
      console.error('Invite to crew error:', err);
      return jsonResponse({ error: 'Unable to send invite. Please try again.' }, 500);
    }
  }

	// ── PATCH /api/crews/:id/recruitment
const recruitmentMatch = path.match(
  /^\/api\/crews\/([^/]+)\/recruitment$/
);

if (recruitmentMatch && method === 'PATCH') {
  const user = await requireAuth(request, env);

  if (user.error) {
    return jsonResponse({ error: user.error }, 401);
  }

  try {
    const body = await request.json();

    const result = await updateCrewRecruitment(
      recruitmentMatch[1],
      user.id,
      body,
      db
    );

    if (result.error) {
      return jsonResponse({ error: result.error }, 400);
    }

    return jsonResponse(result);
  } catch (err) {
    console.error('Update crew recruitment error:', err);

    return jsonResponse({
      error: 'Unable to update recruitment settings.',
    }, 500);
  }
}

  // ── POST /api/crews/:id/request-join — user requests to join ──
  const requestJoinMatch = path.match(/^\/api\/crews\/([^/]+)\/request-join$/);
  if (requestJoinMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
  const body = await request.json().catch(() => ({}));

  const result = await requestToJoinCrew(
    requestJoinMatch[1],
    user.id,
    body,
    db
  );

  if (result.error) return jsonResponse({ error: result.error }, 400);

  return jsonResponse(result, 201);
} catch (err) {
  console.error('Request to join crew error:', err);

  return jsonResponse({
    error: 'Unable to submit join request. Please try again.',
  }, 500);
	}
  }

  // ── POST /api/crew-join-requests/:id/respond — accept/decline ──
  const respondMatch = path.match(/^\/api\/crew-join-requests\/([^/]+)\/respond$/);
  if (respondMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();
      if (typeof body.accept !== 'boolean') return jsonResponse({ error: 'accept (boolean) is required' }, 400);
      const result = await respondToJoinRequest(respondMatch[1], user.id, body.accept, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Respond to join request error:', err);
      return jsonResponse({ error: 'Unable to respond to request. Please try again.' }, 500);
    }
  }

  // ── POST /api/crews/leave — leave current crew ──────────────
  if (path === '/api/crews/leave' && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

        try {
      const body = await request.json();

      if (!body.crew_id) {
        return jsonResponse({ error: 'crew_id is required' }, 400);
      }

      const result = await leaveCrew(body.crew_id, user.id, db);

      if (result.error) return jsonResponse({ error: result.error }, 400);

      return jsonResponse(result);
    } catch (err) {
      console.error('Leave crew error:', err);
      return jsonResponse({ error: 'Unable to leave crew. Please try again.' }, 500);
    }
  }

  // ── POST /api/crews/:id/kick — captain removes a member ─────
  const kickMatch = path.match(/^\/api\/crews\/([^/]+)\/kick$/);
  if (kickMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();
      if (!body.target_user_id) return jsonResponse({ error: 'target_user_id is required' }, 400);
      const result = await kickMember(kickMatch[1], user.id, body.target_user_id, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Kick member error:', err);
      return jsonResponse({ error: 'Unable to remove member. Please try again.' }, 500);
    }
  }

  // ── POST /api/crews/:id/lock — captain locks/unlocks crew ───
  const lockMatch = path.match(/^\/api\/crews\/([^/]+)\/lock$/);
  if (lockMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();
      if (typeof body.locked !== 'boolean') return jsonResponse({ error: 'locked (boolean) is required' }, 400);
      const result = await setCrewLocked(lockMatch[1], user.id, body.locked, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Lock crew error:', err);
      return jsonResponse({ error: 'Unable to update lock status. Please try again.' }, 500);
    }
  }

  // ── POST /api/crews/:id/roles — captain manages crew roles ──

const roleMatch = path.match(/^\/api\/crews\/([^/]+)\/roles$/);

if (roleMatch && method === 'POST') {
  const user = await requireAuth(request, env);
  if (user.error) return jsonResponse({ error: user.error }, 401);

  try {
    const body = await request.json();

    if (!body.target_user_id) {
      return jsonResponse({ error: 'target_user_id is required' }, 400);
    }

    if (typeof body.role !== 'string') {
      return jsonResponse({ error: 'role is required' }, 400);
    }

    const result = await proposeCrewOfficerAppointment(
      roleMatch[1],
      user.id,
      body.target_user_id,
      body.role,
      db
    );

    if (result.error) {
      return jsonResponse({ error: result.error }, 400);
    }

    return jsonResponse(result);
  } catch (err) {
    console.error('Set crew role error:', err);
    return jsonResponse({
      error: 'Unable to update crew role. Please try again.',
    }, 500);
  }
}

if (roleMatch && method === 'DELETE') {
  const user = await requireAuth(request, env);
  if (user.error) return jsonResponse({ error: user.error }, 401);

  try {
    const body = await request.json();

    if (!body.target_user_id) {
      return jsonResponse({ error: 'target_user_id is required' }, 400);
    }

    const result = await setCrewMemberRole(
      roleMatch[1],
      user.id,
      body.target_user_id,
      'member',
      db
    );

    if (result.error) {
      return jsonResponse({ error: result.error }, 400);
    }

    return jsonResponse(result);
  } catch (err) {
    console.error('Remove crew officer role error:', err);
    return jsonResponse({
      error: 'Unable to remove officer role. Please try again.',
    }, 500);
  }
}

  // ── POST /api/crews/:id/disband — captain disbands crew ─────
  const disbandMatch = path.match(/^\/api\/crews\/([^/]+)\/disband$/);
  if (disbandMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const result = await disbandCrew(disbandMatch[1], user.id, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Disband crew error:', err);
      return jsonResponse({ error: 'Unable to disband crew. Please try again.' }, 500);
    }
  }

	  // ── Vice Captain permission delegations — Captain only ──
  const delegationMatch = path.match(/^\/api\/crews\/([^/]+)\/delegations$/);

  if (delegationMatch && method === 'GET') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const result = await getCrewRoleDelegations(
        delegationMatch[1],
        user.id,
        db
      );

      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Get crew delegations error:', err);
      return jsonResponse({ error: 'Unable to load delegations. Please try again.' }, 500);
    }
  }

  if (delegationMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();

      if (!body.target_user_id) {
        return jsonResponse({ error: 'target_user_id is required' }, 400);
      }

      if (typeof body.permission !== 'string') {
        return jsonResponse({ error: 'permission is required' }, 400);
      }

      const result = await grantCrewRoleDelegation(
        delegationMatch[1],
        user.id,
        body.target_user_id,
        body.permission,
        db
      );

      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result, 201);
    } catch (err) {
      console.error('Grant crew delegation error:', err);
      return jsonResponse({ error: 'Unable to grant permission. Please try again.' }, 500);
    }
  }

  if (delegationMatch && method === 'DELETE') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();

      if (!body.target_user_id) {
        return jsonResponse({ error: 'target_user_id is required' }, 400);
      }

      if (typeof body.permission !== 'string') {
        return jsonResponse({ error: 'permission is required' }, 400);
      }

      const result = await revokeCrewRoleDelegation(
        delegationMatch[1],
        user.id,
        body.target_user_id,
        body.permission,
        db
      );

      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Revoke crew delegation error:', err);
      return jsonResponse({ error: 'Unable to revoke permission. Please try again.' }, 500);
    }
  }

  // ── POST /api/crews/:id/rules — captain edits crew rules ────
  const rulesMatch = path.match(/^\/api\/crews\/([^/]+)\/rules$/);
  if (rulesMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body   = await request.json();
      const result = await setCrewRules(rulesMatch[1], user.id, body.rules ?? '', db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Set crew rules error:', err);
      return jsonResponse({ error: 'Unable to update rules. Please try again.' }, 500);
    }
  }

  // ── POST /api/crews/:id/mute — captain/moderator mutes a member ──
  const muteMatch = path.match(/^\/api\/crews\/([^/]+)\/mute$/);
  if (muteMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();
      if (!body.target_user_id) return jsonResponse({ error: 'target_user_id is required' }, 400);
      if (!body.duration_hours) return jsonResponse({ error: 'duration_hours is required' }, 400);
      if (!body.reason) return jsonResponse({ error: 'reason is required' }, 400);
      const result = await muteMember(muteMatch[1], user.id, body.target_user_id, body.duration_hours, body.reason, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result, 201);
    } catch (err) {
      console.error('Mute member error:', err);
      return jsonResponse({ error: 'Unable to mute member. Please try again.' }, 500);
    }
  }

  // ── POST /api/crew-battles/:id/vote — anyone except participants ──
  const battleVoteMatch = path.match(/^\/api\/crew-battles\/([^/]+)\/vote$/);
  if (battleVoteMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();
      if (!body.voted_crew_id) return jsonResponse({ error: 'voted_crew_id is required' }, 400);
      const result = await castCrewBattleVote(battleVoteMatch[1], user.id, body.voted_crew_id, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result, 201);
    } catch (err) {
      console.error('Cast crew battle vote error:', err);
      return jsonResponse({ error: 'Unable to cast vote. Please try again.' }, 500);
    }
  }

  // ── POST /api/crew-battles/:id/dispute — losing crew's captain ──
  const battleDisputeMatch = path.match(/^\/api\/crew-battles\/([^/]+)\/dispute$/);
  if (battleDisputeMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();
      if (!body.reason) return jsonResponse({ error: 'reason is required' }, 400);
      const result = await reportCrewBattleDispute(battleDisputeMatch[1], user.id, body.reason, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Report crew battle dispute error:', err);
      return jsonResponse({ error: 'Unable to report dispute. Please try again.' }, 500);
    }
  }

  // ── POST /api/crews/:id/messages — send a crew chat message ──
  const messageMatch = path.match(/^\/api\/crews\/([^/]+)\/messages$/);
  if (messageMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();
      if (!body.content || body.content.trim().length === 0) {
        return jsonResponse({ error: 'Message cannot be empty' }, 400);
      }

      const userRow = await db
        .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
        .bind(user.id)
        .first();
      if (!userRow) return jsonResponse({ error: 'User not found' }, 404);
      const userId = userRow.id;
      const muteStatus = await isMemberMuted(messageMatch[1], userId, db);
      if (muteStatus.muted) {
        return jsonResponse({
          error: `You are muted until ${muteStatus.muted_until}`,
          reason: muteStatus.reason,
        }, 403);
      }
      let replyToMessageId = null;
      if (body.reply_to_message_id) {
        const repliedMsg = await db
          .prepare(`SELECT id FROM crew_messages WHERE id = ? AND crew_id = ? AND deleted_at IS NULL`)
          .bind(body.reply_to_message_id, messageMatch[1])
          .first();
        if (!repliedMsg) return jsonResponse({ error: 'The message you are replying to was not found' }, 400);
        replyToMessageId = repliedMsg.id;
      }

      const messageId = crypto.randomUUID();
      await db
        .prepare(`INSERT INTO crew_messages (id, crew_id, sender_id, content, reply_to_message_id) VALUES (?, ?, ?, ?, ?)`)
        .bind(messageId, messageMatch[1], userId, body.content, replyToMessageId)
        .run();

      // Parse @mentions and insert one row per mentioned user
      const mentionedUsernames = [...body.content.matchAll(/@(\w+)/g)].map(m => m[1]);
      if (mentionedUsernames.length > 0) {
        const uniqueUsernames = [...new Set(mentionedUsernames)];
        for (const username of uniqueUsernames) {
          const mentionedUser = await db
            .prepare(`SELECT id FROM users WHERE username = ?`)
            .bind(username)
            .first();
          if (mentionedUser && mentionedUser.id !== userId) {
            await db
              .prepare(`INSERT INTO crew_message_mentions (id, message_id, mentioned_user_id) VALUES (?, ?, ?)`)
              .bind(crypto.randomUUID(), messageId, mentionedUser.id)
              .run();
            const crewRow = await db.prepare(`SELECT name FROM crews WHERE id = ?`).bind(messageMatch[1]).first();
            if (await notificationEnabled(mentionedUser.id, 'crew_updates', db)) await db.prepare(`
                INSERT INTO notifications (id, user_id, type, title, body, action_url, created_at)
                VALUES (?, ?, 'crew_mention', 'You were mentioned', ?, ?, ?)
              `)
              .bind(
                crypto.randomUUID(),
                mentionedUser.id,
                `You were mentioned in ${crewRow?.name || 'a crew'}'s chat.`,
                `/crews/${messageMatch[1]}`,
                new Date().toISOString(),
              )
              .run();
          }
        }
      }

      const doId = env.CREW_CHAT.idFromName(messageMatch[1]);
      const doStub = env.CREW_CHAT.get(doId);
      await doStub.fetch('https://internal/broadcast', {
        method: 'POST',
        body: JSON.stringify({
          id: messageId,
          crewId: messageMatch[1],
          senderId: userId,
          content: body.content,
          replyToMessageId,
          createdAt: new Date().toISOString(),
        }),
      });

      return jsonResponse({ id: messageId, success: true, reply_to_message_id: replyToMessageId }, 200);
    } catch (err) {
      console.error('Send crew message error:', err);
      return jsonResponse({ error: 'Unable to send message. Please try again.' }, 500);
    }
  }

// ── POST /api/crew-messages/:id/reactions — set my reaction ──
      const reactionMatch = path.match(/^\/api\/crew-messages\/([^/]+)\/reactions$/);
      if (reactionMatch && method === 'POST') {
        const user = await requireAuth(request, env);
        if (user.error) return jsonResponse({ error: user.error }, 401);

        try {
          const body = await request.json();
          if (!body.emoji) return jsonResponse({ error: 'emoji is required' }, 400);
          const userRow = await db.prepare(`SELECT id FROM users WHERE clerk_id = ?`).bind(user.id).first();
          if (!userRow) return jsonResponse({ error: 'User not found' }, 404);
          const result = await setReaction('crew', reactionMatch[1], userRow.id, body.emoji, db);
          if (result.error) return jsonResponse({ error: result.error }, 400);

          const msgRow = await db.prepare(`SELECT crew_id FROM crew_messages WHERE id = ?`).bind(reactionMatch[1]).first();
          if (msgRow) {
            const doId = env.CREW_CHAT.idFromName(msgRow.crew_id);
            const doStub = env.CREW_CHAT.get(doId);
            await doStub.fetch('https://internal/broadcast', {
              method: 'POST',
              body: JSON.stringify({
                type: 'reaction',
                messageId: reactionMatch[1],
                userId: userRow.id,
                emoji: body.emoji,
                action: 'set',
              }),
            });
          }
          return jsonResponse({ success: true }, 200);
        } catch (err) {
          console.error('Set crew reaction error:', err);
          return jsonResponse({ error: 'Unable to react. Please try again.' }, 500);
        }
      }

// ── POST /api/crew-messages/reactions/batch — fetch reactions for many messages ──
      if (path === '/api/crew-messages/reactions/batch' && method === 'POST') {
        const user = await requireAuth(request, env);
        if (user.error) return jsonResponse({ error: user.error }, 401);

        try {
          const body = await request.json();
          const messageIds = Array.isArray(body.message_ids) ? body.message_ids : [];
          const userRow = await db.prepare(`SELECT id FROM users WHERE clerk_id = ?`).bind(user.id).first();
          if (!userRow) return jsonResponse({ error: 'User not found' }, 404);
          const reactions = await getReactionsForMessages('crew', messageIds, userRow.id, db);
          return jsonResponse({ reactions });
        } catch (err) {
          console.error('Batch fetch crew reactions error:', err);
          return jsonResponse({ error: 'Unable to load reactions. Please try again.' }, 500);
        }
      }
	
      // ── DELETE /api/crew-messages/:id/reactions — remove my reaction ──
      if (reactionMatch && method === 'DELETE') {
        const user = await requireAuth(request, env);
        if (user.error) return jsonResponse({ error: user.error }, 401);

        try {
          const userRow = await db.prepare(`SELECT id FROM users WHERE clerk_id = ?`).bind(user.id).first();
          if (!userRow) return jsonResponse({ error: 'User not found' }, 404);
          await removeReaction('crew', reactionMatch[1], userRow.id, db);

          const msgRow = await db.prepare(`SELECT crew_id FROM crew_messages WHERE id = ?`).bind(reactionMatch[1]).first();
          if (msgRow) {
            const doId = env.CREW_CHAT.idFromName(msgRow.crew_id);
            const doStub = env.CREW_CHAT.get(doId);
            await doStub.fetch('https://internal/broadcast', {
              method: 'POST',
              body: JSON.stringify({
                type: 'reaction',
                messageId: reactionMatch[1],
                userId: userRow.id,
                action: 'remove',
              }),
            });
          }
          return jsonResponse({ success: true }, 200);
        } catch (err) {
          console.error('Remove crew reaction error:', err);
          return jsonResponse({ error: 'Unable to remove reaction. Please try again.' }, 500);
        }
      }	


  // ── GET /api/crews/:id/ws — live chat WebSocket connection ──
  const wsMatch = path.match(/^\/api\/crews\/([^/]+)\/ws$/);

  if (wsMatch && method === 'GET') {
    const user = await requireAuthFromQuery(request, env);
    if (user.error) {
      return jsonResponse({ error: user.error }, 401);
    }

    const userRow = await db
      .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
      .bind(user.id)
      .first();

    if (!userRow) {
      return jsonResponse({ error: 'User not found' }, 404);
    }

    const member = await db
      .prepare(`
        SELECT id
        FROM crew_members
        WHERE crew_id = ? AND user_id = ?
      `)
      .bind(wsMatch[1], userRow.id)
      .first();

    if (!member) {
      return jsonResponse({
        error: 'You are not a member of this crew',
      }, 403);
    }

    const doId = env.CREW_CHAT.idFromName(wsMatch[1]);
    const doStub = env.CREW_CHAT.get(doId);

    const headers = new Headers(request.headers);
    headers.set('X-Aurum-Crew-User-Id', String(userRow.id));

    const authenticatedRequest = new Request(request, {
      headers,
    });

    return doStub.fetch(authenticatedRequest);
  }


  // ── GET /api/crews/:id/messages — fetch message history ─────
  const historyMatch = path.match(/^\/api\/crews\/([^/]+)\/messages$/);
  if (historyMatch && method === 'GET') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const userRow = await db
        .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
        .bind(user.id)
        .first();
      if (!userRow) return jsonResponse({ error: 'User not found' }, 404);
      const member = await db
        .prepare(`SELECT id FROM crew_members WHERE crew_id = ? AND user_id = ?`)
        .bind(historyMatch[1], userRow.id)
        .first();
      if (!member) return jsonResponse({ error: 'You are not a member of this crew' }, 403);
      const url = new URL(request.url);
      const limit = parseInt(url.searchParams.get('limit') ?? '50');
      const before = url.searchParams.get('before');

      const messages = await getCrewMessages(historyMatch[1], limit, before, db);
      return jsonResponse({ messages });
    } catch (err) {
      console.error('Get crew messages error:', err);
      return jsonResponse({ error: 'Unable to load messages. Please try again.' }, 500);
    }
  }

  // ── DELETE /api/crew-messages/:id — captain/moderator deletes ──
  const deleteMessageMatch = path.match(/^\/api\/crew-messages\/([^/]+)$/);
  if (deleteMessageMatch && method === 'DELETE') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const userRow = await db
        .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
        .bind(user.id)
        .first();
      if (!userRow) return jsonResponse({ error: 'User not found' }, 404);
            const result = await deleteCrewMessage(deleteMessageMatch[1], userRow.id, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Delete crew message error:', err);
      return jsonResponse({ error: 'Unable to delete message. Please try again.' }, 500);
    }
  }

  // ── POST /api/crew-messages/:id/pin — captain pins a message ──
  const pinMatch = path.match(/^\/api\/crew-messages\/([^/]+)\/pin$/);
  if (pinMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const result = await pinCrewMessage(pinMatch[1], user.id, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Pin crew message error:', err);
      return jsonResponse({ error: 'Unable to pin message. Please try again.' }, 500);
    }
  }

  // ── DELETE /api/crew-messages/:id/pin — captain unpins a message ──
  if (pinMatch && method === 'DELETE') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const result = await unpinCrewMessage(pinMatch[1], user.id, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Unpin crew message error:', err);
      return jsonResponse({ error: 'Unable to unpin message. Please try again.' }, 500);
    }
  }

  // ── GET /api/crews/:id/pinned — fetch pinned messages ─────────
    const pinnedListMatch = path.match(/^\/api\/crews\/([^/]+)\/pinned$/);

  if (pinnedListMatch && method === 'GET') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const userRow = await db
        .prepare(`SELECT id FROM users WHERE clerk_id = ?`)
        .bind(user.id)
        .first();

      if (!userRow) {
        return jsonResponse({ error: 'User not found' }, 404);
      }

      const membership = await db
        .prepare(`
          SELECT id
          FROM crew_members
          WHERE crew_id = ? AND user_id = ?
        `)
        .bind(pinnedListMatch[1], userRow.id)
        .first();

      if (!membership) {
        return jsonResponse({
          error: 'You are not a member of this crew'
        }, 403);
      }

      const result = await getPinnedCrewMessages(
        pinnedListMatch[1],
        db
      );

      return jsonResponse(result);

    } catch (err) {
      console.error('Get pinned crew messages error:', err);

      return jsonResponse({
        error: 'Unable to load pinned messages. Please try again.'
      }, 500);
    }
  }

	
  // ── GET /api/crews/:id/governance/workspace ─────────────
  const governanceWorkspaceMatch = path.match(
    /^\/api\/crews\/([^/]+)\/governance\/workspace$/
  );

  if (governanceWorkspaceMatch && method === 'GET') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const result = await getCrewGovernanceWorkspace(
        governanceWorkspaceMatch[1],
        user.id,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 403);
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Get crew governance workspace error:', err);
      return jsonResponse({
        error: 'Unable to load crew governance workspace.',
      }, 500);
    }
  }

  // ── POST /api/crew-role-appointments/:id/respond ────────
  const officerAppointmentResponseMatch = path.match(
    /^\/api\/crew-role-appointments\/([^/]+)\/respond$/
  );

  if (officerAppointmentResponseMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();

      if (typeof body.accept !== 'boolean') {
        return jsonResponse({
          error: 'accept (boolean) is required',
        }, 400);
      }

      const result = await respondToCrewOfficerAppointment(
        officerAppointmentResponseMatch[1],
        user.id,
        body.accept,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Respond to crew officer appointment error:', err);
      return jsonResponse({
        error: 'Unable to respond to this appointment.',
      }, 500);
    }
  }

  // ── GET /api/crews/:id/governance/history ───────────────
  const governanceHistoryMatch = path.match(
    /^\/api\/crews\/([^/]+)\/governance\/history$/
  );

  if (governanceHistoryMatch && method === 'GET') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const url = new URL(request.url);
      const limit = Number(url.searchParams.get('limit') || 50);

      const result = await getCrewGovernanceHistory(
        governanceHistoryMatch[1],
        user.id,
        limit,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 403);
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Get crew governance history error:', err);
      return jsonResponse({
        error: 'Unable to load crew governance history.',
      }, 500);
    }
  }

	  // ==========================================================
  // CREW TREASURY — BATCH 4.1
  // ==========================================================

  const treasuryMatch = path.match(
    /^\/api\/crews\/([^/]+)\/treasury$/
  );

  if (treasuryMatch && method === 'GET') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const result = await getCrewTreasury(
        treasuryMatch[1],
        user.id,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 403);
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Get Crew Treasury error:', err);
      return jsonResponse({
        error: 'Unable to load Crew Treasury.',
      }, 500);
    }
  }


  const treasuryAuditMatch = path.match(
    /^\/api\/crews\/([^/]+)\/treasury\/audit$/
  );

  if (treasuryAuditMatch && method === 'GET') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const url = new URL(request.url);
      const limit = Number(url.searchParams.get('limit') || 50);

      const result = await getCrewTreasuryAuditHistory(
        treasuryAuditMatch[1],
        user.id,
        limit,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 403);
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Crew Treasury audit error:', err);
      return jsonResponse({
        error: 'Unable to load Treasury audit history.',
      }, 500);
    }
  }

	  // ==========================================================
  // CREW TREASURY — MEMBER CONTRIBUTIONS
  // ==========================================================

  const treasuryContributionMatch = path.match(
    /^\/api\/crews\/([^/]+)\/treasury\/contributions$/
  );

  if (
    treasuryContributionMatch &&
    method === 'POST'
  ) {
    const user = await requireAuth(request, env);

    if (user.error) {
      return jsonResponse(
        { error: user.error },
        401
      );
    }

    try {
      const body = await request.json();

      const result = await createCrewTreasuryContribution(
        treasuryContributionMatch[1],
        user.id,
        body,
        db
      );

      if (result.error) {
        return jsonResponse(
          { error: result.error },
          400
        );
      }

      return jsonResponse(result, 201);

    } catch (err) {
      console.error(
        'Create Crew Treasury contribution error:',
        err
      );

      return jsonResponse({
        error: 'Unable to complete this Crew Treasury contribution.',
      }, 500);
    }
  }

	  const earningsDistributionCreateMatch = path.match(
    /^\/api\/crews\/([^/]+)\/treasury\/distributions$/
  );

  if (earningsDistributionCreateMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();

      const result = await createCrewEarningsDistribution(
        earningsDistributionCreateMatch[1],
        user.id,
        body,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result, 201);
    } catch (err) {
      console.error('Create Crew earnings distribution error:', err);

      return jsonResponse({
        error: 'Unable to prepare the earnings distribution.',
      }, 500);
    }
  }

  // CREW EARNINGS DISTRIBUTION APPROVAL
  const earningsDistributionApproveMatch = path.match(
    /^\/api\/crew-treasury-distributions\/([^/]+)\/approve$/
  );

  if (earningsDistributionApproveMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const result = await approveCrewEarningsDistribution(
        earningsDistributionApproveMatch[1],
        user.id,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Approve Crew earnings distribution error:', err);

      return jsonResponse({
        error: 'Unable to approve this earnings distribution.',
      }, 500);
    }
  }

	  // CREW EARNINGS DISTRIBUTION CANCELLATION
  const earningsDistributionCancelMatch = path.match(
    /^\/api\/crew-treasury-distributions\/([^/]+)\/cancel$/
  );

  if (earningsDistributionCancelMatch && method === 'POST') {
    const user = await requireAuth(request, env);

    if (user.error) {
      return jsonResponse({ error: user.error }, 401);
    }

    try {
      const result = await cancelCrewEarningsDistribution(
        earningsDistributionCancelMatch[1],
        user.id,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result);

    } catch (err) {
      console.error(
        'Cancel Crew earnings distribution error:',
        err
      );

      return jsonResponse({
        error: 'Unable to cancel this earnings distribution.',
      }, 500);
    }
  }

  const spendCreateMatch = path.match(
    /^\/api\/crews\/([^/]+)\/spend$/
  );

  if (spendCreateMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();

      const result = await createCrewSpendRequest(
        spendCreateMatch[1],
        user.id,
        body,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result, 201);
    } catch (err) {
      console.error('Create Crew spending request error:', err);
      return jsonResponse({
        error: 'Unable to create the spending request.',
      }, 500);
    }
  }


  const spendApproveMatch = path.match(
    /^\/api\/crew-treasury-spends\/([^/]+)\/approve$/
  );

  if (spendApproveMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const result = await approveCrewSpendRequest(
        spendApproveMatch[1],
        user.id,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Approve Crew spending request error:', err);
      return jsonResponse({
        error: 'Unable to approve this spending request.',
      }, 500);
    }
  }


  const spendCosignMatch = path.match(
    /^\/api\/crew-treasury-spends\/([^/]+)\/cosign$/
  );

  if (spendCosignMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const result = await cosignCrewTreasurySpend(
        spendCosignMatch[1],
        user.id,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Crew spending co-sign error:', err);
      return jsonResponse({
        error: 'Unable to record the co-signature.',
      }, 500);
    }
  }


  const spendVetoMatch = path.match(
    /^\/api\/crew-treasury-spends\/([^/]+)\/veto$/
  );

  if (spendVetoMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();

      const result = await vetoCrewTreasurySpend(
        spendVetoMatch[1],
        user.id,
        body.reason,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Crew spending veto error:', err);
      return jsonResponse({
        error: 'Unable to veto this spending request.',
      }, 500);
    }
  }


  const advanceDisburseMatch = path.match(
    /^\/api\/crew-treasury-spends\/([^/]+)\/disburse$/
  );

  if (advanceDisburseMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const result = await disburseCrewTreasuryAdvance(
        advanceDisburseMatch[1],
        user.id,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Crew Treasury advance disbursement error:', err);
      return jsonResponse({
        error: 'Unable to disburse this purchaser advance.',
      }, 500);
    }
  }


  const advanceEvidenceMatch = path.match(
    /^\/api\/crew-treasury-advances\/([^/]+)\/evidence$/
  );

  if (advanceEvidenceMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();

      const result = await submitCrewTreasuryAdvanceEvidence(
        advanceEvidenceMatch[1],
        user.id,
        body,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result, 201);
    } catch (err) {
      console.error('Crew Treasury evidence submission error:', err);
      return jsonResponse({
        error: 'Unable to submit payment evidence.',
      }, 500);
    }
  }


  const advanceReconcileMatch = path.match(
    /^\/api\/crew-treasury-advances\/([^/]+)\/reconcile$/
  );

  if (advanceReconcileMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();

      const result = await reconcileCrewTreasuryAdvance(
        advanceReconcileMatch[1],
        user.id,
        body,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Crew Treasury reconciliation error:', err);
      return jsonResponse({
        error: 'Unable to reconcile this purchaser advance.',
      }, 500);
    }
	}

	  // ==========================================================
  // CREW TREASURY — BATCH 4.3
  // SUBSCRIPTIONS AND CREW ASSETS
  // ==========================================================

  const subscriptionCreateMatch = path.match(
    /^\/api\/crews\/([^/]+)\/treasury\/subscriptions$/
  );

  if (subscriptionCreateMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();

      const result = await createCrewSubscription(
        subscriptionCreateMatch[1],
        user.id,
        body,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result, 201);
    } catch (err) {
      console.error('Create Crew subscription error:', err);
      return jsonResponse({
        error: 'Unable to create the Crew subscription.',
      }, 500);
    }
  }


  const subscriptionUpdateMatch = path.match(
    /^\/api\/crew-treasury-subscriptions\/([^/]+)$/
  );

  if (subscriptionUpdateMatch && method === 'PATCH') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();

      const result = await updateCrewSubscription(
        subscriptionUpdateMatch[1],
        user.id,
        body,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Update Crew subscription error:', err);
      return jsonResponse({
        error: 'Unable to update the Crew subscription.',
      }, 500);
    }
  }


  const assetCreateMatch = path.match(
    /^\/api\/crews\/([^/]+)\/treasury\/assets$/
  );

  if (assetCreateMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();

      const result = await createCrewAsset(
        assetCreateMatch[1],
        user.id,
        body,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result, 201);
    } catch (err) {
      console.error('Create Crew asset error:', err);
      return jsonResponse({
        error: 'Unable to register the Crew asset.',
      }, 500);
    }
  }


  const assetUpdateMatch = path.match(
    /^\/api\/crew-treasury-assets\/([^/]+)$/
  );

  if (assetUpdateMatch && method === 'PATCH') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();

      const result = await updateCrewAsset(
        assetUpdateMatch[1],
        user.id,
        body,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Update Crew asset error:', err);
      return jsonResponse({
        error: 'Unable to update the Crew asset.',
      }, 500);
    }
  }

  return null;
}
