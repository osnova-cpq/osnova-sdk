// SPDX-License-Identifier: Apache-2.0
// The optional daily digest: one Telegram message with the quotes to call today. It runs only when wrangler.jsonc has a cron trigger.
import type { Deps, Env } from './env';
import { MESSAGES } from './messages';
import { displayAmount } from './money';
import { escapeHtml, languageOf, sendTelegram } from './telegram';

/** The members of one quote of GET /v1/quotes/follow-up (quote-list.schema.json) the digest reads. */
interface FollowUpQuote {
  number: string;
  customer_name: string;
  currency: string;
  total_minor: number;
  gross_minor?: number | null;
  valid_until: string;
  open_count?: number;
  last_opened_at?: string | null;
}

const DEFAULT_DAYS = 7;
const MAX_MESSAGE = 3800; // Telegram takes 4,096 characters
const SENT_TTL_SECS = 2 * 24 * 3600;

/** FOLLOW_UP_DAYS: a whole number from 0 to 365, else 7. */
const daysOf = (env: Env): number => (/^\d{1,3}$/.test(env.FOLLOW_UP_DAYS ?? '') && Number(env.FOLLOW_UP_DAYS) <= 365 ? Number(env.FOLLOW_UP_DAYS) : DEFAULT_DAYS);

/** The quotes that need a call, most recently opened first; Osnova decides which ones, the digest adds no rule of its own. */
async function readFollowUp(env: Env, deps: Deps): Promise<{ quotes: FollowUpQuote[]; more: boolean }> {
  const query = new URLSearchParams({ within_days: String(daysOf(env)), limit: '50', environment: env.OSNOVA_ENVIRONMENT === 'test' ? 'test' : 'live' });
  const response = await deps.fetch(`${env.QUOTE_API_URL.replace(/\/+$/, '')}/v1/quotes/follow-up?${query}`, {
    headers: { authorization: `Bearer ${env.OSNOVA_SECRET_KEY}`, accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`quote service answered ${response.status}`);
  const body = (await response.json()) as { quotes?: unknown; truncated?: unknown } | null;
  if (!body || !Array.isArray(body.quotes)) throw new Error('the quote service answered something that is not a quote list');
  return { quotes: body.quotes as FollowUpQuote[], more: body.truncated === true };
}

/** One message, never cut inside a quote: quotes that do not fit are counted at the end. Null when nobody needs a call. */
export function composeDigest(quotes: FollowUpQuote[], more: boolean, env: Env): string | null {
  if (quotes.length === 0) return null;
  const t = MESSAGES[languageOf(env)];
  const base = (env.ADMIN_UI_URL ?? '').replace(/\/+$/, '');
  const link = base === '' ? '' : `\n\n<a href="${escapeHtml(`${base}/quotes/follow-up`)}">${t.open}</a>`;
  let message = `<b>${t.digest}</b>`;
  let shown = 0;
  for (const q of quotes) {
    const opened = q.open_count ? `${t.opens}: ${q.open_count}${q.last_opened_at ? `, ${t.lastOpen} ${q.last_opened_at.slice(0, 16).replace('T', ' ')} UTC` : ''}` : `${t.neverOpened}`;
    const block = [
      `\n\n<b>${escapeHtml(q.number)}</b> ${escapeHtml(q.customer_name.slice(0, 100))}`,
      `${t.total}: ${displayAmount(q.gross_minor ?? q.total_minor, q.currency)}`,
      opened,
      `${t.expires}: ${escapeHtml(q.valid_until)}`,
    ].join('\n');
    if (message.length + block.length + link.length > MAX_MESSAGE) break;
    message += block;
    shown += 1;
  }
  const left = quotes.length - shown;
  if (left > 0 || more) message += `\n\n${t.andMore}: ${left}${more ? '+' : ''}`;
  return message + link;
}

/**
 * Runs on the cron trigger. Without Telegram or the Osnova secret key it does nothing, and with nobody to call it sends nothing. One
 * firing sends one message: a repeated firing has the same `scheduledMs` and finds the mark of the first.
 */
export async function runDigest(env: Env, deps: Deps, scheduledMs: number): Promise<string> {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return 'skipped: Telegram is not set up';
  if (!env.OSNOVA_SECRET_KEY || !env.QUOTE_API_URL) return 'skipped: the quote service is not set up';
  const mark = `digest:${scheduledMs}`;
  if ((await env.DEDUPE.get(mark)) !== null) return 'duplicate';
  const { quotes, more } = await readFollowUp(env, deps);
  const message = composeDigest(quotes, more, env);
  if (message === null) return 'nobody to call';
  await env.DEDUPE.put(mark, 'sent', { expirationTtl: SENT_TTL_SECS });
  try {
    await sendTelegram(env, deps, message);
  } catch (e) {
    await env.DEDUPE.delete(mark);
    throw e;
  }
  return 'sent';
}
