
import {
  requireAuth,
  requireAdmin,
} from '../middleware/auth.js';

import {
  recordSecurityEvent,
} from '../services/securityAudit.js';

import {
  createLiveSession,
  getLiveSession,
  getLiveNow,
  getLiveSessionForContext,
  startLiveSession,
  endLiveSession,
  forceEndLiveSession,
  cancelLiveSession,
  startLiveSponsorBreak,
  endLiveSponsorBreak,
  getLiveSponsorBreak,
  inviteLiveParticipant,
  respondToLiveInvitation,
  removeLiveParticipant,
  getLiveParticipantRoster,
  publishLiveParticipant,
  createLiveViewerSubscription,
  renegotiateLiveViewerSubscription,
  leaveLiveParticipant,
  closeLiveViewerSubscription
} from '../services/liveSession.js';
import { jsonResponse } from '../http.js';

export async function handleLiveRoutes(path, method, request, env) {
  const isLiveRoute =
    path.startsWith('/api/arena/live-sessions') ||
    path.startsWith('/api/arena/live-now') ||
    path.startsWith('/api/admin/arena/live-sessions');

  if (!isLiveRoute) return null;

  const user = await requireAuth(request, env);

  if (user.error) {
    return jsonResponse({ error: user.error }, 401);
  }

	  // Admin emergency intervention: end an active or ready Live Session.
  const adminLiveEndMatch = path.match(
    /^\/api\/admin\/arena\/live-sessions\/([^/]+)\/end$/
  );

  if (adminLiveEndMatch && method === 'POST') {
    const admin = await requireAdmin(request, env);

    if (admin.error) {
      return jsonResponse(
        { error: admin.error },
        admin.error === 'Admin access required' ? 403 : 401
      );
    }

    try {
      const body = await request.json().catch(() => ({}));

      const allowedReasons = [
        'policy_violation',
        'safety_concern',
        'technical_abuse',
        'other',
      ];

      if (!allowedReasons.includes(body.reason_code)) {
        return jsonResponse({
          error: 'A valid moderation reason_code is required',
        }, 400);
      }

      const result = await forceEndLiveSession(
        adminLiveEndMatch[1],
        env
      );

      if (result.error) {
        return jsonResponse(
          { error: result.error },
          result.error === 'Live Session not found' ? 404 : 400
        );
      }

      await recordSecurityEvent(env, {
        actorId: admin.id,
        actorType: 'platform_admin',
        action: 'arena.live_session.admin_ended',
        resourceType: 'arena_live_session',
        resourceId: adminLiveEndMatch[1],
        outcome: 'success',
        request,
        metadata: {
          reason_code: body.reason_code,
          source: 'admin_intervention',
        },
      });

      return jsonResponse(result);
    } catch (error) {
      console.error(
        '[AURUM Live] Admin intervention failed',
        error.message
      );

      return jsonResponse({
        error: 'Unable to process the Live moderation action',
      }, 500);
    }
  }

	  /* Public Arena Live Now discovery */
  if (
    path === '/api/arena/live-now' &&
    method === 'GET'
  ) {
    try {
      const result = await getLiveNow(user.id, env);

      if (result.error) {
        return jsonResponse(
          { error: result.error },
          400
        );
      }

      return jsonResponse(result);

    } catch (error) {
      console.error(
        '[AURUM Live] Live Now discovery failed',
        error.message
      );

      return jsonResponse(
        { error: 'Unable to retrieve live broadcasts' },
        500
      );
    }
  }
	
  if (
    path === '/api/arena/live-sessions' &&
    method === 'GET'
  ) {
    const url = new URL(request.url);

    try {
      const result = await getLiveSessionForContext(
        url.searchParams.get('context_type'),
        url.searchParams.get('context_id'),
        user.id,
        env
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result);
    } catch (error) {
      console.error(
        '[AURUM Live] Context lookup failed',
        error.message
      );

      return jsonResponse(
        { error: 'Unable to retrieve Live Session' },
        500
      );
    }
  }


  if (
    path === '/api/arena/live-sessions' &&
    method === 'POST'
  ) {
    try {
      const body = await request.json();
      const result = await createLiveSession(user.id, body, env);

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result, 201);
    } catch (error) {
      console.error('[AURUM Live] Create route failed', error.message);
      return jsonResponse({ error: 'Unable to create Live Session' }, 500);
    }
  }

	  const liveSessionMatch = path.match(
    /^\/api\/arena\/live-sessions\/([^/]+)$/
  );

  if (liveSessionMatch && method === 'GET') {
    try {
      const result = await getLiveSession(
        liveSessionMatch[1],
        user.id,
        env
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result);
    } catch (error) {
      console.error(
        '[AURUM Live] Session retrieval failed',
        error.message
      );

      return jsonResponse(
        { error: 'Unable to retrieve Live Session' },
        500
      );
    }
  }
	
	  const sponsorBreakStateMatch = path.match(
    /^\/api\/arena\/live-sessions\/([^/]+)\/sponsor-break$/
  );

  if (
    sponsorBreakStateMatch &&
    method === 'GET'
  ) {
    try {
      const result = await getLiveSponsorBreak(
        sponsorBreakStateMatch[1],
        user.id,
        env
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result);
    } catch (error) {
      console.error(
        '[AURUM Live] Sponsor break state lookup failed',
        error.message
      );

      return jsonResponse(
        { error: 'Unable to retrieve sponsor intermission state' },
        500
      );
    }
  }
	  const sponsorBreakMatch = path.match(
    /^\/api\/arena\/live-sessions\/([^/]+)\/sponsor-break\/(start|end)$/
  );

  if (sponsorBreakMatch) {
    const sessionId = sponsorBreakMatch[1];
    const action = sponsorBreakMatch[2];

    try {
      let result;

      if (action === 'start' && method === 'POST') {
        const body = await request.json();

        result = await startLiveSponsorBreak(
          sessionId,
          user.id,
          body,
          env
        );
      } else if (action === 'end' && method === 'POST') {
        result = await endLiveSponsorBreak(
          sessionId,
          user.id,
          env
        );
      } else {
        return jsonResponse({ error: 'Method not allowed' }, 405);
      }

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result);
    } catch (error) {
      console.error('[AURUM Live] Sponsor break route failed', error.message);

      return jsonResponse(
        { error: 'Unable to process sponsor intermission' },
        500
      );
    }
  }

	  const participantSubscribeMatch = path.match(
    /^\/api\/arena\/live-sessions\/([^/]+)\/participants\/subscribe$/
  );

  if (participantSubscribeMatch) {
    if (method !== 'POST') {
      return jsonResponse(
        { error: 'Method not allowed' },
        405
      );
    }

    try {
      const result = await createLiveViewerSubscription(
        participantSubscribeMatch[1],
        user.id,
        env
      );

      if (result.error) {
        return jsonResponse(
          { error: result.error },
          400
        );
      }

      return jsonResponse(result);

    } catch (error) {
      console.error(
        '[AURUM Live SFU] Subscription route failed',
        error.message
      );

      return jsonResponse(
        { error: 'Unable to connect to the Live broadcast' },
        500
      );
    }
  }

	  const participantSubscriptionCloseMatch = path.match(
    /^\/api\/arena\/live-sessions\/([^/]+)\/participants\/subscriptions\/([^/]+)\/close$/
  );

  if (participantSubscriptionCloseMatch) {
    if (method !== 'POST') {
      return jsonResponse(
        { error: 'Method not allowed' },
        405
      );
    }

    try {
      const result = await closeLiveViewerSubscription(
        participantSubscriptionCloseMatch[1],
        participantSubscriptionCloseMatch[2],
        user.id,
        env
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 400);
      }

      return jsonResponse(result);
    } catch (error) {
      console.error(
        '[AURUM Live SFU] Subscription cleanup route failed',
        error.message
      );

      return jsonResponse(
        { error: 'Unable to close the viewer connection' },
        500
      );
    }
  }

  const participantAnswerMatch = path.match(
    /^\/api\/arena\/live-sessions\/([^/]+)\/participants\/subscriptions\/([^/]+)\/answer$/
  );

  if (participantAnswerMatch) {
    if (method !== 'POST') {
      return jsonResponse(
        { error: 'Method not allowed' },
        405
      );
    }

    try {
      const body = await request.json();

      const result = await renegotiateLiveViewerSubscription(
        participantAnswerMatch[1],
        participantAnswerMatch[2],
        user.id,
        body,
        env
      );

      if (result.error) {
        return jsonResponse(
          { error: result.error },
          400
        );
      }

      return jsonResponse(result);

    } catch (error) {
      console.error(
        '[AURUM Live SFU] Subscription answer route failed',
        error.message
      );

      return jsonResponse(
        { error: 'Unable to complete the Live connection' },
        500
      );
    }
  }

	  const participantPublishMatch = path.match(
    /^\/api\/arena\/live-sessions\/([^/]+)\/participants\/publish$/
  );

  if (participantPublishMatch) {
    if (method !== 'POST') {
      return jsonResponse(
        { error: 'Method not allowed' },
        405
      );
    }

    try {
      const body = await request.json();

      const result = await publishLiveParticipant(
        participantPublishMatch[1],
        user.id,
        body,
        env
      );

      if (result.error) {
        return jsonResponse(
          { error: result.error },
          400
        );
      }

      return jsonResponse(result);

    } catch (error) {
      console.error(
        '[AURUM Live SFU] Publishing route failed',
        error.message
      );

      return jsonResponse(
        {
          error: 'Unable to establish the Live stage connection',
        },
        500
      );
    }
  }
        const participantRosterMatch = path.match(
    /^\/api\/arena\/live-sessions\/([^/]+)\/participants$/
  );

  const participantInviteMatch = path.match(
    /^\/api\/arena\/live-sessions\/([^/]+)\/participants\/invite$/
  );

  const participantRespondMatch = path.match(
    /^\/api\/arena\/live-sessions\/([^/]+)\/participants\/respond$/
  );

  const participantRemoveMatch = path.match(
    /^\/api\/arena\/live-sessions\/([^/]+)\/participants\/([^/]+)\/remove$/
  );

  const participantLeaveMatch = path.match(
    /^\/api\/arena\/live-sessions\/([^/]+)\/participants\/leave$/
  );

  if (
    participantRosterMatch ||
    participantInviteMatch ||
    participantRespondMatch ||
    participantRemoveMatch ||
    participantLeaveMatch
  ) {
   const sessionId = (
      participantRosterMatch ||
      participantInviteMatch ||
      participantRespondMatch ||
      participantRemoveMatch ||
      participantLeaveMatch
    )[1];

    try {
      let result;

      if (participantRosterMatch && method === 'GET') {
        result = await getLiveParticipantRoster(
          sessionId,
          user.id,
          env
        );
      } else if (participantInviteMatch && method === 'POST') {
        const body = await request.json();

        result = await inviteLiveParticipant(
          sessionId,
          user.id,
          body,
          env
        );
      } else if (participantRespondMatch && method === 'POST') {
        const body = await request.json();

        result = await respondToLiveInvitation(
          sessionId,
          user.id,
          body,
          env
        );
      } else if (participantRemoveMatch && method === 'POST') {
        result = await removeLiveParticipant(
          sessionId,
          participantRemoveMatch[2],
          user.id,
          env
        );
   } else if (participantLeaveMatch && method === 'POST') {
        result = await leaveLiveParticipant(
          sessionId,
          user.id,
          env
        );
      } else {
        return jsonResponse(
          { error: 'Method not allowed' },
          405
        );
      }

      if (result.error) {
        return jsonResponse(
          { error: result.error },
          400
        );
      }

      return jsonResponse(result);
    } catch (error) {
      console.error(
        '[AURUM Live SFU] Participant route failed',
        error.message
      );

      return jsonResponse(
        { error: 'Unable to process Live participant request' },
        500
      );
    }
  }

    const liveSessionActionMatch = path.match(
    /^\/api\/arena\/live-sessions\/([^/]+)\/(start|end|cancel)$/
  );

  if (liveSessionActionMatch) {
    const sessionId = liveSessionActionMatch[1];
    const action = liveSessionActionMatch[2];
	  
    try {
      if (action === 'start' && method === 'POST') {
        const result = await startLiveSession(
          sessionId,
          user.id,
          env
        );

        if (result.error) {
          return jsonResponse({ error: result.error }, 400);
        }

        return jsonResponse(result);
      }

      if (action === 'end' && method === 'POST') {
        const result = await endLiveSession(
          sessionId,
          user.id,
          env
        );

        if (result.error) {
          return jsonResponse({ error: result.error }, 400);
        }

        return jsonResponse(result);
      }

      if (action === 'cancel' && method === 'POST') {
        const result = await cancelLiveSession(
          sessionId,
          user.id,
          env
        );

        if (result.error) {
          return jsonResponse({ error: result.error }, 400);
        }

        return jsonResponse(result);
      }

      return jsonResponse(
        { error: 'Method not allowed' },
        405
      );
    } catch (error) {
      console.error('[AURUM Live] Route failed', error.message);

      return jsonResponse(
        { error: 'Unable to process Live Session request' },
        500
      );
    }
  }

  return jsonResponse({ error: 'Route not found' }, 404);
}
