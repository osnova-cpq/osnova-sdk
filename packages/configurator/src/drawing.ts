// Parametric drawing (rule 278 here, rules 159, 232, 236): the drawing engine (Rust, Wasm) collects the facts from the catalog
// document and the engine's reply, validates the mapping and draws. This file only passes JSON strings in and out and shows the
// result as an <img> from a blob: URL, never as inline markup. The engine is loaded only when the catalog has `product_drawing`,
// and only the buyer's `preview` mode is ever asked for (never `technical`).
import type { Catalog } from '@osnova-cpq/client'

export interface DrawingEngine {
  families_json(): string
  collect_facts_json(docJson: string, replyJson: string, requestJson: string): string
  execute_drawing(
    mappingJson: string,
    factsJson: string,
    mode: string,
    lang: string,
    includeSvg: boolean,
    viewFilter: string | null | undefined,
    embedMetadataInSvg: boolean,
    /** `true`: only the product with its overall dimensions, cut to its own size; the whole sheet adds every other dimension, notes, header and legend. */
    bare?: boolean,
  ): string
}

export type DrawingLoader = () => Promise<DrawingEngine>

/** A view of the catalog's drawing family, as the engine names it. */
export interface DrawingView {
  id: string
  label_uk: string
  label_en: string
}

export type DrawingState =
  | { status: 'ready'; url: string; alt: string }
  | { status: 'incomplete' }
  | { status: 'invalid' }
  /** The family has the view but this configuration's drawing does not. */
  | { status: 'absent' }
  | { status: 'failed' }

interface FamilyResult {
  status: 'ok' | 'incomplete' | 'invalid'
  metadata?: { alt_text?: string; views?: unknown[] } | null
  svg?: string | null
}

/** Only a catalog with a drawing mapping loads the engine. */
export function hasDrawing(catalog: Catalog): boolean {
  return Boolean((catalog.document as { product_drawing?: unknown }).product_drawing)
}

export class Drawing {
  private engine: Promise<DrawingEngine> | null = null
  private url: string | null = null
  /** The last drawing's sheet with every view on it, made only when the buyer saves it. */
  private whole: (() => string | null) | null = null
  /** The view on screen as a whole sheet, made only when the buyer enlarges it. */
  private explained: (() => string | null) | null = null
  private disposed = false

  constructor(
    private readonly catalog: Catalog,
    private readonly load: DrawingLoader,
    private readonly onLoadError?: () => void,
  ) {}

  private engineOnce(): Promise<DrawingEngine> {
    if (!this.engine) {
      this.engine = this.load()
      this.engine.catch(() => { if (!this.disposed) this.onLoadError?.() })
    }
    return this.engine
  }

  /** The views of the catalog's family; empty for a family the engine does not draw, `failed` when it cannot be loaded. */
  async views(): Promise<DrawingView[] | 'failed'> {
    const mapping = (this.catalog.document as { product_drawing?: { kind: string; gen: number } }).product_drawing
    if (!mapping) return []
    try {
      const engine = await this.engineOnce()
      const families = JSON.parse(engine.families_json()) as { kind: string; v: number; views: DrawingView[] }[]
      return families.find((f) => f.kind === mapping.kind && f.v === mapping.gen)?.views ?? []
    } catch {
      return 'failed'
    }
  }

  /** The `preview` drawing of one view for the engine's reply (`reply` is the raw reply). The previous blob URL is revoked. `superseded` says the
   * caller has moved on: nothing is made then. */
  async draw(reply: unknown, numbers: [number, number][], texts: [number, string][], lang: 'en' | 'uk', view: string, superseded: () => boolean = () => false): Promise<DrawingState> {
    const mapping = (this.catalog.document as { product_drawing?: unknown }).product_drawing
    if (!mapping) return { status: 'failed' }
    try {
      const engine = await this.engineOnce()
      const facts = engine.collect_facts_json(JSON.stringify(this.catalog.document), JSON.stringify(reply), JSON.stringify({ numbers, texts }))
      const render = (one: string | undefined, bare: boolean) => JSON.parse(engine.execute_drawing(JSON.stringify(mapping), facts, 'preview', lang, true, one, true, bare)) as FamilyResult
      // the small picture leaves the sheet's texts to the enlarged one, so the product itself is as large as it can be
      const res = render(view || undefined, true)
      // a draw the page no longer waits for makes no URL, so it can never revoke the one on screen
      if (this.disposed || superseded()) return { status: 'failed' }
      if (res.status === 'incomplete') return { status: 'incomplete' }
      if (res.status === 'invalid') return { status: 'invalid' }
      if (res.status === 'ok' && res.metadata?.views?.length === 0) return { status: 'absent' }
      if (res.status === 'ok' && res.svg) {
        const url = URL.createObjectURL(new Blob([res.svg], { type: 'image/svg+xml' }))
        this.revoke()
        this.url = url
        this.whole = () => render(undefined, false).svg ?? res.svg ?? null
        this.explained = () => render(view || undefined, false).svg ?? null
        return { status: 'ready', url, alt: res.metadata?.alt_text ?? '' }
      }
      return { status: 'failed' }
    } catch {
      return { status: 'failed' }
    }
  }

  /** The sheet to save: every view of the drawing on screen, as the storefront's downloads (rule 236). Leaves the shown image alone. */
  sheet(): string | null {
    try {
      return this.whole?.() ?? null
    } catch {
      return null
    }
  }

  /** The view on screen as a whole sheet (header and legend), for the enlarged picture; the caller revokes the URL. */
  enlarged(): string | null {
    try {
      const svg = this.explained?.()
      return svg ? URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })) : null
    } catch {
      return null
    }
  }

  private revoke(): void {
    if (this.url) URL.revokeObjectURL(this.url)
    this.url = null
  }

  dispose(): void {
    this.disposed = true
    this.revoke()
  }
}
