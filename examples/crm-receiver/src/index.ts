// SPDX-License-Identifier: Apache-2.0
// The Worker entry exports only the default handler (workerd refuses other named exports).
import { runDigest } from './digest';
import type { Deps, Env } from './env';
import { handle } from './handler';

const deps: Deps = { fetch: (input, init) => fetch(input, init), nowSecs: () => Math.floor(Date.now() / 1000) };

export default {
  fetch: (request: Request, env: Env): Promise<Response> => handle(request, env, deps),
  // Only a cron trigger calls this, and wrangler.jsonc has none until you add one.
  scheduled: async (event: { scheduledTime: number }, env: Env): Promise<void> => {
    console.log(JSON.stringify({ t: 'digest', result: await runDigest(env, deps, event.scheduledTime) }));
  },
};
