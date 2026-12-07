// ============================================================
// AURUM Webhook Handler
// POST /webhook/paystack
// Handles: wallet_deposit, challenge_entry, subscription,
//          founding_member
// ============================================================
import { DepositService } from '../services/deposits.js';
import { addScoreEvent }  from '../services/aurumScore.js';
import { awardBadge }     from '../services/badge.js';
import { PaymentService } from '../services/payments.js';
import { WithdrawalService } from '../services/withdrawals.js';

async function processWalletDepositWebhook({
  event,
  rawBody,
  env,
  DepositServiceClass = DepositService,
}) {
  const data = event.data || {};
  const metadata = data.metadata || {};
  const reference = data.reference;

  if (
    metadata.type !== 'wallet_deposit' ||
    !metadata.operation_id ||
    !metadata.user_id ||
    !reference
  ) {
    throw new Error('Invalid wallet deposit webhook metadata');
  }

  const operation = await env.DB
    .prepare(`
      SELECT *
      FROM financial_payment_operations
      WHERE id = ?
        AND user_id = ?
        AND provider = 'paystack'
        AND provider_reference = ?
        AND operation_type = 'deposit'
    `)
    .bind(
      metadata.operation_id,
      metadata.user_id,
      reference
    )
    .first();

  if (!operation) {
    throw new Error('Matching financial deposit operation not found');
  }

  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(rawBody)
  );

  const fingerprint = Array.from(new Uint8Array(digest))
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');

 let eventId = crypto.randomUUID();
	
  const payload = {
    event: event.event,
    data: {
      id: data.id || null,
      reference,
      amount: data.amount,
      currency: data.currency,
      status: data.status || null,
      metadata: {
        type: metadata.type,
        operation_id: metadata.operation_id,
        user_id: metadata.user_id,
      },
    },
  };

  try {
    await env.DB
      .prepare(`
        INSERT INTO financial_provider_events (
          id,
          provider,
          event_type,
          provider_event_id,
          provider_reference,
          event_fingerprint,
          signature_verified,
          processing_status,
          payment_operation_id,
          payload_json
        )
        VALUES (
          ?, 'paystack', ?, ?, ?, ?, 1,
          'received', ?, ?
        )
      `)
      .bind(
        eventId,
        event.event,
        data.id ? String(data.id) : null,
        reference,
        fingerprint,
        operation.id,
        JSON.stringify(payload)
      )
      .run();
    } catch (error) {
const providerEventId = data.id ? String(data.id) : null;

const existing = await env.DB
  .prepare(`
    SELECT
      id,
      processing_status,
      event_type,
      provider_event_id,
      provider_reference,
      payment_operation_id,
      event_fingerprint
    FROM financial_provider_events
    WHERE provider = 'paystack'
      AND (
        event_fingerprint = ?
        OR (
          ? IS NOT NULL
          AND provider_event_id = ?
        )
      )
    LIMIT 1
  `)
  .bind(
    fingerprint,
    providerEventId,
    providerEventId
  )
  .first();

if (!existing) {
  throw error;
}

// Never reuse an event record for different payment evidence.
const identityMatches =
  existing.event_type === event.event &&
  existing.provider_event_id === providerEventId &&
  existing.provider_reference === reference &&
  existing.payment_operation_id === operation.id &&
  existing.event_fingerprint === fingerprint;

if (!identityMatches) {
  throw new Error(
    'Paystack event identity conflict; manual reconciliation required'
  );
}

if (existing.processing_status !== 'failed') {
  return {
    duplicate: true,
    status: existing.processing_status,
  };
}

// Retry only the exact same previously failed event.
eventId = existing.id;
}

  // Atomically claim this event for processing.
  const claim = await env.DB
    .prepare(`
      UPDATE financial_provider_events
      SET
        processing_status = 'processing',
        attempt_count = attempt_count + 1
      WHERE id = ?
        AND processing_status IN ('received', 'failed')
        AND signature_verified = 1
    `)
    .bind(eventId)
    .run();

  if (claim.meta?.changes !== 1) {
    return { duplicate: true, status: 'processing' };
  }

  try {
    const deposits = new DepositServiceClass(env);

    await deposits.confirmDeposit({
      userId: operation.user_id,
      reference,
      requestId: `paystack-webhook:${eventId}`,
    });

    await env.DB
      .prepare(`
        UPDATE financial_provider_events
        SET
          processing_status = 'processed',
          processed_at = ?,
          last_error = NULL
        WHERE id = ?
          AND processing_status = 'processing'
      `)
      .bind(new Date().toISOString(), eventId)
      .run();

    return { processed: true };
  } catch (error) {
    await env.DB
      .prepare(`
        UPDATE financial_provider_events
        SET
          processing_status = 'failed',
          last_error = ?
        WHERE id = ?
          AND processing_status = 'processing'
      `)
      .bind(
        String(error.message || 'Deposit webhook processing failed')
          .slice(0, 500),
        eventId
      )
      .run();

    throw error;
  }
				}

async function processFlutterwaveDepositWebhook({
  event,
  rawBody,
  env,
  DepositServiceClass = DepositService,
}) {
  const data = event.data || {};
  const reference = data.tx_ref || data.reference;

  if (
    event.event !== 'charge.completed' ||
    data.status !== 'successful' ||
    !reference
  ) {
    return { ignored: true };
  }

  const operation = await env.DB
    .prepare(`
      SELECT *
      FROM financial_payment_operations
      WHERE provider = 'flutterwave'
        AND provider_reference = ?
        AND operation_type = 'deposit'
    `)
    .bind(reference)
    .first();

  if (!operation) {
    throw new Error('Matching Flutterwave deposit operation not found');
  }

  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(rawBody)
  );

  const fingerprint = Array.from(new Uint8Array(digest))
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');

  const providerEventId = data.id ? String(data.id) : null;
  let eventId = crypto.randomUUID();

  const payload = {
    event: event.event,
    data: {
      id: providerEventId,
      tx_ref: reference,
      amount: data.amount,
      currency: data.currency,
      status: data.status,
    },
  };

  try {
    await env.DB
      .prepare(`
        INSERT INTO financial_provider_events (
          id,
          provider,
          event_type,
          provider_event_id,
          provider_reference,
          event_fingerprint,
          signature_verified,
          processing_status,
          payment_operation_id,
          payload_json
        )
        VALUES (
          ?, 'flutterwave', ?, ?, ?, ?, 1,
          'received', ?, ?
        )
      `)
      .bind(
        eventId,
        event.event,
        providerEventId,
        reference,
        fingerprint,
        operation.id,
        JSON.stringify(payload)
      )
      .run();
  } catch (error) {
    const existing = await env.DB
      .prepare(`
        SELECT
          id,
          processing_status,
          event_type,
          provider_event_id,
          provider_reference,
          payment_operation_id,
          event_fingerprint
        FROM financial_provider_events
        WHERE provider = 'flutterwave'
          AND (
            event_fingerprint = ?
            OR (
              ? IS NOT NULL
              AND provider_event_id = ?
            )
          )
        LIMIT 1
      `)
      .bind(fingerprint, providerEventId, providerEventId)
      .first();

    if (!existing) throw error;

    const identityMatches =
      existing.event_type === event.event &&
      existing.provider_event_id === providerEventId &&
      existing.provider_reference === reference &&
      existing.payment_operation_id === operation.id &&
      existing.event_fingerprint === fingerprint;

    if (!identityMatches) {
      throw new Error(
        'Flutterwave event identity conflict; reconciliation required'
      );
    }

    if (existing.processing_status !== 'failed') {
      return {
        duplicate: true,
        status: existing.processing_status,
      };
    }

    eventId = existing.id;
  }

  const claim = await env.DB
    .prepare(`
      UPDATE financial_provider_events
      SET
        processing_status = 'processing',
        attempt_count = attempt_count + 1
      WHERE id = ?
        AND processing_status IN ('received', 'failed')
        AND signature_verified = 1
    `)
    .bind(eventId)
    .run();

  if (claim.meta?.changes !== 1) {
    return { duplicate: true, status: 'processing' };
  }

  try {
    const deposits = new DepositServiceClass(env);

    // confirmDeposit independently verifies the transaction
    // with Flutterwave before posting any wallet credit.
    await deposits.confirmDeposit({
      userId: operation.user_id,
      reference,
      requestId: `flutterwave-webhook:${eventId}`,
    });

    await env.DB
      .prepare(`
        UPDATE financial_provider_events
        SET
          processing_status = 'processed',
          processed_at = ?,
          last_error = NULL
        WHERE id = ?
          AND processing_status = 'processing'
      `)
      .bind(new Date().toISOString(), eventId)
      .run();

    return { processed: true };
  } catch (error) {
    await env.DB
      .prepare(`
        UPDATE financial_provider_events
        SET
          processing_status = 'failed',
          last_error = ?
        WHERE id = ?
          AND processing_status = 'processing'
      `)
      .bind(
        String(error.message || 'Flutterwave deposit processing failed')
          .slice(0, 500),
        eventId
      )
      .run();

    throw error;
  }
}

async function processFlutterwaveTransferWebhook({
  event,
  rawBody,
  env,
}) {
  const data = event.data || {};
  const transferId = data.id ? String(data.id) : '';
  const reference = data.reference;

  if (
    event.event !== 'transfer.completed' ||
    !transferId ||
    !reference
  ) {
    return { ignored: true };
  }

  const operation = await env.DB
    .prepare(`
      SELECT *
      FROM financial_payment_operations
      WHERE provider = 'flutterwave'
        AND operation_type = 'withdrawal'
        AND (
          provider_transfer_code = ?
          OR provider_reference = ?
        )
      LIMIT 1
    `)
    .bind(transferId, reference)
    .first();

  if (!operation) {
    throw new Error('Matching Flutterwave withdrawal was not found');
  }

  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(rawBody)
  );

  const fingerprint = Array.from(new Uint8Array(digest))
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');

  const providerEventId = transferId;
  let eventId = crypto.randomUUID();

  const payload = {
    event: event.event,
    data: {
      id: transferId,
      reference,
      amount: data.amount,
      currency: data.currency,
      status: data.status,
    },
  };

  try {
    await env.DB
      .prepare(`
        INSERT INTO financial_provider_events (
          id,
          provider,
          event_type,
          provider_event_id,
          provider_reference,
          event_fingerprint,
          signature_verified,
          processing_status,
          payment_operation_id,
          payload_json
        )
        VALUES (
          ?, 'flutterwave', ?, ?, ?, ?, 1,
          'received', ?, ?
        )
      `)
      .bind(
        eventId,
        event.event,
        providerEventId,
        reference,
        fingerprint,
        operation.id,
        JSON.stringify(payload)
      )
      .run();
  } catch (error) {
    const existing = await env.DB
      .prepare(`
        SELECT
          id,
          processing_status,
          event_type,
          provider_event_id,
          provider_reference,
          payment_operation_id,
          event_fingerprint
        FROM financial_provider_events
        WHERE provider = 'flutterwave'
          AND (
            event_fingerprint = ?
            OR provider_event_id = ?
          )
        LIMIT 1
      `)
      .bind(fingerprint, providerEventId)
      .first();

    if (!existing) throw error;

    const identityMatches =
      existing.event_type === event.event &&
      existing.provider_event_id === providerEventId &&
      existing.provider_reference === reference &&
      existing.payment_operation_id === operation.id &&
      existing.event_fingerprint === fingerprint;

    if (!identityMatches) {
      throw new Error(
        'Flutterwave payout event identity conflict; reconciliation required'
      );
    }

    if (existing.processing_status !== 'failed') {
      return {
        duplicate: true,
        status: existing.processing_status,
      };
    }

    eventId = existing.id;
  }

  const claim = await env.DB
    .prepare(`
      UPDATE financial_provider_events
      SET
        processing_status = 'processing',
        attempt_count = attempt_count + 1
      WHERE id = ?
        AND processing_status IN ('received', 'failed')
        AND signature_verified = 1
    `)
    .bind(eventId)
    .run();

  if (claim.meta?.changes !== 1) {
    return { duplicate: true, status: 'processing' };
  }

  try {
    // Never trust the webhook amount/status by itself.
    const payments = new PaymentService(env);
    const verification = await payments.verifyTransfer(
      transferId,
      'flutterwave'
    );

    if (
      verification.reference !== operation.provider_reference ||
      verification.amountMinor !== operation.provider_amount_minor ||
      verification.currencyCode !== operation.currency_code
    ) {
      throw new Error(
        'Verified Flutterwave payout does not match the stored withdrawal'
      );
    }

    const withdrawals = new WithdrawalService(env);

    if (verification.status === 'success') {
      await withdrawals.settleWithdrawal({
        operationId: operation.id,
        userId: operation.user_id,
        amountMinor: operation.amount_minor,
        providerAmountMinor: operation.provider_amount_minor,
        currencyCode: operation.currency_code,
        reference: operation.provider_reference,
        requestId: `flutterwave-transfer-webhook:${eventId}`,
      });
    } else if (
      verification.status === 'failed' ||
      verification.status === 'reversed'
    ) {
      await withdrawals.releaseWithdrawal({
        operationId: operation.id,
        userId: operation.user_id,
        amountMinor: operation.amount_minor,
        currencyCode: operation.currency_code,
        reference: operation.provider_reference,
        requestId: `flutterwave-transfer-webhook:${eventId}`,
        reason: `Flutterwave transfer ${verification.status}`,
      });
    } else {
      throw new Error(
        `Flutterwave transfer is not final: ${verification.status}`
      );
    }

    await env.DB
      .prepare(`
        UPDATE financial_provider_events
        SET
          processing_status = 'processed',
          processed_at = ?,
          last_error = NULL
        WHERE id = ?
          AND processing_status = 'processing'
      `)
      .bind(new Date().toISOString(), eventId)
      .run();

    return { processed: true };
  } catch (error) {
    await env.DB
      .prepare(`
        UPDATE financial_provider_events
        SET
          processing_status = 'failed',
          last_error = ?
        WHERE id = ?
          AND processing_status = 'processing'
      `)
      .bind(
        String(error.message || 'Flutterwave payout webhook failed')
          .slice(0, 500),
        eventId
      )
      .run();

    throw error;
  }
}

function constantTimeStringEqual(left, right) {
  if (
    typeof left !== 'string' ||
    typeof right !== 'string'
  ) {
    return false;
  }

  const encoder = new TextEncoder();
  const a = encoder.encode(left);
  const b = encoder.encode(right);

  let difference = a.length ^ b.length;
  const length = Math.max(a.length, b.length);

  for (let i = 0; i < length; i++) {
    difference |= (a[i] || 0) ^ (b[i] || 0);
  }

  return difference === 0;
}

async function processCloudflareLiveWebhook(request, env) {
  const secret = env.CLOUDFLARE_LIVE_WEBHOOK_SECRET;
  const suppliedSecret = request.headers.get('cf-webhook-auth');

  if (
    typeof secret !== 'string' ||
    !secret ||
    !constantTimeStringEqual(suppliedSecret, secret)
  ) {
    return new Response(
      JSON.stringify({ error: 'Invalid webhook authentication' }),
      {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }

  const contentLength = Number(
    request.headers.get('content-length') || 0
  );

  if (contentLength > 16384) {
    return new Response(
      JSON.stringify({ error: 'Webhook payload too large' }),
      {
        status: 413,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }

  const rawBody = await request.text();

  if (new TextEncoder().encode(rawBody).length > 16384) {
    return new Response(
      JSON.stringify({ error: 'Webhook payload too large' }),
      {
        status: 413,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }

  let payload;

  try {
    payload = JSON.parse(rawBody);
  } catch {
    return new Response(
      JSON.stringify({ error: 'Invalid JSON' }),
      {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }

  const data = payload?.data || {};
  const eventType = data.event_type;
  const inputId = data.input_id;

  const allowedEvents = [
    'live_input.connected',
    'live_input.disconnected',
    'live_input.errored',
  ];

  // Cloudflare's Save and Test notification can use a generic
  // test payload rather than a Stream Live event.
  if (
    typeof eventType !== 'string' ||
    !allowedEvents.includes(eventType)
  ) {
    return new Response(
      JSON.stringify({ received: true, ignored: true }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }

  if (
    typeof inputId !== 'string' ||
    !inputId.trim() ||
    inputId.length > 150
  ) {
    return new Response(
      JSON.stringify({ error: 'Invalid Live Input ID' }),
      {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }

  const suppliedEventAt = data.updated_at;
  const timestamp = Number(payload.ts);

  let eventAt = null;

  if (
    typeof suppliedEventAt === 'string' &&
    Number.isFinite(Date.parse(suppliedEventAt))
  ) {
    // Preserve Cloudflare's original timestamp precision.
    eventAt = suppliedEventAt;
  } else if (
    Number.isFinite(timestamp) &&
    timestamp > 0
  ) {
    eventAt = new Date(timestamp * 1000).toISOString();
  }

  if (!eventAt) {
    return new Response(
      JSON.stringify({ error: 'Invalid webhook event timestamp' }),
      {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }

  const session = await env.DB
    .prepare(`
      SELECT id
      FROM arena_live_sessions
      WHERE provider = 'cloudflare_stream'
        AND provider_input_uid = ?
      LIMIT 1
    `)
    .bind(inputId)
    .first();

  // Cloudflare may notify about other account inputs too.
  if (!session) {
    return new Response(
      JSON.stringify({ received: true, ignored: true }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }

  const eventIdentity = [
    inputId,
    eventType,
    eventAt,
  ].join('|');

  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(eventIdentity)
  );

  const eventKey = Array.from(new Uint8Array(digest))
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');

  const now = new Date().toISOString();
  const eventId = crypto.randomUUID();

  await env.DB
    .prepare(`
      INSERT INTO arena_live_provider_events (
        id,
        provider_event_key,
        live_session_id,
        provider_input_uid,
        event_type,
        event_at,
        processing_status,
        created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, 'received', ?)
      ON CONFLICT(provider_event_key) DO NOTHING
    `)
    .bind(
      eventId,
      eventKey,
      session.id,
      inputId,
      eventType,
      eventAt,
      now
    )
    .run();

  const storedEvent = await env.DB
    .prepare(`
      SELECT
        id,
        processing_status,
        processing_started_at
      FROM arena_live_provider_events
      WHERE provider_event_key = ?
      LIMIT 1
    `)
    .bind(eventKey)
    .first();

  if (!storedEvent) {
    throw new Error('Unable to persist Cloudflare Live event');
  }

  if (storedEvent.processing_status === 'processed') {
    return new Response(
      JSON.stringify({ received: true, duplicate: true }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }

  const staleClaimBefore = new Date(
    Date.now() - 5 * 60 * 1000
  ).toISOString();

  const claim = await env.DB
    .prepare(`
      UPDATE arena_live_provider_events
      SET
        processing_status = 'processing',
        processing_started_at = ?,
        attempt_count = attempt_count + 1,
        last_error = NULL
      WHERE id = ?
        AND (
          processing_status IN ('received', 'failed')
          OR (
            processing_status = 'processing'
            AND processing_started_at < ?
          )
        )
    `)
    .bind(now, storedEvent.id, staleClaimBefore)
    .run();

  if (claim.meta?.changes !== 1) {
    return new Response(
      JSON.stringify({
        received: true,
        duplicate: true,
        status: storedEvent.processing_status,
      }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }

  const connectionStatus = {
    'live_input.connected': 'connected',
    'live_input.disconnected': 'disconnected',
    'live_input.errored': 'errored',
  }[eventType];

  const errorCode =
    eventType === 'live_input.errored'
      ? (
          payload.live_input_errored?.code ||
          data.live_input_errored?.code ||
          null
        )
      : null;

  try {
    // Older notifications must never overwrite newer connection state.
    // Provider connection state is separate from AURUM's session lifecycle.
    await env.DB
      .prepare(`
        UPDATE arena_live_sessions
        SET
          provider_connection_status = ?,
          provider_last_event_at = ?,
          provider_last_event_type = ?,
          provider_error_code = ?,
          updated_at = ?
        WHERE id = ?
          AND status IN ('ready', 'live')
          AND (
            provider_last_event_at IS NULL
            OR provider_last_event_at < ?
          )
      `)
      .bind(
        connectionStatus,
        eventAt,
        eventType,
        errorCode,
        now,
        session.id,
        eventAt
      )
      .run();

    await env.DB
      .prepare(`
        UPDATE arena_live_provider_events
        SET
          processing_status = 'processed',
          processed_at = ?,
          last_error = NULL
        WHERE id = ?
          AND processing_status = 'processing'
      `)
      .bind(now, storedEvent.id)
      .run();

    return new Response(
      JSON.stringify({
        received: true,
        processed: true,
        event_type: eventType,
      }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  } catch (error) {
    await env.DB
      .prepare(`
        UPDATE arena_live_provider_events
        SET
          processing_status = 'failed',
          last_error = ?
        WHERE id = ?
          AND processing_status = 'processing'
      `)
      .bind(
        String(error.message || 'Cloudflare Live webhook failed')
          .slice(0, 500),
        storedEvent.id
      )
      .run();

    console.error(
      '[AURUM Live] Cloudflare webhook processing failed',
      error.message
    );

    return new Response(
      JSON.stringify({ error: 'Live webhook processing failed' }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }
}

export async function handleWebhookRoutes(
  pathname,
  request,
  env,
  { DepositServiceClass = DepositService } = {}
) {
	  if (
    pathname === '/webhook/cloudflare/live' &&
    request.method === 'POST'
  ) {
    return processCloudflareLiveWebhook(request, env);
  }
	
	if (pathname === '/webhook/flutterwave' && request.method === 'POST') {
  const signature = request.headers.get('verif-hash');
  const secretHash = env.FLUTTERWAVE_SECRET_HASH;

  if (
    typeof secretHash !== 'string' ||
    !secretHash ||
    typeof signature !== 'string' ||
    signature !== secretHash
  ) {
    return new Response(
      JSON.stringify({ error: 'Invalid Flutterwave signature' }),
      {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }

  const rawBody = await request.text();

  let event;

  try {
    event = JSON.parse(rawBody);
  } catch {
    return new Response(
      JSON.stringify({ error: 'Invalid JSON' }),
      {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }

  try {
        if (event.event === 'transfer.completed') {
      await processFlutterwaveTransferWebhook({
        event,
        rawBody,
        env,
      });
    } else {
      await processFlutterwaveDepositWebhook({
        event,
        rawBody,
        env,
        DepositServiceClass,
      });
    }
    return new Response(
      JSON.stringify({ received: true }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  } catch (error) {
    console.error('Flutterwave webhook processing error:', error);

    return new Response(
      JSON.stringify({ error: 'Flutterwave webhook processing failed' }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }
}
  if (pathname === '/webhook/paystack' && request.method === 'POST') {

    // ── Signature verification ────────────────────────────
    const signature = request.headers.get('x-paystack-signature');
    if (!signature) {
      return new Response(JSON.stringify({ error: 'No signature' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const rawBody = await request.text();

    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(env.PAYSTACK_SECRET_KEY),
      { name: 'HMAC', hash: 'SHA-512' },
      false,
      ['sign'],
    );

    const signatureBytes = await crypto.subtle.sign(
      'HMAC',
      key,
      encoder.encode(rawBody),
    );

    const expectedSignature = Array.from(new Uint8Array(signatureBytes))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');

    if (expectedSignature !== signature) {
      return new Response(JSON.stringify({ error: 'Invalid signature' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // ── Parse event ───────────────────────────────────────
    let event;
    try {
      event = JSON.parse(rawBody);
    } catch {
      return new Response(JSON.stringify({ error: 'Invalid JSON' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // ── Handle charge.success ─────────────────────────────
    if (event.event === 'charge.success') {
      const data        = event.data;
      const reference   = data.reference;
      const metadata    = data.metadata || {};
      const type        = metadata.type;
      const amountCents = data.amount;
      const now         = new Date().toISOString();

      try {

        // ── wallet_deposit ────────────────────────────────
        if (type === 'wallet_deposit') {
        await processWalletDepositWebhook({
  event,
  rawBody,
  env,
  DepositServiceClass,
});

        // ── challenge_entry ───────────────────────────────
        } else if (type === 'challenge_entry') {
          const { challenge_id, user_id } = metadata;

          // Fix 6 — idempotency now uses paystack_reference
          const existing = await env.DB
            .prepare(`
              SELECT id FROM challenge_entries
              WHERE paystack_reference = ?
            `)
            .bind(reference)
            .first();

          if (!existing) {
            await env.DB
              .prepare(`
                INSERT INTO challenge_entries
                  (id, challenge_id, user_id, entry_fee_paid_cents,
                   paystack_reference, status, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, 'entered', ?, ?)
              `)
              .bind(
                crypto.randomUUID(), challenge_id, user_id,
                amountCents, reference, now, now,
              )
              .run();

            await env.DB
              .prepare(`
                UPDATE challenges
                SET pool_total_cents  = pool_total_cents + ?,
                    participant_count = participant_count + 1
                WHERE id = ?
              `)
              .bind(amountCents, challenge_id)
              .run();
          }

        // ── subscription ──────────────────────────────────
        } else if (type === 'subscription') {
          const { user_id, tier } = metadata;

          // Idempotency — only activate once
          const existing = await env.DB
            .prepare(`
              SELECT id FROM subscriptions
              WHERE payment_reference = ? AND status = 'active'
            `)
            .bind(reference)
            .first();

          if (!existing) {
            // Fix 5 — set expires_at to 30 days from activation
            const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

            await env.DB
              .prepare(`UPDATE users SET tier = ?, updated_at = ? WHERE id = ?`)
              .bind(tier, now, user_id)
              .run();

            await env.DB
              .prepare(`
                UPDATE subscriptions
                SET status       = 'active',
                    activated_at = ?,
                    expires_at   = ?,
                    updated_at   = ?
                WHERE payment_reference = ?
              `)
              .bind(now, expiresAt, now, reference)
              .run();
          }

        // ── founding_member ───────────────────────────────
        } else if (type === 'founding_member') {
          const { user_id } = metadata;

          // Idempotency — only process once per reference
          const existing = await env.DB
            .prepare(`SELECT id FROM founding_members WHERE payment_reference = ?`)
            .bind(reference)
            .first();

          if (!existing) {
            // Insert founding member record
            await env.DB
              .prepare(`
                INSERT INTO founding_members
                  (id, user_id, payment_reference, amount_usd, joined_at)
                VALUES (?, ?, ?, 20, ?)
              `)
              .bind(crypto.randomUUID(), user_id, reference, now)
              .run();

            // Award founding_member badge
            await awardBadge(user_id, 'founding_member', env.DB);

            // Award 100 Aurum Score
            await addScoreEvent(
              user_id,
              'founding_member',
              100,
              { note: 'Founding Member — one of the first 100 AURUM members' },
              env.DB,
            );

            // Fire notification (stored in KV for frontend to poll)
            await env.KV.put(
              `notification:${user_id}:founding`,
              JSON.stringify({
                type:       'founding_member',
                message:    '⚡ You are now a Founding Member of AURUM.',
                created_at: now,
              }),
              { expirationTtl: 7 * 24 * 60 * 60 },
            );
          }

        } else {
          // Unknown payment type — log and ignore
          console.warn('Webhook received unknown payment type:', type, reference);
        }

     } catch (err) {
        console.error('Webhook processing error:', err);

        if (type === 'wallet_deposit') {
          return new Response(
            JSON.stringify({
              error: 'Wallet deposit processing failed',
            }),
            {
              status: 500,
              headers: { 'Content-Type': 'application/json' },
            }
          );
        }

        // Preserve legacy acknowledgement behavior for other handlers.
      }
    }

    // ── Always 200 to Paystack ────────────────────────────
    return new Response(JSON.stringify({ received: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  return null;
}
