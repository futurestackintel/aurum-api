// ============================================================
// DROP CIRCLE ROUTES
// GET  /api/challenges                        — list open challenges
//   Fix 8: now accepts ?status=open|upcoming|completed
// POST /api/challenges                        — create challenge
// GET  /api/challenges/:id                    — get single challenge
// POST /api/challenges/:id/join               — join + fund entry
// POST /api/challenges/:id/proof              — submit achievement proof
// POST /api/challenges/:id/score/:userId      — admin: score an entry
// POST /api/challenges/:id/resolve            — admin: resolve winner
// POST /api/challenges/:id/gold               — give gold button (Feature 1)
// POST /api/challenges/:id/boost              — boost challenge (Feature 2)
// Finding 7: streakMiddleware(...) is now awaited. Previously it was
// called without await inside a try/catch — if it's async and throws,
// the rejection happened outside the catch and could surface as an
// unhandled rejection instead of a clean 500. Awaiting it puts any
// throw back inside the existing try/catch.
// ============================================================

import {
  createChallenge,
  joinChallenge,
  submitProof,
  scoreEntry,
  resolveChallenge,
  getChallenges,
  getChallengeSubmissions,
  getChallengeById,
  giveGoldButton,
  boostChallenge,
  reviewChallenge,
  updateChallenge,
  cancelChallenge,
  getChallengeJudgingConfig,
  saveChallengeJudgingConfig,
  getChallengeJudges,
  inviteChallengeJudge,
  acceptChallengeJudgeInvitation,
  createExternalJudgeSession,
  getExternalJudgeInvitationStatus,
  revokeChallengeJudge,
  reviewExternalJudgeVerification,
  openChallengeJudgingWorkspace,
  getChallengeJudgingWorkspace,
  declareChallengeJudgeConflict,
  submitChallengeJudgeScore,
  lockChallengeJudgeScores,
  getChallengeJudgingResults,
  submitChallengeJudgingTieBreakVote,
  approveChallengeJudgingResults,
  getChallengeJudgeDiscussion,
  postChallengeJudgeDiscussion,
  sendExternalJudgeEmailCode,
  verifyExternalJudgeEmailCode,
  submitChallengeJudgingConsensus,
  submitChallengeJudgingCorrection,
  getMyArenaRecognition,
  getMyArenaHistory,
  getMyArenaActivities,
} from '../services/dropCircle.js';
import {
  requireAuth,
  requireAdmin,
  optionalAuth,
} from '../middleware/auth.js';
import { streakMiddleware }          from '../services/streak.js';
import {
  createSponsorshipProposal,
  acceptSponsorshipProposal,
  contributeToSponsorship,
  getChallengeSponsorships,
  extendChallengeFundingDeadline,
  openChallengeForParticipation,
} from '../services/challengeSponsorships.js';
import {
  submitSkillEvidence,
  getSkillCategories,
  getSkillRankings,
} from '../services/skillRankings.js';

async function getJudgeCredential(request, env) {
  const user = await optionalAuth(request, env);

  if (user?.id) {
    return { credential: user.id };
  }

  const externalToken = request.headers.get('X-Aurum-Judge-Session');

  if (externalToken) {
    return {
      credential: { externalToken },
    };
  }

  return {
    error: 'Authentication required',
    status: 401,
  };
}

export async function handleChallengeRoutes(path, method, request, env) {
  const db = env.DB;
  // ── Stage 5.6 Task 2: Hybrid skill rankings ──────────────

  if (path === '/api/arena/skills' && method === 'GET') {
    try {
      const result = await getSkillCategories(db);
      return jsonResponse(result);
    } catch (error) {
      console.error('Skill category retrieval error:', error);
      return jsonResponse(
        { error: 'Unable to retrieve skill categories' },
        500
      );
    }
  }

	  // Arena settlement currencies
  if (
    path === '/api/arena/currencies' &&
    method === 'GET'
  ) {
    try {
      const [challengeCurrencies, duelCurrencies] =
        await Promise.all([
          db.prepare(`
            SELECT
              c.currency_code,
              c.minor_unit_exponent,
              r.minimum_entry_minor
            FROM financial_currencies c
            LEFT JOIN challenge_currency_rules r
              ON r.currency_code = c.currency_code
              AND r.is_enabled = 1
            WHERE c.is_enabled = 1
            ORDER BY c.currency_code ASC
          `).all(),

          db.prepare(`
            SELECT
              c.currency_code,
              c.minor_unit_exponent,
              r.minimum_stake_minor
            FROM financial_currencies c
            JOIN duel_currency_rules r
              ON r.currency_code = c.currency_code
            WHERE c.is_enabled = 1
              AND r.is_enabled = 1
            ORDER BY c.currency_code ASC
          `).all(),
        ]);

      return jsonResponse({
        challenge_currencies:
          challengeCurrencies.results || [],

        duel_currencies:
          duelCurrencies.results || [],
      });

    } catch (error) {
      console.error(
        'Arena currency retrieval error:',
        error
      );

      return jsonResponse(
        { error: 'Unable to retrieve Arena currencies' },
        500
      );
    }
  }

  if (
    path === '/api/arena/skills/rankings' &&
    method === 'GET'
  ) {
    const url = new URL(request.url);
    const skill = url.searchParams.get('skill');

    const limit = Number(url.searchParams.get('limit') || 50);
    const offset = Number(url.searchParams.get('offset') || 0);

    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100 ||
      !Number.isInteger(offset) ||
      offset < 0
    ) {
      return jsonResponse(
        { error: 'Invalid pagination parameters' },
        400
      );
    }

    try {
      const result = await getSkillRankings(
        skill,
        db,
        limit,
        offset
      );

      if (result.error) {
        return jsonResponse(
          { error: result.error },
          result.status || 400
        );
      }

      return jsonResponse(result);
    } catch (error) {
      console.error('Skill ranking retrieval error:', error);
      return jsonResponse(
        { error: 'Unable to retrieve skill rankings' },
        500
      );
    }
  }

  if (
    path === '/api/arena/skills/evidence' &&
    method === 'POST'
  ) {
    const user = await requireAuth(request, env);

    if (user.error) {
      return jsonResponse(
        { error: user.error },
        user.status || 401
      );
    }

    try {
      const body = await request.json();

      const result = await submitSkillEvidence(
        user.id,
        body,
        db
      );

      if (result.error) {
        return jsonResponse(
          { error: result.error },
          result.status || 400
        );
      }

      return jsonResponse(result, 201);
    } catch (error) {
      console.error('Skill evidence submission error:', error);
      return jsonResponse(
        { error: 'Unable to submit skill evidence' },
        500
      );
    }
  }
	
  // ── GET /api/arena/recognition/me ────────────────────────
  if (
    path === '/api/arena/recognition/me' &&
    method === 'GET'
  ) {
    const user = await requireAuth(request, env);

    if (user.error) {
      return jsonResponse({ error: user.error }, user.status || 401);
    }

    try {
      const userId = await db.prepare(`
        SELECT id FROM users WHERE clerk_id = ?
      `).bind(user.id).first();

      if (!userId) {
        return jsonResponse({ error: 'User not found' }, 404);
      }

      const result = await getMyArenaRecognition(userId.id, db);

      return jsonResponse(result);
    } catch (err) {
      console.error('Arena recognition retrieval error:', err);

      return jsonResponse(
        { error: 'Unable to retrieve Arena recognition.' },
        500
      );
    }
  }


  // ── GET /api/arena/history/me ────────────────────────────
  if (
    path === '/api/arena/history/me' &&
    method === 'GET'
  ) {
    const user = await requireAuth(request, env);

    if (user.error) {
      return jsonResponse(
        { error: user.error },
        user.status || 401
      );
    }

    const url = new URL(request.url);
    const limit = Number(url.searchParams.get('limit') || 50);
    const offset = Number(url.searchParams.get('offset') || 0);

    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100 ||
      !Number.isInteger(offset) ||
      offset < 0
    ) {
      return jsonResponse(
        { error: 'Invalid pagination parameters' },
        400
      );
    }

    try {
      const member = await db.prepare(`
        SELECT id
        FROM users
        WHERE clerk_id = ?
          AND account_deleted = 0
          AND deleted_at IS NULL
          AND is_suspended = 0
      `).bind(user.id).first();

      if (!member) {
        return jsonResponse({ error: 'User not found' }, 404);
      }

      const result = await getMyArenaHistory(
        member.id,
        db,
        limit,
        offset
      );

      return jsonResponse(result);
    } catch (error) {
      console.error('Arena history retrieval error:', error);

      return jsonResponse(
        { error: 'Unable to retrieve Arena history.' },
        500
      );
    }
  }

	  // ── GET /api/arena/activities/me ────────────────────────

  if (
    path === '/api/arena/activities/me' &&
    method === 'GET'
  ) {
    const user = await requireAuth(request, env);

    if (user.error) {
      return jsonResponse(
        { error: user.error },
        user.status || 401
      );
    }

    try {
      const member = await db.prepare(`
        SELECT id
        FROM users
        WHERE clerk_id = ?
          AND account_deleted = 0
          AND deleted_at IS NULL
          AND is_suspended = 0
      `).bind(user.id).first();

      if (!member) {
        return jsonResponse(
          { error: 'User not found' },
          404
        );
      }

      const result = await getMyArenaActivities(
        member.id,
        db
      );

      return jsonResponse(result);

    } catch (error) {
      console.error(
        'Arena activities retrieval error:',
        error
      );

      return jsonResponse(
        { error: 'Unable to retrieve Arena activities.' },
        500
      );
    }
  }
  
  // ── GET /api/challenges ─────────────────────────────────
  if (path === '/api/challenges' && method === 'GET') {
    try {
      const viewer = await optionalAuth(request, env);

      if (viewer?.error) {
        return jsonResponse(
          { error: viewer.error },
          viewer.status || 401
        );
      }

      const url = new URL(request.url);

      const limit = parseInt(
        url.searchParams.get('limit') ?? '20',
        10
      );

      const offset = parseInt(
        url.searchParams.get('offset') ?? '0',
        10
      );

      const status =
        url.searchParams.get('status') ?? undefined;

      const type =
        url.searchParams.get('type') ?? undefined;

      const skill =
        url.searchParams.get('skill') ?? undefined;

            const format =
        url.searchParams.get('format') ?? undefined;

      const category =
        url.searchParams.get('category') ?? undefined;

      const challenges = await getChallenges(
        limit,
        offset,
        db,
        status,
        type,
        skill,
        format,
        viewer?.id ?? null,
        category
      );

      return jsonResponse({ challenges });
    } catch (err) {
      console.error('Get challenges error:', err);

      return jsonResponse(
        {
          error: 'Unable to load challenges. Please try again.',
        },
        500
      );
    }
  }

  // ── POST /api/challenges ────────────────────────────────
  if (path === '/api/challenges' && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      await streakMiddleware(user.id, db);
      const body   = await request.json();
      const result = await createChallenge(user.id, body, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result, 201);
    } catch (err) {
      console.error('Create challenge error:', err);
      return jsonResponse({ error: 'Unable to create challenge. Please try again.' }, 500);
    }
  }

	  // ── Stage 5.3: Judge appointments and invitations ───────
  const challengeJudgesMatch = path.match(
    /^\/api\/challenges\/([^/]+)\/judges$/
  );

  if (challengeJudgesMatch && ['GET', 'POST'].includes(method)) {
    const user = await requireAuth(request, env);

    if (user.error) {
      return jsonResponse({ error: user.error }, 401);
    }

    try {
      if (method === 'GET') {
        const result = await getChallengeJudges(
          challengeJudgesMatch[1],
          user.id,
          db
        );

        if (result.error) {
          return jsonResponse(
            { error: result.error },
            result.status || 400
          );
        }

        return jsonResponse(result);
      }

      const body = await request.json();

      const result = await inviteChallengeJudge(
        challengeJudgesMatch[1],
        user.id,
        body,
        db
      );

      if (result.error) {
        return jsonResponse(
          { error: result.error },
          result.status || 400
        );
      }

      return jsonResponse(result, 201);
    } catch (err) {
      console.error('Judge appointment error:', err);

      return jsonResponse(
        { error: 'Unable to process judge appointment.' },
        500
      );
    }
  }

  const revokeJudgeMatch = path.match(
    /^\/api\/challenges\/([^/]+)\/judges\/([^/]+)$/
  );

  if (revokeJudgeMatch && method === 'DELETE') {
    const user = await requireAuth(request, env);

    if (user.error) {
      return jsonResponse({ error: user.error }, 401);
    }

    try {
      const result = await revokeChallengeJudge(
        revokeJudgeMatch[1],
        revokeJudgeMatch[2],
        user.id,
        db
      );

      if (result.error) {
        return jsonResponse(
          { error: result.error },
          result.status || 400
        );
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Judge revocation error:', err);

      return jsonResponse(
        { error: 'Unable to revoke judge appointment.' },
        500
      );
    }
  }

  if (
    path === '/api/judging-invitations/accept' &&
    method === 'POST'
  ) {
    try {
      const user = await optionalAuth(request, env);
      const body = await request.json();

      const result = await acceptChallengeJudgeInvitation(
        body.token,
        user?.id || null,
        body,
        db
      );

      if (result.error) {
        return jsonResponse(
          { error: result.error },
          result.status || 400
        );
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Judge invitation acceptance error:', err);

      return jsonResponse(
        { error: 'Unable to accept this judging invitation.' },
        500
      );
    }
  }

	  if (
    path === '/api/judging-invitations/status' &&
    method === 'POST'
  ) {
    try {
      const body = await request.json();

      const result = await getExternalJudgeInvitationStatus(
        body.token,
        db
      );

      if (result.error) {
        return jsonResponse(
          { error: result.error },
          result.status || 400
        );
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('External judge status error:', err);

      return jsonResponse(
        { error: 'Unable to check judge access status.' },
        500
      );
    }
	  }

	  if (
    path === '/api/judging-invitations/email/send' &&
    method === 'POST'
  ) {
    try {
      const body = await request.json();

      const result = await sendExternalJudgeEmailCode(
        body.token,
        env,
        db
      );

      if (result.error) {
        return jsonResponse(
          { error: result.error },
          result.status || 400
        );
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Judge email verification send error:', err);

      return jsonResponse(
        { error: 'Unable to send the verification email.' },
        500
      );
    }
  }

  if (
    path === '/api/judging-invitations/email/verify' &&
    method === 'POST'
  ) {
    try {
      const body = await request.json();

      const result = await verifyExternalJudgeEmailCode(
        body.token,
        body.code,
        db
      );

      if (result.error) {
        return jsonResponse(
          { error: result.error },
          result.status || 400
        );
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Judge email verification error:', err);

      return jsonResponse(
        { error: 'Unable to verify the email address.' },
        500
      );
    }
  }

	  if (
    path === '/api/judging-invitations/session' &&
    method === 'POST'
  ) {
    try {
      const body = await request.json();

      const result = await createExternalJudgeSession(
        body.token,
        db
      );

      if (result.error) {
        return jsonResponse(
          { error: result.error },
          result.status || 400
        );
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('External judge session error:', err);

      return jsonResponse(
        { error: 'Unable to establish external judge access.' },
        500
      );
    }
	  }

  const judgeVerificationMatch = path.match(
    /^\/api\/admin\/challenges\/([^/]+)\/judges\/([^/]+)\/verification$/
  );

  if (judgeVerificationMatch && method === 'PATCH') {
    const admin = await requireAdmin(request, env);

    if (admin.error) {
      return jsonResponse(
        { error: admin.error },
        admin.error === 'Admin access required' ? 403 : 401
      );
    }

    try {
      const body = await request.json();

      const result = await reviewExternalJudgeVerification(
        judgeVerificationMatch[1],
        judgeVerificationMatch[2],
        admin.id,
        body.decision,
        body.notes,
        db
      );

      if (result.error) {
        return jsonResponse(
          { error: result.error },
          result.status || 400
        );
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('External judge verification error:', err);

      return jsonResponse(
        { error: 'Unable to review external judge verification.' },
        500
      );
    }
  }

	
   // ── Stage 5.3: Judging workspace and evaluation ────────

  const judgingWorkspaceMatch = path.match(
    /^\/api\/challenges\/([^/]+)\/judging-workspace$/
  );

  if (judgingWorkspaceMatch && ['GET', 'POST'].includes(method)) {
    let credential;

    if (method === 'GET') {
      const auth = await getJudgeCredential(request, env);

      if (auth.error) {
        return jsonResponse(
          { error: auth.error },
          auth.status
        );
      }

      credential = auth.credential;
    } else {
      const user = await requireAuth(request, env);

      if (user.error) {
        return jsonResponse({ error: user.error }, 401);
      }

      credential = user.id;
    }

    try {
      const result = method === 'GET'
        ? await getChallengeJudgingWorkspace(
            judgingWorkspaceMatch[1],
            credential,
            db
          )
        : await openChallengeJudgingWorkspace(
            judgingWorkspaceMatch[1],
            credential,
            db
          );

      if (result.error) {
        return jsonResponse(
          { error: result.error, ...result },
          result.status || 400
        );
      }

      return jsonResponse(result, method === 'POST' ? 201 : 200);
    } catch (err) {
      console.error('Judging workspace error:', err);

      return jsonResponse(
        { error: 'Unable to process the judging workspace request.' },
        500
      );
    }
  }

  // Submit an evaluation.
  const judgeScoreMatch = path.match(
    /^\/api\/challenges\/([^/]+)\/judging-workspace\/entries\/([^/]+)\/score$/
  );

  if (judgeScoreMatch && method === 'POST') {
    const auth = await getJudgeCredential(request, env);

    if (auth.error) {
      return jsonResponse(
        { error: auth.error },
        auth.status
      );
    }

    try {
      const body = await request.json();

      const result = await submitChallengeJudgeScore(
        judgeScoreMatch[1],
        judgeScoreMatch[2],
        auth.credential,
        body,
        db
      );

      if (result.error) {
        return jsonResponse(
          { error: result.error, ...result },
          result.status || 400
        );
      }

      return jsonResponse(result, 201);
    } catch (err) {
      console.error('Judge score submission error:', err);

      return jsonResponse(
        { error: 'Unable to submit this evaluation.' },
        500
      );
    }
  }
	
  // Lock a judge's completed independent evaluations.
  const judgeScoreLockMatch = path.match(
    /^\/api\/challenges\/([^/]+)\/judging-workspace\/lock-scores$/
  );

  if (judgeScoreLockMatch && method === 'POST') {
    const auth = await getJudgeCredential(request, env);

    if (auth.error) {
      return jsonResponse(
        { error: auth.error },
        auth.status
      );
    }

    try {
      const result = await lockChallengeJudgeScores(
        judgeScoreLockMatch[1],
        auth.credential,
        db
      );

      if (result.error) {
        return jsonResponse(
          { error: result.error, ...result },
          result.status || 400
        );
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Judge score lock error:', err);

      return jsonResponse(
        { error: 'Unable to lock judging scores.' },
        500
      );
    }
  }


  // Declare or resolve a conflict of interest.
  const judgeConflictMatch = path.match(
    /^\/api\/challenges\/([^/]+)\/judging-workspace\/conflict$/
  );

  if (judgeConflictMatch && method === 'POST') {
    const auth = await getJudgeCredential(request, env);

    if (auth.error) {
      return jsonResponse(
        { error: auth.error },
        auth.status
      );
    }

    try {
      const body = await request.json();

      const result = await declareChallengeJudgeConflict(
        judgeConflictMatch[1],
        auth.credential,
        body,
        db
      );

      if (result.error) {
        return jsonResponse(
          { error: result.error, ...result },
          result.status || 400
        );
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Judge conflict declaration error:', err);

      return jsonResponse(
        { error: 'Unable to save the conflict declaration.' },
        500
      );
    }
  }

	  // Submit a consensus proposal for a disputed entry.
  const consensusMatch = path.match(
    /^\/api\/challenges\/([^/]+)\/judging-results\/consensus$/
  );

  if (consensusMatch && method === 'POST') {
    const auth = await getJudgeCredential(request, env);

    if (auth.error) {
      return jsonResponse(
        { error: auth.error },
        auth.status
      );
    }

    try {
      const result = await submitChallengeJudgingConsensus(
        consensusMatch[1],
        auth.credential,
        await request.json(),
        db
      );

      if (result.error) {
        return jsonResponse(
          { error: result.error, ...result },
          result.status || 400
        );
      }

      return jsonResponse(result, 201);
    } catch (err) {
      console.error('Judging consensus error:', err);

      return jsonResponse(
        { error: 'Unable to submit consensus proposal.' },
        500
      );
    }
  }

  // Private judging panel discussion.
  const judgeDiscussionMatch = path.match(
    /^\/api\/challenges\/([^/]+)\/judging-workspace\/discussion$/
  );

  if (judgeDiscussionMatch && ['GET', 'POST'].includes(method)) {
    const auth = await getJudgeCredential(request, env);

    if (auth.error) {
      return jsonResponse(
        { error: auth.error },
        auth.status
      );
    }

    try {
      const result = method === 'GET'
        ? await getChallengeJudgeDiscussion(
            judgeDiscussionMatch[1],
            auth.credential,
            db
          )
        : await postChallengeJudgeDiscussion(
            judgeDiscussionMatch[1],
            auth.credential,
            await request.json(),
            db
          );

      if (result.error) {
        return jsonResponse(
          { error: result.error, ...result },
          result.status || 400
        );
      }

      return jsonResponse(result, method === 'POST' ? 201 : 200);
    } catch (err) {
      console.error('Judge discussion error:', err);

      return jsonResponse(
        { error: 'Unable to process judge discussion.' },
        500
      );
    }
  }
	  // ── Judging configuration — creator only ────────────────
  const judgingConfigMatch = path.match(
    /^\/api\/challenges\/([^/]+)\/judging-config$/
  );

  if (judgingConfigMatch && ['GET', 'PUT'].includes(method)) {
    const user = await requireAuth(request, env);

    if (user.error) {
      return jsonResponse({ error: user.error }, 401);
    }

    try {
      if (method === 'GET') {
        const result = await getChallengeJudgingConfig(
          judgingConfigMatch[1],
          user.id,
          db
        );

        if (result.error) {
          return jsonResponse(
            { error: result.error },
            result.status || 400
          );
        }

        return jsonResponse(result);
      }

      const body = await request.json();

      const result = await saveChallengeJudgingConfig(
        judgingConfigMatch[1],
        user.id,
        body,
        db
      );

      if (result.error) {
        return jsonResponse(
          { error: result.error },
          result.status || 400
        );
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Judging configuration error:', err);

      return jsonResponse(
        { error: 'Unable to process judging configuration.' },
        500
      );
    }
  }
	
  // ── PATCH /api/challenges/:id — creator edit ─────────────
  const editMatch = path.match(/^\/api\/challenges\/([^/]+)$/);

  if (editMatch && method === 'PATCH') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body = await request.json();
      const result = await updateChallenge(
        editMatch[1],
        user.id,
        body,
        db
      );

      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Update challenge error:', err);
      return jsonResponse({ error: 'Unable to update challenge.' }, 500);
    }
  }

  // ── POST /api/challenges/:id/cancel — creator cancellation
  const cancelMatch = path.match(/^\/api\/challenges\/([^/]+)\/cancel$/);

  if (cancelMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const result = await cancelChallenge(
        cancelMatch[1],
        user.id,
        db
      );

      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Cancel challenge error:', err);
      return jsonResponse({ error: 'Unable to cancel challenge.' }, 500);
    }
  }

  // ── GET /api/challenges/:id/submissions — creator only ──
  const submissionsMatch = path.match(
    /^\/api\/challenges\/([^/]+)\/submissions$/
  );

  if (submissionsMatch && method === 'GET') {
    const user = await requireAuth(request, env);
    if (user.error) {
      return jsonResponse({ error: user.error }, 401);
    }

    try {
      const result = await getChallengeSubmissions(
        submissionsMatch[1],
        user.id,
        db
      );

      if (result.error) {
        return jsonResponse(
          { error: result.error },
          result.status || 400
        );
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Get challenge submissions error:', err);
      return jsonResponse(
        { error: 'Unable to load challenge submissions.' },
        500
      );
    }
  }

	// ── Stage 5.4: monetary sponsorship ──────────────────────────

	// ── GET /api/challenges/:id/sponsorships ───────────────────
// Public users see accepted sponsors and funded amounts.
// Creators and individual sponsors can also see their proposals.
if (
  method === 'GET' &&
  /^\/api\/challenges\/[^/]+\/sponsorships$/.test(path)
) {
  const challengeId = path.split('/')[3];

  try {
    const viewer = await optionalAuth(request, env);

    if (viewer?.error) {
      return jsonResponse(
        { error: viewer.error },
        viewer.status || 401
      );
    }

    const challenge = await db.prepare(`
      SELECT
        creator_id,
        currency_code,
        prize_target_minor,
        pool_funded_minor,
        funding_status,
        funding_deadline_at
      FROM challenges
      WHERE id = ?
        AND deleted_at IS NULL
    `).bind(challengeId).first();

    if (!challenge) {
      return jsonResponse({ error: 'Challenge not found' }, 404);
    }

    const currency = await db.prepare(`
      SELECT minor_unit_exponent
      FROM financial_currencies
      WHERE currency_code = ?
    `).bind(challenge.currency_code).first();

    if (!currency) {
      return jsonResponse(
        { error: 'Challenge currency configuration not found' },
        500
      );
    }

    let viewerUserId = null;

    if (viewer?.id) {
      const viewerRecord = await db.prepare(`
        SELECT id
        FROM users
        WHERE clerk_id = ?
      `).bind(viewer.id).first();

      viewerUserId = viewerRecord?.id || null;
    }

    const isCreator = viewerUserId === challenge.creator_id;

    const sponsorships = await getChallengeSponsorships(
      challengeId,
      viewerUserId,
      isCreator,
      db,
      currency.minor_unit_exponent
    );

    return jsonResponse({
      challenge_id: challengeId,
      currency_code: challenge.currency_code,
      prize_target_minor: challenge.prize_target_minor,
      pool_funded_minor: challenge.pool_funded_minor,
      funding_status: challenge.funding_status,
      funding_deadline_at: challenge.funding_deadline_at,
      sponsorships,
    });
  } catch (err) {
    console.error('Get Challenge sponsorships error:', err);

    return jsonResponse(
      { error: 'Unable to load Challenge sponsorships.' },
      500
    );
  }
}

const sponsorshipCollectionMatch = path.match(
  /^\/api\/challenges\/([^/]+)\/sponsorships$/
);

if (sponsorshipCollectionMatch && method === 'POST') {
  const user = await requireAuth(request, env);
  if (user.error) return jsonResponse({ error: user.error }, 401);

  try {
    const body = await request.json();
    const result = await createSponsorshipProposal(
      sponsorshipCollectionMatch[1],
      user.id,
      body,
      db
    );

    if (result.error) {
      return jsonResponse({ error: result.error }, 400);
    }

    return jsonResponse(result, 201);
  } catch (err) {
    console.error('Challenge sponsorship proposal error:', err);
    return jsonResponse(
      { error: err.message || 'Unable to submit sponsorship proposal.' },
      400
    );
  }
}

const sponsorshipActionMatch = path.match(
  /^\/api\/challenges\/([^/]+)\/sponsorships\/([^/]+)\/(accept|contribute)$/
);

if (sponsorshipActionMatch && method === 'POST') {
  const user = await requireAuth(request, env);
  if (user.error) return jsonResponse({ error: user.error }, 401);

  const [, challengeId, sponsorshipId, action] = sponsorshipActionMatch;

  try {
    if (action === 'accept') {
      const result = await acceptSponsorshipProposal(
        challengeId,
        sponsorshipId,
        user.id,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result);
    }

    const body = await request.json();

    const result = await contributeToSponsorship({
      challengeId,
      sponsorshipId,
      clerkId: user.id,
      amount: body.amount,
      idempotencyKey:
        request.headers.get('Idempotency-Key') ||
        body.idempotency_key,
      db,
    });

    return jsonResponse(result);
  } catch (err) {
    console.error('Challenge sponsorship action error:', err);
    return jsonResponse(
      { error: err.message || 'Unable to process sponsorship action.' },
      400
    );
  }
}

const fundingActionMatch = path.match(
  /^\/api\/challenges\/([^/]+)\/funding\/(deadline|open)$/
);

if (fundingActionMatch && method === 'POST') {
  const user = await requireAuth(request, env);
  if (user.error) return jsonResponse({ error: user.error }, 401);

  const [, challengeId, action] = fundingActionMatch;

  try {
    const body = await request.json();

    const result = action === 'deadline'
      ? await extendChallengeFundingDeadline(
          challengeId,
          user.id,
          body,
          db
        )
      : await openChallengeForParticipation(
          challengeId,
          user.id,
          body,
          db
        );

    if (result.error) {
      return jsonResponse({ error: result.error }, 400);
    }

    return jsonResponse(result);
  } catch (err) {
    console.error('Challenge funding action error:', err);
    return jsonResponse(
      { error: err.message || 'Unable to process Challenge funding action.' },
      400
    );
  }
}
	
    // ── GET /api/challenges/:id ─────────────────────────────
  const singleMatch = path.match(/^\/api\/challenges\/([^/]+)$/);
  if (singleMatch && method === 'GET') {
    try {
      let viewer = null;
      let viewerIsAdmin = false;

      // Public access remains available, but supplied credentials
      // must be valid rather than silently treated as anonymous.
      if (request.headers.get('Authorization')) {
        viewer = await requireAuth(request, env);

        if (viewer.error) {
          return jsonResponse({ error: viewer.error }, 401);
        }

        const adminIds = (env.ADMIN_USER_IDS ?? '')
          .split(',')
          .map(id => id.trim())
          .filter(Boolean);

        viewerIsAdmin = adminIds.includes(viewer.id);
      }

      const challenge = await getChallengeById(
        singleMatch[1],
        db,
        viewer?.id ?? null,
        viewerIsAdmin
      );

      if (!challenge) {
        return jsonResponse({ error: 'Challenge not found' }, 404);
      }

      return jsonResponse({ challenge });
    } catch (err) {
      console.error('Get challenge error:', err);
      return jsonResponse(
        { error: 'Unable to load challenge. Please try again.' },
        500
      );
    }
  }
    // ── POST /api/challenges/:id/join ───────────────────────
  const joinMatch = path.match(/^\/api\/challenges\/([^/]+)\/join$/);
  if (joinMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      let body = {};
const rawBody = await request.text();

if (rawBody.trim()) {
  try {
    body = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body' }, 400);
  }
}

      await streakMiddleware(user.id, db);

      const result = await joinChallenge(
        joinMatch[1],
        user.id,
        db,
        {
          idempotencyKey:
            request.headers.get('Idempotency-Key') ||
            body.idempotency_key,
        }
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Join challenge error:', err);
      return jsonResponse(
        { error: 'Unable to join challenge. Please try again.' },
        500
      );
    }
  }

  // ── POST /api/challenges/:id/proof ──────────────────────
  const proofMatch = path.match(/^\/api\/challenges\/([^/]+)\/proof$/);
  if (proofMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body   = await request.json();
      const result = await submitProof(proofMatch[1], user.id, body, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Submit proof error:', err);
      return jsonResponse({ error: 'Unable to submit proof. Please try again.' }, 500);
    }
  }

  // ── POST /api/challenges/:id/gold ───────────────────────
  const goldMatch = path.match(/^\/api\/challenges\/([^/]+)\/gold$/);
  if (goldMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const result = await giveGoldButton(goldMatch[1], user.id, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Gold button error:', err);
      return jsonResponse({ error: 'Unable to give gold button. Please try again.' }, 500);
    }
  }

  // ── POST /api/challenges/:id/boost ──────────────────────
  const boostMatch = path.match(/^\/api\/challenges\/([^/]+)\/boost$/);
  if (boostMatch && method === 'POST') {
    const user = await requireAuth(request, env);
    if (user.error) return jsonResponse({ error: user.error }, 401);

    try {
      const body   = await request.json();
      const result = await boostChallenge(boostMatch[1], user.id, body, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Boost challenge error:', err);
      return jsonResponse({ error: 'Unable to boost challenge. Please try again.' }, 500);
    }
  }

  // ── POST /api/challenges/:id/score/:userId — admin ──────
  const scoreMatch = path.match(/^\/api\/challenges\/([^/]+)\/score\/([^/]+)$/);
  if (scoreMatch && method === 'POST') {
    const admin = await requireAdmin(request, env);
    if (admin.error) return jsonResponse({ error: admin.error }, 403);

    try {
      const body = await request.json();
      if (body.score === undefined) return jsonResponse({ error: 'score is required' }, 400);
      const result = await scoreEntry(scoreMatch[1], scoreMatch[2], body.score, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Score entry error:', err);
      return jsonResponse({ error: 'Unable to score entry. Please try again.' }, 500);
    }
  }

	
  // ── GET /api/challenges/:id/judging-results ─────────────
  const judgingResultsMatch = path.match(
    /^\/api\/challenges\/([^/]+)\/judging-results$/
  );

  if (judgingResultsMatch && method === 'GET') {
    const user = await requireAuth(request, env);
    if (user.error) {
      return jsonResponse({ error: user.error }, user.status || 401);
    }

    try {
      const result = await getChallengeJudgingResults(
        judgingResultsMatch[1],
        user.id,
        db
      );

      if (result.error) {
        return jsonResponse(
          { error: result.error, ...result },
          result.status || 400
        );
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Judging results calculation error:', err);

      return jsonResponse(
        { error: 'Unable to calculate judging results.' },
        500
      );
    }
  }

  // ── POST /api/challenges/:id/judging-results/tie-break ──
  const tieBreakVoteMatch = path.match(
    /^\/api\/challenges\/([^/]+)\/judging-results\/tie-break$/
  );

  if (tieBreakVoteMatch && method === 'POST') {
    const auth = await getJudgeCredential(request, env);

    if (auth.error) {
      return jsonResponse(
        { error: auth.error },
        auth.status || 401
      );
    }

    try {
      const body = await request.json();

      const result = await submitChallengeJudgingTieBreakVote(
        tieBreakVoteMatch[1],
        auth.credential,
        body,
        db
      );

      if (result.error) {
        return jsonResponse(
          { error: result.error, ...result },
          result.status || 400
        );
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Judging tie-break vote error:', err);

      return jsonResponse(
        { error: 'Unable to submit tie-break decision.' },
        500
      );
    }
  }

  // ── POST /api/challenges/:id/judging-corrections ────────
  const judgingCorrectionMatch = path.match(
    /^\/api\/challenges\/([^/]+)\/judging-corrections$/
  );

  if (judgingCorrectionMatch && method === 'POST') {
    const auth = await getJudgeCredential(request, env);

    if (auth.error) {
      return jsonResponse({ error: auth.error }, auth.status || 401);
    }

    try {
      const body = await request.json();

      const result = await submitChallengeJudgingCorrection(
        judgingCorrectionMatch[1],
        auth.credential,
        body,
        db
      );

      if (result.error) {
        return jsonResponse(
          { error: result.error, ...result },
          result.status || 400
        );
      }

      return jsonResponse(result, 201);
    } catch (err) {
      console.error('Judging correction request error:', err);

      return jsonResponse(
        { error: 'Unable to submit the judging correction request.' },
        500
      );
    }
  }
	
  // ── POST /api/challenges/:id/judging-results/approve ────
  const approveJudgingMatch = path.match(
    /^\/api\/challenges\/([^/]+)\/judging-results\/approve$/
  );

  if (approveJudgingMatch && method === 'POST') {
    const user = await requireAuth(request, env);

    if (user.error) {
      return jsonResponse({ error: user.error }, user.status || 401);
    }

    try {
      const result = await approveChallengeJudgingResults(
        approveJudgingMatch[1],
        user.id,
        db
      );

      if (result.error) {
        return jsonResponse(
          { error: result.error, ...result },
          result.status || 400
        );
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Judging result approval error:', err);

      return jsonResponse(
        { error: 'Unable to approve judging results.' },
        500
      );
    }
  }



  // ── POST /api/challenges/:id/resolve — admin ────────────
  const resolveMatch = path.match(/^\/api\/challenges\/([^/]+)\/resolve$/);
  if (resolveMatch && method === 'POST') {
    const admin = await requireAdmin(request, env);
    if (admin.error) return jsonResponse({ error: admin.error }, 403);

    try {
      const result = await resolveChallenge(resolveMatch[1], admin.id, db);
      if (result.error) return jsonResponse({ error: result.error }, 400);
      return jsonResponse(result);
    } catch (err) {
      console.error('Resolve challenge error:', err);
      return jsonResponse({ error: 'Unable to resolve challenge. Please try again.' }, 500);
    }
  }

	  // ── POST /api/challenges/:id/review — admin moderation ──
  const reviewMatch = path.match(
    /^\/api\/challenges\/([^/]+)\/review$/
  );

  if (reviewMatch && method === 'POST') {
    const admin = await requireAdmin(request, env);

    if (admin.error) {
      return jsonResponse({ error: admin.error }, 403);
    }

    try {
      const body = await request.json();

      const result = await reviewChallenge(
        reviewMatch[1],
        admin.id,
        body.decision,
        db
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result);
    } catch (err) {
      console.error('Challenge moderation error:', err);

      return jsonResponse(
        { error: 'Unable to review challenge. Please try again.' },
        500
      );
    }
	}
	
  return null;
}

// ── Helper ──────────────────────────────────────────────────
function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
