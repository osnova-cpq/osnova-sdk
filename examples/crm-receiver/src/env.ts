// SPDX-License-Identifier: Apache-2.0
/** The part of Cloudflare's KVNamespace the receiver uses (structurally the real one). */
export interface Kv {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

/** Bindings, variables and secrets of the Worker (see wrangler.jsonc). Everything optional is a feature you may leave off. */
export interface Env {
  DEDUPE: Kv;
  OSNOVA_WEBHOOK_SECRET: string;
  OSNOVA_SECRET_KEY: string;
  QUOTE_API_URL: string;
  OSNOVA_ENVIRONMENT?: string;
  LANGUAGE?: string;
  ADMIN_UI_URL?: string;
  /** The daily digest lists unopened quotes that expire within this many days (0 to 365, default 7). */
  FOLLOW_UP_DAYS?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  KEYCRM_API_KEY?: string;
  KEYCRM_SOURCE_ID?: string;
  KEYCRM_API_URL?: string;
  SALESDRIVE_API_KEY?: string;
  SALESDRIVE_API_URL?: string;
}

/** What the handler needs from the platform; tests pass a mocked fetch and a fixed clock. */
export interface Deps {
  fetch: typeof fetch;
  nowSecs: () => number;
}

export type Lang = 'en' | 'uk';
