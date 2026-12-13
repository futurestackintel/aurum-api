import { createDomainEvent } from './eventContract.js';
import { publishDomainEvent } from './eventPublisher.js';

export async function publishGeneralLedgerActivity(
  db,
  {
    eventId,
    actorId,
    resourceType,
    resourceId,
    activityType,
    title,
    summary,
    metadata = {},
  }
) {
  try {
    const actor = await db.prepare(`
      SELECT id
      FROM users
      WHERE id = ?
        AND account_deleted = 0
        AND deleted_at IS NULL
        AND is_suspended = 0
        AND COALESCE(profile_visibility, 'members') = 'public'
        AND stealth_mode = 0
    `).bind(actorId).first();

    if (!actor) {
      return {
        published: false,
        reason: 'actor_not_public',
      };
    }

    const event = createDomainEvent({
      eventId,
      eventType: 'activity.published',
      actorType: 'member',
      actorId,
      resourceType,
      resourceId,
      payload: {
        activityType,
        title,
        summary,
        visibility: 'public',
        metadata,
      },
    });

    await publishDomainEvent(
      db,
      event,
      ['general_ledger']
    );

    return {
      published: true,
      eventId,
    };
  } catch (error) {
    console.error(
      'General Ledger activity publication failed:',
      resourceType,
      resourceId,
      error
    );

    return {
      published: false,
      reason: 'publication_failed',
    };
  }
}
