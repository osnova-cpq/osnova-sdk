// SPDX-License-Identifier: Apache-2.0
import { verifyWebhook } from '@osnova-cpq/api-types';
import type { Deps, Env } from './env';
import { pushOrder, RetryLater } from './keycrm';
import { readQuote } from './quote';
import { pushSalesdriveOrder } from './salesdrive';
import { composeMessage, languageOf, sendTelegram, type WebhookEvent } from './telegram';

const TOLERANCE_SECS = 300;
const MAX_BODY_BYTES = 1_000_000;
const DONE_TTL_SECS = 7 * 24 * 3600;
const CLAIM_TTL_SECS = 120;

const reply = (status: number, body: Record<string, unknown>, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

/**
 * One webhook from Osnova CPQ (Standard Webhooks v1.0.0). Order of the checks: the method and size, the timestamp (older than
 * five minutes is refused), the signature of `${id}.${timestamp}.${raw}`, the event id (a repeat is acknowledged, not handled
 * twice), then the work. A 2xx means "do not send this again"; 410 disables the endpoint immediately, while other non-2xx
 * answers make Osnova retry for 72 hours (honoring `Retry-After` on 429/503), so a failure releases the id.
 */
export async function handle(request: Request, env: Env, deps: Deps): Promise<Response> {
  if (request.method !== 'POST') return reply(405, { error: 'METHOD_NOT_ALLOWED' });
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return reply(413, { error: 'BODY_TOO_LARGE' });

  const id = request.headers.get('webhook-id');
  const timestamp = request.headers.get('webhook-timestamp');
  const signature = request.headers.get('webhook-signature');
  if (!timestamp || !/^\d{1,12}$/.test(timestamp)) return reply(400, { error: 'BAD_SIGNATURE' });
  if (Math.abs(deps.nowSecs() - Number(timestamp)) > TOLERANCE_SECS) return reply(400, { error: 'STALE_TIMESTAMP' });
  if (!(await verifyWebhook(env.OSNOVA_WEBHOOK_SECRET, { id, timestamp, signature }, raw, { toleranceSecs: TOLERANCE_SECS, nowSecs: deps.nowSecs() }))) {
    return reply(400, { error: 'BAD_SIGNATURE' });
  }

  let event: WebhookEvent;
  try {
    event = JSON.parse(raw) as WebhookEvent;
  } catch {
    return reply(400, { error: 'BAD_BODY' });
  }
  if (!id || event.id !== id || typeof event.type !== 'string' || typeof event.data !== 'object' || event.data === null) return reply(400, { error: 'BAD_BODY' });

  const key = `evt:${id}`;
  const seen = await env.DEDUPE.get(key);
  if (seen === 'done') return reply(200, { status: 'duplicate' });
  if (seen === 'claimed') return reply(503, { error: 'IN_PROGRESS' }, { 'retry-after': '30' });
  await env.DEDUPE.put(key, 'claimed', { expirationTtl: CLAIM_TTL_SECS });
  try {
    const outcome = await work(event, env, deps);
    await env.DEDUPE.put(key, 'done', { expirationTtl: DONE_TTL_SECS });
    return reply(200, { status: outcome });
  } catch (err) {
    await env.DEDUPE.delete(key).catch(() => undefined);
    // the message never holds a secret: the errors above say a status, never an address or a key
    console.error(JSON.stringify({ event: 'webhook_failed', type: event.type, id, error: err instanceof Error ? err.message : 'unknown' }));
    if (err instanceof RetryLater) return reply(503, { error: 'RETRY_LATER' }, { 'retry-after': String(err.retryAfterSecs) });
    return reply(500, { error: 'FAILED' });
  }
}

async function work(event: WebhookEvent, env: Env, deps: Deps): Promise<string> {
  if (event.type === 'webhook.test') return 'test acknowledged';
  if (event.environment !== (env.OSNOVA_ENVIRONMENT ?? 'live')) return 'ignored: other environment';

  if (event.type === 'quote.issued') {
    const hasKeycrm = Boolean(env.KEYCRM_API_KEY && env.KEYCRM_SOURCE_ID);
    const hasSalesdrive = Boolean(env.SALESDRIVE_API_KEY && env.SALESDRIVE_API_URL);
    if (!hasKeycrm && !hasSalesdrive) return 'ignored: no CRM is set up';
    const quoteId = event.data.quote_id;
    if (typeof quoteId !== 'string') throw new Error('quote.issued without a quote_id');
    const quote = await readQuote(env, deps, quoteId);
    const lang = languageOf(env);
    const created: string[] = [];
    // separate idempotency keys per CRM so a retry after one succeeds only sends to the other
    if (hasKeycrm) {
      const orderKey = `order:${quote.number}`;
      if (!(await env.DEDUPE.get(orderKey))) {
        const orderId = await pushOrder(quote, env, deps, lang);
        await env.DEDUPE.put(orderKey, String(orderId), { expirationTtl: DONE_TTL_SECS });
        created.push('keycrm');
      }
    }
    if (hasSalesdrive) {
      const sdKey = `salesdrive:${quote.number}`;
      if (!(await env.DEDUPE.get(sdKey))) {
        const orderId = await pushSalesdriveOrder(quote, env, deps, lang);
        await env.DEDUPE.put(sdKey, String(orderId), { expirationTtl: DONE_TTL_SECS });
        created.push('salesdrive');
      }
    }
    if (created.length === 0) return 'duplicate order';
    if (created.length === 1) return `${created[0]} order created`;
    return 'keycrm and salesdrive orders created';
  }

  if (event.type === 'quote_request.created' || event.type === 'quote.responded' || event.type === 'approval.requested') {
    if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return 'ignored: Telegram is not set up';
    const message = await composeMessage(event, env, deps);
    if (message === null) return 'ignored';
    await sendTelegram(env, deps, message);
    return 'telegram message sent';
  }
  return 'ignored: not an event this receiver handles';
}
