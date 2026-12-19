#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Runs the Worker in workerd (`wrangler dev`, local KV) and sends it two events signed the way Osnova signs them: a test event and a
// quote request. It checks the answers, a repeated id and a bad signature. No Osnova stack, no Telegram, no KeyCRM is needed:
// those services are not set up in this run, so the receiver acknowledges and does nothing else.
//   node scripts/smoke.mjs [port]
import { spawn } from 'node:child_process';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';

const port = Number(process.argv[2] ?? 8799);
const rawSecret = randomBytes(32);
const secret = `whsec_${rawSecret.toString('base64')}`;
const url = `http://127.0.0.1:${port}/`;

const dev = spawn('npx', ['wrangler', 'dev', '--port', String(port), '--var', `OSNOVA_WEBHOOK_SECRET:${secret}`, '--var', 'OSNOVA_SECRET_KEY:osn_sk_smoke', '--var', 'QUOTE_API_URL:http://127.0.0.1:9'], { stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
dev.stdout.on('data', (c) => { log += c; });
dev.stderr.on('data', (c) => { log += c; });
const stop = () => dev.kill('SIGTERM');
process.on('exit', stop);

function event(type, data) {
  return JSON.stringify({ id: randomUUID(), type, environment: 'live', created_at: new Date().toISOString(), data });
}
async function post(body, { id = JSON.parse(body).id, timestamp = Math.floor(Date.now() / 1000), signature } = {}) {
  const sig = signature ?? `v1,${createHmac('sha256', rawSecret).update(`${id}.${timestamp}.${body}`).digest('base64')}`;
  const res = await fetch(url, { method: 'POST', headers: { 'webhook-id': id, 'webhook-timestamp': String(timestamp), 'webhook-signature': sig, 'content-type': 'application/json' }, body });
  return { status: res.status, json: await res.json() };
}
const expect = (cond, what, got) => {
  if (!cond) { console.error(`FAIL ${what}: ${JSON.stringify(got)}\n${log.slice(-1500)}`); stop(); process.exit(1); }
  console.log(`PASS ${what}`);
};

try {
  for (let i = 0; i < 120 && !/Ready on/.test(log); i += 1) await new Promise((r) => setTimeout(r, 500));
  expect(/Ready on/.test(log), 'wrangler dev is ready', null);
  const test = event('webhook.test', { message: 'This is a test event from Osnova CPQ.' });
  const a = await post(test);
  expect(a.status === 200 && a.json.status === 'test acknowledged', 'a signed test event is acknowledged', a);
  const request = event('quote_request.created', { request_id: randomUUID(), status: 'new', currency: 'UAH', total_minor: 1250000 });
  const b = await post(request);
  expect(b.status === 200 && b.json.status === 'ignored: Telegram is not set up', 'a quote request is acknowledged (Telegram is not set up here)', b);
  const c = await post(request);
  expect(c.status === 200 && c.json.status === 'duplicate', 'the same event id is a duplicate', c);
  const d = await post(event('webhook.test', {}), { signature: 'v1,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' });
  expect(d.status === 400 && d.json.error === 'BAD_SIGNATURE', 'a bad signature is refused', d);
  const e = await post(event('webhook.test', {}), { timestamp: Math.floor(Date.now() / 1000) - 600 });
  expect(e.status === 400 && e.json.error === 'STALE_TIMESTAMP', 'a ten-minute-old message is refused', e);
  console.log('PASS the receiver runs in workerd');
} finally {
  stop();
}
