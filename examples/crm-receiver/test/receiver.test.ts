// SPDX-License-Identifier: Apache-2.0
// The receiver against the webhook examples of @osnova-cpq/api-types, with a mocked fetch: signature, timestamp, repeated ids,
// the three Telegram messages and the KeyCRM order.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { webhookSignature } from '@osnova-cpq/api-types';
import { handle } from '../src/handler';
import { baseEnv, example, exampleText, mockFetch, MemoryKv, NOW, ok, SECRET, signed, TOKEN } from './helpers';

const OTHER_SECRET = 'whsec_k8mP3qR7tV2wX5yZ0aB4cD8eF1gH6jK9lM3nP7qR2sT=';

const EVENT = exampleText('webhook-event.json').trim(); // quote_request.created, with the buyer
const quoteBody = (type: string, data: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ id: crypto.randomUUID(), type, environment: 'live', created_at: '2026-12-11T10:00:00.000000Z', data, ...extra });

afterEach(() => vi.restoreAllMocks());

describe('the signature and the timestamp', () => {
  it('refuses a bad signature and does nothing', async () => {
    const { deps, calls } = mockFetch({});
    const res = await handle(await signed(EVENT, { signature: 'v1,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' }), baseEnv(new MemoryKv()), deps);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'BAD_SIGNATURE' });
    expect(calls).toHaveLength(0);
  });

  it('refuses a body signed with another secret, and a body changed after signing', async () => {
    const { deps, calls } = mockFetch({});
    expect((await handle(await signed(EVENT, { secret: OTHER_SECRET }), baseEnv(new MemoryKv()), deps)).status).toBe(400);
    const good = await signed(EVENT);
    const tampered = new Request(good.url, { method: 'POST', headers: good.headers, body: EVENT.replace('1250000', '1') });
    expect((await handle(tampered, baseEnv(new MemoryKv()), deps)).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it('accepts a multi-signature rotation header when one token matches', async () => {
    const { deps } = mockFetch({ 'api.telegram.org': () => ok({ ok: true }) });
    const eventId = (JSON.parse(EVENT) as { id: string }).id;
    const rotated = `${await webhookSignature(OTHER_SECRET, eventId, NOW, EVENT)} ${await webhookSignature(SECRET, eventId, NOW, EVENT)}`;
    const res = await handle(await signed(EVENT, { signature: rotated }), baseEnv(new MemoryKv()), deps);
    expect(res.status).toBe(200);
  });

  it('refuses a validly signed message older than five minutes, and accepts one just inside', async () => {
    const { deps, calls } = mockFetch({ 'api.telegram.org': () => ok({ ok: true }) });
    const stale = await handle(await signed(EVENT, { timestamp: NOW - 301 }), baseEnv(new MemoryKv()), deps);
    expect(stale.status).toBe(400);
    expect(await stale.json()).toEqual({ error: 'STALE_TIMESTAMP' });
    expect(calls).toHaveLength(0);
    expect((await handle(await signed(EVENT, { timestamp: NOW - 299 }), baseEnv(new MemoryKv()), deps)).status).toBe(200);
  });

  it('accepts the published test vector', async () => {
    const v = example('webhook-signature.json') as { body: string; signature: string; id: string; timestamp: number; secret: string };
    const { deps } = mockFetch({ 'api.telegram.org': () => ok({ ok: true }) });
    const res = await handle(await signed(v.body, { id: v.id, timestamp: v.timestamp, secret: v.secret, signature: v.signature }), { ...baseEnv(new MemoryKv()), OSNOVA_WEBHOOK_SECRET: v.secret }, deps);
    expect(res.status).toBe(200);
  });

  it('answers 405 to a GET and refuses an id that is not the body\'s', async () => {
    const { deps } = mockFetch({});
    expect((await handle(new Request('https://r.example.com/'), baseEnv(new MemoryKv()), deps)).status).toBe(405);
    expect((await handle(await signed(EVENT, { id: 'another-id' }), baseEnv(new MemoryKv()), deps)).status).toBe(400);
  });
});

describe('a repeated event id', () => {
  it('is acknowledged and handled once', async () => {
    const kv = new MemoryKv();
    const { deps, calls } = mockFetch({ 'api.telegram.org': () => ok({ ok: true }) });
    const first = await handle(await signed(EVENT), baseEnv(kv), deps);
    expect(await first.json()).toEqual({ status: 'telegram message sent' });
    const again = await handle(await signed(EVENT), baseEnv(kv), deps);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ status: 'duplicate' });
    expect(calls.filter((c) => c.url.includes('api.telegram.org'))).toHaveLength(1);
  });

  it('is handled again after a failure, because the id is released', async () => {
    const kv = new MemoryKv();
    let down = true;
    const { deps, calls } = mockFetch({ 'api.telegram.org': () => (down ? ok({}, 502) : ok({ ok: true })) });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await handle(await signed(EVENT), baseEnv(kv), deps)).status).toBe(500);
    down = false;
    expect((await handle(await signed(EVENT), baseEnv(kv), deps)).status).toBe(200);
    expect(calls).toHaveLength(2);
    // the bot token is in the address: no log line may carry it
    expect(JSON.stringify(errors.mock.calls)).not.toContain(TOKEN);
  });

  it('asks Osnova to come back while the same id is being handled', async () => {
    const kv = new MemoryKv();
    await kv.put(`evt:${(JSON.parse(EVENT) as { id: string }).id}`, 'claimed');
    const { deps, calls } = mockFetch({});
    const res = await handle(await signed(EVENT), baseEnv(kv), deps);
    expect(res.status).toBe(503);
    expect(calls).toHaveLength(0);
  });
});

describe('Telegram', () => {
  it('turns a quote request into one message with the buyer and a link, HTML-escaped', async () => {
    const body = JSON.stringify({ ...JSON.parse(EVENT), data: { ...JSON.parse(EVENT).data, buyer: { name: 'Ihor', comment: 'Call <b>now</b> & later' } } });
    const { deps, calls } = mockFetch({ 'api.telegram.org': () => ok({ ok: true }) });
    await handle(await signed(body), baseEnv(new MemoryKv()), deps);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
    const sent = calls[0]!.body;
    expect(sent.chat_id).toBe('-1001');
    expect(sent.parse_mode).toBe('HTML');
    expect(sent.text).toContain('New quote request');
    expect(sent.text).toContain('Catalog: Windows');
    expect(sent.text).toContain('Total: 12 500.00 UAH');
    expect(sent.text).toContain('Call &lt;b&gt;now&lt;/b&gt; &amp; later');
    expect(sent.text).toContain('<a href="https://admin.example.com/quote-requests">Open in Osnova</a>');
  });

  it('writes the message in Ukrainian when LANGUAGE is uk', async () => {
    const { deps, calls } = mockFetch({ 'api.telegram.org': () => ok({ ok: true }) });
    await handle(await signed(EVENT), baseEnv(new MemoryKv(), { LANGUAGE: 'uk' }), deps);
    expect(calls[0]!.body.text).toContain('Новий запит на пропозицію');
    expect(calls[0]!.body.text).toContain('Відкрити в Osnova');
  });

  it('says once the daily allowance is passed that later requests send no message', async () => {
    const { deps, calls } = mockFetch({ 'api.telegram.org': () => ok({ ok: true }) });
    const event = JSON.parse(EVENT) as { data: Record<string, unknown> };
    const env = baseEnv(new MemoryKv(), { LANGUAGE: 'en' });
    await handle(await signed(JSON.stringify({ ...event, id: crypto.randomUUID() })), env, deps);
    await handle(await signed(JSON.stringify({ ...event, id: crypto.randomUUID(), data: { ...event.data, over_allowance: true } })), env, deps);
    expect(calls[0]!.body.text).not.toContain('allowance');
    expect(calls[1]!.body.text).toContain('later requests today send no message');
  });

  it('turns quote.responded into a message with the customer and the total read from the quote', async () => {
    const quote = example('quote-canonical.json');
    const body = quoteBody('quote.responded', { quote_id: quote.id, number: quote.number, kind: 'accepted', buyer: { comment: 'Please call' } });
    const { deps, calls } = mockFetch({ '/v1/quotes/': () => ok(quote), 'api.telegram.org': () => ok({ ok: true }) });
    await handle(await signed(body), baseEnv(new MemoryKv()), deps);
    const read = calls.find((c) => c.url.includes('/v1/quotes/'))!;
    expect(read.url).toBe(`https://quotes.example.com/v1/quotes/${quote.id}`);
    expect((read.init!.headers as Record<string, string>).authorization).toBe('Bearer osn_sk_live_test');
    const text = calls.find((c) => c.url.includes('telegram'))!.body.text as string;
    expect(text).toContain('The buyer accepted the quote');
    expect(text).toContain('Quote: Q-2026-00012');
    expect(text).toContain('Customer: TOV Sontse');
    expect(text).toContain('Total: 20 040.00 UAH');
    expect(text).toContain('Comment: Please call');
  });

  it('still sends quote.responded when the quote service is down, and names a request for changes', async () => {
    const body = quoteBody('quote.responded', { quote_id: 'q1', number: 'Q-1', kind: 'changes_requested' });
    const { deps, calls } = mockFetch({ '/v1/quotes/': () => ok({}, 500), 'api.telegram.org': () => ok({ ok: true }) });
    expect((await handle(await signed(body), baseEnv(new MemoryKv()), deps)).status).toBe(200);
    expect(calls.find((c) => c.url.includes('telegram'))!.body.text).toContain('asked for changes');
  });

  it('turns approval.requested into a message with the amount, the role and a link to the request', async () => {
    const body = quoteBody('approval.requested', { approval_request_id: 'a1b2', state: 'pending', required_role: 'approver', expires_at: '2026-12-18T09:00:00Z', currency: 'EUR', net_total_minor: 320000 });
    const { deps, calls } = mockFetch({ 'api.telegram.org': () => ok({ ok: true }) });
    await handle(await signed(body), baseEnv(new MemoryKv()), deps);
    const text = calls[0]!.body.text as string;
    expect(text).toContain('Approval requested');
    expect(text).toContain('Total: 3 200.00 EUR');
    expect(text).toContain('Needs: approver');
    expect(text).toContain('https://admin.example.com/approvals/a1b2');
  });
});

describe('events the receiver leaves alone', () => {
  it('acknowledges a test event and does nothing', async () => {
    const { deps, calls } = mockFetch({});
    const res = await handle(await signed(quoteBody('webhook.test', { message: 'This is a test event from Osnova CPQ.' })), baseEnv(new MemoryKv()), deps);
    expect(await res.json()).toEqual({ status: 'test acknowledged' });
    expect(calls).toHaveLength(0);
  });

  it('ignores approval.decided (the published example), and an event of the other environment', async () => {
    const { deps, calls } = mockFetch({});
    const decided = exampleText('webhook-event-approval-decided.json').trim();
    expect(await (await handle(await signed(decided), baseEnv(new MemoryKv()), deps)).json()).toEqual({ status: 'ignored: not an event this receiver handles' });
    const testEvent = JSON.stringify({ ...JSON.parse(EVENT), environment: 'test' });
    expect(await (await handle(await signed(testEvent), baseEnv(new MemoryKv()), deps)).json()).toEqual({ status: 'ignored: other environment' });
    expect(calls).toHaveLength(0);
  });

  it('skips a service that is not set up', async () => {
    const { deps, calls } = mockFetch({});
    const res = await handle(await signed(EVENT), baseEnv(new MemoryKv(), { TELEGRAM_BOT_TOKEN: '' }), deps);
    expect(await res.json()).toEqual({ status: 'ignored: Telegram is not set up' });
    expect(calls).toHaveLength(0);
  });
});

describe('KeyCRM', () => {
  const quote = example('quote-canonical.json');
  const issued = () => quoteBody('quote.issued', { quote_id: quote.id, number: quote.number, status: 'issued', currency: 'UAH', total_minor: 1670000 });

  it('writes one order: totals converted from minor units, discounts as fixed amounts, order-level tax, no purchased_price', async () => {
    const { deps, calls } = mockFetch({ '/v1/quotes/': () => ok(quote), '/order': () => ok({ id: 501, grand_total: 20040 }, 201) });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const res = await handle(await signed(issued()), baseEnv(new MemoryKv()), deps);
    expect(await res.json()).toEqual({ status: 'keycrm order created' });
    const post = calls.find((c) => c.url.endsWith('/order'))!;
    expect(post.url).toBe('https://openapi.keycrm.app/v1/order');
    expect((post.init!.headers as Record<string, string>).authorization).toBe('Bearer keycrm-key');
    expect(post.body).toEqual({
      source_id: 7,
      source_uuid: 'Q-2026-00012',
      buyer: { full_name: 'TOV Sontse' },
      manager_comment: 'Osnova quote Q-2026-00012 (revises Q-2026-00011), valid until 2026-12-25\nAddress: Kyiv, Peremohy Ave 10\nAdmin UI: https://admin.example.com/quotes',
      products: [
        { name: 'Kitchen window', price: 16000, discount_amount: 800, quantity: 1, properties: [{ name: 'Profile', value: '5-chamber' }, { name: 'Width', value: '1200 mm' }, { name: 'Quantity', value: '2' }] },
        { name: 'Delivery', price: 1500, discount_amount: 0, quantity: 1, properties: [] },
      ],
      taxes: 3340,
    });
    expect(JSON.stringify(post.body)).not.toMatch(/purchased_price|margin|cost|sku/);
    expect(warn).not.toHaveBeenCalled();
  });

  it('logs a mismatch when KeyCRM\'s total differs from ours, and tells a missing tax apart', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let total: number | string = 20000.5;
    const { deps } = mockFetch({ '/v1/quotes/': () => ok(quote), '/order': () => ok({ id: 502, grand_total: total }, 201) });
    await handle(await signed(issued()), baseEnv(new MemoryKv()), deps);
    expect(JSON.parse(warn.mock.calls[0]![0] as string)).toEqual({ event: 'keycrm_total_mismatch', quote: 'Q-2026-00012', order: 502, ours_minor: 2004000, keycrm_minor: 2000050, currency: 'UAH' });
    total = '16700.00'; // the net total: KeyCRM left the tax out
    await handle(await signed(issued()), baseEnv(new MemoryKv()), deps);
    expect(JSON.parse(warn.mock.calls[1]![0] as string).event).toBe('keycrm_total_excludes_tax');
  });

  it('sends the order discount as a fixed amount and no tax for a seller without VAT', async () => {
    const plain = { ...quote, totals: { ...quote.totals, order_discount_minor: 25000, vat_minor: null, gross_minor: null, net_minor: 1645000 } };
    const { deps, calls } = mockFetch({ '/v1/quotes/': () => ok(plain), '/order': () => ok({ id: 503, grand_total: 16450 }, 201) });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await handle(await signed(issued()), baseEnv(new MemoryKv()), deps);
    const body = calls.find((c) => c.url.endsWith('/order'))!.body;
    expect(body.discount_amount).toBe(250);
    expect('taxes' in body).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });

  it('sends no taxes when the prices include VAT, or the tax would count twice, and names VAT in the comment', async () => {
    // 16000.00 - 800.00 + 1500.00 = 16700.00 as entered; VAT inside at 20% is 16700.00 x 20 / 120 = 2783.33
    const inside = { ...quote, totals: { ...quote.totals, net_minor: 1391667, vat_minor: 278333, gross_minor: 1670000, prices_include_vat: true } };
    const { deps, calls } = mockFetch({ '/v1/quotes/': () => ok(inside), '/order': () => ok({ id: 504, grand_total: 16700 }, 201) });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await handle(await signed(issued()), baseEnv(new MemoryKv()), deps);
    const body = calls.find((c) => c.url.endsWith('/order'))!.body;
    expect('taxes' in body).toBe(false);
    expect(body.products.map((p: { price: number }) => p.price)).toEqual([16000, 1500]);
    expect(body.manager_comment).toContain('\nPrices include VAT: 2\u00a0783.33 UAH\n');
    expect(warn).not.toHaveBeenCalled();
  });

  it('makes a revision a new record, by its own number, and one order per quote across event ids', async () => {
    const kv = new MemoryKv();
    const { deps, calls } = mockFetch({ '/v1/quotes/': () => ok(quote), '/order': () => ok({ id: 504, grand_total: 20040 }, 201) });
    await handle(await signed(issued()), baseEnv(kv), deps);
    await handle(await signed(issued()), baseEnv(kv), deps); // same quote, another event id
    expect(calls.filter((c) => c.url.endsWith('/order'))).toHaveLength(1);
    const revision = { ...quote, id: '9b1f2b3c-4d5e-6f7a-8b9c-0d1e2f3a4b5c', number: 'Q-2026-00013', replaces: 'Q-2026-00012' };
    const second = mockFetch({ '/v1/quotes/': () => ok(revision), '/order': () => ok({ id: 505, grand_total: 20040 }, 201) });
    await handle(await signed(quoteBody('quote.issued', { quote_id: revision.id, number: revision.number })), baseEnv(kv), second.deps);
    expect(second.calls.find((c) => c.url.endsWith('/order'))!.body.source_uuid).toBe('Q-2026-00013');
  });

  it('answers 503 with Retry-After when KeyCRM limits the rate, and lets the retry run', async () => {
    const kv = new MemoryKv();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let limited = true;
    const { deps, calls } = mockFetch({
      '/v1/quotes/': () => ok(quote),
      '/order': () => (limited ? new Response('{}', { status: 429, headers: { 'retry-after': '42' } }) : ok({ id: 506, grand_total: 20040 }, 201)),
    });
    const body = issued();
    const res = await handle(await signed(body), baseEnv(kv), deps);
    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe('42');
    limited = false;
    expect((await handle(await signed(body, { id: JSON.parse(body).id }), baseEnv(kv), deps)).status).toBe(200);
    expect(calls.filter((c) => c.url.endsWith('/order'))).toHaveLength(2);
  });

  it('writes nothing without a CRM configured', async () => {
    const { deps, calls } = mockFetch({});
    const res = await handle(await signed(issued()), baseEnv(new MemoryKv(), { KEYCRM_API_KEY: '', SALESDRIVE_API_KEY: '', SALESDRIVE_API_URL: '' }), deps);
    expect(await res.json()).toEqual({ status: 'ignored: no CRM is set up' });
    expect(calls).toHaveLength(0);
  });
});

describe('SalesDrive', () => {
  const quote = example('quote-canonical.json');
  const issued = () => quoteBody('quote.issued', { quote_id: quote.id, number: quote.number, status: 'issued', currency: 'UAH', total_minor: 1670000 });
  const sdUrl = 'https://demo.salesdrive.me/api/orders';
  const sdKey = 'sd-secret-api-key-123';
  const sdEnv = (kv: MemoryKv, extra: Record<string, string> = {}) =>
    baseEnv(kv, { KEYCRM_API_KEY: '', KEYCRM_SOURCE_ID: '', SALESDRIVE_API_URL: sdUrl, SALESDRIVE_API_KEY: sdKey, ...extra });

  it('writes one order: fixed discounts, separate order and VAT lines, X-Api-Key header, no cost or margin fields', async () => {
    const { deps, calls } = mockFetch({
      '/v1/quotes/': () => ok(quote),
      'salesdrive.me/api/orders': () => ok({ success: true, data: { orderId: 901, paymentAmount: 20040 } }, 201),
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const res = await handle(await signed(issued()), sdEnv(new MemoryKv()), deps);
    expect(await res.json()).toEqual({ status: 'salesdrive order created' });
    const post = calls.find((c) => c.url.includes('salesdrive.me'))!;
    expect(post.url).toBe(sdUrl);
    expect((post.init!.headers as Record<string, string>)['x-api-key']).toBe(sdKey);
    expect(post.body).toEqual({
      getResultData: 1,
      externalId: 'Q-2026-00012',
      fName: 'TOV Sontse',
      comment: 'Osnova quote Q-2026-00012 (revises Q-2026-00011), valid until 2026-12-25\nAddress: Kyiv, Peremohy Ave 10\nAdmin UI: https://admin.example.com/quotes',
      products: [
        { name: 'Kitchen window', price: 16000, discount: 800, amount: 1, description: 'Profile: 5-chamber; Width: 1200 mm; Quantity: 2' },
        { name: 'Delivery', price: 1500, discount: 0, amount: 1 },
        { name: 'VAT', price: 3340, discount: 0, amount: 1 },
      ],
    });
    expect(JSON.stringify(post.body)).not.toMatch(/costPrice|purchased_price|margin|"cost"|"sku"/);
    expect(warn).not.toHaveBeenCalled();
  });

  it('sends order-level fixed discount and omits VAT line for a seller without VAT', async () => {
    const plain = { ...quote, totals: { ...quote.totals, order_discount_minor: 25000, vat_minor: null, gross_minor: null, net_minor: 1645000 } };
    const { deps, calls } = mockFetch({
      '/v1/quotes/': () => ok(plain),
      'salesdrive.me/api/orders': () => ok({ success: true, data: { orderId: 902, paymentAmount: 16450 } }, 201),
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await handle(await signed(issued()), sdEnv(new MemoryKv()), deps);
    const body = calls.find((c) => c.url.includes('salesdrive.me'))!.body;
    expect(body.discount).toBe(250);
    expect(body.products.some((p: { name: string }) => p.name === 'VAT')).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });

  it('omits the VAT line when the prices include VAT, or the tax would count twice, and names VAT in the comment', async () => {
    const inside = { ...quote, totals: { ...quote.totals, net_minor: 1391667, vat_minor: 278333, gross_minor: 1670000, prices_include_vat: true } };
    const { deps, calls } = mockFetch({
      '/v1/quotes/': () => ok(inside),
      'salesdrive.me/api/orders': () => ok({ success: true, data: { orderId: 903, paymentAmount: 16700 } }, 201),
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await handle(await signed(issued()), sdEnv(new MemoryKv(), { LANGUAGE: 'uk' }), deps);
    const body = calls.find((c) => c.url.includes('salesdrive.me'))!.body;
    expect(body.products.map((p: { price: number }) => p.price)).toEqual([16000, 1500]);
    expect(body.comment).toContain('\nЦіни з ПДВ, у тому числі ПДВ: 2\u00a0783.33 UAH\n');
    expect(warn).not.toHaveBeenCalled();
  });

  it('logs salesdrive_total_mismatch when returned paymentAmount differs from the quote total', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { deps } = mockFetch({
      '/v1/quotes/': () => ok(quote),
      'salesdrive.me/api/orders': () => ok({ success: true, data: { orderId: 903, paymentAmount: '19900.00' } }, 201),
    });
    await handle(await signed(issued()), sdEnv(new MemoryKv()), deps);
    expect(JSON.parse(warn.mock.calls[0]![0] as string)).toEqual({
      event: 'salesdrive_total_mismatch',
      quote: 'Q-2026-00012',
      order: 903,
      ours_minor: 2004000,
      salesdrive_minor: 1990000,
      currency: 'UAH',
    });
  });

  it('deduplicates by quote number across event ids and sends revisions as new records', async () => {
    const kv = new MemoryKv();
    const { deps, calls } = mockFetch({
      '/v1/quotes/': () => ok(quote),
      'salesdrive.me/api/orders': () => ok({ success: true, data: { orderId: 904, paymentAmount: 20040 } }, 201),
    });
    await handle(await signed(issued()), sdEnv(kv), deps);
    const dup = await handle(await signed(issued()), sdEnv(kv), deps);
    expect(await dup.json()).toEqual({ status: 'duplicate order' });
    expect(calls.filter((c) => c.url.includes('salesdrive.me'))).toHaveLength(1);

    const revision = { ...quote, id: '9b1f2b3c-4d5e-6f7a-8b9c-0d1e2f3a4b5c', number: 'Q-2026-00013', replaces: 'Q-2026-00012' };
    const second = mockFetch({
      '/v1/quotes/': () => ok(revision),
      'salesdrive.me/api/orders': () => ok({ success: true, data: { orderId: 905, paymentAmount: 20040 } }, 201),
    });
    await handle(await signed(quoteBody('quote.issued', { quote_id: revision.id, number: revision.number })), sdEnv(kv), second.deps);
    expect(second.calls.find((c) => c.url.includes('salesdrive.me'))!.body.externalId).toBe('Q-2026-00013');
  });

  it('answers 503 with Retry-After on 429, never logs SALESDRIVE_API_KEY, and succeeds on retry', async () => {
    const kv = new MemoryKv();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    let limited = true;
    const { deps, calls } = mockFetch({
      '/v1/quotes/': () => ok(quote),
      'salesdrive.me/api/orders': () =>
        limited ? new Response('{}', { status: 429, headers: { 'retry-after': '15' } }) : ok({ success: true, data: { orderId: 906, paymentAmount: 20040 } }, 201),
    });
    const body = issued();
    const res = await handle(await signed(body), sdEnv(kv), deps);
    expect(res.status).toBe(503);
    expect(res.headers.get('retry-after')).toBe('15');
    expect(JSON.stringify(errors.mock.calls)).not.toContain(sdKey);
    limited = false;
    const retry = await handle(await signed(body, { id: JSON.parse(body).id }), sdEnv(kv), deps);
    expect(retry.status).toBe(200);
    expect(await retry.json()).toEqual({ status: 'salesdrive order created' });
    expect(calls.filter((c) => c.url.includes('salesdrive.me'))).toHaveLength(2);
  });

  it('skips SalesDrive cleanly when SALESDRIVE_* vars are unset even when KeyCRM is enabled', async () => {
    const { deps, calls } = mockFetch({
      '/v1/quotes/': () => ok(quote),
      '/order': () => ok({ id: 507, grand_total: 20040 }, 201),
    });
    const res = await handle(await signed(issued()), baseEnv(new MemoryKv()), deps);
    expect(await res.json()).toEqual({ status: 'keycrm order created' });
    expect(calls.some((c) => c.url.includes('salesdrive.me'))).toBe(false);
  });

  it('reads the quote once when both CRMs are enabled and skips KeyCRM on retry after SalesDrive 429', async () => {
    const kv = new MemoryKv();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let sdLimited = true;
    const { deps, calls } = mockFetch({
      '/v1/quotes/': () => ok(quote),
      '/v1/order': () => ok({ id: 508, grand_total: 20040 }, 201),
      'salesdrive.me/api/orders': () =>
        sdLimited ? new Response('{}', { status: 429, headers: { 'retry-after': '10' } }) : ok({ success: true, data: { orderId: 907, paymentAmount: 20040 } }, 201),
    });
    const body = issued();
    const bothEnv = baseEnv(kv, { SALESDRIVE_API_URL: sdUrl, SALESDRIVE_API_KEY: sdKey });
    const first = await handle(await signed(body), bothEnv, deps);
    expect(first.status).toBe(503);
    expect(calls.filter((c) => c.url.includes('/v1/quotes/'))).toHaveLength(1);
    expect(calls.filter((c) => c.url.endsWith('/order'))).toHaveLength(1);
    expect(calls.filter((c) => c.url.includes('salesdrive.me'))).toHaveLength(1);

    sdLimited = false;
    const retry = await handle(await signed(body, { id: JSON.parse(body).id }), bothEnv, deps);
    expect(retry.status).toBe(200);
    expect(await retry.json()).toEqual({ status: 'salesdrive order created' });
    // KeyCRM already succeeded before the retry, so it is not sent a second time
    expect(calls.filter((c) => c.url.endsWith('/order'))).toHaveLength(1);
    expect(calls.filter((c) => c.url.includes('salesdrive.me'))).toHaveLength(2);
  });
});
