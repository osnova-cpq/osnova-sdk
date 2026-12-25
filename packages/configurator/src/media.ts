// The product in one panel (rule 278): the author's pictures first, then the views of the parametric drawing, one at a time, with the
// enlarged view, the downloads and a button that minimises it. It follows apps/storefront/src/media. This file is a separate download
// (`media.js`), fetched only for a catalog with a picture or a drawing. It decides nothing about the product: which picture belongs to
// the choices is the resolver's answer and what the drawing shows is the drawing engine's (rules 2, 276).
import type { AnswerValue, Catalog, Configuration } from '@osnova-cpq/client'
import { h, type Child } from './dom'
import { fileName, pngOf, save, saveBlob, svgBlob } from './download'
import { Drawing, hasDrawing, type DrawingLoader, type DrawingState, type DrawingView } from './drawing'
import { MEDIA_CSS } from './media-styles'
import { mediaStrings, type MediaStrings } from './media-strings'
import type { Lang } from './strings'
import { applyStyles } from './sheet'
import { hasPictures, onScreenViews, Pictures, type Drawn, type Resolved, type ResolverLoader } from './visuals'
import { openZoom } from './zoom'

export interface MediaHost {
  readonly root: ShadowRoot
  readonly catalog: Catalog
  readonly lang: Lang
  readonly fetchFn: typeof fetch
  readonly resolverLoader: ResolverLoader
  readonly drawingLoader: DrawingLoader
  config(): Configuration | null
  /** `redraw` of dom.ts, which the main file carries. */
  redraw(parent: Element, next: Node[]): void
  /** The option indexes that apply: chosen, defaulted or fixed by the engine, without hidden questions. */
  selected(): number[]
  answers(): Record<string, AnswerValue>
  /** The resolver or the drawing engine could not be loaded: the element's error event is sent with the panel's own sentence. */
  failed(during: 'drawing' | 'visuals', message: string): void
}

/** The icons of the row under the picture, as strokes on a 24 grid; each button says its name in `aria-label` and `title`. */
const ICONS = { enlarge: 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14M15 15l6 6M10 7v6M7 10h6', download: 'M12 3v12M7 10l5 5 5-5M4 20h16', up: 'M5 15l7-7 7 7', down: 'M5 9l7 7 7-7' }

function icon(name: keyof typeof ICONS): SVGElement {
  const make = (tag: string, attr: string, value: string) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
    el.setAttribute(attr, value)
    return el
  }
  const svg = make('svg', 'viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  svg.append(make('path', 'd', ICONS[name]))
  return svg
}

type Tab = { key: string; title: string } & ({ picture: number } | { drawing: string })

const styled = new WeakSet<ShadowRoot>()

/** The name on a tab: the author's title without the note in brackets at its end ("View (size is indicative)"), unless two would be alike. */
function shortTitle(tab: Tab, tabs: Tab[]): string {
  const cut = (x: Tab) => ('picture' in x && x.title.replace(/\s*\([^()]*\)\s*$/, '')) || x.title
  const name = cut(tab)
  return tabs.some((x) => x !== tab && cut(x) === name) ? tab.title : name
}

/** Decodes a picture before it is shown (an <img> given a new address is empty for a frame) and says its width to height, 0 when unknown. */
async function decoded(url: string | null | undefined): Promise<number> {
  try {
    if (!url) return 0
    const img = Object.assign(new Image(), { src: url })
    await img.decode()
    return img.naturalWidth / img.naturalHeight || 0
  } catch {
    return 0 // the <img> itself says what is wrong
  }
}

export class MediaUi {
  readonly #host: MediaHost
  readonly #section = h('section', { class: 'panel media', part: 'media' })
  readonly #pictures: Pictures | null
  readonly #drawing: Drawing | null
  #disposed = false
  /** What the resolver answered for the newest choices; null until its first answer. */
  #resolved: Resolved[] | 'failed' | null = null
  #resolvedFor = ''
  #views: DrawingView[] | 'failed' | null = null
  /** What the buyer or the step asked for; it is kept when that view is not offered now, so it comes back by itself. */
  #centred: string | undefined
  readonly #resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => this.#fit())
  #hold: ReturnType<typeof setTimeout> | undefined
  #late = false
  #wanted: string | null = null
  #step = ''
  #figure: { key: string; view: number; drawn: Drawn | null; ratio: number } = { key: '', view: -1, drawn: null, ratio: 0 }
  #drawn: { key: string; view: string; state: DrawingState | null } = { key: '', view: '', state: null }
  #asked = { figure: '', drawn: '' }
  #minimised = false
  #saveFailed = false
  #filled = ''
  #dialog: HTMLDialogElement | null = null
  #lv: (() => void) | null = null

  constructor(host: MediaHost) {
    this.#host = host
    this.#resized?.observe(this.#section)
    if (!styled.has(host.root)) {
      applyStyles(host.root, MEDIA_CSS)
      styled.add(host.root)
    }
    this.#pictures = hasPictures(host.catalog) ? new Pictures(host.catalog, host.resolverLoader, host.fetchFn, () => host.failed('visuals', this.#t.pictureFailed)) : null
    this.#drawing = hasDrawing(host.catalog) ? new Drawing(host.catalog, host.drawingLoader, () => host.failed('drawing', this.#t.drawingFailed)) : null
    if (this.#drawing) {
      const load = () => {
        if (!this.#lv || this.#disposed) return
        this.#lv = null
        void this.#drawing!.views().then((views) => {
          this.#views = views
          this.#show()
        })
      }
      this.#lv = load
      if (onScreenViews(host.catalog).length) setTimeout(load, 3000)
      else load()
    }
  }

  get #t(): MediaStrings { return mediaStrings(this.#host.lang) }

  /** The panel: one node for the element's whole life, so a redraw of the questions never reloads the image. */
  panel(): HTMLElement { return this.#section }

  /** Opening a step that names a view shows it; a step without one leaves the buyer's view alone (rule 69 of the storefront). */
  step(id: string, defaultView: number | null | undefined): void {
    if (id === this.#step) return
    this.#step = id
    if (typeof defaultView === 'number' && onScreenViews(this.#host.catalog).some((v) => v.idx === defaultView)) this.#wanted = `view-${defaultView}`
  }

  /** Called after every redraw of the element, when the panel is in the page. */
  paint(): void {
    const { root, catalog } = this.#host
    const pictures = this.#pictures
    if (pictures) {
      for (const img of root.querySelectorAll<HTMLImageElement>('img[data-sha]:not([src])')) {
        const picture = catalog.document.options.find((o) => o.image?.sha256 === img.dataset.sha)?.image
        if (picture) void pictures.option(picture).then((d) => { const p = img.parentElement; if (!img.isConnected) return; if (d.url) { img.src = d.url; img.alt = d.alt; img.hidden = false; p?.classList.add('loaded') } else if (p?.dataset.shaBox) p.hidden = true })
      }
      if (this.#host.config() && onScreenViews(catalog).length) {
        const selected = this.#host.selected()
        const key = JSON.stringify(selected)
        if (key !== this.#resolvedFor) {
          this.#resolvedFor = key
          const settle = (r: Resolved[] | 'failed') => {
            if (key !== this.#resolvedFor) return
            this.#resolved = r
            this.#show()
          }
          pictures.resolve(selected).then(settle, () => settle('failed'))
        }
      }
    }
    this.#show()
  }

  dispose(): void {
    this.#disposed = true
    this.#resized?.disconnect()
    this.#dialog?.close()
    this.#pictures?.dispose()
    this.#drawing?.dispose()
  }

  #tabs(): Tab[] {
    const r = this.#resolved
    const uk = this.#host.lang === 'uk'
    const views = this.#views
    return [
      ...onScreenViews(this.#host.catalog)
        .filter((v) => !(v.blank && Array.isArray(r) && !r.find((x) => x.view === v.idx)?.slots[0]))
        .map((v): Tab => ({ key: `view-${v.idx}`, title: v.title, picture: v.idx })),
      ...(views === 'failed' ? [{ key: 'dview-', title: this.#t.drawing, drawing: '' }] : (views ?? []).map((v): Tab => ({ key: `dview-${v.id}`, title: uk ? v.label_uk : v.label_en, drawing: v.id }))),
    ]
  }

  /** Asks for the image of the active view when it is not the one at hand, and draws what is known. */
  #show(): void {
    if (this.#disposed) return
    const tabs = this.#tabs()
    const active = tabs.find((x) => x.key === this.#wanted) ?? tabs[0]
    const waiting = this.#drawing !== null && this.#views === null
    this.#section.hidden = !active && !waiting
    if (!active) { this.#lv?.(); return this.#fill(tabs, null, null, waiting ? this.#t.drawingPending : '', false) }
    if ('picture' in active) this.#showPicture(tabs, active, active.picture)
    else this.#showDrawing(tabs, active, active.drawing)
  }

  #showPicture(tabs: Tab[], active: Tab, view: number): void {
    const t = this.#t
    const r = this.#resolved
    if (r === 'failed') { this.#lv?.(); return this.#fill(tabs, active, null, t.pictureFailed, false) }
    const cr = r?.find((x) => x.view === view)
    const key = r ? JSON.stringify(cr ?? view) : ''
    if (cr && key !== this.#figure.key && key !== this.#asked.figure) {
      this.#asked.figure = key
      void this.#pictures?.picture(cr, active.title).then(async (drawn) => {
        const ratio = await decoded(drawn?.url)
        if (key !== this.#asked.figure) return
        this.#asked.figure = ''
        this.#figure = { key, view, drawn, ratio }
        this.#show()
      })
    }
    // the last picture stays, dimmed, while the next one is fetched; a picture of another view never stands under this view's title
    const settled = key === this.#figure.key || (r !== null && !cr)
    if (r && settled) this.#lv?.()
    const d = this.#figure.view === view && (cr || !r) ? this.#figure.drawn : null
    this.#fill(tabs, active, d?.url ? { src: d.url, alt: d.alt, ...(d.kind ? { kind: d.kind } : {}) } : null, d?.failed ? t.pictureFailed : '', !settled)
  }

  #showDrawing(tabs: Tab[], active: Tab, view: string): void {
    const t = this.#t
    const cfg = this.#host.config()
    if (this.#views === 'failed') return this.#fill(tabs, active, null, t.drawingFailed, false)
    // the engine is asked only about a settled, complete configuration (as the storefront does)
    if (!cfg || cfg.status !== 'valid' || !cfg.complete) {
      this.#asked.drawn = ''
      return this.#fill(tabs, active, null, t.drawingPending, false)
    }
    const lang = this.#host.lang
    const { numbers, texts } = this.#inputs()
    const key = JSON.stringify([cfg.raw, numbers, texts, lang, view])
    if (key === this.#drawn.key) this.#asked.drawn = ''
    else if (key !== this.#asked.drawn) {
      this.#asked.drawn = key
      void this.#drawing?.draw(cfg.raw, numbers, texts, lang, view, () => key !== this.#asked.drawn).then(async (state) => {
        if (state.status === 'ready') await decoded(state.url)
        if (key !== this.#asked.drawn) return
        this.#asked.drawn = ''
        this.#drawn = { key, view, state }
        this.#show()
      })
    }
    const settled = key === this.#drawn.key
    const state = settled || this.#drawn.view === view ? this.#drawn.state : null
    if (state?.status === 'ready') return this.#fill(tabs, active, { src: state.url, alt: state.alt, kind: 'drawing' }, '', !settled)
    const says = { incomplete: t.drawingIncomplete, invalid: t.drawingInvalid, absent: t.drawingAbsent, failed: t.drawingFailed }
    this.#fill(tabs, active, null, settled && state ? says[state.status] : '', !settled)
  }

  /** A photo close to the frame's shape fills it, losing a sliver at its edges; one of another shape, like every drawing, is shown whole. */
  #fit(): void {
    const figure = this.#section.querySelector<HTMLElement>('figure.picture')
    if (!figure) return
    const off = (this.#figure.ratio * figure.clientHeight) / figure.clientWidth
    figure.classList.toggle('fill', off > 0.8 && off < 1.25)
  }

  /** The buyer's numbers and texts as the engine's facts take them (indexes, as for the evaluation). */
  #inputs(): { numbers: [number, number][]; texts: [number, string][] } {
    const { document: doc } = this.#host.catalog
    const answers = this.#host.answers()
    const numbers: [number, number][] = []
    for (const n of doc.numbers ?? []) {
      const v = answers[n.code]
      if (typeof v === 'number') numbers.push([n.idx, v])
    }
    const texts: [number, string][] = []
    for (const x of doc.texts ?? []) {
      const v = answers[x.code]
      if (typeof v === 'string' && v !== '') texts.push([x.idx, v])
    }
    return { numbers, texts }
  }

  #fill(tabs: Tab[], active: Tab | null, image: { src: string; alt: string; kind?: string } | null, says: string, busy: boolean): void {
    const { lang, root } = this.#host
    const key = JSON.stringify([tabs, active, image, says, busy, lang, this.#minimised, this.#saveFailed])
    if (key === this.#filled) return
    // most pictures are ready within a frame or two: the name and the picture change together, without an empty frame between them
    if (!image && busy && !says && !this.#late && this.#section.querySelector('figure img')) {
      this.#hold ??= setTimeout(() => {
        this.#hold = undefined
        this.#late = true
        this.#show()
        this.#late = false
      }, 150)
      return
    }
    clearTimeout(this.#hold)
    this.#hold = undefined
    this.#filled = key
    const t = this.#t
    const drawing = active ? 'drawing' in active : this.#drawing !== null
    const section = this.#section
    // the button that minimises moves between the rows: it keeps the focus
    const focus = section.contains(root.activeElement) ? root.activeElement?.getAttribute('data-focus') : null
    section.setAttribute('aria-label', t.product)
    const title = active?.title ?? t.drawing
    const button = (id: string, label: Child, name: string, onclick: () => void) =>
      h('button', { type: 'button', class: 'btn', part: 'button', 'data-focus': id, 'aria-label': name, title: name, disabled: busy, onclick }, label)
    const img = (props: Record<string, string>) => (image ? h('img', { src: image.src, referrerpolicy: 'no-referrer', ...props }) : null)
    const min = this.#minimised
    const toggle = h('button', {
      type: 'button', class: 'btn quiet', part: 'button', 'data-focus': 'media-toggle', 'aria-expanded': String(!min), 'aria-label': min ? t.showLabel : t.minimiseLabel, title: min ? t.showLabel : t.minimiseLabel,
      onclick: () => { this.#minimised = !min; this.#show() },
    }, icon(min ? 'down' : 'up'))
    // one header row: the names of the views (or the only one's title), and the button that acts on the whole panel at its end
    const head = h('div', { class: 'media-head' },
      min
        ? h('div', { class: 'media-strip' }, img({ alt: '' }), h('span', { title }, active ? shortTitle(active, tabs) : title))
        // a drawing still to come adds its names to the row, so a picture before it has its own there already
        : tabs.length > 1 || (active && this.#drawing !== null && this.#views === null)
          ? h('div', { class: 'tabs', role: 'group', 'aria-label': t.views }, ...tabs.map((x) => h('button', {
            type: 'button', class: 'btn tab', part: 'button', 'aria-pressed': String(x.key === active?.key), 'data-focus': x.key, title: x.title,
            onclick: () => { this.#wanted = x.key; this.#saveFailed = false; this.#show() },
          }, shortTitle(x, tabs))))
          // a lone view has no buttons: its title, which may say how exact a picture is, stands in their place
          : h('p', { class: 'media-title' }, title),
      toggle)
    const enlarge = image && active
      ? () => {
          const full = drawing ? this.#drawing?.enlarged() : null
          this.#dialog = openZoom(root, t, { src: full ?? image.src, alt: image.alt, title: active.title, drawing }, () => {
            this.#dialog = null
            if (full) URL.revokeObjectURL(full)
            section.querySelector<HTMLElement>('[data-focus=media-enlarge]')?.focus()
          })
        }
      : undefined
    const tools: Child[] = image && active && enlarge
      ? [
          ...(drawing
            // one icon for both files of a drawing; the choice closes with either
            ? [h('details', { class: 'files', onclick: (e) => { if ((e.target as Element).closest('button')) (e.currentTarget as HTMLDetailsElement).open = false } },
                h('summary', { class: 'btn', 'data-focus': 'media-files', 'aria-label': t.download, title: t.download }, icon('download')),
                h('div', { class: 'files-menu' }, button('media-svg', 'SVG', t.downloadSvg, () => void this.#save(active, 'svg')), button('media-png', 'PNG', t.downloadPng, () => void this.#save(active, 'png'))))]
            : image.kind ? [button('media-save', icon('download'), t.downloadPicture, () => save(image.src, fileName(active.title, image.kind as string)))] : []),
          button('media-enlarge', icon('enlarge'), drawing ? t.enlargeDrawing : t.enlargePicture, enlarge),
        ]
      : []
    this.#host.redraw(section, [head, ...(min
      ? []
      : [
          h('div', { class: 'media-stage' }, h('figure', { id: 'view', onclick: enlarge, ...(drawing ? { class: 'drawing', part: 'drawing', 'aria-label': t.drawing } : { class: 'picture', part: 'picture', 'aria-label': t.picture }), ...(busy ? { 'aria-busy': 'true' } : {}) },
            img({ alt: image?.alt ?? '' }) ?? (says ? h('p', { class: 'hint', role: 'status' }, says) : null)),
          h('div', { class: 'tools' }, ...tools)),
          this.#saveFailed ? h('p', { class: 'hint', role: 'status' }, t.downloadFailed) : null,
        ])].filter((n) => n !== null))
    this.#fit()
    if (focus) section.querySelector<HTMLElement>(`[data-focus="${focus}"]`)?.focus()
    // the names stand in one row: a newly shown one comes to its middle, so both neighbours can be reached
    const tab = section.querySelector<HTMLElement>('.tab[aria-pressed=true]')
    const row = tab?.parentElement
    if (tab && row && this.#centred !== active?.key) {
      this.#centred = active?.key
      row.scrollLeft = tab.offsetLeft - row.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2
    }
  }

  async #save(tab: Tab, kind: 'svg' | 'png'): Promise<void> {
    let ok = false
    try {
      const svg = this.#drawing?.sheet()
      if (svg) {
        saveBlob(kind === 'svg' ? svgBlob(svg) : await pngOf(svg), `${tab.key.replace('dview', 'drawing')}.${kind}`)
        ok = true
      }
    } catch {
      /* said below */
    }
    this.#saveFailed = !ok
    this.#show()
  }
}

export const create = (host: MediaHost): MediaUi => new MediaUi(host)
