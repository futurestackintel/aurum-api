// ============================================================
// AURUM GENERAL LEDGER ACTIVITY SERVICE
//
// Consumes approved activity.published domain events.
// Creates an idempotent social activity projection.
//
// This service does not modify Financial Ledger records.
// Source domain systems remain authoritative.
// ============================================================

import { registerEventConsumer } from './eventConsumerRegistry.js';

const CONSUMER_KEY = 'general_ledger';

const ALLOWED_ACTIVITY_TYPES = new Set([
  'achievement',
  'challenge',
  'duel',
  'work',
  'crew',
  'arena',
  'professional_update',
]);

const ALLOWED_VISIBILITY = new Set([
  'public',
  'members_only',
]);

function validateText(value, maxLength, required = false) {
  if (value === null || value === undefined) {
    return required ? null : '';
  }

  if (typeof value !== 'string') {
    return null;
  }

  const clean = value.trim();

  if (required && !clean) {
    return null;
  }

  if (clean.length > maxLength) {
    return null;
  }

  return clean;
}

function validateMetadata(metadata) {
  if (
    metadata === null ||
    typeof metadata !== 'object' ||
    Array.isArray(metadata)
  ) {
    return null;
  }

  const serialized = JSON.stringify(metadata);

  if (
    typeof serialized !== 'string' ||
    new TextEncoder().encode(serialized).length > 2048
  ) {
    return null;
  }

  // Keep metadata shallow and bounded.
  const safeMetadata = {};

  for (const [key, value] of Object.entries(metadata)) {
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(key)) {
      return null;
    }

    if (
      /token|password|secret|credential|private|evidence|proof|balance|amount|wallet|payment|bank/i.test(key)
    ) {
      return null;
    }

    if (
      typeof value !== 'string' &&
      typeof value !== 'number' &&
      typeof value !== 'boolean' &&
      value !== null
    ) {
      return null;
    }

    if (
      typeof value === 'string' &&
      value.length > 250
    ) {
      return null;
    }

    safeMetadata[key] = value;
  }

  return JSON.stringify(safeMetadata);
}

export async function handleGeneralLedgerActivityEvent(event, context) {
  if (event.eventType !== 'activity.published') {
    throw new Error('UnsupportedGeneralLedgerEvent');
  }

  if (
    !event.actor ||
    event.actor.type !== 'member' ||
    typeof event.actor.id !== 'string' ||
    !event.actor.id
  ) {
    throw new Error('InvalidGeneralLedgerActor');
  }

  if (
    !event.resource ||
    typeof event.resource.type !== 'string' ||
    typeof event.resource.id !== 'string' ||
    !event.resource.id
  ) {
    throw new Error('InvalidGeneralLedgerResource');
  }

  const payload = event.payload || {};

  const activityType = payload.activityType;

  if (!ALLOWED_ACTIVITY_TYPES.has(activityType)) {
    throw new Error('InvalidGeneralLedgerActivityType');
  }

  const title = validateText(payload.title, 160, true);

  if (!title) {
    throw new Error('InvalidGeneralLedgerTitle');
  }

  const summary = validateText(payload.summary, 600);

  if (summary === null) {
    throw new Error('InvalidGeneralLedgerSummary');
  }

  const visibility = payload.visibility || 'public';

  if (!ALLOWED_VISIBILITY.has(visibility)) {
    throw new Error('InvalidGeneralLedgerVisibility');
  }

  const metadataJson = validateMetadata(payload.metadata || {});

  if (metadataJson === null) {
    throw new Error('InvalidGeneralLedgerMetadata');
  }

  const db = context.db;

  if (!db || typeof db.prepare !== 'function') {
    throw new Error('InvalidGeneralLedgerDatabase');
  }

  // Only active member accounts can publish an activity.
  // The original event remains immutable regardless.
  const result = await db.prepare(`
    INSERT OR IGNORE INTO general_ledger_activities (
      id,
      source_event_id,
      activity_type,
      actor_id,
      resource_type,
      resource_id,
      title,
      summary,
      visibility,
      metadata_json,
      occurred_at
    )
    SELECT
      ?,
      ?,
      ?,
      u.id,
      ?,
      ?,
      ?,
      ?,
      ?,
      ?,
      ?
    FROM users u
    WHERE u.id = ?
      AND u.account_deleted = 0
      AND u.deleted_at IS NULL
      AND u.is_suspended = 0
  `).bind(
    event.eventId,
    event.eventId,
    activityType,
    event.resource.type,
    event.resource.id,
    title,
    summary || null,
    visibility,
    metadataJson,
    event.occurredAt,
    event.actor.id,
  ).run();

  return {
    created: result.meta.changes === 1,
    reason: result.meta.changes === 1
      ? 'created'
      : 'already_exists_or_inactive_actor',
  };
}

// Register with AURUM's existing event dispatcher.
// Delivery is at-least-once; this consumer is idempotent.
registerEventConsumer(
  CONSUMER_KEY,
  async (event, delivery) => {
    return handleGeneralLedgerActivityEvent(event, {
      db: delivery.db,
    });
  },
);
