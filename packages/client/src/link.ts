// The stateless address of a configuration (specs/010-demo-storefront/contracts/url-state.md), the optional `./link` entry.
// Serialization only. Parsing never throws: invalid parts are dropped and reported as codes. Serializing is canonical: the same
// state is always the same text. Text answers are never put in an address (rules 95, 107).
import type { Catalog } from './catalog'
import type { Configuration } from './hydrateTypes'

export interface LinkState {
  /** The `ruleset_version` the indexes belong to. */
  version: string | null
  /** `[feature_idx, option_idx]` pairs. */
  selections: [number, number][]
  /** Feature indexes of the multiple choices declared final. */
  finished: number[]
  /** Answers to number questions, `[number_idx, value in the question's scale]`. */
  numbers: [number, number][]
  currency: string | null
  region: string | null
  approval: string | null
  /** The catalog's defaults are already among the selections. */
  defaults: boolean
  /** The open wizard step, an id of your own layout. */
  step: string | null
}

export const EMPTY_LINK: LinkState = { version: null, selections: [], finished: [], numbers: [], currency: null, region: null, approval: null, defaults: false, step: null }

export type LinkNoticeCode =
  | 'invalid_version'
  | 'invalid_selection'
  | 'invalid_finished'
  | 'invalid_number'
  | 'invalid_currency'
  | 'invalid_region'
  | 'invalid_step'
  | 'invalid_approval'

export interface ParsedLink {
  state: LinkState
  notices: LinkNoticeCode[]
}

const VERSION = /^[0-9a-f]{32}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const STEP = /^[a-z0-9][a-z0-9-]{0,39}$/
const CODE = /^[A-Z]{3}$|^[A-Za-z0-9_-]{1,16}$/

const byPair = (a: [number, number], b: [number, number]) => a[0] - b[0] || a[1] - b[1]

export function parseLink(search: string): ParsedLink {
  const p = new URLSearchParams(search)
  const notices: LinkNoticeCode[] = []
  const state: LinkState = { ...EMPTY_LINK, selections: [], finished: [], numbers: [] }

  const text = (name: string, pattern: RegExp, code: LinkNoticeCode): string | null => {
    const value = p.get(name)
    if (value === null || pattern.test(value)) return value
    notices.push(code)
    return null
  }

  state.version = text('v', VERSION, 'invalid_version')

  const s = p.get('s')
  if (s) {
    const seen = new Set<string>()
    for (const part of s.split(',')) {
      const m = /^(\d{1,5})\.(\d{1,9})$/.exec(part)
      if (!m || seen.has(part)) {
        notices.push('invalid_selection')
        continue
      }
      seen.add(part)
      state.selections.push([Number(m[1]), Number(m[2])])
    }
    state.selections.sort(byPair)
  }

  const fin = p.get('fin')
  if (fin) {
    const set = new Set<number>()
    for (const part of fin.split(',')) {
      if (/^\d{1,5}$/.test(part)) set.add(Number(part))
      else notices.push('invalid_finished')
    }
    state.finished = [...set].sort((a, b) => a - b)
  }

  const n = p.get('n')
  if (n) {
    const seen = new Set<number>()
    for (const part of n.split(',')) {
      const m = /^(\d{1,2})\.(-?\d{1,16})$/.exec(part)
      const idx = m ? Number(m[1]) : -1
      const value = m ? Number(m[2]) : 0
      if (!m || idx > 63 || seen.has(idx) || !Number.isSafeInteger(value)) {
        notices.push('invalid_number')
        continue
      }
      seen.add(idx)
      state.numbers.push([idx, value])
    }
    state.numbers.sort(byPair)
  }

  // `qty`, written by links made before feature 045, is ignored without a notice
  state.currency = text('cur', CODE, 'invalid_currency')
  state.region = text('reg', CODE, 'invalid_region')
  state.defaults = p.get('d') === '1'
  state.step = text('st', STEP, 'invalid_step')
  state.approval = text('ar', UUID, 'invalid_approval')
  return { state, notices }
}

/** The query string of a state, without the leading `?`. */
export function toLink(state: Partial<LinkState>): string {
  const c: LinkState = { ...EMPTY_LINK, ...state }
  const p = new URLSearchParams()
  if (c.version) p.set('v', c.version)
  const sels = [...c.selections].sort(byPair)
  if (sels.length) p.set('s', sels.map(([f, o]) => `${f}.${o}`).join(','))
  const fin = [...new Set(c.finished)].sort((a, b) => a - b)
  if (fin.length) p.set('fin', fin.join(','))
  const nums = [...c.numbers].sort(byPair)
  if (nums.length) p.set('n', nums.map(([i, v]) => `${i}.${v}`).join(','))
  if (c.currency) p.set('cur', c.currency)
  if (c.region) p.set('reg', c.region)
  if (c.defaults) p.set('d', '1')
  if (c.step) p.set('st', c.step)
  if (c.approval) p.set('ar', c.approval)
  return p.toString()
}

/**
 * The state of a confirmed configuration: its version, choices (with the defaults the engine applied), finished sets and
 * numbers. Text answers are left out. An `invalid` configuration carries no answers, so make links from `valid` ones.
 */
export function linkFromConfiguration(
  catalog: Catalog,
  config: Configuration,
  extra: { currency?: string | null; region?: string | null; step?: string | null; defaults?: boolean } = {},
): LinkState {
  const selections = new Map<string, [number, number]>()
  const finished: number[] = []
  const choose = (featureCode: string, optionCode: string) => {
    const feature = catalog.feature(featureCode)
    const option = catalog.option(featureCode, optionCode)
    if (feature && option) selections.set(`${feature.idx}.${option.idx}`, [feature.idx, option.idx])
  }

  for (const feature of config.featureList) {
    for (const code of feature.selected) choose(feature.code, code)
    const idx = catalog.feature(feature.code)?.idx
    if (feature.isFinished && idx !== undefined) finished.push(idx)
  }
  for (const applied of config.defaultsApplied) choose(applied.feature, applied.option)

  const numbers: [number, number][] = []
  for (const number of Object.values(config.numbers)) {
    const idx = catalog.number(number.code)?.idx
    if (idx !== undefined && number.value !== undefined && !number.error && !config.hidden.has(number.code)) {
      numbers.push([idx, number.value])
    }
  }

  return {
    ...EMPTY_LINK,
    version: config.rulesetVersion,
    selections: [...selections.values()].sort(byPair),
    finished: finished.sort((a, b) => a - b),
    numbers: numbers.sort(byPair),
    currency: extra.currency ?? null,
    region: extra.region ?? null,
    step: extra.step ?? null,
    defaults: extra.defaults ?? false,
  }
}
