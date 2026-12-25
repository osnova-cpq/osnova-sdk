import { describe, expect, it, vi } from 'vitest'
import React, { StrictMode } from 'react'
import { renderHook, act, waitFor } from '@testing-library/react'
import sampleDoc from '../../api-types/examples/catalog-document.json' with { type: 'json' }
import sampleValidReply from '../../api-types/examples/evaluate-valid-multi.json' with { type: 'json' }
import { createOsnova, type OsnovaClient } from '@osnova-cpq/client'
import { parseLink } from '@osnova-cpq/client/link'
import numbersDoc from '../../api-types/examples/catalog-document-numbers.json' with { type: 'json' }
import { useConfigurator } from '../src/useConfigurator'

describe('useConfigurator (T026)', () => {
  function createMockClient(): OsnovaClient {
    const mockFetch = vi.fn().mockImplementation((url: string) => {
      const u = String(url)
      if (u.includes('/v1/catalog/current/')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              v: 1,
              catalog_id: 'c0000000-0000-0000-0000-000000000001',
              version: 'rv-test-1',
              published_at: '2026-11-10T00:00:00Z',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
        )
      }
      if (u.includes('/v1/catalog/rv-test-1')) {
        return Promise.resolve(
          new Response(JSON.stringify(sampleDoc), {
            status: 200,
            headers: { 'content-type': 'application/json', etag: '"rv-test-1"' },
          }),
        )
      }
      if (u.includes('/v1/evaluate')) {
        return Promise.resolve(
          new Response(JSON.stringify(sampleValidReply), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        )
      }
      return Promise.reject(new Error(`Unhandled URL: ${u}`))
    })

    return createOsnova({
      edgeUrl: 'http://127.0.0.1:8787',
      assetBaseUrl: 'http://127.0.0.1:8789',
      fetch: mockFetch,
    })
  }

  it('initializes catalog and session and provides server-evaluated configuration', async () => {
    const client = createMockClient()

    const { result } = renderHook(() =>
      useConfigurator(client, {
        catalogId: 'c0000000-0000-0000-0000-000000000001',
        region: 'EU',
        currency: 'EUR',
      }),
    )

    // Initial state before fetch resolves
    expect(result.current.configuration).toBeNull()
    expect(result.current.isEvaluating).toBe(true)
    expect(result.current.error).toBeNull()

    // Wait for evaluation to finish
    await waitFor(() => {
      expect(result.current.configuration).not.toBeNull()
    })

    expect(result.current.isEvaluating).toBe(false)
    expect(result.current.configuration?.status).toBe('valid')
    expect(result.current.session).not.toBeNull()
  })

  it('tracks optimistic pending answers immediately', async () => {
    const client = createMockClient()

    const { result } = renderHook(() =>
      useConfigurator(client, {
        catalogId: 'c0000000-0000-0000-0000-000000000001',
        region: 'EU',
        currency: 'EUR',
      }),
    )

    await waitFor(() => {
      expect(result.current.configuration).not.toBeNull()
    })

    act(() => {
      result.current.answer({ frame: 'carbon' })
    })

    // Immediately shows pending
    expect(result.current.pending['frame']).toBe('carbon')
    expect(result.current.isEvaluating).toBe(true)

    await waitFor(() => {
      expect(result.current.isEvaluating).toBe(false)
    })
  })

  it('handles unanswer, finish, unfinish and reset', async () => {
    const client = createMockClient()

    const { result } = renderHook(() =>
      useConfigurator(client, {
        catalogId: 'c0000000-0000-0000-0000-000000000001',
        region: 'EU',
        currency: 'EUR',
      }),
    )

    await waitFor(() => {
      expect(result.current.configuration).not.toBeNull()
    })

    act(() => {
      result.current.answer({ frame: 'carbon' })
    })
    expect(result.current.pending['frame']).toBe('carbon')

    act(() => {
      result.current.unanswer('frame')
    })
    expect(result.current.pending['frame']).toBeUndefined()

    act(() => {
      result.current.finish('frame')
    })

    act(() => {
      result.current.unfinish('frame')
    })

    act(() => {
      result.current.reset()
    })
    expect(Object.keys(result.current.pending)).toHaveLength(0)

    await waitFor(() => {
      expect(result.current.isEvaluating).toBe(false)
    })
  })

  it('protects against React 18 StrictMode double-mounting', async () => {
    const client = createMockClient()

    const { result } = renderHook(
      () =>
        useConfigurator(client, {
          catalogId: 'c0000000-0000-0000-0000-000000000001',
          region: 'EU',
          currency: 'EUR',
        }),
      {
        wrapper: ({ children }) => <StrictMode>{children}</StrictMode>,
      },
    )

    await waitFor(() => {
      expect(result.current.configuration).not.toBeNull()
    })

    expect(result.current.error).toBeNull()
    expect(result.current.configuration?.status).toBe('valid')
  })

  it('passes want: ["domains", "price_trace"] through to Session', async () => {
    const evalBodies: unknown[] = []
    const mockFetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      const u = String(url)
      if (u.includes('/v1/catalog/current/')) {
        return new Response(
          JSON.stringify({
            v: 1,
            catalog_id: 'c0000000-0000-0000-0000-000000000001',
            version: 'rv-test-1',
            published_at: '2026-11-10T00:00:00Z',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      if (u.includes('/v1/catalog/rv-test-1')) {
        return new Response(JSON.stringify(sampleDoc), {
          status: 200,
          headers: { 'content-type': 'application/json', etag: '"rv-test-1"' },
        })
      }
      if (u.includes('/v1/evaluate')) {
        evalBodies.push(JSON.parse(String(init?.body ?? '{}')))
        return new Response(JSON.stringify(sampleValidReply), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      throw new Error(`Unhandled URL: ${u}`)
    })

    const client = createOsnova({
      edgeUrl: 'http://127.0.0.1:8787',
      assetBaseUrl: 'http://127.0.0.1:8789',
      fetch: mockFetch,
    })

    const { result } = renderHook(() =>
      useConfigurator(client, {
        catalogId: 'c0000000-0000-0000-0000-000000000001',
        region: 'EU',
        currency: 'EUR',
        want: ['domains', 'price_trace'],
      }),
    )

    await waitFor(() => {
      expect(result.current.configuration).not.toBeNull()
    })

    expect(evalBodies).toHaveLength(1)
    expect((evalBodies[0] as { want?: string[] }).want).toEqual(['domains', 'price_trace'])
  })

  it('clears an answer from pending once its reply arrived, and clears a past error', async () => {
    const client = createMockClient()
    const { result } = renderHook(() =>
      useConfigurator(client, { catalogId: 'c0000000-0000-0000-0000-000000000001', region: 'EU', currency: 'EUR' }),
    )
    await waitFor(() => expect(result.current.configuration).not.toBeNull())
    act(() => {
      result.current.answer({ size: 'large' })
    })
    expect(result.current.pending).toEqual({ size: 'large' })
    await waitFor(() => expect(result.current.isEvaluating).toBe(false))
    expect(result.current.pending).toEqual({})
    expect(result.current.error).toBeNull()
  })

  it('sends answers given before the session is ready with its first request', async () => {
    const bodies: Array<{ selections?: unknown[] }> = []
    const base = createMockClient()
    const client = { ...base, catalog: base.catalog } as OsnovaClient
    const orig = base.transport.post.bind(base.transport)
    base.transport.post = (async (path: string, body: unknown, opts?: unknown) => {
      if (path === '/v1/evaluate') bodies.push(body as { selections?: unknown[] })
      return orig(path, body as never, opts as never)
    }) as typeof base.transport.post
    const { result } = renderHook(() =>
      useConfigurator(client, { catalogId: 'c0000000-0000-0000-0000-000000000001', region: 'EU', currency: 'EUR' }),
    )
    act(() => {
      result.current.answer({ size: 'large' })
    })
    expect(result.current.pending).toEqual({ size: 'large' })
    await waitFor(() => expect(result.current.configuration).not.toBeNull())
    await waitFor(() => expect(result.current.pending).toEqual({}))
    expect(bodies.length).toBe(1)
    expect(bodies[0]!.selections).toEqual([[0, 1]])
  })

  it('makes a new session when want changes', async () => {
    const client = createMockClient()
    const { result, rerender } = renderHook(
      ({ want }: { want: Array<'domains' | 'price'> }) =>
        useConfigurator(client, { catalogId: 'c0000000-0000-0000-0000-000000000001', region: 'EU', currency: 'EUR', want }),
      { initialProps: { want: ['domains'] as Array<'domains' | 'price'> } },
    )
    await waitFor(() => expect(result.current.session).not.toBeNull())
    const first = result.current.session
    rerender({ want: ['domains', 'price'] })
    await waitFor(() => expect(result.current.session).not.toBe(first))
    await waitFor(() => expect(result.current.configuration).not.toBeNull())
  })
})

describe('useConfigurator with a link', () => {
  const VERSION = '9f2c4e1ab07d3c58e61f0a2b4d7c9e13'
  const CATALOG = 'c0000000-0000-0000-0000-000000000001'
  const base = { catalogId: CATALOG, region: 'EU', currency: 'EUR' }
  const doc = { ...numbersDoc, regions: [{ code: 'EU' }, { code: 'UA' }], currencies: [{ code: 'EUR', decimals: 2 }, { code: 'UAH', decimals: 2 }] }

  function linkClient() {
    const urls: string[] = []
    const bodies: Array<Record<string, any>> = []
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
    const client = createOsnova({
      edgeUrl: 'http://127.0.0.1:8787',
      fetch: vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
        const u = String(url)
        urls.push(u)
        if (u.includes('/v1/evaluate')) {
          bodies.push(JSON.parse(String(init?.body)))
          return json({ v: 1, ruleset_version: VERSION, status: 'valid', complete: false, can_finalize: false, domains: [], defaults_applied: [], notices: { entries: [], truncated: false } })
        }
        if (u.includes('/v1/catalog/current/')) return json({ v: 1, catalog_id: CATALOG, version: VERSION, published_at: '2026-11-10T00:00:00Z' })
        return json(doc)
      }),
    })
    return { client, urls, bodies }
  }

  it('seeds version, choices, numbers, finished sets, currency, region and defaults in one evaluation', async () => {
    const { client, urls, bodies } = linkClient()
    const link = parseLink(`v=${VERSION}&s=0.1,2.4,2.5&fin=2&n=0.250&cur=UAH&reg=UA&d=1`).state
    const { result } = renderHook(() => useConfigurator(client, { ...base, link }))
    await waitFor(() => expect(result.current.configuration).not.toBeNull())

    expect(urls.some((u) => u.includes('/v1/catalog/current/'))).toBe(false)
    expect(urls[0]).toContain(`/v1/catalog/${VERSION}`)
    expect(bodies).toHaveLength(1)
    expect(bodies[0]).toMatchObject({
      ruleset_version: VERSION,
      context: { region: 'UA', currency: 'UAH' },
      selections: [[0, 1], [2, 4], [2, 5]],
      finished: [2],
      numbers: [[0, 250]],
      apply_defaults: false,
    })
  })

  it('drops what the catalog does not know, and keeps the options for an unknown currency or region', async () => {
    const { client, bodies } = linkClient()
    // option 2 belongs to another feature; feature 9, option 99 and number 60 do not exist; 0 is not a multiple choice
    const link = parseLink('s=0.2,9.1,0.99,1.3&fin=0,9&n=60.1&cur=USD&reg=ZZ').state
    const { result } = renderHook(() => useConfigurator(client, { ...base, link }))
    await waitFor(() => expect(result.current.configuration).not.toBeNull())

    expect(result.current.error).toBeNull()
    expect(bodies[0]).toMatchObject({ context: { region: 'EU', currency: 'EUR' }, selections: [[1, 3]] })
    expect(bodies[0]).not.toHaveProperty('finished')
    expect(bodies[0]).not.toHaveProperty('numbers')
    expect(bodies[0]).not.toHaveProperty('apply_defaults')
  })

  it('keeps the session for an equal link parsed again, and makes a new one when the answers change', async () => {
    const { client, bodies } = linkClient()
    const { result, rerender } = renderHook(
      ({ search }: { search: string }) => useConfigurator(client, { ...base, link: parseLink(search).state }),
      { initialProps: { search: 's=0.0' } },
    )
    await waitFor(() => expect(result.current.configuration).not.toBeNull())
    const first = result.current.session

    rerender({ search: 's=0.0' })
    rerender({ search: 's=0.0&st=review' })
    expect(result.current.session).toBe(first)
    expect(bodies).toHaveLength(1)

    rerender({ search: 's=0.1' })
    await waitFor(() => expect(bodies).toHaveLength(2))
    await waitFor(() => expect(result.current.configuration).not.toBeNull())
    expect(result.current.session).not.toBe(first)
    expect(bodies[1]!['selections']).toEqual([[0, 1]])
  })

  it('seeds once under StrictMode', async () => {
    const { client, bodies } = linkClient()
    const { result } = renderHook(() => useConfigurator(client, { ...base, link: parseLink('s=0.1').state }), {
      wrapper: ({ children }) => <StrictMode>{children}</StrictMode>,
    })
    await waitFor(() => expect(result.current.configuration).not.toBeNull())
    expect(result.current.error).toBeNull()
    expect(bodies).toHaveLength(1)
    expect(bodies[0]!['selections']).toEqual([[0, 1]])
  })
})

describe('answers around a change of session and a failure', () => {
  const ID = 'c0000000-0000-0000-0000-000000000001'
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
  function setup(o: { catalog?: () => Promise<void>; evaluate?: () => Response } = {}) {
    const bodies: any[] = []
    const fetch = vi.fn(async (url: any, init?: RequestInit) => {
      const u = String(url)
      if (u.includes('/current/')) {
        await o.catalog?.()
        return json({ v: 1, catalog_id: ID, version: 'rv-test-1' })
      }
      if (u.includes('/v1/evaluate')) {
        bodies.push(JSON.parse(String(init?.body)))
        return o.evaluate?.() ?? json(sampleValidReply)
      }
      return json(sampleDoc)
    })
    return { bodies, client: createOsnova({ baseUrl: 'http://e.test', fetch: fetch as any, retry: { maxRetries: 0 } }) }
  }

  it('an answer given while a new session is on its way reaches that session', async () => {
    let gate: Promise<void> | undefined
    const { client, bodies } = setup({ catalog: async () => gate })
    const { result, rerender } = renderHook(({ quantity }) => useConfigurator(client, { catalogId: ID, region: 'EU', currency: 'EUR', quantity }), { initialProps: { quantity: 1 } })
    await waitFor(() => expect(result.current.configuration).not.toBeNull())
    let open = () => {}
    gate = new Promise((r) => (open = r))
    rerender({ quantity: 2 })
    expect(result.current.session).toBeNull()
    act(() => result.current.answer({ size: 'small' }))
    await act(async () => open())
    await waitFor(() => expect(bodies.at(-1)).toMatchObject({ quantity: 2, selections: [[0, 0]] }))
  })

  it('an answer after a failed load does not look like work in progress', async () => {
    const { client } = setup({ catalog: async () => { throw new Error('down') } })
    const { result } = renderHook(() => useConfigurator(client, { catalogId: ID, region: 'EU', currency: 'EUR' }))
    await waitFor(() => expect(result.current.error).not.toBeNull())
    act(() => result.current.answer({ size: 'small' }))
    expect(result.current.isEvaluating).toBe(false)
    act(() => result.current.finish('extras'))
    expect(result.current.isEvaluating).toBe(false)
  })

  it('early answers leave pending when the first evaluation is refused', async () => {
    const { client } = setup({ evaluate: () => json({ error: 'INTERNAL' }, 500) })
    const { result } = renderHook(() => useConfigurator(client, { catalogId: ID, region: 'EU', currency: 'EUR' }))
    act(() => result.current.answer({ size: 'small' }))
    await waitFor(() => expect(result.current.error).not.toBeNull())
    expect(result.current.pending).toEqual({})
  })
})
