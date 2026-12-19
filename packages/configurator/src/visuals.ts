// Pictures (rule 57 of the storefront, rule 278 here): an option picture or a combination view is fetched from the asset Worker
// by its SHA-256, compared with the catalog's, accepted by the resolver's own inspector, and only then drawn, as an <img> from a
// blob URL. Nothing else is ever drawn from the network. The resolver is Wasm and is loaded only when the catalog has pictures.
import type { Catalog } from '@osnova-cpq/client'

export interface Resolver {
  resolve(visualsJson: string, selected: Uint32Array | number[]): string
  resolve_with_alt?(visualsJson: string, selected: Uint32Array | number[], featuresJson: string): string
  inspect_svg(bytes: Uint8Array | number[]): string
  inspect_png(bytes: Uint8Array | number[]): string
  inspect_jpeg(bytes: Uint8Array | number[]): string
  inspect_webp(bytes: Uint8Array | number[]): string
}

export type ResolverLoader = () => Promise<Resolver>

type Kind = 'svg' | 'png' | 'jpeg' | 'webp'
const MIME: Record<Kind, string> = { svg: 'image/svg+xml', png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' }
const LIMIT = 5 * 1024 * 1024
const isKind = (k: unknown): k is Kind => k === 'svg' || k === 'png' || k === 'jpeg' || k === 'webp'

/** A catalog has pictures to load a resolver for only when it has option pictures or views shown on screen. */
export function hasPictures(catalog: Catalog): boolean {
  const d = catalog.document
  return d.options.some((o) => o.image) || (d.visuals?.combination_views ?? []).some((v) => v.on_screen)
}

export interface ViewTab {
  idx: number
  title: string
}
export function onScreenViews(catalog: Catalog): ViewTab[] {
  return (catalog.document.visuals?.combination_views ?? []).filter((v) => v.on_screen).map((v) => ({ idx: v.idx, title: v.title })).sort((a, b) => a.idx - b.idx)
}

export interface Drawn {
  url: string | null
  alt: string
  /** A plain failure: the page shows its own sentence, never the server's. */
  failed: boolean
}

export class Pictures {
  private resolver: Promise<Resolver> | null = null
  private readonly bytes = new Map<string, Promise<string>>()
  private readonly urls: string[] = []
  private disposed = false

  constructor(
    private readonly catalog: Catalog,
    private readonly load: ResolverLoader,
    private readonly fetchFn: typeof fetch,
    private readonly onLoadError?: () => void,
  ) {}

  private resolverOnce(): Promise<Resolver> {
    if (!this.resolver) {
      this.resolver = this.load()
      this.resolver.catch(() => { if (!this.disposed) this.onLoadError?.() })
    }
    return this.resolver
  }

  private async fetchVerified(sha256: string, size: number, kind: Kind): Promise<string> {
    const resolver = await this.resolverOnce()
    if (size > LIMIT) throw new Error('too_large')
    const res = await this.fetchFn(this.catalog.assetUrl(sha256), { credentials: 'omit', redirect: 'follow', referrerPolicy: 'no-referrer' })
    if (!res.ok) throw new Error('unreachable')
    const data = new Uint8Array(await res.arrayBuffer())
    if (data.byteLength > LIMIT) throw new Error('too_large')
    if (!(await this.catalog.verifyAsset(data, sha256))) throw new Error('fingerprint')
    const inspect = { svg: resolver.inspect_svg, png: resolver.inspect_png, jpeg: resolver.inspect_jpeg, webp: resolver.inspect_webp }[kind]
    if (!(JSON.parse(inspect.call(resolver, data)) as { ok: boolean }).ok) throw new Error('unsafe')
    const url = URL.createObjectURL(new Blob([data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer], { type: MIME[kind] }))
    if (this.disposed) URL.revokeObjectURL(url)
    else this.urls.push(url)
    return url
  }

  private cached(sha256: string, size: number, kind: Kind): Promise<string> {
    let hit = this.bytes.get(sha256)
    if (!hit) {
      hit = this.fetchVerified(sha256, size, kind)
      this.bytes.set(sha256, hit)
      hit.catch(() => this.bytes.delete(sha256))
    }
    return hit
  }

  /** The picture of an option, or a failure (the option keeps its name). */
  async option(picture: { sha256: string; bytes: number; kind: string; alt: string }): Promise<Drawn> {
    if (!isKind(picture.kind)) return { url: null, alt: picture.alt, failed: true }
    try {
      return { url: await this.cached(picture.sha256, picture.bytes, picture.kind), alt: picture.alt, failed: false }
    } catch {
      return { url: null, alt: picture.alt, failed: true }
    }
  }

  /** The picture of one on-screen view for the chosen options (option indexes), as the resolver composes it. */
  async view(selected: number[], view: number): Promise<Drawn | null> {
    const visuals = this.catalog.document.visuals
    if (!visuals) return null
    try {
      const resolver = await this.resolverOnce()
      const features = [...this.catalog.document.features]
        .sort((a, b) => a.idx - b.idx)
        .map((f) => ({
          code: f.code,
          name: f.name,
          kind: f.kind,
          options: this.catalog.document.options.filter((o) => o.feature_idx === f.idx).sort((a, b) => a.idx - b.idx).map((o) => ({ idx: o.idx, name: o.name })),
        }))
      const text = resolver.resolve_with_alt ? resolver.resolve_with_alt(JSON.stringify(visuals), selected, JSON.stringify(features)) : resolver.resolve(JSON.stringify(visuals), selected)
      const resolution = JSON.parse(text) as { combination_views?: { view: number; slots: { media: number; alt?: string }[]; alt?: string }[] }
      const cr = resolution.combination_views?.find((v) => v.view === view)
      const def = visuals.combination_views?.find((v) => v.idx === view)
      const slot = cr?.slots[0]
      const entry = slot ? visuals.media?.[slot.media] : undefined
      if (!cr || !def || !slot || !entry) return null
      const alt = slot.alt || cr.alt || entry.alt || def.title
      if (entry.kind === 'external') return { url: entry.ref && entry.ref.startsWith('https://') ? entry.ref : null, alt, failed: false }
      if (entry.kind === 'ours' && entry.sha256 && entry.bytes !== undefined && isKind(entry.format)) {
        return { url: await this.cached(entry.sha256, entry.bytes, entry.format), alt, failed: false }
      }
      return null
    } catch {
      return { url: null, alt: '', failed: true }
    }
  }

  dispose(): void {
    this.disposed = true
    for (const u of this.urls) URL.revokeObjectURL(u)
    this.urls.length = 0
    this.bytes.clear()
  }
}
