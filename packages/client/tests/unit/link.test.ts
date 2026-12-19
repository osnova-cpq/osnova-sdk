import { describe, expect, it, vi } from 'vitest'
import sampleDoc from '../../../api-types/examples/catalog-document-numbers.json' with { type: 'json' }
import { Catalog } from '../../src/catalog'
import { EMPTY_LINK, linkFromConfiguration, parseLink, toLink, type LinkState } from '../../src/link'
import { Session } from '../../src/session'
import type { Transport } from '../../src/transport'

const VERSION = '9f2c4e1ab07d3c58e61f0a2b4d7c9e13'
const APPROVAL = '0f8fad5b-d9cb-469f-a165-70867728950e'

describe('@osnova-cpq/client/link', () => {
  const full: LinkState = {
    version: VERSION,
    selections: [[0, 1], [2, 4], [2, 5]],
    finished: [2],
    numbers: [[0, 250], [1, 2027]],
    currency: 'EUR',
    region: 'EU',
    approval: APPROVAL,
    defaults: true,
    step: 'review',
  }

  it('round-trips a state', () => {
    expect(parseLink(toLink(full))).toEqual({ state: full, notices: [] })
    expect(parseLink('')).toEqual({ state: EMPTY_LINK, notices: [] })
    expect(toLink({})).toBe('')
  })

  it('writes the same text whatever the order', () => {
    const shuffled: LinkState = { ...full, selections: [[2, 5], [0, 1], [2, 4]], finished: [2, 2], numbers: [[1, 2027], [0, 250]] }
    expect(toLink(shuffled)).toBe(toLink(full))
    expect(toLink(parseLink('?n=1.5,0.-3&s=3.7,0.1&fin=3,2,3').state)).toBe('s=0.1%2C3.7&fin=2%2C3&n=0.-3%2C1.5')
  })

  it.each([
    ['v=nope', 'invalid_version'],
    ['s=a.b', 'invalid_selection'],
    ['s=0.1,0.1', 'invalid_selection'],
    ['fin=x', 'invalid_finished'],
    ['n=64.1', 'invalid_number'],
    ['n=0.1.5', 'invalid_number'],
    ['n=0.1,0.2', 'invalid_number'],
    ['n=0.9999999999999999', 'invalid_number'],
    ['cur=%24%24', 'invalid_currency'],
    ['reg=', 'invalid_region'],
    ['st=Nope!', 'invalid_step'],
    ['ar=123', 'invalid_approval'],
  ])('drops %s with %s', (search, code) => {
    expect(parseLink(search).notices).toEqual([code])
  })

  it('keeps the valid parts beside an unsafe integer', () => {
    expect(parseLink('n=0.9999999999999999,1.5').state.numbers).toEqual([[1, 5]])
  })

  it('ignores a legacy qty without a notice and never writes it', () => {
    const parsed = parseLink('qty=12&s=0.1')
    expect(parsed.notices).toEqual([])
    expect(toLink(parsed.state)).toBe('s=0.1')
  })

  it('takes choices, defaults, finished sets and answered numbers from a configuration, never texts', async () => {
    const doc = {
      ...sampleDoc,
      texts: [{ idx: 0, code: 'engraving', name: 'Engraving', form: 'short', max_length: 40, required: false, constraint: 'none' }],
    }
    const catalog = new Catalog(doc as any, VERSION, 'http://127.0.0.1:8789')
    const post = vi.fn().mockResolvedValue({
      v: 1,
      ruleset_version: VERSION,
      status: 'valid',
      complete: false,
      can_finalize: false,
      domains: [],
      defaults_applied: [[1, 2]],
      notices: { entries: [], truncated: false },
      texts: [[0, 'secret words']],
    })
    const session = new Session(catalog, { post } as unknown as Transport, {
      region: 'EU',
      currency: 'EUR',
      initialAnswers: { size: 'large', extras: ['strap', 'cover'], width: 250, engraving: 'secret words' },
      initialFinished: ['extras'],
    })
    const config = await session.evaluate()
    expect(config.numbers['width']).toMatchObject({ value: 250, formatted: '250' })

    const link = linkFromConfiguration(catalog, config, { currency: 'EUR', region: 'EU', step: 'review', defaults: true })

    expect(link).toEqual({
      ...EMPTY_LINK,
      version: VERSION,
      selections: [[0, 1], [1, 2], [2, 4], [2, 5]],
      finished: [2],
      // width as answered; year and window at their catalog defaults; delivery has neither
      numbers: [[0, 250], [1, 2026], [3, 540]],
      currency: 'EUR',
      region: 'EU',
      step: 'review',
      defaults: true,
    })
    expect(toLink(link)).not.toContain('secret')
  })
})
