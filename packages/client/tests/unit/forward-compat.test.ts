// Rule 109 & v1 compatibility contract: @osnova-cpq/client tolerates unknown reply fields
// and unknown open-enum values (reason codes, notice severities, error codes, price line kinds).
import { describe, expect, it, vi } from 'vitest'
import sampleDoc from '../../../api-types/examples/catalog-document.json' with { type: 'json' }
import {
  Catalog,
  ContractError,
  HttpError,
  OsnovaError,
  Session,
  Transport,
  messageFor,
} from '../../src/index'
import {
  parseCatalogDocument,
  parseErrorResponse,
  parseEvaluateResponse,
} from '../../src/validate'

const RV = '0123456789abcdef0123456789abcdef'
const ASSET_BASE = 'http://127.0.0.1:8789'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })

describe('forward compatibility contract (Rule 109)', () => {
  it('tolerates unknown reply fields and unknown reason, severity, and price line kind through Session + Transport', async () => {
    const doc = structuredClone(sampleDoc) as any // eslint-disable-line @typescript-eslint/no-explicit-any
    doc.future_doc_field = { nested: true }
    doc.price_lines[0].kind = 'FUTURE_LINE_KIND'
    doc.price_lines[0].future_line_meta = 'v2'
    expect(parseCatalogDocument(doc).ok).toBe(true)

    const wireReply = {
      v: 1,
      ruleset_version: RV,
      status: 'valid',
      complete: true,
      can_finalize: true,
      domains: [[0, [0]], [1, [2]], [2, [4]], [3, [7]]],
      chosen: [[0, [0]], [1, [2]]],
      defaults_applied: [],
      notices: {
        entries: [{ rule: 1, severity: 'FUTURE_SEVERITY', future_notice_field: 42 }],
        truncated: false,
        future_notices_meta: 'ok',
      },
      nested: [],
      price: {
        currency: 'EUR',
        total: 125000,
        lines: [[0, 125000]],
        recurring: [],
        detail: [{ node: 0, kind: 'FUTURE_DETAIL_KIND', future_step: 3 }],
        trace: {
          entries: [
            { node: 0, kind: 'FUTURE_TRACE_KIND', line: true, amount: 125000, cause: { always: true }, extra: 1 },
          ],
          total: { of: [0], floored: false, truncated: false },
          truncated: false,
          future_trace_field: true,
        },
        future_price_field: 'ignored',
      },
      why: {
        entries: [
          {
            feature: 0,
            option: 1,
            reason: 'FUTURE_REASON_CODE',
            by_feature: 1,
            by_option: 2,
            rule: 0,
            future_reason_field: 'extra',
          },
        ],
        truncated: false,
        future_why_field: [],
      },
      future_top_level: { added_in: '1.next' },
    }
    expect(parseEvaluateResponse(wireReply).ok).toBe(true)

    const mockFetch = vi.fn().mockResolvedValue(json(wireReply))
    const transport = new Transport({ baseUrl: 'https://api.example.test', fetch: mockFetch })
    const catalog = new Catalog(doc, RV, ASSET_BASE)
    const session = new Session(catalog, transport, {
      region: 'EU',
      currency: 'EUR',
      want: ['domains', 'why', 'price', 'price_detail', 'price_trace'],
    })

    const cfg = await session.answer({ size: 'small' })
    expect(cfg.status).toBe('valid')
    expect(cfg.features['size']?.options['large']?.reasons[0]?.kind).toBe('FUTURE_REASON_CODE')
    expect(cfg.notices[0]?.severity).toBe('FUTURE_SEVERITY')
    expect(cfg.price?.lines[0]?.kind).toBe('FUTURE_LINE_KIND')
    expect(cfg.price?.trace?.entries[0]?.kind).toBe('unrecognized')
  })

  it('tolerates unknown fields on invalid replies through Session + Transport', async () => {
    const doc = structuredClone(sampleDoc) as any // eslint-disable-line @typescript-eslint/no-explicit-any
    const invalidReply = {
      v: 1,
      ruleset_version: RV,
      status: 'invalid',
      can_finalize: false,
      truncated: false,
      conflicts: [
        {
          severity: 'error',
          selections: [[0, 1], [1, 3]],
          rules: [0],
          empty_feature: 1,
          truncated: false,
          future_conflict_field: 'added',
        },
      ],
      future_invalid_field: { note: 'future' },
    }
    expect(parseEvaluateResponse(invalidReply).ok).toBe(true)

    const mockFetch = vi.fn().mockResolvedValue(json(invalidReply))
    const transport = new Transport({ baseUrl: 'https://api.example.test', fetch: mockFetch })
    const catalog = new Catalog(doc, RV, ASSET_BASE)
    const session = new Session(catalog, transport, { region: 'EU', currency: 'EUR' })

    const cfg = await session.evaluate()
    expect(cfg.status).toBe('invalid')
    expect(cfg.conflicts).toHaveLength(1)
    expect(cfg.conflicts[0]?.emptyFeature).toBe('material')
  })

  it('degrades unknown open-enum error codes and extra error fields to HttpError/OsnovaError without throwing ContractError', async () => {
    const errBody = { error: 'FUTURE_ERROR_CODE', future_error_field: { detail: 123 } }
    expect(parseErrorResponse(errBody).ok).toBe(true)

    const mockFetch = vi.fn().mockResolvedValue(json(errBody, 422))
    const transport = new Transport({ baseUrl: 'https://api.example.test', fetch: mockFetch })

    let caught: unknown
    try {
      await transport.post('/v1/evaluate', { v: 1 })
    } catch (err) {
      caught = err
    }

    expect(caught).toBeInstanceOf(HttpError)
    expect(caught).not.toBeInstanceOf(ContractError)
    const httpErr = caught as HttpError
    expect(httpErr.status).toBe(422)
    expect(httpErr.code).toBe('FUTURE_ERROR_CODE')
    expect(httpErr.retryable).toBe(false)
    expect(httpErr.docs).toBe('/docs/reference/errors')
    expect(httpErr.userMessage.length).toBeGreaterThan(0)

    const osnovaErr = new OsnovaError('FUTURE_ERROR_CODE')
    expect(osnovaErr.code).toBe('FUTURE_ERROR_CODE')
    expect(messageFor('FUTURE_ERROR_CODE').sentence.length).toBeGreaterThan(0)
  })
})
