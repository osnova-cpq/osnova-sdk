// @vitest-environment jsdom
// Renders the generated page against a scripted engine: what it shows comes from the replies, in the chosen language.
import * as fs from 'node:fs'
import * as path from 'node:path'
import { createOsnova } from '@osnova-cpq/client'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { projectFiles } from '../src/init'

const CACHE = path.resolve(__dirname, '../node_modules/.cache/osnova-init-page')
const CATALOG = 'e5000000-0000-4000-8000-0000000000c1'
const VERSION = '557e5c05a0ff07dd3a65f6a28d724df5'

const feature = (idx: number, code: string, name: string, kind: string, options: number[], max_select: number | null = null) => ({
  idx, code, name, kind, options, min_select: null, max_select, default_options: [], visible_when: null,
})
const option = (idx: number, feature_idx: number, code: string, name: string) => ({ idx, feature_idx, code, name, image: null })
const number = (idx: number, code: string, name: string, display: string, extra: object = {}) => ({
  idx, code, name, unit: null, scale: 0, min: 0, max: 100000, step: 1, default: null, required: false, display, ...extra,
})

const DOC = {
  schema_version: 1,
  features: [
    feature(0, 'size', 'Розмір', 'single_choice', [0, 1, 2, 3]),
    feature(1, 'extras', 'Додатки', 'multi_choice', [4, 5], 1),
  ],
  options: [
    option(0, 0, 'small', 'Малий'),
    option(1, 0, 'large', 'Великий'),
    option(2, 0, 'wide', 'Широкий'),
    option(3, 0, 'tall', 'Високий'),
    option(4, 1, 'cover', 'Чохол'),
    option(5, 1, 'lamp', 'Лампа'),
  ],
  numbers: [
    number(0, 'width', 'Ширина', 'number', { unit: 'м', scale: 1 }),
    number(1, 'ready_on', 'Дата готовності', 'date'),
    number(2, 'call_at', 'Час дзвінка', 'time'),
  ],
  texts: [{ idx: 0, code: 'engraving', name: 'Гравіювання', form: 'short', max_length: 20, constraint: 'none', required: true, default: null }],
  rules: [{ idx: 3, kind: 'excludes', severity: 'error', message: 'Високий не вміщується за такої ширини.' }],
  price_lines: [{ idx: 0, code: 'base', name: 'Основа', kind: 'fixed' }],
  parts: [],
  regions: [{ code: 'UA' }],
  currencies: [{ code: 'UAH', decimals: 2 }],
  questions: [],
}

const valid = {
  v: 1,
  ruleset_version: VERSION,
  status: 'valid',
  complete: false,
  can_finalize: false,
  domains: [[0, [0]], [1, [4]]],
  why: {
    entries: [
      { feature: 0, option: 1, reason: 'EXCLUDED_BY_SELECTION', by_feature: 1, by_option: 4, rule: 0 },
      { feature: 0, option: 2, reason: 'REQUIRED_BY_SELECTION', by_feature: 1, by_option: 4, rule: 1 },
      { feature: 0, option: 3, reason: 'EXCLUDED_BY_NUMBER', by_feature: 0, by_option: null, rule: 3 },
      { feature: 1, option: 5, reason: 'MAX_REACHED', by_feature: 1, by_option: null, rule: null },
    ],
    truncated: false,
  },
  notices: { entries: [{ rule: 3, severity: 'warning' }], truncated: false },
  missing: { features: [0] },
  missing_numbers: [0],
  missing_texts: [0],
  price: { currency: 'UAH', total: 123450, lines: [[0, 123450]], recurring: [] },
}
const invalid = {
  v: 1,
  ruleset_version: VERSION,
  status: 'invalid',
  conflicts: [{ selections: [[0, 0]], rules: [3], empty_feature: 1, truncated: false }],
}

let reply: object | ((request: any) => object) = valid
let requests: any[] = []
const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input)
  let body: object
  if (url.endsWith(`/v1/catalog/current/${CATALOG}`)) body = { catalog_id: CATALOG, version: VERSION }
  else if (url.endsWith(`/v1/catalog/${VERSION}`)) body = DOC
  else {
    const request = JSON.parse(String(init?.body))
    requests.push(request)
    body = typeof reply === 'function' ? reply(request) : reply
  }
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
}) as typeof fetch

const pages: Record<string, (props: any) => any> = {}

beforeAll(async () => {
  for (const lang of ['en', 'uk'] as const) {
    const files = projectFiles({
      name: 'shop', lang, baseUrl: 'http://api.test', catalogId: CATALOG, key: undefined, region: 'UA', currency: 'UAH', types: '',
    })
    for (const [file, text] of Object.entries(files)) {
      const target = path.join(CACHE, lang, file)
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.writeFileSync(target, text)
    }
    pages[lang] = (await import(/* @vite-ignore */ path.join(CACHE, lang, 'src/Configurator.tsx'))).Configurator
  }
})

afterAll(() => fs.rmSync(CACHE, { recursive: true, force: true }))

afterEach(() => {
  cleanup()
  reply = valid
  requests = []
})

async function open(lang: 'en' | 'uk') {
  const osnova = createOsnova({ baseUrl: 'http://api.test', fetch: fakeFetch })
  const view = render(createElement(pages[lang]!, { osnova, catalogId: CATALOG, region: 'UA', currency: 'UAH' }))
  await waitFor(() => expect(screen.getByText('Розмір')).toBeTruthy())
  const text = () => view.container.textContent!.replace(/\u00a0/g, ' ')
  const input = (label: string) =>
    [...view.container.querySelectorAll('label')].find((l) => l.textContent!.startsWith(label))!.querySelector('input')!
  return { view, text, input }
}

describe('the generated page', () => {
  it('shows reasons, notices, missing names, money and completeness in Ukrainian only', async () => {
    const { text, input } = await open('uk')
    expect(text()).toContain('Недоступно разом із «Чохол».')
    expect(text()).toContain('Потрібно для «Чохол».')
    expect(text()).toContain('Високий не вміщується за такої ширини.')
    expect(text()).toContain('Можна вибрати щонайбільше 1.')
    expect(text()).toContain('Залишилося відповісти: Розмір, Ширина, Гравіювання')
    expect(text()).toContain('1 234,50 ₴')
    expect(text()).toContain('Основа')
    expect(text()).not.toMatch(/[A-Za-z]/)
    expect(input('Дата готовності').type).toBe('date')
    expect(input('Час дзвінка').type).toBe('time')
    expect(requests[0].today).toBeGreaterThan(20000)
  })

  it('sends dates, times and decimals as whole numbers in the question scale', async () => {
    const { input } = await open('uk')
    for (const [label, typed] of [['Ширина', '2,5'], ['Дата готовності', '1970-01-11'], ['Час дзвінка', '01:30']] as const) {
      fireEvent.change(input(label), { target: { value: typed } })
      fireEvent.blur(input(label))
    }
    await waitFor(() => expect(requests.at(-1).numbers?.length).toBe(3))
    expect(requests.at(-1).numbers).toEqual([[0, 25], [1, 10], [2, 90]])
  })

  it('says why a typed number is not understood and sends nothing', async () => {
    const { text, input } = await open('uk')
    fireEvent.change(input('Ширина'), { target: { value: '2,55' } })
    fireEvent.blur(input('Ширина'))
    await waitFor(() => expect(text()).toContain('Забагато знаків після коми.'))
    expect(requests.every((r) => !r.numbers)).toBe(true)
  })

  it('keeps the number and text inputs on an invalid reply, and names the conflict', async () => {
    reply = invalid
    const { text, input } = await open('uk')
    expect(input('Ширина')).toBeTruthy()
    expect(input('Гравіювання')).toBeTruthy()
    expect(text()).toContain('Розмір: Малий')
    expect(text()).not.toMatch(/[A-Za-z]/)
  })

  it('clears typed answers on "Start again" and keeps texts out of storage and the address', async () => {
    const { input } = await open('en')
    for (const [label, typed] of [['Ширина', '2.5'], ['Гравіювання', 'secret words']] as const) {
      fireEvent.change(input(label), { target: { value: typed } })
      fireEvent.blur(input(label))
    }
    await waitFor(() => expect(requests.at(-1).texts).toEqual([[0, 'secret words']]))
    expect(JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })).not.toContain('secret')
    expect(window.location.href).not.toContain('secret')
    expect(input('Гравіювання').getAttribute('name')).toBeNull()

    fireEvent.click(screen.getByText('Start again'))
    await waitFor(() => expect(requests.at(-1).texts).toBeUndefined())
    expect(input('Гравіювання').value).toBe('')
    expect(input('Ширина').value).toBe('')
  })

  it('checks a default and lets the buyer change it, while an option with a reason stays disabled', async () => {
    // the engine narrows an answered or defaulted question to that option and gives no reason for the others
    reply = {
      ...valid,
      defaults_applied: [[0, 0]],
      domains: [[0, [0]], [1, [4, 5]]],
      why: { entries: [{ feature: 0, option: 3, reason: 'EXCLUDED_BY_NUMBER', by_feature: 0, by_option: null, rule: 3 }], truncated: false },
    }
    const { input } = await open('uk')
    expect(input('Малий').checked).toBe(true)
    expect(input('Великий').disabled).toBe(false)
    expect(input('Високий').disabled).toBe(true)
    fireEvent.click(input('Великий'))
    await waitFor(() => expect(requests.at(-1).selections).toEqual([[0, 1]]))
  })

  // As the engine does: a multiple choice gets its defaults only while it has no selection and is not finished.
  const defaulted = (...defaults: number[]) => (request: any) => {
    const untouched = !request.finished?.includes(1) && !request.selections.some(([f]: number[]) => f === 1)
    return {
      ...valid,
      domains: [[0, [0, 1, 2, 3]], [1, [4, 5]]],
      why: { entries: [], truncated: false },
      defaults_applied: untouched ? defaults.map((o) => [1, o]) : [],
    }
  }
  const settled = async () => {
    await new Promise((done) => setTimeout(done, 20))
    return requests.at(-1)
  }

  it('keeps the shown ticks of a defaulted multiple choice on "That is all"', async () => {
    reply = defaulted(4, 5)
    const { input } = await open('uk')
    expect([input('Чохол').checked, input('Лампа').checked]).toEqual([true, true])
    fireEvent.click(screen.getByRole('button', { name: /Додатки/ }))
    const last = await settled()
    expect(last.selections).toEqual([[1, 4], [1, 5]])
    expect(last.finished).toEqual([1])
    expect([input('Чохол').checked, input('Лампа').checked]).toEqual([true, true])
  })

  it('keeps the last tick of a defaulted multiple choice off once unticked', async () => {
    reply = defaulted(4)
    const { input } = await open('uk')
    fireEvent.click(input('Чохол'))
    const last = await settled()
    expect(last.selections).toEqual([])
    expect(last.finished).toEqual([1])
    expect(input('Чохол').checked).toBe(false)
  })

  it('sends the remaining tick when one of two defaults is unticked, without finishing', async () => {
    reply = defaulted(4, 5)
    const { input } = await open('uk')
    fireEvent.click(input('Чохол'))
    const last = await settled()
    expect(last.selections).toEqual([[1, 5]])
    expect(last.finished).toBeUndefined()
    expect([input('Чохол').checked, input('Лампа').checked]).toEqual([false, true])
  })

  it('ticks the only option the engine leaves in a single choice, and keeps the others disabled', async () => {
    // narrowed by other answers: no selection and no default in this question; one other option has no reason listed
    reply = {
      ...valid,
      domains: [[0, [2]], [1, [4, 5]]],
      why: { entries: valid.why.entries.filter((e) => e.feature === 0 && e.option !== 3), truncated: true },
    }
    const { input } = await open('uk')
    expect(input('Широкий').checked).toBe(true)
    for (const other of ['Малий', 'Великий', 'Високий']) {
      expect([input(other).checked, input(other).disabled]).toEqual([false, true])
    }
  })

  it('lets the buyer change their own answer after it comes back', async () => {
    // as the engine does: the single choice's domain is its selection, or the default while there is none
    reply = (request: any) => {
      const own = request.selections.find(([f]: number[]) => f === 0)?.[1]
      return {
        ...valid,
        defaults_applied: own === undefined ? [[0, 0]] : [],
        domains: [[0, [own ?? 0]], [1, [4, 5]]],
        why: { entries: [], truncated: false },
      }
    }
    const { input } = await open('uk')
    fireEvent.click(input('Великий'))
    expect((await settled()).selections).toEqual([[0, 1]])
    expect(input('Великий').checked).toBe(true)
    for (const other of ['Малий', 'Широкий', 'Високий']) expect(input(other).disabled).toBe(false)
    fireEvent.click(input('Малий'))
    expect((await settled()).selections).toEqual([[0, 0]])
    expect(input('Малий').checked).toBe(true)
  })

  it('disables an option of a defaulted question with the reason the engine gives when asked with that question open', async () => {
    // lamp is the default extra; the cover is refused, and only a request that holds the tick and fills no defaults says why
    reply = (request: any) => {
      const probe = !request.apply_defaults
      return {
        ...valid,
        domains: [[0, [0, 1, 2, 3]], [1, [5]]],
        defaults_applied: probe ? [] : [[1, 5]],
        why: {
          entries: probe ? [{ feature: 1, option: 4, reason: 'EXCLUDED_BY_NUMBER', by_feature: 1, by_option: null, rule: 3 }] : [],
          truncated: false,
        },
      }
    }
    const { text, input } = await open('uk')
    expect([input('Чохол').disabled, input('Лампа').checked, input('Лампа').disabled]).toEqual([true, true, false])
    expect(text()).toContain('Чохол Високий не вміщується за такої ширини.')
    expect(requests.at(-1).selections).toEqual([[1, 5]])
  })

  it('speaks English for the same replies', async () => {
    const { text } = await open('en')
    expect(text()).toContain('Not available with Чохол.')
    expect(text()).toContain('You can choose at most 1.')
    expect(text()).toContain('Still to answer: Розмір, Ширина, Гравіювання')
    expect(text()).toContain('UAH 1,234.50')
  })

  it('starts in a browser, which refuses a fetch called as a method', async () => {
    vi.stubGlobal('fetch', function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
      if (this !== undefined && this !== globalThis) throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation")
      return fakeFetch(input, init)
    })
    vi.stubEnv('VITE_OSNOVA_BASE_URL', 'http://api.test')
    vi.stubEnv('VITE_OSNOVA_CATALOG_ID', CATALOG)
    vi.stubEnv('VITE_OSNOVA_REGION', 'UA')
    vi.stubEnv('VITE_OSNOVA_CURRENCY', 'UAH')
    const root = document.body.appendChild(document.createElement('div'))
    root.id = 'root'
    try {
      await import(/* @vite-ignore */ path.join(CACHE, 'en', 'src/main.tsx'))
      await waitFor(() => expect(root.textContent).toContain('Розмір'))
    } finally {
      root.remove()
      vi.unstubAllEnvs()
      vi.unstubAllGlobals()
    }
  })
})
