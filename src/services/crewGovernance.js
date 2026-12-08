
function nowISO() {
  return new Date().toISOString();
}

const OFFICER_ROLES = [
  'vice_captain',
  'moderator',
  'treasurer',
];

const ROLE_PERMISSIONS = {
  captain: [
    'view_treasury',
    'manage_treasury_reports',
    'initiate_crew_spend',
    'approve_crew_spend',
    'cosign_crew_spend',
    'veto_crew_spend',
    'manage_members',
    'manage_roles',
    'manage_delegations',
    'manage_crew_rules',
    'view_governance_history',
    'manage_recruitment',
    'moderate_discussions',
  ],

  treasurer: [
    'view_treasury',
    'manage_treasury_reports',
    'initiate_crew_spend',
    'view_governance_history',
  ],

  moderator: [
    'view_treasury',
    'approve_crew_spend',
    'cosign_crew_spend',
    'veto_crew_spend',
    'moderate_discussions',
    'view_governance_history',
  ],

  member: [
    'view_treasury',
    'report_crew_spend',
    'view_governance_history',
  ],

  vice_captain: [
    'view_treasury',
    'view_governance_history',
  ],
};

async function getInternalUserId(clerkId, db) {
  const user = await db
    .prepare('SELECT id FROM users WHERE clerk_id = ?')
    .bind(clerkId)
    .first();

  return user?.id || null;
}

async function recordGovernanceEvent(
  db,
  crewId,
  actorUserId,
  targetUserId,
  eventType,
  details = {}
) {
  await db.prepare(`
    INSERT INTO crew_governance_events (
      id,
      crew_id,
      actor_user_id,
      target_user_id,
      event_type,
      details_json,
      created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(
    crypto.randomUUID(),
    crewId,
    actorUserId || null,
    targetUserId || null,
    eventType,
    JSON.stringify(details),
    nowISO()
  ).run();
}

export async function getCrewGovernanceWorkspace(
  crewId,
  clerkId,
  db
) {
  const userId = await getInternalUserId(clerkId, db);
  if (!userId) return { error: 'User not found' };

  const membership = await db.prepare(`
    SELECT
      cm.role,
      cm.joined_at,
      u.username
    FROM crew_members cm
    JOIN users u ON u.id = cm.user_id
    WHERE cm.crew_id = ?
      AND cm.user_id = ?
  `).bind(crewId, userId).first();

  if (!membership) {
    return { error: 'You are not a member of this crew' };
  }

  const crew = await db.prepare(`
    SELECT id, name, is_frozen, is_locked
    FROM crews
    WHERE id = ?
  `).bind(crewId).first();

  if (!crew) return { error: 'Crew not found' };

  const permissions = [
    ...(ROLE_PERMISSIONS[membership.role] || []),
  ];

  if (membership.role === 'vice_captain') {
    const { results: delegations } = await db.prepare(`
      SELECT permission
      FROM crew_role_delegations
      WHERE crew_id = ?
        AND vice_captain_user_id = ?
    `).bind(crewId, userId).all();

    for (const item of delegations) {
      if (!permissions.includes(item.permission)) {
        permissions.push(item.permission);
      }
    }
  }

  const pendingAppointment = await db.prepare(`
    SELECT id, role, created_at
    FROM crew_role_appointments
    WHERE crew_id = ?
      AND target_user_id = ?
      AND status = 'pending'
    ORDER BY created_at DESC
    LIMIT 1
  `).bind(crewId, userId).first();

  return {
    workspace: {
      crew,
      member: {
        user_id: userId,
        username: membership.username,
        role: membership.role,
        joined_at: membership.joined_at,
      },
      permissions,
      pending_appointment: pendingAppointment || null,
    },
  };
}

export async function proposeCrewOfficerAppointment(
  crewId,
  clerkId,
  targetUserId,
  role,
  db
) {
  if (!OFFICER_ROLES.includes(role)) {
    return { error: 'Invalid officer role' };
  }

  const actorId = await getInternalUserId(clerkId, db);
  if (!actorId) return { error: 'User not found' };

  const actor = await db.prepare(`
    SELECT role
    FROM crew_members
    WHERE crew_id = ?
      AND user_id = ?
  `).bind(crewId, actorId).first();

  if (!actor || actor.role !== 'captain') {
    return { error: 'Only the crew captain can appoint officers' };
  }

  if (actorId === targetUserId) {
    return { error: 'The captain cannot appoint themselves to another role' };
  }

  const target = await db.prepare(`
    SELECT role
    FROM crew_members
    WHERE crew_id = ?
      AND user_id = ?
  `).bind(crewId, targetUserId).first();

  if (!target) {
    return { error: 'The selected person is not a member of this crew' };
  }

  if (target.role !== 'member') {
    return { error: 'Only an ordinary crew member can receive an officer appointment' };
  }

  const existingOfficer = await db.prepare(`
    SELECT user_id
    FROM crew_members
    WHERE crew_id = ?
      AND role = ?
    LIMIT 1
  `).bind(crewId, role).first();

  if (existingOfficer) {
    return {
      error: `This crew already has a ${role.replace('_', ' ')}`,
    };
  }

  const existingAppointment = await db.prepare(`
    SELECT id
    FROM crew_role_appointments
    WHERE crew_id = ?
      AND role = ?
      AND status = 'pending'
  `).bind(crewId, role).first();

  if (existingAppointment) {
    return {
      error: `There is already a pending appointment for ${role.replace('_', ' ')}`,
    };
  }

  const duplicateTarget = await db.prepare(`
    SELECT id
    FROM crew_role_appointments
    WHERE crew_id = ?
      AND target_user_id = ?
      AND status = 'pending'
  `).bind(crewId, targetUserId).first();

  if (duplicateTarget) {
    return {
      error: 'This member already has a pending officer appointment',
    };
  }

  const appointmentId = crypto.randomUUID();
  const now = nowISO();

  await db.batch([
    db.prepare(`
      INSERT INTO crew_role_appointments (
        id,
        crew_id,
        target_user_id,
        appointed_by_user_id,
        role,
        status,
        created_at
      )
      VALUES (?, ?, ?, ?, ?, 'pending', ?)
    `).bind(
      appointmentId,
      crewId,
      targetUserId,
      actorId,
      role,
      now
    ),

    db.prepare(`
      INSERT INTO crew_governance_events (
        id,
        crew_id,
        actor_user_id,
        target_user_id,
        event_type,
        details_json,
        created_at
      )
      VALUES (?, ?, ?, ?, 'officer_appointment_proposed', ?, ?)
    `).bind(
      crypto.randomUUID(),
      crewId,
      actorId,
      targetUserId,
      JSON.stringify({ role }),
      now
    ),
  ]);

  return {
    appointment: {
      id: appointmentId,
      crew_id: crewId,
      target_user_id: targetUserId,
      role,
      status: 'pending',
      created_at: now,
    },
  };
}

export async function respondToCrewOfficerAppointment(
  appointmentId,
  clerkId,
  accept,
  db
) {
  if (typeof accept !== 'boolean') {
    return { error: 'accept must be a boolean' };
  }

  const userId = await getInternalUserId(clerkId, db);
  if (!userId) return { error: 'User not found' };

  const appointment = await db.prepare(`
    SELECT *
    FROM crew_role_appointments
    WHERE id = ?
  `).bind(appointmentId).first();

  if (!appointment) return { error: 'Appointment not found' };

  if (appointment.target_user_id !== userId) {
    return { error: 'Only the appointed member can respond to this appointment' };
  }

  if (appointment.status !== 'pending') {
    return { error: `This appointment is already ${appointment.status}` };
  }

  const now = nowISO();

  if (!accept) {
    await db.batch([
      db.prepare(`
        UPDATE crew_role_appointments
        SET status = 'declined',
            responded_at = ?
        WHERE id = ?
          AND status = 'pending'
      `).bind(now, appointmentId),

      db.prepare(`
        INSERT INTO crew_governance_events (
          id,
          crew_id,
          actor_user_id,
          target_user_id,
          event_type,
          details_json,
          created_at
        )
        VALUES (?, ?, ?, ?, 'officer_appointment_declined', ?, ?)
      `).bind(
        crypto.randomUUID(),
        appointment.crew_id,
        userId,
        userId,
        JSON.stringify({ role: appointment.role }),
        now
      ),
    ]);

    return {
      appointment: {
        id: appointmentId,
        status: 'declined',
      },
    };
  }

  const membership = await db.prepare(`
    SELECT id, role
    FROM crew_members
    WHERE crew_id = ?
      AND user_id = ?
  `).bind(appointment.crew_id, userId).first();

  if (!membership) {
    return { error: 'You are no longer a member of this crew' };
  }

  if (membership.role !== 'member') {
    return { error: 'Your crew role has changed. This appointment can no longer be accepted' };
  }

  const existingOfficer = await db.prepare(`
    SELECT user_id
    FROM crew_members
    WHERE crew_id = ?
      AND role = ?
    LIMIT 1
  `).bind(appointment.crew_id, appointment.role).first();

  if (existingOfficer) {
    return {
      error: 'This officer position has already been filled. Ask the captain to issue a new appointment',
    };
  }

  const historyId = crypto.randomUUID();

  await db.batch([
    db.prepare(`
      UPDATE crew_members
      SET role = ?
      WHERE id = ?
        AND role = 'member'
    `).bind(appointment.role, membership.id),

    db.prepare(`
      UPDATE crew_role_appointments
      SET status = 'accepted',
          responded_at = ?
      WHERE id = ?
        AND status = 'pending'
    `).bind(now, appointmentId),

    db.prepare(`
      INSERT INTO crew_governance_history (
        id,
        crew_id,
        actor_user_id,
        target_user_id,
        action,
        previous_role,
        new_role,
        created_at
      )
      VALUES (?, ?, ?, ?, 'role_appointed', 'member', ?, ?)
    `).bind(
      historyId,
      appointment.crew_id,
      appointment.appointed_by_user_id,
      userId,
      appointment.role,
      now
    ),

    db.prepare(`
      INSERT INTO crew_governance_events (
        id,
        crew_id,
        actor_user_id,
        target_user_id,
        event_type,
        details_json,
        created_at
      )
      VALUES (?, ?, ?, ?, 'officer_appointment_accepted', ?, ?)
    `).bind(
      crypto.randomUUID(),
      appointment.crew_id,
      userId,
      userId,
      JSON.stringify({
        role: appointment.role,
        appointment_id: appointmentId,
      }),
      now
    ),
  ]);

  return {
    appointment: {
      id: appointmentId,
      status: 'accepted',
      role: appointment.role,
    },
  };
}

export async function getCrewGovernanceHistory(
  crewId,
  clerkId,
  limit = 50,
  db
) {
  const userId = await getInternalUserId(clerkId, db);
  if (!userId) return { error: 'User not found' };

  const membership = await db.prepare(`
    SELECT id
    FROM crew_members
    WHERE crew_id = ?
      AND user_id = ?
  `).bind(crewId, userId).first();

  if (!membership) {
    return { error: 'You are not a member of this crew' };
  }

  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);

  const { results } = await db.prepare(`
    SELECT
      e.id,
      e.event_type,
      e.details_json,
      e.created_at,
      actor.username AS actor_username,
      target.username AS target_username
    FROM crew_governance_events e
    LEFT JOIN users actor ON actor.id = e.actor_user_id
    LEFT JOIN users target ON target.id = e.target_user_id
    WHERE e.crew_id = ?
    ORDER BY e.created_at DESC
    LIMIT ?
  `).bind(crewId, safeLimit).all();

  return {
    events: results.map(event => {
      let details = {};

      try {
        details = event.details_json
          ? JSON.parse(event.details_json)
          : {};
      } catch {
        details = {};
      }

      return {
        id: event.id,
        event_type: event.event_type,
        details,
        created_at: event.created_at,
        actor_username: event.actor_username || null,
        target_username: event.target_username || null,
      };
    }),
  };
}
