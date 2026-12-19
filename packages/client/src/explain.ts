// Reasons inside questions that already have an answer (`explainAnswered`). The engine gives none there, so it is asked
// again with that answer open. Only the buyer's answers are held: a default moves out of the way of a new answer, so it
// never refuses one. Availability and reasons stay the engine's (rule 107): this only chooses what to ask.
import type { EvaluateRequest, EvaluateResponse, FeatureIdx, OptionIdx, Selection } from '@osnova-cpq/api-types'
import type { Catalog } from './catalog'
import { mapReason } from './hydrateHelpers'
import type { Configuration, HydratedFeature, HydratedReason } from './hydrateTypes'

const MAX_NAMES = 12 // the most `alternatives_for` takes

type Post = (request: EvaluateRequest) => Promise<EvaluateResponse>

/** Adds the missing reasons to `config`. A follow-up request that fails leaves its questions as they were. */
export async function explainAnswered(
  catalog: Catalog,
  config: Configuration,
  request: EvaluateRequest,
  post: Post,
): Promise<void> {
  if (config.status !== 'valid' || !request.want?.includes('why')) return
  const { apply_defaults: _a, alternatives_for: _f, finished = [], ...base } = request
  const ask = async (selections: Selection[], done: FeatureIdx[], names: FeatureIdx[]) => {
    try {
      const reply = await post({
        ...base,
        selections,
        want: ['domains', 'why'],
        ...(done.length ? { finished: done } : {}),
        ...(names.length ? { alternatives_for: names } : {}),
      })
      return reply.status === 'valid' ? reply : null
    } catch {
      return null
    }
  }
  const add = (feature: HydratedFeature, entries: { feature: number; option: number }[] | undefined) => {
    const raw = catalog.document.features.find((f) => f.code === feature.code)!
    for (const option of feature.optionList) {
      if (option.state !== 'unavailable' || option.reasons.length) continue
      const oi = catalog.option(feature.code, option.code)!.idx
      const entry = entries?.find((u) => u.feature === raw.idx && u.option === oi)
      if (entry) (option.reasons as HydratedReason[]).push(mapReason(catalog, raw, entry))
    }
  }

  const answered: [HydratedFeature, FeatureIdx][] = [] // single choices with the buyer's own answer
  const defaulted: HydratedFeature[] = [] // single choices filled by a default
  const sets: Promise<void>[] = []
  for (const feature of config.featureList) {
    if (config.hidden.has(feature.code)) continue
    if (!feature.optionList.some((o) => o.state === 'unavailable' && !o.reasons.length)) continue
    const idx = catalog.feature(feature.code)!.idx as FeatureIdx
    const filled = config.defaultsApplied.filter((d) => d.feature === feature.code)
    if (feature.kind === 'multi_choice') {
      // a set that is only started is still open, and the reply has already explained it
      if (!filled.length && !finished.includes(idx)) continue
      // the shown ticks stay: ticking one more adds to them
      const ticks = filled.map((d): Selection => [idx, catalog.option(feature.code, d.option)!.idx as OptionIdx])
      const others = finished.filter((f) => f !== idx)
      sets.push(ask([...request.selections, ...ticks], others, []).then((r) => add(feature, r?.why?.entries)))
    } else if (request.selections.some(([f]) => f === idx)) {
      answered.push([feature, idx])
    } else if (filled.length) {
      defaulted.push(feature)
    }
  }

  const singles: Promise<void>[] = []
  for (let at = 0; at < answered.length || (at === 0 && defaulted.length); at += MAX_NAMES) {
    const part = answered.slice(at, at + MAX_NAMES)
    singles.push(
      ask(request.selections, finished, part.map(([, idx]) => idx)).then((r) => {
        for (const [feature, idx] of part) add(feature, r?.alternatives?.find((a) => a.feature === idx)?.entries)
        if (at === 0) for (const feature of defaulted) add(feature, r?.why?.entries)
      }),
    )
  }
  await Promise.all([...sets, ...singles])
}
