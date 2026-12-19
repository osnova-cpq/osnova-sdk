// SPDX-License-Identifier: Apache-2.0
// The daily digest against the follow-up example of @osnova-cpq/api-types, with a mocked fetch: one message, nothing when nobody needs a
// call, off without its secrets, and off by default in wrangler.jsonc.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runDigest } from '../src/digest';
import worker from '../src/index';
import { baseEnv, example, MemoryKv, mockFetch, ok } from './helpers';

const AT = Date.UTC(2026, 11, 11, 7);
const LIST = example<{ quotes: Array<Record<string, any>>; next_cursor: null; truncated: boolean }>('quote-list-follow-up.json');
const routes = (list: unknown, telegram: () => Response = () => ok({ ok: true })) => ({ '/v1/quotes/follow-up': () => ok(list), 'api.telegram.org': telegram });

describe('the daily digest', () => {
  it('reads the follow-up list with the secret key and sends one message', async () => {
    const { deps, calls } = mockFetch(routes(LIST));
    expect(await runDigest(baseEnv(new MemoryKv()), deps, AT)).toBe('sent');
    expect(calls.map((c) => c.url.split('?')[0])).toEqual(['https://quotes.example.com/v1/quotes/follow-up', expect.stringContaining('/sendMessage')]);
    expect(calls[0]!.url).toContain('within_days=7&limit=50&environment=live');
    expect(new Headers(calls[0]!.init?.headers).get('authorization')).toBe('Bearer osn_sk_live_test');
    const text = (calls[1]!.body.text as string).replace(/\u00a0/g, ' ');
    expect(text).toContain('Quotes to call about today');
    expect(text).toContain('<b>Q-2026-00031</b> TOV Sontse');
    expect(text).toContain('Total: 20 040.00 UAH'); // the gross total, as in the other messages
    expect(text).toContain('Opens: 3, last 2026-12-11 07:40 UTC');
    expect(text).toContain('Expires: 2027-01-07');
    expect(text).toContain('https://admin.example.com/quotes/follow-up');
  });

  it('speaks Ukrainian, escapes a customer name and says when nobody opened the quote', async () => {
    const quote = { ...LIST.quotes[0], customer_name: 'A & <b>B</b>', open_count: 0, last_opened_at: null };
    const { deps, calls } = mockFetch(routes({ ...LIST, quotes: [quote] }));
    await runDigest(baseEnv(new MemoryKv(), { LANGUAGE: 'uk', OSNOVA_ENVIRONMENT: 'test', FOLLOW_UP_DAYS: '14' }), deps, AT);
    expect(calls[0]!.url).toContain('within_days=14&limit=50&environment=test');
    const text = calls[1]!.body.text as string;
    expect(text).toContain('Кому зателефонувати сьогодні');
    expect(text).toContain('A &amp; &lt;b&gt;B&lt;/b&gt;');
    expect(text).toContain('Ще не відкривали');
  });

  it('sends nothing when nobody needs a call', async () => {
    const { deps, calls } = mockFetch(routes({ quotes: [], next_cursor: null, truncated: false }));
    expect(await runDigest(baseEnv(new MemoryKv()), deps, AT)).toBe('nobody to call');
    expect(calls).toHaveLength(1);
  });

  it('does nothing without Telegram or without the secret key', async () => {
    const { deps, calls } = mockFetch(routes(LIST));
    expect(await runDigest(baseEnv(new MemoryKv(), { TELEGRAM_BOT_TOKEN: '' }), deps, AT)).toMatch(/^skipped/);
    expect(await runDigest(baseEnv(new MemoryKv(), { OSNOVA_SECRET_KEY: '' }), deps, AT)).toMatch(/^skipped/);
    expect(calls).toHaveLength(0);
  });

  it('keeps a long list inside one Telegram message and counts the rest', async () => {
    const quotes = Array.from({ length: 50 }, (_, i) => ({ ...LIST.quotes[0], number: `Q-2026-${String(i).padStart(5, '0')}`, customer_name: 'K'.repeat(100) }));
    const { deps, calls } = mockFetch(routes({ quotes, next_cursor: 'abc', truncated: true }));
    await runDigest(baseEnv(new MemoryKv()), deps, AT);
    const text = calls[1]!.body.text as string;
    const shown = text.match(/<b>Q-/g)!.length;
    expect(text.length).toBeLessThanOrEqual(4000);
    expect(shown).toBeGreaterThan(5);
    expect(text).toContain(`More quotes: ${50 - shown}+`);
    expect(text.endsWith('</a>')).toBe(true);
  });

  it('one firing sends one message; a failed send may be tried again', async () => {
    const kv = new MemoryKv();
    const failing = mockFetch(routes(LIST, () => ok({}, 500)));
    await expect(runDigest(baseEnv(kv), failing.deps, AT)).rejects.toThrow('telegram answered 500');
    const { deps, calls } = mockFetch(routes(LIST));
    expect(await runDigest(baseEnv(kv), deps, AT)).toBe('sent');
    expect(await runDigest(baseEnv(kv), deps, AT)).toBe('duplicate');
    expect(calls.filter((c) => c.url.includes('telegram'))).toHaveLength(1);
  });

  it('is off until the deployer adds a cron trigger', () => {
    const config = readFileSync(resolve(__dirname, '../wrangler.jsonc'), 'utf8');
    expect(config.split('\n').filter((l) => l.includes('"crons"')).every((l) => l.trim().startsWith('//'))).toBe(true);
    expect(worker.scheduled).toBeTypeOf('function');
  });
});
