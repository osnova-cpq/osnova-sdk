// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { webhookSignature } from '@osnova-cpq/api-types';
import type { Deps, Env, Kv } from '../src/env';

const EXAMPLES = resolve(__dirname, '../../../packages/api-types/examples');
export const example = <T = Record<string, any>>(name: string): T => JSON.parse(readFileSync(resolve(EXAMPLES, name), 'utf8')) as T;
export const exampleText = (name: string): string => readFileSync(resolve(EXAMPLES, name), 'utf8');

export class MemoryKv implements Kv {
  readonly map = new Map<string, string>();
  async get(key: string) { return this.map.get(key) ?? null; }
  async put(key: string, value: string) { this.map.set(key, value); }
  async delete(key: string) { this.map.delete(key); }
}

export const SECRET = 'whsec_Wx9sDj1SSo6aPC8OfYobRMD/7gARIjNEVWZ3iJmqu8w=';
export const NOW = 1_796_811_330; // the timestamp of packages/api-types/examples/webhook-signature.json
export const TOKEN = 'bot-token-123:ABC';

export const baseEnv = (kv: Kv, extra: Partial<Env> = {}): Env => ({
  DEDUPE: kv,
  OSNOVA_WEBHOOK_SECRET: SECRET,
  OSNOVA_SECRET_KEY: 'osn_sk_live_test',
  QUOTE_API_URL: 'https://quotes.example.com',
  LANGUAGE: 'en',
  ADMIN_UI_URL: 'https://admin.example.com',
  TELEGRAM_BOT_TOKEN: TOKEN,
  TELEGRAM_CHAT_ID: '-1001',
  KEYCRM_API_KEY: 'keycrm-key',
  KEYCRM_SOURCE_ID: '7',
  ...extra,
});

export interface Call { url: string; init: RequestInit | undefined; body: any }
/** A mocked fetch: records every call and answers by the address (the first matching fragment). */
export function mockFetch(routes: Record<string, () => Response>): { deps: Deps; calls: Call[] } {
  const calls: Call[] = [];
  const deps: Deps = {
    nowSecs: () => NOW,
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined });
      const key = Object.keys(routes).find((k) => url.includes(k));
      if (!key) return new Response('{}', { status: 404 });
      return routes[key]!();
    }) as typeof fetch,
  };
  return { deps, calls };
}

/** A request signed as Osnova signs it (api-types' own helper), id taken from the body. */
export async function signed(body: string, opts: { timestamp?: number; secret?: string; id?: string; signature?: string } = {}): Promise<Request> {
  const id = opts.id ?? (JSON.parse(body) as { id: string }).id;
  const timestamp = opts.timestamp ?? NOW;
  const signature = opts.signature ?? (await webhookSignature(opts.secret ?? SECRET, id, timestamp, body));
  return new Request('https://receiver.example.com/', {
    method: 'POST',
    headers: {
      'webhook-id': id,
      'webhook-timestamp': String(timestamp),
      'webhook-signature': signature,
      'content-type': 'application/json',
    },
    body,
  });
}

export const ok = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
