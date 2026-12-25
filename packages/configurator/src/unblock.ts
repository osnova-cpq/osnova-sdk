// Lazy "How to choose this?" resolver panel (`unblock.js`, rule 281): loaded only when a buyer explicitly clicks to resolve
// a blocked option. Decides nothing: calls @osnova-cpq/client/resolve over the engine's /v1/evaluate endpoint.
import type { AnswerValue, Catalog, Configuration, EvaluateResponse, Session } from '@osnova-cpq/client'
import { deviceToday } from '@osnova-cpq/client/dates'
import { formatMoney } from '@osnova-cpq/client/format'
import { resolveOption, type ResolveAnswer, type ResolveOptionResult, type ResolvePatchEntry } from '@osnova-cpq/client/resolve'
import { h } from './dom'
import { sub, unblockStrings, type Lang } from './unblock-strings'

export interface UnblockHost {
  readonly catalog: Catalog
  readonly lang: Lang
  session(): Session | null
  config(): Configuration | null
  answers(): Record<string, AnswerValue>
  finished(): string[]
  leftEmpty(): string[] | null
  hidden(): Set<string>
  vat(): HTMLElement | null
  apply(patch: ResolvePatchEntry[]): void
  render(): void
}

export class UnblockUi {
  readonly #host: UnblockHost
  #state: { key: string; phase: 'loading' | 'done' | 'error'; result?: ResolveOptionResult } | null = null
  #token = 0

  constructor(host: UnblockHost) {
    this.#host = host
  }

  get activeKey(): string | null {
    return this.#state?.key ?? null
  }

  clear(): void {
    this.#token++
    this.#state = null
  }

  async resolve(featureCode: string, optionCode: string): Promise<void> {
    const catalog = this.#host.catalog
    const session = this.#host.session()
    const cfg = this.#host.config()
    if (!session || !cfg || !catalog.transport) return
    const key = `${featureCode}:${optionCode}`
    const token = ++this.#token
    this.#state = { key, phase: 'loading' }
    this.#host.render()
    try {
      const defaulted = new Map<string, string[]>()
      for (const d of cfg.defaultsApplied) defaulted.set(d.feature, [...(defaulted.get(d.feature) ?? []), d.option])
      const answers: ResolveAnswer[] = []
      for (const f of cfg.featureList) {
        const sel = [...f.selected, ...(defaulted.get(f.code) ?? []).filter((o) => !f.selected.includes(o))]
        if (sel.length === 0) continue
        answers.push(f.kind === 'multi_choice' ? { question: f.code, options: sel } : { question: f.code, option: sel[0]! })
      }
      const rawAnswers = this.#host.answers()
      const numbers: [number, number][] = []
      for (const n of catalog.document.numbers ?? []) {
        const v = rawAnswers[n.code]
        if (typeof v === 'number') numbers.push([n.idx, v])
      }
      const texts: [number, string][] = []
      for (const x of catalog.document.texts ?? []) {
        const v = rawAnswers[x.code]
        if (typeof v === 'string' && v !== '') texts.push([x.idx, v])
      }
      const hasDate = (catalog.document.numbers ?? []).some((n) => n.display === 'date')
      const hidden = this.#host.hidden()
      const leftEmpty = this.#host.leftEmpty()
      const result = await resolveOption({
        document: catalog.document,
        rulesetVersion: catalog.version,
        region: session.options.region,
        currency: session.options.currency,
        questionCode: featureCode,
        optionCode,
        answers,
        finished: this.#host.finished(),
        ...(leftEmpty ? { leftEmpty: leftEmpty.filter((c) => !hidden.has(c)) } : {}),
        ...(numbers.length ? { numbers } : {}),
        ...(texts.length ? { texts } : {}),
        ...(hasDate ? { today: deviceToday() } : {}),
        initialReply: cfg.raw,
        complete: false,
        evaluate: (req) => catalog.transport!.post<EvaluateResponse>('/v1/evaluate', req),
      })
      if (token !== this.#token || this.#state?.key !== key) return
      this.#state = { key, phase: 'done', result }
      this.#host.render()
    } catch {
      if (token !== this.#token || this.#state?.key !== key) return
      this.#state = { key, phase: 'error' }
      this.#host.render()
    }
  }

  panel(featureCode: string, optionCode: string): Node | null {
    const key = `${featureCode}:${optionCode}`
    const u = this.#state
    if (!u || u.key !== key) return null
    const t = unblockStrings(this.#host.lang)
    if (u.phase === 'loading') return h('div', { class: 'unblock-box', role: 'status', 'data-unblock-panel': key }, t.checking)
    const cancelBtn = h('button', { type: 'button', class: 'btn', part: 'button', 'data-focus': `unblock-cancel-${key}`, 'data-unblock-cancel': key, onclick: () => { this.clear(); this.#host.render() } }, t.cancel)
    if (u.phase === 'error' || !u.result) {
      return h('div', { class: 'unblock-box', 'data-unblock-panel': key }, h('p', { class: 'error' }, t.failed), h('div', { class: 'unblock-actions' }, cancelBtn))
    }
    const res = u.result
    if (res.status === 'unresolved') {
      const names = res.blockingNumbers.map((b) => b.name).join(', ')
      const msg = res.reason === 'EXCLUDED_BY_NUMBER' && names ? sub(t.byNumber, { name: names }) : t.unavailable
      return h('div', { class: 'unblock-box', 'data-unblock-panel': key }, h('p', { class: 'hint' }, msg), h('div', { class: 'unblock-actions' }, cancelBtn))
    }
    const other = res.patch.filter((p) => p.question !== featureCode)
    const shownPatch = other.length > 0 ? other : res.patch
    const line = (p: ResolvePatchEntry) => {
      if (p.action === 'clear') return sub(t.clear, { question: p.questionName })
      const optLabel = p.optionNames?.join(', ') ?? p.optionName ?? p.options?.join(', ') ?? p.option ?? ''
      return p.action === 'change' ? sub(t.change, { question: p.questionName, option: optLabel }) : sub(t.set, { question: p.questionName, option: optLabel })
    }
    const decimals = this.#host.catalog.document.currencies.find((c) => c.code === res.currency)?.decimals
    return h('div', { class: 'unblock-box', 'data-unblock-panel': key },
      h('div', {}, t.intro),
      h('ul', {}, ...shownPatch.map((p) => h('li', {}, line(p)))),
      res.afterTotalMinor !== null ? h('div', { 'data-unblock-total': key }, sub(t.total, { amount: formatMoney(res.afterTotalMinor, res.currency, this.#host.lang, decimals === undefined ? {} : { decimals }) }), this.#host.vat()) : null,
      h('div', { class: 'unblock-actions' },
        h('button', { type: 'button', class: 'btn primary', part: 'button primary', 'data-focus': `unblock-apply-${key}`, 'data-unblock-apply': key, onclick: () => { this.clear(); this.#host.apply(res.patch) } }, t.apply),
        cancelBtn))
  }
}

export const create = (host: UnblockHost): UnblockUi => new UnblockUi(host)
