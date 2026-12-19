import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Drawing, hasDrawing, type DrawingEngine } from '../src/drawing'

let n = 0
const revoked: string[] = []
beforeEach(() => {
  n = 0
  revoked.length = 0
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => `blob:test/${++n}`, revokeObjectURL: (u: string) => { revoked.push(u) } }))
})
afterEach(() => vi.unstubAllGlobals())

const MAPPING = { kind: 'wardrobe', gen: 1, bindings: {} }
const catalog = (mapping: unknown) => ({ document: { product_drawing: mapping } }) as any

function engine(result: object): DrawingEngine & { modes: string[] } {
  const modes: string[] = []
  return {
    modes,
    families_json: () => JSON.stringify([{ kind: 'wardrobe', v: 1, views: [{ id: 'front', label_en: 'Front', label_uk: 'Фасад' }] }]),
    collect_facts_json: () => '{}',
    execute_drawing: (_m, _f, mode) => { modes.push(mode); return JSON.stringify(result) },
  }
}

describe('Drawing', () => {
  it('knows a catalog with a mapping from one without', () => {
    expect(hasDrawing(catalog(MAPPING))).toBe(true)
    expect(hasDrawing(catalog(undefined))).toBe(false)
  })

  it('draws the preview mode only, as a blob URL, and revokes the previous URL and the last one on dispose', async () => {
    const e = engine({ status: 'ok', svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', metadata: { alt_text: 'A wardrobe', views: [{}] } })
    const d = new Drawing(catalog(MAPPING), async () => e)
    expect(await d.views()).toEqual([{ id: 'front', label_en: 'Front', label_uk: 'Фасад' }])
    expect(await d.draw({}, [], [], 'en', 'front')).toEqual({ status: 'ready', url: 'blob:test/1', alt: 'A wardrobe' })
    expect(await d.draw({}, [], [], 'uk', 'front')).toMatchObject({ url: 'blob:test/2' })
    expect(revoked).toEqual(['blob:test/1'])
    d.dispose()
    expect(revoked).toEqual(['blob:test/1', 'blob:test/2'])
    expect(e.modes).toEqual(['preview', 'preview'])
  })

  it.each([['incomplete'], ['invalid']])('reports %s without a URL', async (status) => {
    const d = new Drawing(catalog(MAPPING), async () => engine({ status }))
    expect(await d.draw({}, [], [], 'en', 'front')).toEqual({ status })
    expect(n).toBe(0)
  })

  it('reports a failure when the engine cannot be loaded', async () => {
    const d = new Drawing(catalog(MAPPING), async () => { throw new Error('offline') })
    expect(await d.views()).toBe('failed')
    expect(await d.draw({}, [], [], 'en', 'front')).toEqual({ status: 'failed' })
  })
})
