
import { requireAuth } from '../middleware/auth.js';

import {
  createLiveSession,
  getLiveSession,
  getLiveSessionForContext,
  startLiveSession,
  endLiveSession,
  cancelLiveSession,
  startLiveSponsorBreak,
  endLiveSponsorBreak,
  getLiveSponsorBreak
} from '../services/liveSession.js';

import { jsonResponse } from '../http.js';

export async function handleLiveRoutes(path, method, request, env) {
  const user = await requireAuth(request, env);

  if (user.error) {
    return jsonResponse({ error: user.error }, 401);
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

  const match = path.match(
    /^\/api\/arena\/live-sessions\/([^/]+)(?:\/(start|end|cancel))?$/
  );

  if (!match) return null;

  const sessionId = match[1];
  const action = match[2] || null;

  try {
    if (!action && method === 'GET') {
      const result = await getLiveSession(
        sessionId,
        user.id,
        env
      );

      if (result.error) {
        return jsonResponse({ error: result.error }, 404);
      }

      return jsonResponse(result);
    }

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

    return jsonResponse({ error: 'Method not allowed' }, 405);
  } catch (error) {
    console.error('[AURUM Live] Route failed', error.message);

    return jsonResponse(
      { error: 'Unable to process Live Session request' },
      500
    );
  }
}
