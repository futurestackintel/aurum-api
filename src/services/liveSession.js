import { CloudflareStreamProvider } from '../live/cloudflareStream.js';
import { CloudflareRealtimeSfu } from '../live/cloudflareRealtimeSfu.js';

function nowISO() {
  return new Date().toISOString();
}

async function resolveUserId(clerkId, db) {
  const user = await db.prepare(`
    SELECT id
    FROM users
    WHERE clerk_id = ?
      AND COALESCE(is_suspended, 0) = 0
  `).bind(clerkId).first();

  return user?.id ?? null;
}

function getProvider(env) {
  return new CloudflareStreamProvider(env);
}

async function closeSfuSessionTracks(
  sfu,
  sessionId,
  knownMids = []
) {
  if (!sessionId) {
    return { closed: 0 };
  }

  let mids = [
    ...new Set(
      knownMids
        .filter(mid => mid !== null && mid !== undefined)
        .map(mid => String(mid))
        .filter(Boolean)
    ),
  ];

  // Recover track IDs from Cloudflare if they were not
  // available in the participant record.
  if (!mids.length) {
    const state = await sfu.getSession(sessionId);

    mids = [
      ...new Set(
        (state.tracks || [])
          .filter(track =>
            track.location === 'local' &&
            track.mid !== undefined &&
            track.status !== 'inactive'
          )
          .map(track => String(track.mid))
      ),
    ];
  }

  if (!mids.length) {
    return { closed: 0 };
  }

  const result = await sfu.closeTracks(
    sessionId,
    mids
  );

  const returnedTracks = Array.isArray(result.tracks)
    ? result.tracks
    : [];

  const resultsByMid = new Map(
    returnedTracks.map(track => [
      String(track.mid),
      track,
    ])
  );

  const unresolved = mids.filter(mid => {
    const track = resultsByMid.get(mid);

    // Missing results must remain unresolved.
    if (!track) return true;

    // An already-closed or absent track is safe to treat
    // as closed. Other provider errors need a retry.
    return Boolean(
      track.errorCode &&
      track.errorCode !== 'close_track_error'
    );
  });

  if (unresolved.length) {
    throw new Error(
      `Unable to close SFU tracks: ${unresolved.join(', ')}`
    );
  }

  return {
    closed: mids.length,
  };
}

async function cleanupLiveSfuResources(sessionId, db, env) {
  const participants = await db.prepare(`
    SELECT
      id,
      producer_session_id,
      camera_track_mid,
      audio_track_mid
    FROM arena_live_sfu_participants
    WHERE live_session_id = ?
      AND status IN ('invited', 'accepted', 'active')
  `).bind(sessionId).all();

  const subscriptions = await db.prepare(`
    SELECT
      id,
      sfu_session_id
    FROM arena_live_sfu_subscriptions
    WHERE live_session_id = ?
      AND status IN ('pending', 'active')
  `).bind(sessionId).all();

  const sfu = new CloudflareRealtimeSfu(env);
  const now = nowISO();
  const failures = [];

  for (const participant of participants.results || []) {
    try {
      if (participant.producer_session_id) {
        await closeSfuSessionTracks(
          sfu,
          participant.producer_session_id,
          [
            participant.camera_track_mid,
            participant.audio_track_mid,
          ]
        );
      }

      await db.prepare(`
        UPDATE arena_live_sfu_participants
        SET status = 'left',
            stage_slot = NULL,
            producer_session_id = NULL,
            consumer_session_id = NULL,
            camera_track_name = NULL,
            audio_track_name = NULL,
            camera_track_mid = NULL,
            audio_track_mid = NULL,
            left_at = ?,
            updated_at = ?
        WHERE id = ?
          AND live_session_id = ?
          AND status IN ('invited', 'accepted', 'active')
      `).bind(
        now,
        now,
        participant.id,
        sessionId
      ).run();

    } catch (error) {
      failures.push({
        type: 'participant',
        id: participant.id,
        error: error.message,
      });

      console.error(
        '[AURUM Live SFU] Participant shutdown cleanup failed',
        {
          participantId: participant.id,
          error: error.message,
        }
      );
    }
  }

  for (const subscription of subscriptions.results || []) {
    try {
      await closeSfuSessionTracks(
        sfu,
        subscription.sfu_session_id
      );

      await db.prepare(`
        UPDATE arena_live_sfu_subscriptions
        SET status = 'closed',
            updated_at = ?
        WHERE id = ?
          AND live_session_id = ?
          AND status IN ('pending', 'active')
      `).bind(
        now,
        subscription.id,
        sessionId
      ).run();

    } catch (error) {
      failures.push({
        type: 'subscription',
        id: subscription.id,
        error: error.message,
      });

      console.error(
        '[AURUM Live SFU] Subscription shutdown cleanup failed',
        {
          subscriptionId: subscription.id,
          error: error.message,
        }
      );
    }
  }

  return {
    cleaned: true,
    pending_cleanup_count: failures.length,
  };
}

async function safelyCleanupLiveSfuResources(sessionId, db, env) {
  try {
    return await cleanupLiveSfuResources(sessionId, db, env);
  } catch (error) {
    console.error(
      '[AURUM Live SFU] Session shutdown cleanup failed',
      {
        sessionId,
        error: error.message,
      }
    );

    return {
      cleaned: false,
      pending_cleanup_count: 1,
    };
  }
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

    // Register the host in the participant roster.
    await db.prepare(`
      INSERT INTO arena_live_sfu_participants (
        id,
        live_session_id,
        user_id,
        role,
        status,
        stage_slot,
        invited_at,
        responded_at,
        joined_at,
        created_at,
        updated_at
      )
      VALUES (?, ?, ?, 'host', 'active', ?, ?, ?, ?, ?, ?)
    `).bind(
      crypto.randomUUID(),
      sessionId,
      userId,
      contextType === 'duel' ? 1 : null,
      now,
      now,
      now,
      now,
      now
    ).run();

    // A Duel's other competitor is automatically invited.
    if (contextType === 'duel') {
      const opponentId = context.duel.challenger_id === userId
        ? context.duel.target_id
        : context.duel.challenger_id;

      await db.prepare(`
        INSERT INTO arena_live_sfu_participants (
          id,
          live_session_id,
          user_id,
          role,
          status,
          stage_slot,
          invited_by_user_id,
          invited_at,
          created_at,
          updated_at
        )
        VALUES (?, ?, ?, 'duel_competitor', 'invited',
                2, ?, ?, ?, ?)
      `).bind(
        crypto.randomUUID(),
        sessionId,
        opponentId,
        userId,
        now,
        now,
        now
      ).run();
    }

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
    const cleanupTime = nowISO();

    // Mark any partially-created session as cancelled so it
    // cannot block a future Live Session for this event.
    try {
      await db.prepare(`
        UPDATE arena_live_sessions
        SET status = 'cancelled',
            ended_at = ?,
            updated_at = ?
        WHERE id = ?
          AND status = 'ready'
      `).bind(
        cleanupTime,
        cleanupTime,
        sessionId
      ).run();

      await db.prepare(`
        UPDATE arena_live_sfu_participants
        SET status = 'left',
            stage_slot = NULL,
            producer_session_id = NULL,
            consumer_session_id = NULL,
            camera_track_name = NULL,
            audio_track_name = NULL,
            camera_track_mid = NULL,
            audio_track_mid = NULL,
            left_at = ?,
            updated_at = ?
        WHERE live_session_id = ?
          AND status IN ('invited', 'accepted', 'active')
      `).bind(
        cleanupTime,
        cleanupTime,
        sessionId
      ).run();

    } catch (databaseCleanupError) {
      console.error(
        '[AURUM Live] Partial session database cleanup failed',
        databaseCleanupError.message
      );
    }

    // Stop the provider input if it was already created.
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

    console.error(
      '[AURUM Live] Session creation failed',
      error.message
    );

    return {
      error: 'Unable to create the Live Session. Please try again.',
    };
  }
}

async function getActiveSponsorBreak(sessionId, db) {
  const now = nowISO();

  const row = await db.prepare(`
    SELECT
      b.id,
      b.live_session_id,
      b.challenge_id,
      b.asset_id,
      b.started_by,
      b.duration_seconds,
      b.started_at,
      b.ends_at,
      a.original_name,
      a.mime_type,
      u.username AS sponsor_username
    FROM arena_live_sponsor_breaks b
    JOIN challenge_sponsor_assets a
      ON a.id = b.asset_id
    LEFT JOIN users u
      ON u.id = a.sponsor_user_id
    WHERE b.live_session_id = ?
      AND b.status = 'playing'
      AND b.ends_at > ?
      AND a.status = 'approved'
    LIMIT 1
  `).bind(sessionId, now).first();

  if (!row) return null;

  return {
    id: row.id,
    asset_id: row.asset_id,
    challenge_id: row.challenge_id,
    duration_seconds: row.duration_seconds,
    started_at: row.started_at,
    ends_at: row.ends_at,
    original_name: row.original_name,
    mime_type: row.mime_type,
    sponsor_username: row.sponsor_username || null,
    media_url:
      `/api/arena/sponsor-media/${encodeURIComponent(row.asset_id)}`,
  };
}

export async function getLiveNow(clerkId, env) {
  const db = env.DB;
  const userId = await resolveUserId(clerkId, db);

  if (!userId) {
    return { error: 'User not found' };
  }

  const result = await db.prepare(`
    SELECT
      s.id AS session_id,
      s.context_type,

      CASE
        WHEN s.context_type = 'challenge' THEN c.id
        ELSE d.id
      END AS context_id,

      COALESCE(c.title, d.title) AS title,
      c.challenge_type,

      s.started_at,

      host.username AS host_username,
      host.display_name AS host_display_name,
      host.avatar_url AS host_avatar_url,

      (
        SELECT COUNT(*)
        FROM arena_live_sfu_participants p
        WHERE p.live_session_id = s.id
          AND p.status = 'active'
          AND p.role <> 'host'
      ) AS participant_count,

      (
        SELECT COUNT(*)
        FROM arena_live_sfu_subscriptions v
        WHERE v.live_session_id = s.id
          AND v.status = 'active'
      ) AS viewer_count

    FROM arena_live_sessions s

    LEFT JOIN challenges c
      ON c.id = s.challenge_id

    LEFT JOIN duels d
      ON d.id = s.duel_id

    JOIN users host
      ON host.id = s.creator_id

    WHERE s.status = 'live'

      AND COALESCE(host.is_suspended, 0) = 0
      AND host.deleted_at IS NULL

      AND (
        (
          s.context_type = 'challenge'
          AND c.id IS NOT NULL
          AND c.deleted_at IS NULL
          AND c.status IN ('open', 'active')
          AND c.moderation_status = 'approved'
        )

        OR

        (
          s.context_type = 'duel'
          AND d.id IS NOT NULL
          AND d.status = 'active'
        )
      )

    ORDER BY
      s.started_at DESC,
      s.created_at DESC

    LIMIT 40
  `).all();

  return {
    sessions: (result.results || []).map(session => ({
      session_id: session.session_id,
      context_type: session.context_type,
      context_id: session.context_id,
      title: session.title,
      challenge_type: session.challenge_type || null,
      started_at: session.started_at,

      host_username: session.host_username,
      host_display_name: session.host_display_name,
      host_avatar_url: session.host_avatar_url,

      participant_count:
        Number(session.participant_count) || 0,

      viewer_count:
        Number(session.viewer_count) || 0
    }))
  };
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
	      provider_connection_status:
      session.provider_connection_status || 'unknown',
    provider_last_event_at:
      session.provider_last_event_at || null,
    provider_last_event_type:
      session.provider_last_event_type || null,
    provider_error_code:
      session.provider_error_code || null,
    playback_url: session.status === 'live'
  ? session.playback_url
  : null,
    started_at: session.started_at,
    ended_at: session.ended_at,
    is_host: session.creator_id === userId,
  };

	  if (session.status === 'live' && session.context_type === 'challenge') {
    result.sponsor_break = await getActiveSponsorBreak(
      session.id,
      db
    );
  }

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

      result.participants = await loadLiveParticipantRoster(
    sessionId,
    clerkId,
    env
  ).then(data => data.participants || []);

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
    const sfuCleanup = await safelyCleanupLiveSfuResources(
      sessionId,
      db,
      env
    );

    return {
      ended: true,
      already_ended: true,
      status: session.status,
      sfu_cleanup_pending: sfuCleanup.pending_cleanup_count > 0,
      sfu_cleanup_pending_count: sfuCleanup.pending_cleanup_count,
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

    if (['ended', 'cancelled'].includes(latest?.status)) {
      const sfuCleanup = await safelyCleanupLiveSfuResources(
        sessionId,
        db,
        env
      );

      return {
        ended: true,
        already_ended: true,
        status: latest.status,
        sfu_cleanup_pending: sfuCleanup.pending_cleanup_count > 0,
        sfu_cleanup_pending_count: sfuCleanup.pending_cleanup_count,
      };
    }

    return {
      error: 'Live Session state changed. Refresh and check its current status.',
    };
  }

  await db.prepare(`
    UPDATE arena_live_sponsor_breaks
    SET status = 'ended',
        ended_at = ?,
        updated_at = ?
    WHERE live_session_id = ?
      AND status = 'playing'
  `).bind(now, now, sessionId).run();

  const sfuCleanup = await safelyCleanupLiveSfuResources(
    sessionId,
    db,
    env
  );

  return {
    ended: true,
    status: 'ended',
    ended_at: now,
    sfu_cleanup_pending: sfuCleanup.pending_cleanup_count > 0,
    sfu_cleanup_pending_count: sfuCleanup.pending_cleanup_count,
  };
}


export async function forceEndLiveSession(sessionId, env) {
  const db = env.DB;

  const session = await db.prepare(`
    SELECT id, provider_input_uid, status
    FROM arena_live_sessions
    WHERE id = ?
  `).bind(sessionId).first();

  if (!session) {
    return { error: 'Live Session not found' };
  }

  if (['ended', 'cancelled'].includes(session.status)) {
    const sfuCleanup = await safelyCleanupLiveSfuResources(
      sessionId,
      db,
      env
    );

    return {
      ended: true,
      already_ended: true,
      status: session.status,
      sfu_cleanup_pending: sfuCleanup.pending_cleanup_count > 0,
      sfu_cleanup_pending_count: sfuCleanup.pending_cleanup_count,
    };
  }

  if (!['ready', 'live'].includes(session.status)) {
    return {
      error: 'This Live Session cannot be ended',
    };
  }

  const now = nowISO();

  const update = await db.prepare(`
    UPDATE arena_live_sessions
    SET status = 'ended',
        ended_at = ?,
        updated_at = ?
    WHERE id = ?
      AND status IN ('ready', 'live')
  `).bind(now, now, sessionId).run();

  if (!update.meta?.changes) {
    const latest = await db.prepare(`
      SELECT status
      FROM arena_live_sessions
      WHERE id = ?
    `).bind(sessionId).first();

    if (['ended', 'cancelled'].includes(latest?.status)) {
      const sfuCleanup = await safelyCleanupLiveSfuResources(
        sessionId,
        db,
        env
      );

      return {
        ended: true,
        already_ended: true,
        status: latest.status,
        sfu_cleanup_pending: sfuCleanup.pending_cleanup_count > 0,
        sfu_cleanup_pending_count: sfuCleanup.pending_cleanup_count,
      };
    }

    return {
      error: 'Live Session state changed. Refresh and try again.',
    };
  }

  await db.prepare(`
    UPDATE arena_live_sponsor_breaks
    SET status = 'ended',
        ended_at = ?,
        updated_at = ?
    WHERE live_session_id = ?
      AND status = 'playing'
  `).bind(now, now, sessionId).run();

  const sfuCleanup = await safelyCleanupLiveSfuResources(
    sessionId,
    db,
    env
  );

  let providerStopRequested = true;

  try {
    const provider = getProvider(env);
    await provider.stopSession(session.provider_input_uid);
  } catch (error) {
    providerStopRequested = false;

    console.error(
      '[AURUM Live] Admin intervention provider stop failed',
      error.message
    );
  }

  return {
    ended: true,
    status: 'ended',
    ended_at: now,
    provider_stop_requested: providerStopRequested,
    sfu_cleanup_pending: sfuCleanup.pending_cleanup_count > 0,
    sfu_cleanup_pending_count: sfuCleanup.pending_cleanup_count,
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
    const sfuCleanup = await safelyCleanupLiveSfuResources(
      sessionId,
      db,
      env
    );

    return {
      cancelled: true,
      already_cancelled: true,
      status: 'cancelled',
      sfu_cleanup_pending: sfuCleanup.pending_cleanup_count > 0,
      sfu_cleanup_pending_count: sfuCleanup.pending_cleanup_count,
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
      const sfuCleanup = await safelyCleanupLiveSfuResources(
        sessionId,
        db,
        env
      );

      return {
        cancelled: true,
        already_cancelled: true,
        status: 'cancelled',
        sfu_cleanup_pending: sfuCleanup.pending_cleanup_count > 0,
        sfu_cleanup_pending_count: sfuCleanup.pending_cleanup_count,
      };
    }

    return {
      error: 'Live Session state changed. Refresh and check its current status.',
    };
  }

  const sfuCleanup = await safelyCleanupLiveSfuResources(
    sessionId,
    db,
    env
  );

  return {
    cancelled: true,
    status: 'cancelled',
    sfu_cleanup_pending: sfuCleanup.pending_cleanup_count > 0,
    sfu_cleanup_pending_count: sfuCleanup.pending_cleanup_count,
  };
}
export async function startLiveSponsorBreak(
  sessionId,
  clerkId,
  body,
  env
) {
  const db = env.DB;
  const userId = await resolveUserId(clerkId, db);

  if (!userId) return { error: 'User not found' };

  const session = await db.prepare(`
    SELECT id, context_type, challenge_id, creator_id, status
    FROM arena_live_sessions
    WHERE id = ?
  `).bind(sessionId).first();

  if (!session) return { error: 'Live Session not found' };

  if (session.creator_id !== userId) {
    return { error: 'Only the Live host can start a sponsor break' };
  }

  if (session.context_type !== 'challenge' || !session.challenge_id) {
    return { error: 'Sponsor breaks are only available for Challenge Live Sessions' };
  }

  if (session.status !== 'live') {
    return { error: 'The Live broadcast must be active before a sponsor break can start' };
  }

  const assetId = body?.asset_id;
  const durationSeconds = Number(body?.duration_seconds);

  if (
    typeof assetId !== 'string' ||
    !assetId.trim() ||
    assetId.length > 100
  ) {
    return { error: 'A valid sponsor video asset is required' };
  }

  if (
    !Number.isInteger(durationSeconds) ||
    durationSeconds < 5 ||
    durationSeconds > 300
  ) {
    return { error: 'Sponsor videos must be between 5 and 300 seconds' };
  }

  const asset = await db.prepare(`
    SELECT id, challenge_id, media_type, status, placement_json
    FROM challenge_sponsor_assets
    WHERE id = ?
      AND challenge_id = ?
  `).bind(assetId, session.challenge_id).first();

  if (!asset) return { error: 'Sponsor media was not found for this Challenge' };

  if (asset.status !== 'approved') {
    return { error: 'Only approved sponsor media can be played' };
  }

  if (asset.media_type !== 'video') {
    return { error: 'Only sponsor videos can be used for intermissions' };
  }

  let placements = [];

  try {
    placements = JSON.parse(asset.placement_json || '[]');
  } catch {
    return { error: 'Sponsor placement configuration is invalid' };
  }

  if (!Array.isArray(placements) || !placements.includes('intermission')) {
    return { error: 'This sponsor video is not approved for intermission placement' };
  }

  const nowDate = new Date();
  const startedAt = nowDate.toISOString();
  const endsAt = new Date(
    nowDate.getTime() + durationSeconds * 1000
  ).toISOString();

  // Expire any previous break whose playback window has elapsed.
  await db.prepare(`
    UPDATE arena_live_sponsor_breaks
    SET status = 'ended',
        ended_at = ends_at,
        updated_at = ?
    WHERE live_session_id = ?
      AND status = 'playing'
      AND ends_at <= ?
  `).bind(startedAt, sessionId, startedAt).run();

  const existing = await getActiveSponsorBreak(sessionId, db);

  if (existing) {
    return {
      error: 'A sponsor intermission is already playing',
      sponsor_break: existing,
    };
  }

  const breakId = crypto.randomUUID();

  try {
    await db.prepare(`
      INSERT INTO arena_live_sponsor_breaks (
        id,
        live_session_id,
        challenge_id,
        asset_id,
        started_by,
        status,
        duration_seconds,
        started_at,
        ends_at,
        created_at,
        updated_at
      )
      VALUES (?, ?, ?, ?, ?, 'playing', ?, ?, ?, ?, ?)
    `).bind(
      breakId,
      sessionId,
      session.challenge_id,
      assetId,
      userId,
      durationSeconds,
      startedAt,
      endsAt,
      startedAt,
      startedAt
    ).run();
  } catch (error) {
    console.error('[AURUM Live] Sponsor break creation failed', error.message);

    return {
      error: 'A sponsor break could not be started. Refresh and try again.',
    };
  }

  return {
    started: true,
    sponsor_break: await getActiveSponsorBreak(sessionId, db),
  };
}


export async function endLiveSponsorBreak(
  sessionId,
  clerkId,
  env
) {
  const db = env.DB;
  const userId = await resolveUserId(clerkId, db);

  if (!userId) return { error: 'User not found' };

  const session = await db.prepare(`
    SELECT id, creator_id, status
    FROM arena_live_sessions
    WHERE id = ?
  `).bind(sessionId).first();

  if (!session) return { error: 'Live Session not found' };

  if (session.creator_id !== userId) {
    return { error: 'Only the Live host can end a sponsor break' };
  }

  if (session.status !== 'live') {
    return { error: 'The Live broadcast is no longer active' };
  }

  const now = nowISO();

  const update = await db.prepare(`
    UPDATE arena_live_sponsor_breaks
    SET status = 'ended',
        ended_at = ?,
        updated_at = ?
    WHERE live_session_id = ?
      AND status = 'playing'
      AND ends_at > ?
  `).bind(now, now, sessionId, now).run();

  return {
    ended: true,
    already_ended: !update.meta?.changes,
    sponsor_break: null,
  };
}

export async function getLiveSponsorBreak(
  sessionId,
  clerkId,
  env
) {
  const db = env.DB;
  const userId = await resolveUserId(clerkId, db);

  if (!userId) return { error: 'User not found' };

  const session = await db.prepare(`
    SELECT id, context_type, challenge_id, status
    FROM arena_live_sessions
    WHERE id = ?
  `).bind(sessionId).first();

  if (!session) {
    return { error: 'Live Session not found' };
  }

  if (session.context_type !== 'challenge') {
    return {
      error: 'Sponsor breaks are only available for Challenges'
    };
  }

  // Match the public viewing rules enforced by getLiveSession().
  const challenge = await db.prepare(`
    SELECT status
    FROM challenges
    WHERE id = ?
      AND deleted_at IS NULL
  `).bind(session.challenge_id).first();

  const canView = Boolean(
    challenge &&
    ['open', 'active'].includes(challenge.status)
  );

  if (!canView && session.status !== 'ended') {
    return {
      error: 'This Live Session is not currently available'
    };
  }

  if (session.status !== 'live') {
    return {
      status: session.status,
      sponsor_break: null
    };
  }

  return {
    status: session.status,
    sponsor_break: await getActiveSponsorBreak(sessionId, db)
  };
}

export async function publishLiveParticipant(
  sessionId,
  clerkId,
  body,
  env
) {
  const db = env.DB;
  const userId = await resolveUserId(clerkId, db);

  if (!userId) {
    return { error: 'User not found' };
  }

  const session = await db.prepare(`
    SELECT id, context_type, status
    FROM arena_live_sessions
    WHERE id = ?
  `).bind(sessionId).first();

  if (!session) {
    return { error: 'Live Session not found' };
  }

  if (!['ready', 'live'].includes(session.status)) {
    return { error: 'This Live Session is no longer active' };
  }

    const participant = await db.prepare(`
    SELECT
      id,
      role,
      status,
      stage_slot,
      producer_session_id,
      camera_track_mid,
      audio_track_mid
    FROM arena_live_sfu_participants
    WHERE live_session_id = ?
      AND user_id = ?
  `).bind(sessionId, userId).first();

  if (!participant) {
    return {
      error: 'You are not registered as a Live participant',
    };
  }

  const canPublish =
    (
      participant.role === 'host' &&
      participant.status === 'active'
    ) ||
    (
      ['spotlight', 'duel_competitor'].includes(participant.role) &&
      ['accepted', 'active'].includes(participant.status) &&
      participant.stage_slot !== null
    );

  if (!canPublish) {
    return {
      error: 'You are not authorized to publish on this Live stage',
    };
  }

  if (
    session.context_type === 'challenge' &&
    participant.role === 'spotlight' &&
    participant.stage_slot !== 1
  ) {
    return {
      error: 'Only the assigned Spotlight participant can publish',
    };
  }

  if (
    session.context_type === 'duel' &&
    participant.role === 'duel_competitor' &&
    ![1, 2].includes(Number(participant.stage_slot))
  ) {
    return {
      error: 'A valid Duel stage position is required',
    };
  }

    // Recover a previous publisher only when Cloudflare confirms
  // that every previously published track is inactive.
  if (participant.producer_session_id) {
    try {
      const sfu = new CloudflareRealtimeSfu(env);
      const previousSessionId = participant.producer_session_id;

      const previousState = await sfu.getSession(
        previousSessionId
      );

      const previousMids = [
        participant.camera_track_mid,
        participant.audio_track_mid,
      ]
        .filter(mid => mid !== null && mid !== undefined)
        .map(String);

      const previousTracks = (previousState.tracks || [])
        .filter(track =>
          track.location === 'local' &&
          previousMids.includes(String(track.mid))
        );

      const allPreviousTracksInactive =
        previousMids.length > 0 &&
        previousTracks.length === previousMids.length &&
        previousTracks.every(track => track.status === 'inactive');

      if (!allPreviousTracksInactive) {
        return {
          error: 'Your previous publishing connection is still active. Close it before reconnecting.',
        };
      }

      // Close any remaining provider-side track resources.
      await closeSfuSessionTracks(
        sfu,
        previousSessionId,
        previousMids
      );

      // Clear only the exact publisher connection we inspected.
      // This prevents concurrent requests from replacing a newer
      // publishing connection.
      const recovery = await db.prepare(`
        UPDATE arena_live_sfu_participants
        SET producer_session_id = NULL,
            camera_track_name = NULL,
            audio_track_name = NULL,
            camera_track_mid = NULL,
            audio_track_mid = NULL,
            updated_at = ?
        WHERE id = ?
          AND live_session_id = ?
          AND user_id = ?
          AND producer_session_id = ?
          AND status IN ('accepted', 'active')
      `).bind(
        nowISO(),
        participant.id,
        sessionId,
        userId,
        previousSessionId
      ).run();

      if (!recovery.meta?.changes) {
        return {
          error: 'Your publishing state changed during recovery. Please retry.',
        };
      }

    } catch (error) {
      console.error(
        '[AURUM Live SFU] Previous publisher recovery failed',
        error.message
      );

      return {
        error: 'The previous publishing connection could not be safely recovered. Please retry.',
      };
    }
  }

  const offer = body?.session_description;
  const requestedTracks = body?.tracks;

  if (
    !offer ||
    offer.type !== 'offer' ||
    typeof offer.sdp !== 'string' ||
    offer.sdp.length < 20 ||
    offer.sdp.length > 200000
  ) {
    return {
      error: 'A valid WebRTC publishing offer is required',
    };
  }

  if (
    !Array.isArray(requestedTracks) ||
    requestedTracks.length < 1 ||
    requestedTracks.length > 2
  ) {
    return {
      error: 'One or two publishing tracks are required',
    };
  }

  const allowedTrackNames = ['camera', 'audio'];
  const seenNames = new Set();
  const seenMids = new Set();

  const tracks = [];

  for (const track of requestedTracks) {
    const mid = String(track?.mid ?? '');
    const trackName = String(track?.trackName ?? '');

    if (
      !mid ||
      mid.length > 10 ||
      !allowedTrackNames.includes(trackName) ||
      seenNames.has(trackName) ||
      seenMids.has(mid)
    ) {
      return {
        error: 'The publishing track configuration is invalid',
      };
    }

    seenNames.add(trackName);
    seenMids.add(mid);

    tracks.push({
      location: 'local',
      mid,
      trackName,
    });
  }

let sfu = null;
let sfuSession = null;
let allocatedMids = [];

  try {
    sfu = new CloudflareRealtimeSfu(env);

    sfuSession = await sfu.createSession();

    const result = await sfu.addTracks(
      sfuSession.sessionId,
      {
        sessionDescription: offer,
        tracks,
      }
    );

	  allocatedMids = Array.isArray(result?.tracks)
  ? result.tracks
      .filter(track =>
        track?.mid !== undefined &&
        track?.mid !== null
      )
      .map(track => String(track.mid))
  : [];

        if (
      !result?.sessionDescription ||
      result.sessionDescription.type !== 'answer' ||
      typeof result.sessionDescription.sdp !== 'string' ||
      !Array.isArray(result.tracks)
    ) {
      throw new Error(
        'The SFU did not return a valid publishing answer'
      );
    }

    const successfulTracks = result.tracks.filter(track =>
  track &&
  !track.errorCode &&
  !track.errorDescription &&
  track.mid !== undefined &&
  tracks.some(requested =>
    requested.mid === String(track.mid)
  )
);

    if (successfulTracks.length === 0) {
      throw new Error(
        'The SFU could not allocate any publishing tracks'
      );
    }

        const successfulTrackByName = new Map();

    for (const resultTrack of successfulTracks) {
      const requestedTrack = tracks.find(
        item => item.mid === String(resultTrack.mid)
      );

      if (requestedTrack) {
        successfulTrackByName.set(
          requestedTrack.trackName,
          String(resultTrack.mid)
        );
      }
    }

    const successfulNames = new Set(
      successfulTrackByName.keys()
    );
	  
    const now = nowISO();

        const update = await db.prepare(`
      UPDATE arena_live_sfu_participants
      SET producer_session_id = ?,
          camera_track_name = ?,
          audio_track_name = ?,
          camera_track_mid = ?,
          audio_track_mid = ?,
          status = 'active',
          joined_at = COALESCE(joined_at, ?),
          updated_at = ?
      WHERE id = ?
        AND live_session_id = ?
        AND user_id = ?
        AND producer_session_id IS NULL
        AND status IN ('accepted', 'active')
    `).bind(
      sfuSession.sessionId,
      successfulNames.has('camera') ? 'camera' : null,
      successfulNames.has('audio') ? 'audio' : null,
      successfulTrackByName.get('camera') || null,
      successfulTrackByName.get('audio') || null,
      now,
      now,
      participant.id,
      sessionId,
      userId
    ).run();

    if (!update.meta?.changes) {
      throw new Error(
        'Participant publishing state changed before it could be saved'
      );
    }

   return {
      published: true,
      participant_id: participant.id,
      producer_session_id: sfuSession.sessionId,
      session_description: result.sessionDescription,
      tracks: successfulTracks,
    };

    } catch (error) {
    console.error(
      '[AURUM Live SFU] Participant publishing failed',
      error.message
    );

    if (sfu && sfuSession?.sessionId) {
      try {
        await closeSfuSessionTracks(
          sfu,
          sfuSession.sessionId,
          allocatedMids
        );
      } catch (cleanupError) {
        console.error(
          '[AURUM Live SFU] Failed publisher cleanup failed',
          {
            sessionId: sfuSession.sessionId,
            error: cleanupError.message,
          }
        );
      }
    }

    return {
      error: 'Unable to establish the Live stage connection. Please reconnect and try again.',
    };
  }
}

export async function createLiveViewerSubscription(
  sessionId,
  clerkId,
  env
) {
  const db = env.DB;
  const userId = await resolveUserId(clerkId, db);

  if (!userId) {
    return { error: 'User not found' };
  }

  const session = await db.prepare(`
    SELECT id, status
    FROM arena_live_sessions
    WHERE id = ?
  `).bind(sessionId).first();

  if (!session) {
    return { error: 'Live Session not found' };
  }

  if (session.status !== 'live') {
    return {
      error: 'This Live Session is not currently broadcasting',
    };
  }

  const access = await getLiveSession(
    sessionId,
    clerkId,
    env
  );

  if (access.error) {
    return access;
  }

  const publishers = await db.prepare(`
    SELECT
      p.id AS participant_id,
      p.user_id,
      p.role,
      p.stage_slot,
      p.producer_session_id,
      p.camera_track_name,
      p.audio_track_name,
      p.camera_track_mid,
      p.audio_track_mid,
      u.username,
      u.display_name,
      u.avatar_url
    FROM arena_live_sfu_participants p
    JOIN users u ON u.id = p.user_id
    WHERE p.live_session_id = ?
      AND p.user_id != ?
      AND p.status = 'active'
      AND p.producer_session_id IS NOT NULL
      AND (
        p.camera_track_name IS NOT NULL
        OR p.audio_track_name IS NOT NULL
      )
    ORDER BY
      CASE p.role
        WHEN 'host' THEN 0
        WHEN 'duel_competitor' THEN 1
        ELSE 2
      END,
      p.stage_slot ASC
  `).bind(sessionId, userId).all();

  const sfu = new CloudflareRealtimeSfu(env);
  const tracks = [];
  const publicationMap = [];

  // Verify every publisher against Cloudflare before
  // advertising its tracks to viewers.
  for (const publisher of publishers.results || []) {
    let providerState;

    try {
      providerState = await sfu.getSession(
        publisher.producer_session_id
      );
    } catch (error) {
      console.error(
        '[AURUM Live SFU] Publisher verification failed',
        {
          participantId: publisher.participant_id,
          error: error.message,
        }
      );

      // Provider uncertainty must never erase a valid
      // publication record.
      return {
        error: 'Unable to verify the Live stage. Please retry shortly.',
      };
    }

    if (!Array.isArray(providerState?.tracks)) {
      return {
        error: 'The Live stage is temporarily unavailable. Please retry.',
      };
    }

    const expectedTracks = [
      {
        name: publisher.camera_track_name,
        mid: publisher.camera_track_mid,
        kind: 'camera',
      },
      {
        name: publisher.audio_track_name,
        mid: publisher.audio_track_mid,
        kind: 'audio',
      },
    ].filter(track => Boolean(track.name));

    let cameraInactive = false;
    let audioInactive = false;

    for (const expected of expectedTracks) {
      if (
  expected.mid === null ||
  expected.mid === undefined
) {
  return {
    error: 'A Live participant publication is missing its track identity. Please retry.',
  };
}

const providerTrack = providerState.tracks.find(track =>
  track.location === 'local' &&
  track.trackName === expected.name &&
  String(track.mid) === String(expected.mid)
);
      if (!providerTrack) {
        // Missing provider state is not proof that the
        // publication is safely inactive.
        return {
          error: 'A Live participant connection is being recovered. Please retry shortly.',
        };
      }

      if (providerTrack.status === 'inactive') {
        if (expected.kind === 'camera') {
          cameraInactive = true;
        } else {
          audioInactive = true;
        }

        continue;
      }

      if (providerTrack.status !== 'active') {
        // Initializing or unknown states must fail closed.
        return {
          error: 'A Live participant connection is still initializing. Please retry shortly.',
        };
      }

      tracks.push({
        location: 'remote',
        sessionId: publisher.producer_session_id,
        trackName: expected.name,
      });

      publicationMap.push({
        participant_id: publisher.participant_id,
        user_id: publisher.user_id,
        username: publisher.username,
        display_name: publisher.display_name,
        avatar_url: publisher.avatar_url,
        role: publisher.role,
        stage_slot: publisher.stage_slot,
        publisher_session_id: publisher.producer_session_id,
        track_name: expected.name,
      });
    }

    // Remove only tracks Cloudflare has explicitly confirmed
    // inactive. Preserve the other active publication.
    if (cameraInactive || audioInactive) {
      const allInactive =
        expectedTracks.length > 0 &&
        expectedTracks.every(track =>
          track.kind === 'camera'
            ? cameraInactive
            : audioInactive
        );

      const now = nowISO();

      await db.prepare(`
        UPDATE arena_live_sfu_participants
        SET camera_track_name =
              CASE WHEN ? = 1 THEN NULL
                   ELSE camera_track_name END,
            camera_track_mid =
              CASE WHEN ? = 1 THEN NULL
                   ELSE camera_track_mid END,
            audio_track_name =
              CASE WHEN ? = 1 THEN NULL
                   ELSE audio_track_name END,
            audio_track_mid =
              CASE WHEN ? = 1 THEN NULL
                   ELSE audio_track_mid END,
            producer_session_id =
              CASE WHEN ? = 1 THEN NULL
                   ELSE producer_session_id END,
            updated_at = ?
        WHERE id = ?
          AND live_session_id = ?
          AND producer_session_id = ?
          AND status = 'active'
      `).bind(
        cameraInactive ? 1 : 0,
        cameraInactive ? 1 : 0,
        audioInactive ? 1 : 0,
        audioInactive ? 1 : 0,
        allInactive ? 1 : 0,
        now,
        publisher.participant_id,
        sessionId,
        publisher.producer_session_id
      ).run();
    }
  }

  if (tracks.length === 0) {
    return {
      subscribed: false,
      waiting_for_publishers: true,
      publications: [],
    };
  }

  let sfuSession = null;
  let allocatedMids = [];

  try {
    sfuSession = await sfu.createSession();

    const result = await sfu.addTracks(
      sfuSession.sessionId,
      { tracks }
    );

    // Capture every returned MID immediately so even a
    // partially failed subscription can be cleaned up.
    allocatedMids = Array.isArray(result?.tracks)
      ? result.tracks
          .filter(track =>
            track?.mid !== undefined &&
            track?.mid !== null
          )
          .map(track => String(track.mid))
      : [];

    if (
      !result?.sessionDescription ||
      result.sessionDescription.type !== 'offer' ||
      typeof result.sessionDescription.sdp !== 'string' ||
      result.sessionDescription.sdp.length < 20 ||
      !Array.isArray(result.tracks)
    ) {
      throw new Error(
        'The SFU did not return a valid subscription offer'
      );
    }

    const successfulTracks = result.tracks.filter(track =>
      track &&
      !track.errorCode &&
      !track.errorDescription &&
      track.mid !== undefined &&
      track.sessionId &&
      track.trackName
    );

    const successfulPublications = successfulTracks
      .map(track => {
        const publication = publicationMap.find(item =>
          item.publisher_session_id === track.sessionId &&
          item.track_name === track.trackName
        );

        if (!publication) {
          return null;
        }

        return {
          mid: String(track.mid),
          participant_id: publication.participant_id,
          user_id: publication.user_id,
          username: publication.username,
          display_name: publication.display_name,
          avatar_url: publication.avatar_url,
          role: publication.role,
          stage_slot: publication.stage_slot,
          track_name: track.trackName,
          publisher_session_id: track.sessionId,
        };
      })
      .filter(Boolean);

    if (successfulPublications.length === 0) {
      throw new Error(
        'The SFU could not allocate any valid subscription tracks'
      );
    }

    // Do not create a viewer record unless we have at least
    // one valid publication and a valid subscriber session.
    const connectionId = crypto.randomUUID();
    const now = nowISO();

    await db.prepare(`
      INSERT INTO arena_live_sfu_subscriptions (
        id,
        live_session_id,
        user_id,
        sfu_session_id,
        status,
        created_at,
        updated_at
      )
      VALUES (?, ?, ?, ?, 'pending', ?, ?)
    `).bind(
      connectionId,
      sessionId,
      userId,
      sfuSession.sessionId,
      now,
      now
    ).run();

    return {
      subscribed: true,
      connection_id: connectionId,
      session_description: result.sessionDescription,
      publications: successfulPublications,
      failed_tracks: result.tracks
        .filter(track =>
          track?.errorCode || track?.errorDescription
        )
        .map(track => ({
          track_name: track.trackName || null,
          error_code: track.errorCode || null,
          error_description: track.errorDescription || null,
        })),
    };

  } catch (error) {
    console.error(
      '[AURUM Live SFU] Viewer subscription failed',
      error.message
    );

    // Clean up a receiving SFU session if allocation,
    // validation, or D1 persistence failed.
    if (sfuSession?.sessionId) {
      try {
        await closeSfuSessionTracks(
          sfu,
          sfuSession.sessionId,
          allocatedMids
        );
      } catch (cleanupError) {
        console.error(
          '[AURUM Live SFU] Failed subscription cleanup failed',
          {
            sessionId: sfuSession.sessionId,
            error: cleanupError.message,
          }
        );
      }
    }

    return {
      error: 'Unable to connect to the Live broadcast. Please try again.',
    };
  }
}

export async function renegotiateLiveViewerSubscription(
  sessionId,
  connectionId,
  clerkId,
  body,
  env
) {
  const db = env.DB;
  const userId = await resolveUserId(clerkId, db);

  if (!userId) {
    return { error: 'User not found' };
  }

  const answer = body?.session_description;

  if (
    !answer ||
    answer.type !== 'answer' ||
    typeof answer.sdp !== 'string' ||
    answer.sdp.length < 20 ||
    answer.sdp.length > 200000
  ) {
    return {
      error: 'A valid WebRTC subscription answer is required',
    };
  }

  const connection = await db.prepare(`
    SELECT
      id,
      sfu_session_id,
      status
    FROM arena_live_sfu_subscriptions
    WHERE id = ?
      AND live_session_id = ?
      AND user_id = ?
  `).bind(
    connectionId,
    sessionId,
    userId
  ).first();

  if (!connection) {
    return {
      error: 'Viewer subscription connection not found',
    };
  }

  if (connection.status !== 'pending') {
    return {
      error: 'This subscription connection is no longer awaiting an answer',
    };
  }

  const liveSession = await db.prepare(`
    SELECT status
    FROM arena_live_sessions
    WHERE id = ?
  `).bind(sessionId).first();

  if (!liveSession || liveSession.status !== 'live') {
    return {
      error: 'This Live Session is no longer active',
    };
  }

    const sfu = new CloudflareRealtimeSfu(env);

  try {
    await sfu.renegotiate(
      connection.sfu_session_id,
      answer
    );

    const now = nowISO();

    const update = await db.prepare(`
      UPDATE arena_live_sfu_subscriptions
      SET status = 'active',
          updated_at = ?
      WHERE id = ?
        AND user_id = ?
        AND status = 'pending'
    `).bind(
      now,
      connectionId,
      userId
    ).run();

    if (!update.meta?.changes) {
      await closeSfuSessionTracks(
        sfu,
        connection.sfu_session_id
      );

      return {
        error: 'Subscription state changed. Reconnect to the Live broadcast.',
      };
    }

    return {
      connected: true,
      connection_id: connectionId,
    };

  } catch (error) {
    console.error(
      '[AURUM Live SFU] Viewer renegotiation failed',
      error.message
    );

    try {
      await closeSfuSessionTracks(
        sfu,
        connection.sfu_session_id
      );
		      await db.prepare(`
        UPDATE arena_live_sfu_subscriptions
        SET status = 'closed',
            updated_at = ?
        WHERE id = ?
          AND live_session_id = ?
          AND user_id = ?
          AND status = 'pending'
      `).bind(
        nowISO(),
        connectionId,
        sessionId,
        userId
      ).run();
		
    } catch (cleanupError) {
      console.error(
        '[AURUM Live SFU] Failed renegotiation cleanup',
        {
          sessionId: connection.sfu_session_id,
          error: cleanupError.message,
        }
      );
    }

    return {
      error: 'Unable to complete the Live connection. Please reconnect.',
    };
  }
}

export async function closeLiveViewerSubscription(
  sessionId,
  connectionId,
  clerkId,
  env
) {
  const db = env.DB;
  const userId = await resolveUserId(clerkId, db);

  if (!userId) {
    return { error: 'User not found' };
  }

  const connection = await db.prepare(`
    SELECT
      id,
      sfu_session_id,
      status
    FROM arena_live_sfu_subscriptions
    WHERE id = ?
      AND live_session_id = ?
      AND user_id = ?
  `).bind(
    connectionId,
    sessionId,
    userId
  ).first();

  if (!connection) {
    return {
      error: 'Viewer subscription connection not found',
    };
  }

  if (connection.status === 'closed') {
    return {
      closed: true,
      already_closed: true,
    };
  }

  try {
    const sfu = new CloudflareRealtimeSfu(env);

    // These are the receiving connection's local MIDs.
    await closeSfuSessionTracks(
      sfu,
      connection.sfu_session_id
    );
  } catch (error) {
    console.error(
      '[AURUM Live SFU] Viewer subscription cleanup failed',
      error.message
    );

    return {
      error: 'Unable to close the viewer connection. Please retry.',
    };
  }

  const now = nowISO();

  await db.prepare(`
    UPDATE arena_live_sfu_subscriptions
    SET status = 'closed',
        updated_at = ?
    WHERE id = ?
      AND live_session_id = ?
      AND user_id = ?
      AND status IN ('pending', 'active')
  `).bind(
    now,
    connectionId,
    sessionId,
    userId
  ).run();

  return {
    closed: true,
    connection_id: connectionId,
  };
}

async function loadLiveParticipantRoster(
  sessionId,
  clerkId,
  env
) {
  const userId = await resolveUserId(clerkId, env.DB);

  if (!userId) return { error: 'User not found' };

  const session = await env.DB.prepare(`
    SELECT id
    FROM arena_live_sessions
    WHERE id = ?
  `).bind(sessionId).first();

  if (!session) return { error: 'Live Session not found' };

  const rows = await env.DB.prepare(`
    SELECT
      p.id,
      p.user_id,
	  CASE
        WHEN p.user_id = ? THEN 1
        ELSE 0
      END AS is_current_user,
      p.role,
      p.status,
      p.stage_slot,
      p.invited_at,
      p.responded_at,
      p.joined_at,
      p.left_at,
      u.username,
      u.display_name,
      u.avatar_url
    FROM arena_live_sfu_participants p
    JOIN users u ON u.id = p.user_id
    WHERE p.live_session_id = ?
      AND p.status NOT IN ('removed', 'left')
    ORDER BY
      CASE p.role
        WHEN 'host' THEN 0
        WHEN 'duel_competitor' THEN 1
        ELSE 2
      END,
      p.created_at ASC
    `).bind(userId, sessionId).all();

  return {
    participants: (rows.results || []).map(row => ({
      id: row.id,
      user_id: row.user_id,
      username: row.username,
      display_name: row.display_name,
      avatar_url: row.avatar_url,
      role: row.role,
      status: row.status,
      stage_slot: row.stage_slot,
      invited_at: row.invited_at,
      responded_at: row.responded_at,
      joined_at: row.joined_at,
      left_at: row.left_at,
	  is_current_user: Boolean(row.is_current_user),
    })),
  };
}

export async function inviteLiveParticipant(
  sessionId,
  clerkId,
  body,
  env
) {
  const db = env.DB;
  const userId = await resolveUserId(clerkId, db);

  if (!userId) return { error: 'User not found' };

  const session = await db.prepare(`
    SELECT id, creator_id, context_type, challenge_id,
           duel_id, status
    FROM arena_live_sessions
    WHERE id = ?
  `).bind(sessionId).first();

  if (!session) return { error: 'Live Session not found' };

  if (session.creator_id !== userId) {
    return { error: 'Only the Live host can invite participants' };
  }

  if (!['ready', 'live'].includes(session.status)) {
    return { error: 'This Live Session is no longer active' };
  }

  if (session.context_type !== 'challenge') {
    return {
      error: 'Duel competitors are invited automatically',
    };
  }

  const username = String(body?.username || '')
    .trim()
    .replace(/^@/, '')
    .toLowerCase();

  if (!/^[a-z0-9_.]{2,30}$/.test(username)) {
    return { error: 'Enter a valid AURUM username' };
  }

  const invitee = await db.prepare(`
    SELECT id, username, display_name, avatar_url
    FROM users
    WHERE username = ?
      AND COALESCE(is_suspended, 0) = 0
      AND deleted_at IS NULL
  `).bind(username).first();

  if (!invitee) {
    return { error: 'AURUM user not found' };
  }

  if (invitee.id === userId) {
    return { error: 'You cannot invite yourself' };
  }

  const entry = await db.prepare(`
    SELECT id
    FROM challenge_entries
    WHERE challenge_id = ?
      AND user_id = ?
      AND status NOT IN ('disqualified')
  `).bind(session.challenge_id, invitee.id).first();

  if (!entry) {
    return {
      error: 'Only participants who entered this Challenge can be invited',
    };
  }

  const existing = await db.prepare(`
    SELECT id, status
    FROM arena_live_sfu_participants
    WHERE live_session_id = ?
      AND user_id = ?
  `).bind(sessionId, invitee.id).first();

  const now = nowISO();

  if (existing) {
    if (!['declined', 'removed', 'left'].includes(existing.status)) {
      return {
        error: 'This user already has a Live invitation or participant record',
      };
    }

    await db.prepare(`
      UPDATE arena_live_sfu_participants
      SET role = 'spotlight',
          status = 'invited',
          stage_slot = NULL,
          invited_by_user_id = ?,
          producer_session_id = NULL,
          consumer_session_id = NULL,
          camera_track_name = NULL,
          audio_track_name = NULL,
          camera_track_mid = NULL,
          audio_track_mid = NULL,
          invited_at = ?,
          responded_at = NULL,
          joined_at = NULL,
          left_at = NULL,
          updated_at = ?
      WHERE id = ?
    `).bind(
      userId,
      now,
      now,
      existing.id
    ).run();
  } else {
    await db.prepare(`
      INSERT INTO arena_live_sfu_participants (
        id,
        live_session_id,
        user_id,
        role,
        status,
        invited_by_user_id,
        invited_at,
        created_at,
        updated_at
      )
      VALUES (?, ?, ?, 'spotlight', 'invited', ?, ?, ?, ?)
    `).bind(
      crypto.randomUUID(),
      sessionId,
      invitee.id,
      userId,
      now,
      now,
      now
    ).run();
  }

  return {
    invited: true,
    participant: {
      user_id: invitee.id,
      username: invitee.username,
      display_name: invitee.display_name,
      avatar_url: invitee.avatar_url,
      role: 'spotlight',
      status: 'invited',
    },
  };
}

export async function respondToLiveInvitation(
  sessionId,
  clerkId,
  body,
  env
) {
  const db = env.DB;
  const userId = await resolveUserId(clerkId, db);

  if (!userId) return { error: 'User not found' };

  const action = body?.action;

  if (!['accept', 'decline'].includes(action)) {
    return { error: 'Action must be accept or decline' };
  }

  const session = await db.prepare(`
    SELECT id, status, context_type
    FROM arena_live_sessions
    WHERE id = ?
  `).bind(sessionId).first();

  if (!session) return { error: 'Live Session not found' };

  if (!['ready', 'live'].includes(session.status)) {
    return { error: 'This Live Session is no longer active' };
  }

  const participant = await db.prepare(`
    SELECT id, role, status
    FROM arena_live_sfu_participants
    WHERE live_session_id = ?
      AND user_id = ?
  `).bind(sessionId, userId).first();

  if (!participant || participant.status !== 'invited') {
    return { error: 'No pending invitation was found' };
  }

  const now = nowISO();
  const nextStatus = action === 'accept'
    ? 'accepted'
    : 'declined';

  const stageSlot = action === 'accept'
    ? participant.role === 'duel_competitor' ? 2 : 1
    : null;

  try {
    const update = await db.prepare(`
      UPDATE arena_live_sfu_participants
      SET status = ?,
          stage_slot = ?,
          responded_at = ?,
          updated_at = ?
      WHERE id = ?
        AND user_id = ?
        AND status = 'invited'
    `).bind(
      nextStatus,
      stageSlot,
      now,
      now,
      participant.id,
      userId
    ).run();

    if (!update.meta?.changes) {
      return {
        error: 'Invitation state changed. Refresh and try again.',
      };
    }
  } catch (error) {
    console.error(
      '[AURUM Live SFU] Invitation response failed',
      error.message
    );

    return {
      error: 'The stage position is unavailable. Please try again.',
    };
  }

  return {
    responded: true,
    status: nextStatus,
    stage_slot: stageSlot,
  };
}

export async function removeLiveParticipant(
  sessionId,
  participantId,
  clerkId,
  env
) {
  const db = env.DB;
  const userId = await resolveUserId(clerkId, db);

  if (!userId) return { error: 'User not found' };

  const session = await db.prepare(`
    SELECT id, creator_id, status
    FROM arena_live_sessions
    WHERE id = ?
  `).bind(sessionId).first();

  if (!session) return { error: 'Live Session not found' };

  if (session.creator_id !== userId) {
    return {
      error: 'Only the Live host can remove participants',
    };
  }

  if (!['ready', 'live'].includes(session.status)) {
    return {
      error: 'This Live Session is no longer active',
    };
  }

  const participant = await db.prepare(`
    SELECT
      id,
      role,
      user_id,
      status,
      producer_session_id,
      camera_track_mid,
      audio_track_mid
    FROM arena_live_sfu_participants
    WHERE id = ?
      AND live_session_id = ?
  `).bind(participantId, sessionId).first();

  if (!participant) {
    return { error: 'Live participant not found' };
  }

  if (participant.role === 'host') {
    return {
      error: 'The host cannot be removed from their own Live Session',
    };
  }

  if (['removed', 'left'].includes(participant.status)) {
    return {
      removed: true,
      already_removed: true,
      participant_id: participantId,
    };
  }

  // Withdraw the participant's actual SFU publication before
  // clearing its discovery record.
  if (participant.producer_session_id) {
    try {
      const sfu = new CloudflareRealtimeSfu(env);

      await closeSfuSessionTracks(
        sfu,
        participant.producer_session_id,
        [
          participant.camera_track_mid,
          participant.audio_track_mid,
        ]
      );
    } catch (error) {
      console.error(
        '[AURUM Live SFU] Participant publication withdrawal failed',
        error.message
      );

      return {
        error: 'Unable to disconnect this participant from the stage. Please retry.',
      };
    }
  }

  const now = nowISO();

  const update = await db.prepare(`
    UPDATE arena_live_sfu_participants
    SET status = 'removed',
        stage_slot = NULL,
        producer_session_id = NULL,
        consumer_session_id = NULL,
        camera_track_name = NULL,
        audio_track_name = NULL,
        camera_track_mid = NULL,
        audio_track_mid = NULL,
        left_at = ?,
        updated_at = ?
    WHERE id = ?
      AND live_session_id = ?
      AND status NOT IN ('removed', 'left')
  `).bind(
    now,
    now,
    participantId,
    sessionId
  ).run();

  if (!update.meta?.changes) {
    return {
      error: 'Participant state changed. Refresh the Live roster.',
    };
  }

  return {
    removed: true,
    participant_id: participantId,
  };
}

export async function leaveLiveParticipant(
  sessionId,
  clerkId,
  env
) {
  const db = env.DB;
  const userId = await resolveUserId(clerkId, db);

  if (!userId) return { error: 'User not found' };

  const session = await db.prepare(`
    SELECT id, status
    FROM arena_live_sessions
    WHERE id = ?
  `).bind(sessionId).first();

  if (!session) {
    return { error: 'Live Session not found' };
  }

  if (!['ready', 'live'].includes(session.status)) {
    return {
      error: 'This Live Session is no longer active',
    };
  }

  const participant = await db.prepare(`
    SELECT
      id,
      role,
      status,
      producer_session_id,
      camera_track_mid,
      audio_track_mid
    FROM arena_live_sfu_participants
    WHERE live_session_id = ?
      AND user_id = ?
  `).bind(sessionId, userId).first();

  if (!participant || participant.role === 'host') {
    return {
      error: 'You cannot leave this Live Session as a participant',
    };
  }

  if (['left', 'removed'].includes(participant.status)) {
    return {
      left: true,
      already_left: true,
    };
  }

  if (!['accepted', 'active'].includes(participant.status)) {
    return {
      error: 'You are not currently an accepted stage participant',
    };
  }

  if (participant.producer_session_id) {
    try {
      const sfu = new CloudflareRealtimeSfu(env);

      await closeSfuSessionTracks(
        sfu,
        participant.producer_session_id,
        [
          participant.camera_track_mid,
          participant.audio_track_mid,
        ]
      );
    } catch (error) {
      console.error(
        '[AURUM Live SFU] Participant departure cleanup failed',
        error.message
      );

      return {
        error: 'Unable to disconnect from the stage. Please retry.',
      };
    }
  }

  const now = nowISO();

  const update = await db.prepare(`
    UPDATE arena_live_sfu_participants
    SET status = 'left',
        stage_slot = NULL,
        producer_session_id = NULL,
        consumer_session_id = NULL,
        camera_track_name = NULL,
        audio_track_name = NULL,
        camera_track_mid = NULL,
        audio_track_mid = NULL,
        left_at = ?,
        updated_at = ?
    WHERE id = ?
      AND live_session_id = ?
      AND user_id = ?
      AND status IN ('accepted', 'active')
  `).bind(
    now,
    now,
    participant.id,
    sessionId,
    userId
  ).run();

  if (!update.meta?.changes) {
    return {
      error: 'Your participant state changed. Refresh Live and try again.',
    };
  }

  return {
    left: true,
    participant_id: participant.id,
  };
}

export async function getLiveParticipantRoster(
  sessionId,
  clerkId,
  env
) {
  return loadLiveParticipantRoster(
    sessionId,
    clerkId,
    env
  );
}
