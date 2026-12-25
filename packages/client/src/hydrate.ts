// Hydration engine: joins wire responses with the catalog document (FR-006).
// Business rules only exist in Rust; the SDK joins, formats, and indexes in O(1).
import type { EvaluateResponse, InvalidReply, NumberAnswer, Selection, ValidReply } from '@osnova-cpq/api-types'
import type { Catalog } from './catalog'
import { isoFromDays } from './dates'
import { ContractError, outOfStep } from './errors'
import {
  featureCode,
  hydrateBom,
  hydrateTrace,
  mapReason,
  optionCode,
  resolvePriceLine,
} from './hydrateHelpers'
import type {
  Configuration,
  HydratedAlternative,
  HydratedConflict,
  HydratedFeature,
  HydratedHidden,
  HydratedMissing,
  HydratedNotice,
  HydratedNumber,
  HydratedOption,
  HydratedPrice,
  HydratedPriceDetail,
  HydratedPriceLine,
  HydratedReason,
  HydratedText,
  HydratedValue,
} from './hydrateTypes'
import { Money } from './money'
import { formatScaled } from './scaled'

export * from './hydrateTypes'

export function hydrateConfiguration(
  catalog: Catalog,
  reply: EvaluateResponse,
  requestSelections: Selection[] = [],
  activeFinished: string[] = [],
  questionErrors: Record<string, { code: string; message: string }> = {},
  droppedAnswers: string[] = [],
  fallbackNames = true,
  requestNumbers: NumberAnswer[] = [],
): Configuration {
  if (!reply || typeof reply !== 'object') {
    throw new ContractError(
      'Invalid evaluate response: expected object. The engine and this SDK may be out of step.',
      new TypeError('Evaluate response is not an object')
    )
  }

  const absent = reply.v === undefined || reply.v === null
    ? 'v'
    : !reply.ruleset_version ? 'ruleset_version' : !reply.status ? 'status' : null
  if (absent) {
    throw new ContractError(
      `Missing required member '${absent}' in evaluate response: the engine and this SDK may be out of step.`
    )
  }

  if (reply.status === 'invalid') {
    return blankConfiguration(catalog, reply, hydrateConflicts(catalog, reply), droppedAnswers)
  }

  if (reply.status === 'valid') {
    if (
      typeof reply.complete !== 'boolean' ||
      typeof reply.can_finalize !== 'boolean' ||
      !reply.notices
    ) {
      throw new ContractError(
        "Missing required member in valid evaluate response: the engine and this SDK may be out of step."
      )
    }
    return hydrateValidReply(catalog, reply, requestSelections, activeFinished, questionErrors, droppedAnswers, fallbackNames, requestNumbers)
  }

  return blankConfiguration(catalog, reply, [], droppedAnswers)
}

/** The codes of the given indexes; an index the catalog does not have is left out. */
const codesOf = (indexes: readonly number[] | undefined, entry: (idx: number) => { code: string } | undefined): string[] =>
  (indexes ?? []).flatMap((idx) => entry(idx)?.code || [])

/** The `hidden` or `missing` lists of a reply by code. */
function named(catalog: Catalog, features?: number[], numbers?: number[], texts?: number[]): HydratedHidden & HydratedMissing {
  const lists = {
    features: codesOf(features, (idx) => catalog.featureByIdx(idx)),
    numbers: codesOf(numbers, (idx) => catalog.numberByIdx(idx)),
    texts: codesOf(texts, (idx) => catalog.textByIdx(idx)),
  }
  const all = new Set([...lists.features, ...lists.numbers, ...lists.texts])
  return { ...lists, has: (code: string) => all.has(code) }
}

/** A reply with no domains (invalid, or a status this SDK does not know): every option open, nothing priced. */
function blankConfiguration(
  catalog: Catalog,
  reply: any,
  conflicts: HydratedConflict[],
  droppedAnswers: string[],
): Configuration {
  const features: Record<string, HydratedFeature> = {}
  const featureList: HydratedFeature[] = []

  for (const rawFeat of catalog.document.features) {
    const catFeat = catalog.feature(rawFeat.code)
    const options: Record<string, HydratedOption> = {}
    const optionList: HydratedOption[] = []

    for (const catOpt of catFeat?.options ?? []) {
      const opt: HydratedOption = {
        code: catOpt.code,
        name: catOpt.name,
        state: 'available',
        reasons: [],
        ...(catOpt.picture ? { picture: catOpt.picture } : {}),
      }
      options[catOpt.code] = opt
      optionList.push(opt)
    }

    const feat: HydratedFeature = {
      code: rawFeat.code,
      name: rawFeat.name,
      kind: rawFeat.kind,
      options,
      optionList,
      selected: [],
      isFinished: false,
    }
    features[rawFeat.code] = feat
    featureList.push(feat)
  }

  return {
    status: reply.status,
    complete: false,
    canFinalize: false,
    rulesetVersion: reply.ruleset_version,
    features,
    featureList,
    numbers: {},
    texts: {},
    values: {},
    price: null,
    bom: [],
    hidden: named(catalog),
    missing: named(catalog),
    notices: [],
    conflicts,
    alternatives: {},
    usesToday: false,
    defaultsApplied: [],
    dropped: droppedAnswers,
    raw: reply,
  }
}

function hydrateValidReply(
  catalog: Catalog,
  reply: ValidReply,
  requestSelections: Selection[],
  activeFinished: string[],
  questionErrors: Record<string, { code: string; message: string }>,
  droppedAnswers: string[],
  fallbackNames: boolean,
  requestNumbers: NumberAnswer[],
): Configuration {
  // 1. Build selection lookup sets
  const selectionsByFeat = new Map<number, Set<number>>()
  for (const [fi, oi] of requestSelections) {
    if (!selectionsByFeat.has(fi)) {
      selectionsByFeat.set(fi, new Set())
    }
    selectionsByFeat.get(fi)!.add(oi)
  }

  // 2. Build domain lookup sets & defensively validate indices
  const domainsByFeat = new Map<number, Set<number>>()
  if (reply.domains) {
    for (const [fi, optIndices] of reply.domains) {
      const feat = catalog.featureByIdx(fi) ?? outOfStep(`feature index ${fi} in domains`, `Feature index ${fi}`)
      const optSet = new Set<number>()
      for (const oi of optIndices) {
        if (!catalog.optionByIdx(oi)) {
          outOfStep(`option index ${oi} for feature "${feat.code}" (index ${fi}) in domains`, `Option index ${oi}`)
        }
        optSet.add(oi)
      }
      domainsByFeat.set(fi, optSet)
    }
  }

  // Defensively validate numbers indices
  const allNumberIndices: number[] = [
    ...(reply.hidden?.numbers ?? []),
    ...(reply.missing_numbers ?? []),
    ...((reply as any).numbers ? (reply as any).numbers.map((e: any) => (Array.isArray(e) ? e[0] : e)) : []),
  ]
  for (const ni of allNumberIndices) {
    if (!catalog.numberByIdx(ni)) outOfStep(`number question index ${ni} in reply`, `Number index ${ni}`)
  }

  // Defensively validate texts indices
  const allTextIndices: number[] = [
    ...(reply.hidden?.texts ?? []),
    ...(reply.missing_texts ?? []),
    ...(reply.texts ? reply.texts.map(([ti]) => ti) : []),
  ]
  for (const ti of allTextIndices) {
    if (!catalog.textByIdx(ti)) outOfStep(`text question index ${ti} in reply`, `Text index ${ti}`)
  }

  // Defensively validate price lines indices
  if (reply.price?.lines) {
    for (const pl of reply.price.lines) {
      const idx = Array.isArray(pl) ? pl[0] : (pl as any).idx
      resolvePriceLine(catalog, idx)
    }
  }

  const chosenByFeat = new Map<number, Set<number>>()
  if (reply.chosen) {
    for (const [fi, opts] of reply.chosen) {
      chosenByFeat.set(fi, new Set(opts))
    }
  }

  // 3. Build unavailable reasons lookup
  const unavailableByFeatOpt = new Map<string, any>()
  if (reply.why?.entries) {
    for (const u of reply.why.entries) {
      unavailableByFeatOpt.set(`${u.feature}:${u.option}`, u)
    }
  }

  const activeFinishedSet = new Set(activeFinished)

  // 4. Hydrate features and options
  const features: Record<string, HydratedFeature> = {}
  const featureList: HydratedFeature[] = []

  for (const rawFeat of catalog.document.features) {
    const featSelections = selectionsByFeat.get(rawFeat.idx) ?? new Set()
    const featDomains = domainsByFeat.get(rawFeat.idx)
    const featChosen = chosenByFeat.get(rawFeat.idx)

    const options: Record<string, HydratedOption> = {}
    const optionList: HydratedOption[] = []
    const selectedCodes: string[] = []

    const catFeat = catalog.feature(rawFeat.code)
    const catOptions = catFeat?.options ?? []

    for (const catOpt of catOptions) {
      let state: 'chosen' | 'available' | 'unavailable' = 'available'

      if (rawFeat.kind === 'multi_choice') {
        if (featSelections.has(catOpt.idx) || featChosen?.has(catOpt.idx)) {
          state = 'chosen'
          selectedCodes.push(catOpt.code)
        } else if (featDomains && !featDomains.has(catOpt.idx)) {
          state = 'unavailable'
        }
      } else {
        if (featSelections.has(catOpt.idx)) {
          state = 'chosen'
          selectedCodes.push(catOpt.code)
        } else if (featDomains && !featDomains.has(catOpt.idx)) {
          state = 'unavailable'
        }
      }

      const reasons: HydratedReason[] = []
      if (state === 'unavailable') {
        const u = unavailableByFeatOpt.get(`${rawFeat.idx}:${catOpt.idx}`)
        if (u) {
          reasons.push(mapReason(catalog, rawFeat, u))
        }
      }

      const hydratedOpt: HydratedOption = {
        code: catOpt.code,
        name: catOpt.name,
        state,
        reasons,
        ...(catOpt.picture ? { picture: catOpt.picture } : {}),
      }

      options[catOpt.code] = hydratedOpt
      optionList.push(hydratedOpt)
    }

    const hydratedFeat: HydratedFeature = {
      code: rawFeat.code,
      name: rawFeat.name,
      kind: rawFeat.kind,
      options,
      optionList,
      selected: selectedCodes,
      isFinished: activeFinishedSet.has(rawFeat.code),
    }

    features[rawFeat.code] = hydratedFeat
    featureList.push(hydratedFeat)
  }

  // 5. Hydrate numbers
  const numbers: Record<string, HydratedNumber> = {}
  if (catalog.document.numbers) {
    const numberAnswers = new Map<number, number>(requestNumbers)
    for (const num of catalog.document.numbers) {
      const catNum = catalog.number(num.code)
      if (!catNum) continue

      // the answer this reply was asked with, else the catalog's default
      const value = numberAnswers.get(num.idx) ?? catNum.defaultValue ?? undefined
      let formatted: string | undefined
      if (value !== undefined) {
        if (catNum.display === 'date') {
          formatted = isoFromDays(value) ?? undefined
        } else {
          formatted = formatScaled(value, catNum.scale)
        }
      }

      numbers[num.code] = {
        code: num.code,
        name: num.name,
        unit: num.unit ?? undefined,
        scale: num.scale,
        display: num.display ?? undefined,
        value,
        formatted,
        error: questionErrors[num.code],
      }
    }
  }

  // 6. Hydrate texts
  const texts: Record<string, HydratedText> = {}
  const wireTextAnswers = new Map<number, string>(reply.texts ?? [])

  if (catalog.document.texts) {
    for (const txt of catalog.document.texts) {
      const val = wireTextAnswers.get(txt.idx) ?? txt.default ?? undefined

      texts[txt.code] = {
        code: txt.code,
        name: txt.name,
        form: txt.form,
        maxLength: txt.max_length,
        constraintKind: txt.constraint,
        value: val,
        error: questionErrors[txt.code],
      }
    }
  }

  // 6b. Shown formula values: the engine's numbers with the document's names, units and scales
  const values: Record<string, HydratedValue> = {}
  const formulas = (catalog.document as { formulas?: { idx: number; code: string; name: string; unit?: string; scale: number }[] }).formulas ?? []
  for (const [idx, value] of (reply as { values?: [number, number][] }).values ?? []) {
    const f = formulas.find((x) => x.idx === idx) ?? outOfStep(`formula index ${idx} in reply`, `Formula index ${idx}`)
    const text = formatScaled(value, f.scale)
    values[f.code] = { code: f.code, name: f.name, unit: f.unit, scale: f.scale, value, formatted: f.unit ? `${text} ${f.unit}` : text }
  }

  // 7. Hydrate price
  let price: HydratedPrice | null = null
  if (reply.price) {
    const currency = reply.price.currency
    const decimals = catalog.currency(currency).decimals
    const total = new Money(reply.price.total, currency, decimals)

    const hydrateLines = (raw: readonly (readonly [number, number])[]): HydratedPriceLine[] =>
      raw.map(([idx, amount]) => {
        const pl = catalog.priceLineByIdx(idx)
        return {
          code: pl?.code ?? `line_${idx}`,
          name: pl?.name ?? (fallbackNames ? `Price line ${idx}` : ''),
          kind: pl?.kind ?? 'fixed',
          amount: new Money(amount, currency, decimals),
        }
      })
    const lines = hydrateLines(reply.price.lines)
    const rec = (reply.price as { recommended?: { total: number; lines: [number, number][] } }).recommended
    const recommended = rec ? { total: new Money(rec.total, currency, decimals), lines: hydrateLines(rec.lines) } : undefined

    const recurring = reply.price.recurring.map((r) => ({
      period: r.period,
      total: new Money(r.total, currency, decimals),
    }))

    const detail: HydratedPriceDetail[] | undefined = reply.price.detail?.map((d) => {
      const pl = catalog.priceLineByIdx(d.node)
      const qNum = 'number' in d && d.number !== undefined ? catalog.numberByIdx(d.number) : undefined
      return {
        lineCode: pl?.code ?? `line_${d.node}`,
        kind: d.kind,
        band: 'band' in d ? d.band : undefined,
        quantity: 'quantity' in d ? d.quantity : undefined,
        quantityNumberCode: qNum?.code,
        way: 'way' in d ? d.way : undefined,
        included: 'included' in d ? d.included : undefined,
        extra: 'extra' in d ? d.extra : undefined,
        blocks: 'blocks' in d ? d.blocks : undefined,
        formula: 'formula' in d ? d.formula : undefined,
        value: 'value' in d ? d.value : undefined,
      }
    })

    const trace = reply.price.trace
      ? hydrateTrace(catalog, reply.price.trace, currency, decimals)
      : undefined

    price = {
      currency,
      total,
      lines,
      recurring,
      ...(detail ? { detail } : {}),
      ...(trace ? { trace } : {}),
      ...(recommended ? { recommended } : {}),
    }
  }

  const bom = hydrateBom(catalog, reply.bom)

  // 8. Hydrate hidden and missing
  const hidden: HydratedHidden = named(catalog, reply.hidden?.features, reply.hidden?.numbers, reply.hidden?.texts)
  const missing: HydratedMissing = named(catalog, reply.missing?.features, reply.missing_numbers, reply.missing_texts)

  // 10. Hydrate notices
  const notices: HydratedNotice[] = (reply.notices?.entries ?? []).map((n) => {
    return {
      ruleIdx: n.rule,
      severity: n.severity,
      message: (n as any).message ?? catalog.ruleMessage(n.rule) ?? 'Advisory rule applies.',
    }
  })

  // 11. Hydrate alternatives
  const alternatives: Record<string, HydratedAlternative> = {}
  if (reply.alternatives) {
    for (const alt of reply.alternatives) {
      const feat = catalog.featureByIdx(alt.feature)
      if (!feat) continue

      const availableOptions = codesOf(alt.domain, (idx) => catalog.optionByIdx(idx))

      const reasonsByOpt: Record<string, HydratedReason[]> = {}
      for (const u of alt.entries) {
        const opt = catalog.optionByIdx(u.option)
        if (!opt) continue
        const list = reasonsByOpt[opt.code] ?? []
        list.push(mapReason(catalog, feat as any, u))
        reasonsByOpt[opt.code] = list
      }

      alternatives[feat.code] = {
        feature: feat.code,
        availableOptions,
        reasons: reasonsByOpt,
      }
    }
  }

  // 12. Defaults applied
  const defaultsApplied = (reply.defaults_applied ?? []).map(([fi, oi]) => ({
    feature: featureCode(catalog, fi),
    option: optionCode(catalog, oi),
  }))

  return {
    status: 'valid',
    complete: reply.complete,
    canFinalize: reply.can_finalize,
    rulesetVersion: reply.ruleset_version,
    features,
    featureList,
    numbers,
    texts,
    values,
    price,
    bom,
    hidden,
    missing,
    notices,
    conflicts: [],
    alternatives,
    usesToday: Boolean(reply.uses_today),
    defaultsApplied,
    dropped: droppedAnswers,
    raw: reply,
  }
}

function hydrateConflicts(catalog: Catalog, reply: InvalidReply): HydratedConflict[] {
  const feature = (fi: number) => featureCode(catalog, fi)
  return reply.conflicts.map((c) => {
    const selections = c.selections.map(([fi, oi]) => ({
      feature: feature(fi),
      option: optionCode(catalog, oi),
    }))

    const finished = c.finished?.map(feature)
    const limits = c.limits?.map(feature)

    const rules = c.rules.map((rIdx) => {
      return {
        idx: rIdx,
        message: catalog.ruleMessage(rIdx),
      }
    })

    return {
      selections,
      finished,
      limits,
      rules,
      emptyFeature: feature(c.empty_feature),
      truncated: c.truncated,
    }
  })
}
