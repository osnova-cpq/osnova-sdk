// Reason, trace, and BOM hydration helpers.
import type { TraceCause, TraceEntry, ValidReply } from '@osnova-cpq/api-types'
import type { Catalog, CatalogPriceLine } from './catalog'
import { outOfStep } from './errors'
import { Money } from './money'
import type {
  HydratedBomEntry,
  HydratedPriceTrace,
  HydratedReason,
  HydratedTraceCause,
  HydratedTraceEntry,
  HydratedTraceEntryBase,
} from './hydrateTypes'

/** The code of a feature or option by its index, else a stand-in that still names the index. */
export const featureCode = (catalog: Catalog, idx: number): string => catalog.featureByIdx(idx)?.code ?? `f_${idx}`
export const optionCode = (catalog: Catalog, idx: number): string => catalog.optionByIdx(idx)?.code ?? `o_${idx}`

export function mapReason(catalog: Catalog, feat: any, u: any): HydratedReason {
  const reasonKind = u.reason ?? u.kind
  const byFeat = featureCode(catalog, u.by_feature)
  const byOption = u.by_option ?? null
  const byOpt = byOption === null ? null : optionCode(catalog, byOption)

  switch (reasonKind) {
    case 'EXCLUDED_BY_SELECTION':
    case 'REQUIRED_BY_SELECTION': {
      const optName = byOption === null ? null : catalog.optionByIdx(byOption)?.name
      const excluded = reasonKind === 'EXCLUDED_BY_SELECTION'
      return {
        kind: reasonKind,
        byFeature: byFeat,
        byOption: byOpt,
        message: optName
          ? `${excluded ? 'Not available with' : 'Required by'} ${optName}.`
          : excluded ? 'Not available with your other choices.' : 'Required by your other choices.',
      }
    }
    case 'NO_COMPATIBLE_OPTION':
      return {
        kind: 'NO_COMPATIBLE_OPTION',
        byFeature: byFeat,
        message: 'Not available with your other choices.',
      }
    case 'MAX_REACHED':
      return {
        kind: 'MAX_REACHED',
        byFeature: byFeat,
        max: feat.max_select,
        message: feat.max_select
          ? `You can choose at most ${feat.max_select}.`
          : 'The maximum has been reached.',
      }
    case 'EXCLUDED_BY_NUMBER':
    case 'REQUIRED_BY_NUMBER': {
      const rule = u.rule !== null && u.rule !== undefined ? catalog.rule(u.rule) : undefined
      return {
        kind: reasonKind,
        byFeature: byFeat,
        byNumber: rule && 'when' in rule ? rule.when.number_code : 'number',
        message: rule?.message
          ?? (reasonKind === 'EXCLUDED_BY_NUMBER' ? 'Not available with your answers.' : 'Required by your answers.'),
      }
    }
    case 'EXCLUDED_BY_FORMULA':
    case 'REQUIRED_BY_FORMULA': {
      const msg = u.rule !== null && u.rule !== undefined ? catalog.ruleMessage(u.rule) : undefined
      return {
        kind: reasonKind,
        byFeature: byFeat,
        byOption: byOpt,
        message: msg ?? (reasonKind === 'EXCLUDED_BY_FORMULA' ? 'Not available with your answers.' : 'Required by your answers.'),
      }
    }
    default:
      return {
        kind: String(reasonKind),
        byFeature: byFeat,
        byOption: byOpt,
        message: 'Not available with your other choices.',
      } as any
  }
}

export function resolvePriceLine(catalog: Catalog, idx: number): CatalogPriceLine {
  return catalog.priceLineByIdx(idx) ?? outOfStep(`price line index ${idx} in reply`, `Price line index ${idx}`)
}

export function resolveNumberCode(catalog: Catalog, idx: number | undefined): string | undefined {
  if (idx === undefined) return undefined
  return (catalog.numberByIdx(idx) ?? outOfStep(`number question index ${idx} in reply`, `Number index ${idx}`)).code
}

export function hydrateTraceCause(catalog: Catalog, cause: TraceCause): HydratedTraceCause {
  const region = Boolean(cause.region)
  if ('always' in cause && cause.always) {
    return { kind: 'always', region }
  }
  const optIdx = (cause as { option: number }).option
  const opt = catalog.optionByIdx(optIdx)
  const feat = catalog.featureForOptionIdx(optIdx)
  if (!opt || !feat) outOfStep(`option index ${optIdx} in price trace cause`, `Option index ${optIdx}`)
  return {
    kind: 'option',
    feature: feat.code,
    featureName: feat.name,
    option: opt.code,
    optionName: opt.name,
    region,
  }
}

export function hydrateTraceEntry(
  catalog: Catalog,
  entry: TraceEntry,
  currency: string,
  decimals: number,
): HydratedTraceEntry {
  const pl = resolvePriceLine(catalog, entry.node)
  const cause = hydrateTraceCause(catalog, entry.cause)
  const base: HydratedTraceEntryBase = {
    code: pl.code,
    label: pl.name,
    line: entry.line,
    amount: new Money(entry.amount, currency, decimals),
    cause,
  }

  switch (entry.kind) {
    case 'fixed':
      return { ...base, kind: 'fixed' }
    case 'percent':
      return {
        ...base,
        kind: 'percent',
        bps: entry.bps,
        of: entry.of.map((idx) => resolvePriceLine(catalog, idx).code),
        base: new Money(entry.base, currency, decimals),
      }
    case 'sum':
      return {
        ...base,
        kind: 'sum',
        of: entry.of.map((idx) => resolvePriceLine(catalog, idx).code),
      }
    case 'tier':
      return {
        ...base,
        kind: 'tier',
        mode: entry.mode,
        band: entry.band,
        quantityNumberCode: resolveNumberCode(catalog, entry.number),
        quantity: entry.quantity,
        way: entry.way,
      }
    case 'block':
      return {
        ...base,
        kind: 'block',
        included: entry.included,
        extra: entry.extra,
        blocks: entry.blocks,
        quantityNumberCode: resolveNumberCode(catalog, entry.number),
        quantity: entry.quantity,
        way: entry.way,
      }
    default:
      return {
        ...base,
        kind: 'unrecognized',
        value: String((entry as { kind: unknown }).kind),
      }
  }
}

export function hydrateTrace(
  catalog: Catalog,
  rawTrace: NonNullable<NonNullable<ValidReply['price']>['trace']>,
  currency: string,
  decimals: number,
): HydratedPriceTrace {
  return {
    entries: rawTrace.entries.map((e) => hydrateTraceEntry(catalog, e, currency, decimals)),
    total: {
      of: rawTrace.total.of.map((idx) => resolvePriceLine(catalog, idx).code),
      floored: rawTrace.total.floored,
      truncated: rawTrace.total.truncated,
    },
    truncated: rawTrace.truncated,
  }
}

export function hydrateBom(catalog: Catalog, rawBom: ValidReply['bom']): HydratedBomEntry[] {
  if (!rawBom) return []
  return rawBom.map(([partIdx, quantity]) => {
    const part = catalog.partByIdx(partIdx) ?? outOfStep(`part index ${partIdx} in reply`, `Part index ${partIdx}`)
    return {
      code: part.code,
      name: part.name,
      ...(part.unit === undefined ? {} : { unit: part.unit }),
      quantity,
    }
  })
}
