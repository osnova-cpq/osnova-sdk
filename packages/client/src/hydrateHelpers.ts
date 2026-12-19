// Reason, trace, and BOM hydration helpers.
import type { TraceCause, TraceEntry, ValidReply } from '@osnova-cpq/api-types'
import type { Catalog, CatalogPriceLine } from './catalog'
import { ContractError } from './errors'
import { Money } from './money'
import type {
  HydratedBomEntry,
  HydratedPriceTrace,
  HydratedReason,
  HydratedTraceCause,
  HydratedTraceEntry,
  HydratedTraceEntryBase,
} from './hydrateTypes'

export function mapReason(catalog: Catalog, feat: any, u: any): HydratedReason {
  const reasonKind = u.reason ?? u.kind
  const byFeat = catalog.featureByIdx(u.by_feature)?.code ?? `f_${u.by_feature}`
  const byOpt = u.by_option !== null && u.by_option !== undefined
    ? catalog.optionByIdx(u.by_option)?.code ?? `o_${u.by_option}`
    : null

  switch (reasonKind) {
    case 'EXCLUDED_BY_SELECTION': {
      const optName = u.by_option !== null && u.by_option !== undefined ? catalog.optionByIdx(u.by_option)?.name : null
      return {
        kind: 'EXCLUDED_BY_SELECTION',
        byFeature: byFeat,
        byOption: byOpt,
        message: optName ? `Not available with ${optName}.` : 'Not available with your other choices.',
      }
    }
    case 'REQUIRED_BY_SELECTION': {
      const optName = u.by_option !== null && u.by_option !== undefined ? catalog.optionByIdx(u.by_option)?.name : null
      return {
        kind: 'REQUIRED_BY_SELECTION',
        byFeature: byFeat,
        byOption: byOpt,
        message: optName ? `Required by ${optName}.` : 'Required by your other choices.',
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
    case 'EXCLUDED_BY_NUMBER': {
      const rule = u.rule !== null && u.rule !== undefined ? catalog.rule(u.rule) : undefined
      const byNumber = rule && 'when' in rule ? rule.when.number_code : 'number'
      const msg = rule?.message ?? 'Not available with your answers.'
      return {
        kind: 'EXCLUDED_BY_NUMBER',
        byFeature: byFeat,
        byNumber,
        message: msg,
      }
    }
    case 'REQUIRED_BY_NUMBER': {
      const rule = u.rule !== null && u.rule !== undefined ? catalog.rule(u.rule) : undefined
      const byNumber = rule && 'when' in rule ? rule.when.number_code : 'number'
      const msg = rule?.message ?? 'Required by your answers.'
      return {
        kind: 'REQUIRED_BY_NUMBER',
        byFeature: byFeat,
        byNumber,
        message: msg,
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
  const pl = catalog.priceLineByIdx(idx)
  if (!pl) {
    throw new ContractError(
      `Unknown price line index ${idx} in reply: the engine and this SDK may be out of step.`,
      new RangeError(`Price line index ${idx} not found in catalog`),
    )
  }
  return pl
}

export function resolveNumberCode(catalog: Catalog, idx: number | undefined): string | undefined {
  if (idx === undefined) return undefined
  const num = catalog.numberByIdx(idx)
  if (!num) {
    throw new ContractError(
      `Unknown number question index ${idx} in reply: the engine and this SDK may be out of step.`,
      new RangeError(`Number index ${idx} not found in catalog`),
    )
  }
  return num.code
}

export function hydrateTraceCause(catalog: Catalog, cause: TraceCause): HydratedTraceCause {
  const region = Boolean(cause.region)
  if ('always' in cause && cause.always) {
    return { kind: 'always', region }
  }
  const optIdx = (cause as { option: number }).option
  const opt = catalog.optionByIdx(optIdx)
  const feat = catalog.featureForOptionIdx(optIdx)
  if (!opt || !feat) {
    throw new ContractError(
      `Unknown option index ${optIdx} in price trace cause: the engine and this SDK may be out of step.`,
      new RangeError(`Option index ${optIdx} not found in catalog`),
    )
  }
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
    const part = catalog.partByIdx(partIdx)
    if (!part) {
      throw new ContractError(
        `Unknown part index ${partIdx} in reply: the engine and this SDK may be out of step.`,
        new RangeError(`Part index ${partIdx} not found in catalog`),
      )
    }
    return {
      code: part.code,
      name: part.name,
      ...(part.unit === undefined ? {} : { unit: part.unit }),
      quantity,
    }
  })
}
