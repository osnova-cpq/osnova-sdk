// Shared greedy option resolver (Package P3, originally feature 069 in apps/agent-api).
// Runs at most 3 /v1/evaluate calls with fill_defaults: true, dropping solver-named culprit
// selections from reasons and why.entries. Zero business logic or amount arithmetic (rules 2, 107).
import type { EvaluateRequest, EvaluateResponse, FeatureIdx, OptionIdx, RulesetVersion, Selection, ValidReply } from '@osnova-cpq/api-types'

export interface ResolveDocument {
  readonly features: readonly {
    readonly idx: number
    readonly code: string
    readonly name: string
    readonly kind: string
    readonly options: readonly number[]
  }[]
  readonly options: readonly {
    readonly idx: number
    readonly code: string
    readonly name: string
  }[]
  readonly numbers?: readonly {
    readonly idx: number
    readonly code: string
    readonly name: string
  }[]
  readonly rules?: readonly {
    readonly idx: number
    readonly message?: string | null
    readonly when?: { readonly number_code?: string; readonly number_idx?: number }
  }[]
}

export interface ResolveAnswer {
  readonly question: string
  readonly option?: string
  readonly options?: readonly string[]
}

export interface ResolvePatchEntry {
  readonly question: string
  readonly questionName: string
  readonly option?: string
  readonly optionName?: string
  readonly options?: readonly string[]
  readonly optionNames?: readonly string[]
  readonly action: 'set' | 'change' | 'clear'
}

export interface ResolveBlockingNumber {
  readonly code: string
  readonly name: string
}

export interface ResolveOptionParams {
  readonly document: ResolveDocument
  readonly rulesetVersion: string
  readonly region: string
  readonly currency: string
  readonly questionCode: string
  readonly optionCode: string
  readonly answers?: readonly ResolveAnswer[]
  readonly finished?: readonly string[]
  readonly leftEmpty?: readonly string[]
  readonly numbers?: readonly [number, number][]
  readonly texts?: readonly [number, string][]
  readonly quantity?: number
  readonly today?: number
  /** Current reply already held by a UI caller: skips the initial /v1/evaluate call (rule 82). */
  readonly initialReply?: EvaluateResponse
  /**
   * `true` (default, the MCP tool): finish an incomplete result by answering each still-missing question with its first
   * available option. `false` (a person's "How to choose this?"): answer only the questions the search cleared (the culprits),
   * and leave every other unanswered question to the person.
   */
  readonly complete?: boolean
  readonly evaluate: (request: EvaluateRequest) => Promise<EvaluateResponse>
}

export type ResolveOptionResult =
  | {
      readonly status: 'resolved'
      readonly strategy: 'greedy'
      readonly minimalityGuaranteed: false
      readonly questionCode: string
      readonly optionCode: string
      readonly complete: boolean
      readonly rulesetVersion: string
      readonly patch: ResolvePatchEntry[]
      readonly effectiveAnswers: ResolveAnswer[]
      readonly beforeTotalMinor: number | null
      readonly afterTotalMinor: number | null
      readonly currency: string
      readonly callsUsed: number
      readonly initialReply: EvaluateResponse
      readonly finalReply: ValidReply
    }
  | {
      readonly status: 'unresolved'
      readonly reason: 'EXCLUDED_BY_NUMBER' | 'UNRESOLVED'
      readonly strategy: 'greedy'
      readonly minimalityGuaranteed: false
      readonly questionCode: string
      readonly optionCode: string
      readonly complete: false
      readonly rulesetVersion: string
      readonly blockingNumbers: ResolveBlockingNumber[]
      readonly beforeTotalMinor: number | null
      readonly currency: string
      readonly callsUsed: number
      readonly initialReply: EvaluateResponse
    }

interface WireUnavailable {
  feature?: number
  option?: number
  reason?: string
  kind?: string
  by_feature?: number
  by_number?: number | null
  rule?: number | null
}

function setAnswer(base: readonly ResolveAnswer[], question: string, option: string, kind: string): ResolveAnswer[] {
  const without = base.filter((a) => a.question !== question)
  if (kind === 'multi_choice') {
    const prev = base.find((a) => a.question === question)
    const merged = Array.from(new Set([...(prev?.options ?? []), option]))
    return [...without, { question, options: merged }]
  }
  return [...without, { question, option }]
}

export async function resolveOption(params: ResolveOptionParams): Promise<ResolveOptionResult> {
  const { document, rulesetVersion, region, currency, questionCode, optionCode, evaluate } = params

  const featByCode = new Map(document.features.map((f) => [f.code, f]))
  const featByIdx = new Map(document.features.map((f) => [f.idx, f]))
  const optByIdx = new Map(document.options.map((o) => [o.idx, o]))
  const numByIdx = new Map((document.numbers ?? []).map((n) => [n.idx, n]))
  const numByCode = new Map((document.numbers ?? []).map((n) => [n.code, n]))
  const ruleByIdx = new Map((document.rules ?? []).map((r) => [r.idx, r]))

  const optByFeatAndCode = new Map<string, Map<string, (typeof document.options)[number]>>()
  for (const f of document.features) {
    const map = new Map<string, (typeof document.options)[number]>()
    for (const oIdx of f.options) {
      const o = optByIdx.get(oIdx)
      if (o) map.set(o.code, o)
    }
    optByFeatAndCode.set(f.code, map)
  }

  const feat = featByCode.get(questionCode)
  if (!feat) throw new Error(`Unknown question code "${questionCode}".`)
  const opt = optByFeatAndCode.get(feat.code)?.get(optionCode)
  if (!opt) throw new Error(`Unknown option code "${optionCode}" for question "${feat.code}".`)

  const baseAnswers = params.answers ?? []
  const baseFinished = params.finished ?? []
  const baseLeftEmpty = params.leftEmpty ?? []
  let callsUsed = 0

  const toSelections = (answers: readonly ResolveAnswer[]): Selection[] => {
    const out: Selection[] = []
    for (const a of answers) {
      const f = featByCode.get(a.question)
      if (!f) continue
      const oMap = optByFeatAndCode.get(f.code)
      if (!oMap) continue
      const codes = a.options ?? (a.option !== undefined ? [a.option] : [])
      for (const c of codes) {
        const o = oMap.get(c)
        if (o) out.push([f.idx as FeatureIdx, o.idx as OptionIdx])
      }
    }
    return out
  }

  const toFeatureIndices = (codes: readonly string[]): FeatureIdx[] => {
    const out: FeatureIdx[] = []
    for (const c of codes) {
      const f = featByCode.get(c)
      if (f) out.push(f.idx as FeatureIdx)
    }
    return out
  }

  const evalSingle = async (
    answers: readonly ResolveAnswer[],
    finished: readonly string[],
    leftEmpty: readonly string[] | undefined,
    want: ('domains' | 'why' | 'price')[],
    alternativesFor?: readonly string[],
  ): Promise<{ reply: EvaluateResponse; selections: Selection[] }> => {
    callsUsed++
    const selections = toSelections(answers)
    const finishedIdx = toFeatureIndices(finished)
    const leftEmptyIdx = leftEmpty ? toFeatureIndices(leftEmpty) : []
    const altIdx = alternativesFor ? toFeatureIndices(alternativesFor) : []
    const req = {
      v: 1,
      ruleset_version: rulesetVersion as RulesetVersion,
      context: { region, currency },
      selections,
      ...(finishedIdx.length > 0 ? { finished: finishedIdx } : {}),
      ...(params.numbers && params.numbers.length > 0 ? { numbers: [...params.numbers] } : {}),
      ...(params.texts && params.texts.length > 0 ? { texts: [...params.texts] } : {}),
      ...(params.quantity !== undefined ? { quantity: params.quantity } : {}),
      ...(params.today !== undefined ? { today: params.today } : {}),
      fill_defaults: true,
      ...(leftEmptyIdx.length > 0 ? { left_empty: leftEmptyIdx } : {}),
      ...(altIdx.length > 0 ? { alternatives_for: altIdx } : {}),
      want,
    } as EvaluateRequest
    const reply = await evaluate(req)
    return { reply, selections }
  }

  const effectiveAnswersOf = (reply: ValidReply, selections: Selection[]): ResolveAnswer[] => {
    const selByFeat = new Map<number, Set<number>>()
    for (const [fi, oi] of selections) {
      let set = selByFeat.get(fi)
      if (!set) {
        set = new Set()
        selByFeat.set(fi, set)
      }
      set.add(oi)
    }
    const chosenByFeat = new Map<number, Set<number>>()
    if (reply.chosen) {
      for (const [fi, opts] of reply.chosen) chosenByFeat.set(fi, new Set(opts))
    }
    const defaultsByFeat = new Map<number, number[]>()
    for (const [fi, oi] of reply.defaults_applied ?? []) {
      const list = defaultsByFeat.get(fi) ?? []
      list.push(oi)
      defaultsByFeat.set(fi, list)
    }

    const out: ResolveAnswer[] = []
    for (const f of document.features) {
      const reqSet = selByFeat.get(f.idx)
      const chosenSet = f.kind === 'multi_choice' ? chosenByFeat.get(f.idx) : undefined
      const selected: string[] = []
      for (const oIdx of f.options) {
        if (reqSet?.has(oIdx) || chosenSet?.has(oIdx)) {
          const o = optByIdx.get(oIdx)
          if (o) selected.push(o.code)
        }
      }
      for (const oIdx of defaultsByFeat.get(f.idx) ?? []) {
        const o = optByIdx.get(oIdx)
        if (o && !selected.includes(o.code)) selected.push(o.code)
      }
      if (selected.length === 0) continue
      if (f.kind === 'multi_choice') out.push({ question: f.code, options: selected })
      else out.push({ question: f.code, option: selected[0]! })
    }
    return out
  }

  const isTargetSelected = (reply: ValidReply, selections: Selection[]): boolean => {
    if (selections.some(([fi, oi]) => fi === feat.idx && oi === opt.idx)) return true
    if (feat.kind === 'multi_choice' && reply.chosen?.some(([fi, opts]) => fi === feat.idx && (opts as readonly number[]).includes(opt.idx))) return true
    return (reply.defaults_applied ?? []).some(([fi, oi]) => fi === feat.idx && oi === opt.idx)
  }

  const computePatch = (original: readonly ResolveAnswer[], effective: readonly ResolveAnswer[]): ResolvePatchEntry[] => {
    const origByQ = new Map(original.map((a) => [a.question, a]))
    const effByQ = new Map(effective.map((a) => [a.question, a]))
    const patch: ResolvePatchEntry[] = []
    for (const eff of effective) {
      const prev = origByQ.get(eff.question)
      const f = featByCode.get(eff.question)
      const oMap = optByFeatAndCode.get(eff.question)
      const questionName = f?.name ?? eff.question
      if (eff.options !== undefined) {
        const prevSet = [...(prev?.options ?? [])].sort().join('\0')
        const nextSet = [...eff.options].sort().join('\0')
        if (prevSet !== nextSet) {
          patch.push({
            question: eff.question,
            questionName,
            options: eff.options,
            optionNames: eff.options.map((c) => oMap?.get(c)?.name ?? c),
            action: prev ? 'change' : 'set',
          })
        }
      } else if (eff.option !== undefined) {
        if (prev?.option !== eff.option) {
          patch.push({
            question: eff.question,
            questionName,
            option: eff.option,
            optionName: oMap?.get(eff.option)?.name ?? eff.option,
            action: prev ? 'change' : 'set',
          })
        }
      }
    }
    for (const orig of original) {
      if (!effByQ.has(orig.question)) {
        const f = featByCode.get(orig.question)
        patch.push({ question: orig.question, questionName: f?.name ?? orig.question, action: 'clear' })
      }
    }
    return patch
  }

  // Call 1: evaluate current answers (with alternatives_for on target feature) unless the caller already holds the reply
  const initial = params.initialReply
    ? { reply: params.initialReply, selections: toSelections(baseAnswers) }
    : await evalSingle(
        baseAnswers,
        baseFinished,
        baseLeftEmpty.length > 0 ? baseLeftEmpty : undefined,
        ['domains', 'why', 'price'],
        [feat.code],
      )
  const initialValid = initial.reply.status === 'valid' ? initial.reply : null
  const beforeTotalMinor = initialValid?.price ? initialValid.price.total : null
  const effectiveVersion = initial.reply.ruleset_version ?? rulesetVersion

  const buildResolved = (finalReply: ValidReply, finalSelections: Selection[]): ResolveOptionResult => {
    const effective = effectiveAnswersOf(finalReply, finalSelections)
    const patch = computePatch(baseAnswers, effective)
    const afterTotalMinor = finalReply.price ? finalReply.price.total : null
    return {
      status: 'resolved',
      strategy: 'greedy',
      minimalityGuaranteed: false,
      questionCode: feat.code,
      optionCode: opt.code,
      complete: finalReply.complete,
      rulesetVersion: finalReply.ruleset_version ?? effectiveVersion,
      patch,
      effectiveAnswers: effective,
      beforeTotalMinor,
      afterTotalMinor,
      currency: finalReply.price?.currency ?? currency,
      callsUsed,
      initialReply: initial.reply,
      finalReply,
    }
  }

  const buildUnresolved = (
    reason: 'EXCLUDED_BY_NUMBER' | 'UNRESOLVED',
    blockingNumbers: ResolveBlockingNumber[] = [],
  ): ResolveOptionResult => ({
    status: 'unresolved',
    reason,
    strategy: 'greedy',
    minimalityGuaranteed: false,
    questionCode: feat.code,
    optionCode: opt.code,
    complete: false,
    rulesetVersion: effectiveVersion,
    blockingNumbers,
    beforeTotalMinor,
    currency,
    callsUsed,
    initialReply: initial.reply,
  })

  // Collect all wire reason entries for (feat.idx, opt.idx) from both why.entries and alternatives[].entries
  const targetEntries: WireUnavailable[] = []
  if (initialValid) {
    for (const u of (initialValid.why?.entries ?? []) as WireUnavailable[]) {
      if (u.feature === feat.idx && u.option === opt.idx) targetEntries.push(u)
    }
    for (const alt of initialValid.alternatives ?? []) {
      if (alt.feature !== feat.idx) continue
      for (const u of (alt.entries ?? []) as WireUnavailable[]) {
        if (u.feature === feat.idx && u.option === opt.idx) targetEntries.push(u)
      }
    }
  }

  // Numeric exclusion cannot be resolved by toggling discrete options (no numeric value search)
  const numericEntries = targetEntries.filter((u) => (u.reason ?? u.kind) === 'EXCLUDED_BY_NUMBER')
  if (numericEntries.length > 0) {
    const seen = new Set<string>()
    const blockingNumbers: ResolveBlockingNumber[] = []
    for (const u of numericEntries) {
      let code: string | undefined
      let name: string | undefined
      if (typeof u.by_number === 'number') {
        const n = numByIdx.get(u.by_number)
        if (n) {
          code = n.code
          name = n.name
        }
      }
      if (!code && typeof u.rule === 'number') {
        const rule = ruleByIdx.get(u.rule)
        if (typeof rule?.when?.number_idx === 'number') {
          const n = numByIdx.get(rule.when.number_idx)
          if (n) {
            code = n.code
            name = n.name
          }
        }
        const numCode = rule?.when?.number_code
        if (!code && numCode) {
          code = numCode
          name = numByCode.get(numCode)?.name ?? numCode
        }
      }
      if (code && !seen.has(code)) {
        seen.add(code)
        blockingNumbers.push({ code, name: name ?? code })
      }
    }
    return buildUnresolved('EXCLUDED_BY_NUMBER', blockingNumbers)
  }

  const finish = params.complete !== false

  // Already selected and valid (and complete, unless the caller leaves the rest open)
  if (initialValid && (initialValid.complete || !finish) && isTargetSelected(initialValid, initial.selections)) {
    return buildResolved(initialValid, initial.selections)
  }

  // Collect all culprit feature codes from both why.entries and alternatives[].entries
  const culpritFeatures = new Set<string>()
  for (const u of targetEntries) {
    if (typeof u.by_feature === 'number' && u.by_feature !== feat.idx) {
      const code = featByIdx.get(u.by_feature)?.code
      if (code) culpritFeatures.add(code)
    }
  }

  // Call 2: substitute target option, drop solver-named culprit features into left_empty with fill_defaults: true
  const withTarget = setAnswer(baseAnswers, feat.code, opt.code, feat.kind)
  const droppedSet = new Set<string>([...baseLeftEmpty.filter((c) => c !== feat.code), ...culpritFeatures])
  const droppedList = [...droppedSet]
  const answersWithoutCulprits = withTarget.filter((a) => !culpritFeatures.has(a.question))
  const finishedWithoutCulprits = baseFinished.filter((q) => !culpritFeatures.has(q))

  const attempt2 = await evalSingle(
    answersWithoutCulprits,
    finishedWithoutCulprits,
    droppedList.length > 0 ? droppedList : undefined,
    ['domains', 'why', 'price'],
  )

  // the questions a caller that leaves the rest open still wants answered: those the search cleared
  const needsFill = (reply: ValidReply, only: Set<string>) =>
    finish ? !reply.complete : (reply.missing?.features ?? []).some((i) => only.has(featByIdx.get(i)?.code ?? ''))

  if (attempt2.reply.status === 'valid' && !needsFill(attempt2.reply, culpritFeatures) && isTargetSelected(attempt2.reply, attempt2.selections)) {
    return buildResolved(attempt2.reply, attempt2.selections)
  }

  const completeMissing = async (validReply: ValidReply, validSelections: Selection[], finishedNow: readonly string[], only: Set<string>) => {
    let completedAnswers = effectiveAnswersOf(validReply, validSelections)
    const completedFinished = [...finishedNow]
    const domainsByFeat = new Map<number, number[]>(validReply.domains ?? [])
    for (const missingIdx of validReply.missing?.features ?? []) {
      const f = featByIdx.get(missingIdx)
      if (!f || (!finish && !only.has(f.code))) continue
      const availSet = domainsByFeat.has(f.idx) ? new Set(domainsByFeat.get(f.idx)) : null
      const firstAvailIdx = f.options.find((oIdx) => (availSet ? availSet.has(oIdx) : true))
      const firstAvail = firstAvailIdx !== undefined ? optByIdx.get(firstAvailIdx) : undefined
      if (f.kind === 'multi_choice') {
        if (firstAvail && !completedAnswers.some((a) => a.question === f.code)) {
          completedAnswers = [...completedAnswers, { question: f.code, options: [firstAvail.code] }]
        }
        if (!completedFinished.includes(f.code)) completedFinished.push(f.code)
      } else if (firstAvail) {
        completedAnswers = setAnswer(completedAnswers, f.code, firstAvail.code, f.kind)
      }
    }
    // a caller that leaves the rest open keeps its left-empty questions out of fill_defaults here too
    const keepEmpty = finish ? [] : baseLeftEmpty.filter((c) => c !== feat.code && !only.has(c))
    return evalSingle(completedAnswers, completedFinished, keepEmpty.length > 0 ? keepEmpty : undefined, ['domains', 'price'])
  }

  // Call 3 (within <= 3 budget):
  // Case A: valid with target selected, but incomplete because dropped features stayed empty -> pick first available option per missing feature
  if (attempt2.reply.status === 'valid' && isTargetSelected(attempt2.reply, attempt2.selections)) {
    const finalEval = await completeMissing(attempt2.reply, attempt2.selections, finishedWithoutCulprits, culpritFeatures)
    if (finalEval.reply.status === 'valid' && isTargetSelected(finalEval.reply, finalEval.selections)) {
      return buildResolved(finalEval.reply, finalEval.selections)
    }
    return buildUnresolved('UNRESOLVED')
  }

  // Case B: invalid with conflicts -> drop solver-named conflict features too and try again
  if (attempt2.reply.status === 'invalid') {
    const extraCulprits = new Set<string>(culpritFeatures)
    for (const c of attempt2.reply.conflicts ?? []) {
      for (const [fi] of c.selections ?? []) {
        if (fi !== feat.idx) {
          const code = featByIdx.get(fi)?.code
          if (code) extraCulprits.add(code)
        }
      }
    }
    if (extraCulprits.size > culpritFeatures.size) {
      const nextAnswers = withTarget.filter((a) => !extraCulprits.has(a.question))
      const nextFinished = baseFinished.filter((q) => !extraCulprits.has(q))
      const nextLeftEmpty = [...new Set([...baseLeftEmpty.filter((c) => c !== feat.code), ...extraCulprits])]
      const attemptB = await evalSingle(nextAnswers, nextFinished, nextLeftEmpty, ['domains', 'price'])
      if (attemptB.reply.status === 'valid' && isTargetSelected(attemptB.reply, attemptB.selections)) {
        if (needsFill(attemptB.reply, extraCulprits) && callsUsed < 3) {
          const completed = await completeMissing(attemptB.reply, attemptB.selections, nextFinished, extraCulprits)
          if (completed.reply.status === 'valid' && isTargetSelected(completed.reply, completed.selections)) {
            return buildResolved(completed.reply, completed.selections)
          }
        }
        return buildResolved(attemptB.reply, attemptB.selections)
      }
    }
  }

  return buildUnresolved('UNRESOLVED')
}
