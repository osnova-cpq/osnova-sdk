import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { define, OsnovaConfiguratorElement } from '../src/index'
import { MEDIA_CSS } from '../src/media-styles'
import { CSS } from '../src/styles'

const ROOT = resolve(__dirname, '..')
const readRepo = (rel: string) => readFileSync(resolve(__dirname, rel), 'utf8')

const ifaceKeys = (src: string, name: string): string[] => {
  const body = new RegExp(`export interface ${name} \\{\\n([\\s\\S]*?)\\n\\}`).exec(src)![1]!
  return [...body.matchAll(/^ {2}(?:'([^']+)'|(\w+)):/gm)].map((m) => (m[1] ?? m[2])!).sort()
}

describe('public contract and duplicate registration (Rule 280)', () => {
  it('does not throw when define(), ESM entry, or classic bundle is evaluated more than once', async () => {
    expect(() => {
      define()
      define()
      define('osnova-configurator')
    }).not.toThrow()
    expect(customElements.get('osnova-configurator')).toBe(OsnovaConfiguratorElement)

    vi.resetModules()
    await expect(import('../src/index')).resolves.toBeDefined()
    vi.resetModules()
    await expect(import('../src/index')).resolves.toBeDefined()

    const built = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', "import { buildAll } from './scripts/build.mjs'; const out = await buildAll({ write: false }); process.stdout.write(out.classic.outputFiles[0].text)"],
      { cwd: ROOT, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 },
    )
    expect(built.status, `err=${built.error?.message} sig=${built.signal} stderr=${built.stderr}`).toBe(0)
    const classic = built.stdout
    expect(() => {
      new Function(classic)()
      new Function(classic)()
    }).not.toThrow()
    expect(customElements.get('osnova-configurator')).toBeDefined()
  })

  it('registers a custom tag name as a subclass after the default one is defined', () => {
    expect(customElements.get('osnova-configurator')).toBeDefined()
    expect(() => {
      define('custom-cpq')
      define('custom-cpq')
    }).not.toThrow()
    const custom = customElements.get('custom-cpq')!
    expect(custom.prototype).toBeInstanceOf(OsnovaConfiguratorElement)
    const el = document.createElement('custom-cpq')
    expect(el.shadowRoot!.querySelector('[part="root"]')).not.toBeNull()
  })

  it('locks observedAttributes', () => {
    expect([...OsnovaConfiguratorElement.observedAttributes]).toEqual([
      'catalog',
      'key',
      'api',
      'assets',
      'quotes',
      'locale',
      'currency',
      'region',
      'link',
      'quantity',
      'basket',
    ])
  })

  it('locks public event names and detail keys', () => {
    const eventsSrc = readRepo('../src/events.ts')
    const eventNames = ifaceKeys(eventsSrc, 'OsnovaEventMap')
    expect(eventNames).toEqual([
      'osnova-basket-change',
      'osnova-change',
      'osnova-complete',
      'osnova-download',
      'osnova-error',
      'osnova-exchange',
      'osnova-quote-requested',
    ])
    expect(ifaceKeys(eventsSrc, 'OsnovaChangeDetail')).toEqual(['complete', 'configuration', 'link'])
    expect(ifaceKeys(eventsSrc, 'OsnovaCompleteDetail')).toEqual(['configuration', 'link', 'total'])
    expect(ifaceKeys(eventsSrc, 'OsnovaDownloadDetail')).toEqual(['blob', 'filename', 'mimeType'])
    expect(ifaceKeys(eventsSrc, 'OsnovaQuoteRequestedDetail')).toEqual(['id'])
    expect(ifaceKeys(eventsSrc, 'OsnovaBasketChangeDetail')).toEqual(['positions', 'size', 'total'])
    expect(ifaceKeys(eventsSrc, 'OsnovaErrorDetail')).toEqual(['code', 'during', 'message', 'retryable', 'status'])
    expect(ifaceKeys(eventsSrc, 'OsnovaExchangeDetail')).toEqual(['durationMs', 'error', 'reply', 'request', 'requestId', 'status'])

    const duringLine = /during:\s*([^\n]+)/.exec(eventsSrc)![1]!
    const duringValues = [...duringLine.matchAll(/'([^']+)'/g)].map((m) => m[1]!).sort()
    expect(duringValues).toEqual(['drawing', 'evaluate', 'load', 'quote', 'setup', 'visuals'])
  })

  it('locks CSS custom properties', () => {
    const vars = [...new Set([...`${CSS}${MEDIA_CSS}`.matchAll(/--osnova-[a-z-]+/g)].map((m) => m[0]))].sort()
    expect(vars).toEqual([
      '--osnova-color-accent',
      '--osnova-color-accent-text',
      '--osnova-color-bg',
      '--osnova-color-border',
      '--osnova-color-danger',
      '--osnova-color-muted',
      '--osnova-color-text',
      '--osnova-color-warning',
      '--osnova-font',
      '--osnova-gap',
      '--osnova-radius',
      '--osnova-sticky-top',
    ])
  })

  it('locks exposed ::part() names to the same fourteen in the DOM source', () => {
    const exposed = new Set<string>()
    for (const file of readdirSync(resolve(ROOT, 'src')).filter((f) => f.endsWith('.ts'))) {
      const src = readRepo(`../src/${file}`)
      const literals = [...src.matchAll(/\bpart:\s*'([^']*)'|setAttribute\('part',\s*'([^']*)'\)/g)]
      // a computed value (a ternary, a variable, a template) would escape the list below
      const all = src.match(/\bpart:(?!:)|['"]part['"]\s*:|setAttribute\(\s*['"`]part['"`]|\.part\.(add|toggle|replace)\b|\bpart=/g) ?? []
      expect(literals.length, `${file} sets a part that is not a string literal`).toBe(all.length)
      for (const m of literals) for (const token of (m[1] ?? m[2])!.split(/\s+/)) exposed.add(token)
    }
    const core = ['basket', 'button', 'drawing', 'form', 'media', 'nav', 'picture', 'price', 'primary', 'question', 'root', 'step', 'stepper', 'total']
    expect([...exposed].sort()).toEqual(core)
  })
})
