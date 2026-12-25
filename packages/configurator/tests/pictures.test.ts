import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import images from '../../api-types/examples/catalog-document-images.json' with { type: 'json' }
import visuals from '../../api-types/examples/catalog-document-visuals.json' with { type: 'json' }
import { $, $$, click, mount, settle, stack, text } from './helpers'

// the real resolver (Rust, built for Node): the same package the element loads in the browser
const resolver = createRequire(import.meta.url)('../../visual-manifest/npm/pkg-node/visual_resolver.js')

const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="#c00"/></svg>')
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
const SHA = sha(SVG)

/** The visuals fixture with its first media entry pointing at the test SVG, and option pictures pointing at it too. */
function withSvg(doc: any) {
  const copy = JSON.parse(JSON.stringify(doc))
  if (copy.visuals?.media?.[0]) Object.assign(copy.visuals.media[0], { sha256: SHA, format: 'svg', bytes: SVG.length })
  for (const o of copy.options) if (o.image) o.image = { ...o.image, sha256: SHA, kind: 'svg', bytes: SVG.length }
  return copy
}

let n = 0
beforeEach(() => {
  n = 0
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => `blob:test/${++n}`, revokeObjectURL: () => undefined }))
})
afterEach(() => {
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

describe('pictures', () => {
  it('never loads the resolver for a catalog without pictures', async () => {
    const loader = vi.fn(async () => resolver)
    const plain = { ...(images as any), options: (images as any).options.map((o: any) => ({ ...o, image: null })) }
    await mount(stack({ document: plain }), {}, (el) => { el.resolverLoader = loader })
    await settle()
    expect(loader).not.toHaveBeenCalled()
    // and the same catalog with its pictures does load it (the base example has two option pictures)
    document.body.replaceChildren()
    await mount(stack({ document: images }), {}, (el) => { el.resolverLoader = loader })
    await settle()
    expect(loader).toHaveBeenCalled()
  })

  it('draws the on-screen view as an <img> from a blob URL after fetching it by fingerprint and checking it', async () => {
    const loader = vi.fn(async () => resolver)
    const s = stack({ document: withSvg(visuals), assets: { [SHA]: SVG } })
    const el = await mount(s, {}, (e) => { e.resolverLoader = loader })
    await settle(60)
    expect(loader).toHaveBeenCalledTimes(1)
    expect(s.calls.some((c) => c.url.endsWith(`/v1/assets/${SHA}`))).toBe(true)
    const img = $(el, 'figure.picture img') as HTMLImageElement
    expect(img.getAttribute('src')).toMatch(/^blob:/)
    expect(img.getAttribute('alt')).toBeTruthy()
  })

  it('refuses a file whose fingerprint is not the catalog’s: no image, one plain sentence, the questions still work', async () => {
    const errors: unknown[] = []
    const other = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>')
    const s = stack({ document: withSvg(visuals), assets: { [SHA]: other } })
    const el = await mount(s, {}, (e) => {
      e.addEventListener('osnova-error', (ev: Event) => errors.push((ev as CustomEvent).detail))
      e.resolverLoader = async () => resolver
    })
    await settle(60)
    expect($(el, 'figure.picture img')).toBeNull()
    expect(text(el)).toContain('The picture could not be shown.')
    expect(errors).toEqual([])
    click($$(el, 'input').find((i) => (i as HTMLInputElement).value === 'small') as HTMLInputElement)
    await settle()
    expect(s.evaluates.at(-1)!.selections).toEqual([[0, 0]])
  })

  it('refuses a file the resolver’s inspector calls unsafe, even when its fingerprint matches', async () => {
    const evil = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
    const doc = withSvg(visuals)
    doc.visuals.media[0] = { ...doc.visuals.media[0], sha256: sha(evil), bytes: evil.length }
    const s = stack({ document: doc, assets: { [sha(evil)]: evil } })
    const el = await mount(s, {}, (e) => { e.resolverLoader = async () => resolver })
    await settle(60)
    expect($(el, 'figure.picture img')).toBeNull()
    expect(text(el)).toContain('The picture could not be shown.')
  })

  it('draws an external picture only for https, without a referrer', async () => {
    const s = stack({ document: withSvg(visuals), assets: { [SHA]: SVG } })
    const el = await mount(s, {}, (e) => { e.resolverLoader = async () => resolver })
    await settle(60)
    click($$(el, 'input').find((i) => (i as HTMLInputElement).value === 'large') as HTMLInputElement)
    await settle(60)
    const img = $(el, 'figure.picture img') as HTMLImageElement
    expect(img.getAttribute('src')).toBe('https://cdn.example.com/frame-white.jpg')
    expect(img.getAttribute('referrerpolicy')).toBe('no-referrer')
    document.body.replaceChildren()
    const http = withSvg(visuals)
    http.visuals.media[1].ref = 'http://cdn.example.com/frame-white.jpg'
    const el2 = await mount(stack({ document: http, assets: { [SHA]: SVG } }), { link: 's=0.1' }, (e) => { e.resolverLoader = async () => resolver })
    await settle(80)
    expect($(el2, 'figure.picture img')).toBeNull()
  })

  it('shows option pictures as thumbnails, fetched and verified like any other picture', async () => {
    const s = stack({ document: withSvg(images), assets: { [SHA]: SVG } })
    const el = await mount(s, {}, (e) => { e.resolverLoader = async () => resolver })
    await settle(80)
    const thumbs = $$(el, 'img[data-sha]') as HTMLImageElement[]
    expect(thumbs.length).toBeGreaterThan(0)
    expect(thumbs.every((t) => (t.getAttribute('src') ?? '').startsWith('blob:'))).toBe(true)
    expect(thumbs.every((t) => t.classList.contains('opt-swatch'))).toBe(true)
    expect(thumbs.every((t) => t.parentElement!.classList.contains('loaded'))).toBe(true)
    expect(s.calls.filter((c) => c.url.endsWith(`/v1/assets/${SHA}`)).length).toBe(1) // one fetch for the same fingerprint
  })

  it('emits a single clean osnova-error when the resolver Wasm fails to load, without raw diagnostics', async () => {
    const errors: unknown[] = []
    const s = stack({ document: withSvg(visuals), assets: { [SHA]: SVG } })
    const el = await mount(s, {}, (e) => {
      e.addEventListener('osnova-error', (ev: Event) => errors.push((ev as CustomEvent).detail))
      e.resolverLoader = async () => { throw new Error("Refused to compile WebAssembly because 'wasm-unsafe-eval' is missing; INTERNAL_DIAG") }
    })
    await settle(80)
    expect(errors).toEqual([{
      code: 'WASM_LOAD_FAILED',
      message: 'The picture could not be shown.',
      retryable: false,
      status: 0,
      during: 'visuals',
    }])
    expect(text(el)).toContain('The picture could not be shown.')
    expect(text(el)).not.toContain('wasm-unsafe-eval')
    expect(text(el)).not.toContain('INTERNAL_DIAG')
    click($$(el, 'input').find((i) => (i as HTMLInputElement).value === 'small') as HTMLInputElement)
    await settle()
    expect(s.evaluates.at(-1)!.selections).toEqual([[0, 0]])
  })
})
