// SPDX-License-Identifier: Apache-2.0
// Static fixture fetch adapter for offline preview and unit tests.
// It returns sample/catalog.json and sample/evaluate-reply.json verbatim:
// zero pricing, compatibility, or validation logic runs in TypeScript.
import type { CatalogDocument, EvaluateResponse } from '@osnova-cpq/client'
import sampleCatalog from '../sample/catalog.json' with { type: 'json' }
import sampleReply from '../sample/evaluate-reply.json' with { type: 'json' }

export const SAMPLE_CATALOG_ID = 'e5000000-0000-4000-8000-0000000000c1'
export const SAMPLE_RULESET_VERSION = sampleReply.ruleset_version

export interface SampleFetchOptions {
  catalog?: CatalogDocument
  reply?: EvaluateResponse
  onEvaluate?: (body: unknown) => void
}

const json = (data: unknown): Response =>
  new Response(JSON.stringify(data), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })

/** Returns a fetch implementation serving static sample catalog and evaluation reply fixtures. */
export function createSampleFetch(options: SampleFetchOptions = {}): typeof fetch {
  const catalog = options.catalog ?? (sampleCatalog as unknown as CatalogDocument)
  const reply = options.reply ?? (sampleReply as unknown as EvaluateResponse)

  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url)
    const path = url.pathname

    if (path.startsWith('/v1/catalog/current/')) {
      return json({
        catalog_id: SAMPLE_CATALOG_ID,
        version: SAMPLE_RULESET_VERSION,
        published_at: '2026-12-21T00:00:00Z',
      })
    }

    if (path.startsWith('/v1/catalog/')) {
      return json(catalog)
    }

    if (path === '/v1/evaluate' && (init?.method ?? 'GET').toUpperCase() === 'POST') {
      if (options.onEvaluate && typeof init?.body === 'string') {
        options.onEvaluate(JSON.parse(init.body) as unknown)
      }
      return json(reply)
    }

    return new Response(JSON.stringify({ error: 'NOT_FOUND' }), {
      status: 404,
      headers: { 'content-type': 'application/json' },
    })
  }
}
