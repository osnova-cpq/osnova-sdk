// SPDX-License-Identifier: Apache-2.0
import type { Deps, Env, Lang } from './env';
import { MESSAGES } from './messages';
import { displayAmount } from './money';
import { readQuote } from './quote';

export interface WebhookEvent {
  id: string;
  type: string;
  environment: string;
  created_at: string;
  data: Record<string, unknown>;
}

export const escapeHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const text = (v: unknown, max = 400): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim().slice(0, max) : null);
const whole = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) ? v : null);

export const languageOf = (env: Env): Lang => (env.LANGUAGE === 'en' ? 'en' : 'uk');

function link(env: Env, lang: Lang, path: string): string | null {
  const base = (env.ADMIN_UI_URL ?? '').replace(/\/+$/, '');
  return base === '' ? null : `<a href="${escapeHtml(`${base}${path}`)}">${MESSAGES[lang].open}</a>`;
}

/**
 * One message for one of the three events a manager acts on. Tenant text (catalog, buyer, comment) is escaped and cut; amounts are
 * the event's own integers formatted by money.ts. `quote.responded` adds the customer and the total from the canonical quote when
 * the quote service answers; without it the message still goes.
 */
export async function composeMessage(event: WebhookEvent, env: Env, deps: Deps): Promise<string | null> {
  const lang = languageOf(env);
  const t = MESSAGES[lang];
  const d = event.data;
  const lines: string[] = [];
  const currency = text(d.currency, 3);
  const buyer = (typeof d.buyer === 'object' && d.buyer !== null ? d.buyer : {}) as Record<string, unknown>;
  const buyerBits = [text(buyer.name, 100), text(buyer.phone, 40), text(buyer.email, 100)].filter((x): x is string => x !== null);
  const comment = text(buyer.comment, 500);

  switch (event.type) {
    case 'quote_request.created': {
      lines.push(`<b>${t.requestCreated}</b>`);
      const catalog = text(d.catalog_name, 100);
      if (catalog) lines.push(`${t.catalog}: ${escapeHtml(catalog)}`);
      const total = whole(d.total_minor);
      if (total !== null && currency) lines.push(`${t.total}: ${displayAmount(total, currency)}`);
      if (buyerBits.length > 0) lines.push(`${t.buyer}: ${escapeHtml(buyerBits.join(', '))}`);
      if (comment) lines.push(`${t.comment}: ${escapeHtml(comment)}`);
      if (d.over_allowance === true) lines.push(`${t.overAllowance}`);
      const l = link(env, lang, '/quote-requests');
      if (l) lines.push(l);
      return lines.join('\n');
    }
    case 'quote.responded': {
      lines.push(`<b>${d.kind === 'accepted' ? t.quoteAccepted : t.quoteChanges}</b>`);
      const number = text(d.number, 40);
      if (number) lines.push(`${t.quote}: ${escapeHtml(number)}`);
      const quoteId = text(d.quote_id, 64);
      if (quoteId) {
        try {
          const quote = await readQuote(env, deps, quoteId);
          lines.push(`${t.customer}: ${escapeHtml(quote.customer.name.slice(0, 100))}`);
          const gross = quote.totals.gross_minor ?? quote.totals.net_minor;
          lines.push(`${t.total}: ${displayAmount(gross, quote.totals.currency)}`);
        } catch {
          // the message is worth sending without the details
        }
      }
      if (comment) lines.push(`${t.comment}: ${escapeHtml(comment)}`);
      const l = link(env, lang, '/quotes');
      if (l) lines.push(l);
      return lines.join('\n');
    }
    case 'approval.requested': {
      lines.push(`<b>${t.approvalRequested}</b>`);
      const net = whole(d.net_total_minor);
      if (net !== null && currency) lines.push(`${t.total}: ${displayAmount(net, currency)}`);
      const role = text(d.required_role, 40);
      if (role) lines.push(`${t.needs}: ${escapeHtml(role)}`);
      const expires = text(d.expires_at, 40);
      if (expires) lines.push(`${t.expires}: ${escapeHtml(expires)}`);
      const id = text(d.approval_request_id, 64);
      const l = link(env, lang, id ? `/approvals/${encodeURIComponent(id)}` : '/approvals');
      if (l) lines.push(l);
      return lines.join('\n');
    }
    default:
      return null;
  }
}

/** Sends one message to the manager chat. The bot token is in the address, so an error never repeats the address. */
export async function sendTelegram(env: Env, deps: Deps, message: string): Promise<void> {
  const response = await deps.fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: message.slice(0, 4000), parse_mode: 'HTML', disable_web_page_preview: true }),
  });
  if (!response.ok) throw new Error(`telegram answered ${response.status}`);
}
