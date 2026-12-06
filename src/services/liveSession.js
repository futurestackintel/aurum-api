
import { CloudflareStreamProvider } from '../live/cloudflareStream.js';

function nowISO() {
  return new Date().toISOString();
}

async function resolveUserId(clerkId, db) {
  const user = await db.prepare(`
    SELECT id
    FROM users
    WHERE clerk_id = ?
  `).bind(clerkId).first();

  return user?.id ?? null;
}

function getProvider(env) {
  return new CloudflareStreamProvider(env);
}

async function getContext(contextType, contextId, userId, db) {
  if (contextType === 'challenge') {
    const challenge = await db.prepare(`
      SELECT id, creator_id, status, entry_fee_minor
      FROM challenges
      WHERE id = ?
        AND deleted_at IS NULL
    `).bind(contextId).first();

    if (!challenge) return { error: 'Challenge not found' };

    if (challenge.creator_id !== userId) {
      return { error: 'Only the Challenge creator can host its Live Session' };
    }

    // Free Challenges cannot use AURUM Live in the initial release.
    if (Number(challenge.entry_fee_minor) <= 0) {
      return { error: 'Live broadcasting is not available for free Challenges yet' };
    }

    if (!['open', 'active'].includes(challenge.status)) {
      return { error: 'This Challenge is not eligible for a Live Session' };
    }

    return { challenge };
  }

  if (contextType === 'duel') {
    const duel = await db.prepare(`
      SELECT id, challenger_id, target_id, status
      FROM duels
      WHERE id = ?
    `).bind(contextId).first();

    if (!duel) return { error: 'Duel not found' };

    if (
      duel.challenger_id !== userId &&
      duel.target_id !== userId
    ) {
      return { error: 'Only a Duel participant can host its Live Session' };
    }

    if (duel.status !== 'active') {
      return { error: 'Only active Duels can host a Live Session' };
    }

    return { duel };
  }

  return { error: 'Unsupported Live Session context' };
}

export async function createLiveSession(clerkId, body, env) {
  const db = env.DB;
  const userId = await resolveUserId(clerkId, db);

  if (!userId) return { error: 'User not found' };

  const contextType = body?.context_type;
  const contextId = body?.context_id;

  if (!['challenge', 'duel'].includes(contextType)) {
    return { error: 'context_type must be challenge or duel' };
  }

  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    contextId.length > 100
  ) {
    return { error: 'A valid context_id is required' };
  }

  const context = await getContext(
    contextType,
    contextId,
    userId,
    db
  );

  if (context.error) return context;

  const activeQuery = contextType === 'challenge'
    ? `SELECT id FROM arena_live_sessions
       WHERE challenge_id = ?
       AND status IN ('ready', 'live')`
    : `SELECT id FROM arena_live_sessions
       WHERE duel_id = ?
       AND status IN ('ready', 'live')`;

  const existing = await db.prepare(activeQuery)
    .bind(contextId)
    .first();

  if (existing) {
    return {
      error: 'This Challenge or Duel already has an active Live Session',
      session_id: existing.id,
    };
  }

  const sessionId = crypto.randomUUID();
  const now = nowISO();

  let provider;
  let remote;

  try {
    provider = getProvider(env);

    remote = await provider.createSession({
      sessionId,
      name: `AURUM ${contextType} ${sessionId}`,
    });

    await db.prepare(`
      INSERT INTO arena_live_sessions (
        id,
        context_type,
        challenge_id,
        duel_id,
        creator_id,
        provider,
        provider_input_uid,
        status,
        recording_status,
        playback_url,
        created_at,
        updated_at
      )
      VALUES (?, ?, ?, ?, ?, 'cloudflare_stream', ?, 'ready',
              'disabled', ?, ?, ?)
    `).bind(
      sessionId,
      contextType,
      contextType === 'challenge' ? contextId : null,
      contextType === 'duel' ? contextId : null,
      userId,
      remote.providerInputId,
      remote.playbackUrl,
      now,
      now
    ).run();

    return {
      created: true,
      session: {
        id: sessionId,
        context_type: contextType,
        context_id: contextId,
        status: 'ready',
        recording_status: 'disabled',
        playback_url: remote.playbackUrl,
        publish_url: remote.publishUrl,
        capabilities: provider.getCapabilities(),
      },
    };
  } catch (error) {
    // If D1 persistence fails after provider creation,
    // attempt to disable the orphaned Live Input.
    if (remote?.providerInputId && provider) {
      try {
        await provider.stopSession(remote.providerInputId);
      } catch (cleanupError) {
        console.error(
          '[AURUM Live] Orphan cleanup failed',
          cleanupError.message
        );
      }
    }

    console.error('[AURUM Live] Session creation failed', error.message);

    return {
      error: 'Unable to create the Live Session. Please try again.',
    };
  }
}


export async function getLiveSessionForContext(
  contextType,
  contextId,
  clerkId,
  env
) {
  if (!['challenge', 'duel'].includes(contextType)) {
    return { error: 'Unsupported Live Session context' };
  }

  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    contextId.length > 100
  ) {
    return { error: 'A valid context_id is required' };
  }

  const column = contextType === 'challenge'
    ? 'challenge_id'
    : 'duel_id';

  const session = await env.DB.prepare(`
    SELECT id
    FROM arena_live_sessions
        WHERE ${column} = ?
      AND status IN ('ready', 'live')
    ORDER BY
      CASE status
        WHEN 'live' THEN 0
        WHEN 'ready' THEN 1
        ELSE 2
      END,
      created_at DESC
    LIMIT 1
  `).bind(contextId).first();

  if (!session) return { session: null };

  return getLiveSession(session.id, clerkId, env);
}

export async function getLiveSession(sessionId, clerkId, env) {
  const db = env.DB;
  const userId = await resolveUserId(clerkId, db);

  if (!userId) return { error: 'User not found' };

  const session = await db.prepare(`
    SELECT *
    FROM arena_live_sessions
    WHERE id = ?
  `).bind(sessionId).first();

  if (!session) return { error: 'Live Session not found' };


  // Context validation for a viewer is intentionally different
  // from host validation. Public viewing is available to signed-in
  // members while the underlying event remains eligible.
  let canView = false;

  if (session.context_type === 'challenge') {
    const challenge = await db.prepare(`
      SELECT status
      FROM challenges
      WHERE id = ?
        AND deleted_at IS NULL
    `).bind(session.challenge_id).first();

    canView = Boolean(
      challenge &&
      ['open', 'active'].includes(challenge.status)
    );
  } else {
    const duel = await db.prepare(`
      SELECT status
      FROM duels
      WHERE id = ?
    `).bind(session.duel_id).first();

    canView = Boolean(duel && duel.status === 'active');
  }

  if (!canView && session.status !== 'ended') {
    return { error: 'This Live Session is not currently available' };
  }

  const result = {
    id: session.id,
    context_type: session.context_type,
    context_id: session.challenge_id || session.duel_id,
    status: session.status,
    recording_status: session.recording_status,
    playback_url: session.playback_url,
    started_at: session.started_at,
    ended_at: session.ended_at,
    is_host: session.creator_id === userId,
  };

  // Publishing credentials are returned only to the host,
  // and only while the session is ready or live.
  if (
    session.creator_id === userId &&
    ['ready', 'live'].includes(session.status)
  ) {
    try {
      const provider = getProvider(env);
      const remote = await provider.getSession(
        session.provider_input_uid
      );

      result.publish_url = remote.publishUrl;
    } catch (error) {
      console.error('[AURUM Live] Credential retrieval failed', error.message);
      return { error: 'Unable to retrieve broadcast credentials' };
    }
  }

  return { session: result };
}


export async function startLiveSession(sessionId, clerkId, env) {
  const db = env.DB;
  const userId = await resolveUserId(clerkId, db);

  if (!userId) return { error: 'User not found' };

  const session = await db.prepare(`
    SELECT *
    FROM arena_live_sessions
    WHERE id = ?
  `).bind(sessionId).first();

  if (!session) return { error: 'Live Session not found' };

  if (session.creator_id !== userId) {
    return { error: 'Only the host can start this Live Session' };
  }

  if (session.status === 'live') {
    return { started: true, already_live: true };
  }

  if (session.status !== 'ready') {
    return { error: 'This Live Session cannot be started' };
  }

  const context = await getContext(
    session.context_type,
    session.challenge_id || session.duel_id,
    userId,
    db
  );

  if (context.error) {
    return {
      error: 'The underlying Challenge or Duel is no longer eligible for Live broadcasting',
    };
  }

  const now = nowISO();

  const update = await db.prepare(`
    UPDATE arena_live_sessions
    SET status = 'live',
        started_at = ?,
        updated_at = ?
    WHERE id = ?
      AND creator_id = ?
      AND status = 'ready'
  `).bind(now, now, sessionId, userId).run();

  if (!update.meta?.changes) {
    return { error: 'Live Session state changed. Refresh and try again.' };
  }

  return { started: true, status: 'live', started_at: now };
}

export async function endLiveSession(sessionId, clerkId, env) {
  const db = env.DB;
  const userId = await resolveUserId(clerkId, db);

  if (!userId) return { error: 'User not found' };

  const session = await db.prepare(`
    SELECT *
    FROM arena_live_sessions
    WHERE id = ?
  `).bind(sessionId).first();

  if (!session) return { error: 'Live Session not found' };

  if (session.creator_id !== userId) {
    return { error: 'Only the host can end this Live Session' };
  }

  if (['ended', 'cancelled'].includes(session.status)) {
    return {
      ended: true,
      already_ended: true,
      status: session.status,
    };
  }

  if (!['ready', 'live'].includes(session.status)) {
    return { error: 'This Live Session cannot be ended' };
  }

  try {
    const provider = getProvider(env);
    await provider.stopSession(session.provider_input_uid);
  } catch (error) {
    console.error('[AURUM Live] Provider stop failed', error.message);

    return {
      error: 'The provider could not stop the broadcast. Please retry.',
    };
  }

  const now = nowISO();

  const update = await db.prepare(`
    UPDATE arena_live_sessions
    SET status = 'ended',
        ended_at = ?,
        updated_at = ?
    WHERE id = ?
      AND creator_id = ?
      AND status IN ('ready', 'live')
  `).bind(now, now, sessionId, userId).run();

  if (!update.meta?.changes) {
    const latest = await db.prepare(`
      SELECT status
      FROM arena_live_sessions
      WHERE id = ?
    `).bind(sessionId).first();

    if (latest?.status === 'ended') {
      return {
        ended: true,
        already_ended: true,
        status: 'ended',
      };
    }

    return {
      error: 'Live Session state changed. Refresh and check its current status.',
    };
  }

  return {
    ended: true,
    status: 'ended',
    ended_at: now,
  };
}

export async function cancelLiveSession(sessionId, clerkId, env) {
  const db = env.DB;
  const userId = await resolveUserId(clerkId, db);

  if (!userId) return { error: 'User not found' };

  const session = await db.prepare(`
    SELECT *
    FROM arena_live_sessions
    WHERE id = ?
  `).bind(sessionId).first();

  if (!session) return { error: 'Live Session not found' };

  if (session.creator_id !== userId) {
    return { error: 'Only the host can cancel this Live Session' };
  }

  if (session.status === 'cancelled') {
    return {
      cancelled: true,
      already_cancelled: true,
      status: 'cancelled',
    };
  }

  if (session.status !== 'ready') {
    return {
      error: 'Only a session that has not started can be cancelled',
    };
  }

  try {
    const provider = getProvider(env);
    await provider.stopSession(session.provider_input_uid);
  } catch (error) {
    console.error(
      '[AURUM Live] Provider cancellation failed',
      error.message
    );

    return { error: 'Unable to cancel the provider session' };
  }

  const now = nowISO();

  const update = await db.prepare(`
    UPDATE arena_live_sessions
    SET status = 'cancelled',
        ended_at = ?,
        updated_at = ?
    WHERE id = ?
      AND creator_id = ?
      AND status = 'ready'
  `).bind(now, now, sessionId, userId).run();

  if (!update.meta?.changes) {
    const latest = await db.prepare(`
      SELECT status
      FROM arena_live_sessions
      WHERE id = ?
    `).bind(sessionId).first();

    if (latest?.status === 'cancelled') {
      return {
        cancelled: true,
        already_cancelled: true,
        status: 'cancelled',
      };
    }

    return {
      error: 'Live Session state changed. Refresh and check its current status.',
    };
  }

  return {
    cancelled: true,
    status: 'cancelled',
  };
}
