// Hydrated view-model types returned by hydrateConfiguration.
import type {
  BillingPeriod,
  EvaluateResponse,
  FeatureKind,
  Open,
  PictureFile,
  PriceLineKind,
} from '@osnova-cpq/api-types'
import type { Money } from './money'

export interface Configuration {
  readonly status: 'valid' | 'invalid'
  readonly complete: boolean
  readonly canFinalize: boolean
  readonly rulesetVersion: string

  readonly features: Record<string, HydratedFeature>
  readonly featureList: HydratedFeature[]
  readonly numbers: Record<string, HydratedNumber>
  readonly texts: Record<string, HydratedText>
  /** Shown formula values by formula code, computed by the engine; empty when the catalog shows none. */
  readonly values: Record<string, HydratedValue>

  readonly price: HydratedPrice | null
  readonly bom: HydratedBomEntry[]

  readonly hidden: HydratedHidden
  readonly missing: HydratedMissing

  readonly notices: HydratedNotice[]
  readonly conflicts: HydratedConflict[]
  readonly alternatives: Record<string, HydratedAlternative>

  readonly usesToday: boolean
  readonly defaultsApplied: { feature: string; option: string }[]
  readonly dropped: string[]
  readonly raw: EvaluateResponse
}

export interface HydratedFeature {
  code: string
  name: string
  kind: FeatureKind
  options: Record<string, HydratedOption>
  optionList: HydratedOption[]
  selected: string[]
  isFinished: boolean
}

export interface HydratedOption {
  code: string
  name: string
  state: 'chosen' | 'available' | 'unavailable'
  reasons: HydratedReason[]
  picture?: PictureFile
}

export type HydratedReason =
  | { kind: 'EXCLUDED_BY_SELECTION'; byFeature: string; byOption: string | null; message: string }
  | { kind: 'REQUIRED_BY_SELECTION'; byFeature: string; byOption: string | null; message: string }
  | { kind: 'NO_COMPATIBLE_OPTION'; byFeature: string; message: string }
  | { kind: 'MAX_REACHED'; byFeature: string; max?: number; message: string }
  | { kind: 'EXCLUDED_BY_NUMBER'; byFeature: string; byNumber: string; message: string }
  | { kind: 'REQUIRED_BY_NUMBER'; byFeature: string; byNumber: string; message: string }
  | { kind: 'EXCLUDED_BY_FORMULA'; byFeature: string; byOption: string | null; message: string }
  | { kind: 'REQUIRED_BY_FORMULA'; byFeature: string; byOption: string | null; message: string }
  | { kind: 'unrecognized'; value: string; message?: string }

export interface HydratedNumber {
  code: string
  name: string
  unit?: string | null | undefined
  scale: number
  /** `number`, `year`, `date` or `time` today; a later release may add more (open list), so treat any other value as `number`. */
  display?: 'number' | 'year' | 'date' | 'time' | Open | undefined
  value?: number | undefined
  formatted?: string | undefined
  error?: { code: string; message: string } | undefined
}

export interface HydratedText {
  code: string
  name: string
  form: 'short' | 'long' | Open
  maxLength: number
  constraintKind: string
  value?: string | undefined
  error?: { code: string; message: string } | undefined
}

/** A formula value the engine computed: a whole number in `scale` decimal places, formatted without arithmetic. */
export interface HydratedValue {
  code: string
  name: string
  unit?: string | undefined
  scale: number
  value: number
  formatted: string
}

export interface HydratedHidden {
  features: string[]
  numbers: string[]
  texts: string[]
  has(code: string): boolean
}

export interface HydratedMissing {
  features: string[]
  numbers: string[]
  texts: string[]
  has(code: string): boolean
}

export interface HydratedPrice {
  currency: string
  total: Money
  lines: HydratedPriceLine[]
  recurring: { period: BillingPeriod; total: Money }[]
  detail?: HydratedPriceDetail[] | undefined
  trace?: HydratedPriceTrace | undefined
  /**
   * Present only when the caller's access carries a dealer price list. `total` and `lines` above are then the caller's own
   * (net) prices and this is the base list, the recommended retail price. The SDK never knows which list applied.
   */
  recommended?: { total: Money; lines: HydratedPriceLine[] } | undefined
}

export interface HydratedBomEntry {
  code: string
  name: string
  /** The part's display unit, absent when it has none; nothing is converted by it. */
  unit?: string
  quantity: number
}

export type HydratedTraceCause =
  | {
      kind: 'always'
      region: boolean
    }
  | {
      kind: 'option'
      feature: string
      featureName: string
      option: string
      optionName: string
      region: boolean
    }

export interface HydratedTraceEntryBase {
  code: string
  label: string
  line: boolean
  amount: Money
  cause: HydratedTraceCause
}

export type HydratedTraceEntry =
  | (HydratedTraceEntryBase & { kind: 'fixed' })
  | (HydratedTraceEntryBase & {
      kind: 'percent'
      bps: number
      of: string[]
      base: Money
    })
  | (HydratedTraceEntryBase & {
      kind: 'sum'
      of: string[]
    })
  | (HydratedTraceEntryBase & {
      kind: 'tier'
      mode: 'slab' | 'range' | Open
      band: number
      quantityNumberCode?: string | undefined
      quantity?: number | undefined
      way?: 'lead' | undefined
    })
  | (HydratedTraceEntryBase & {
      kind: 'block'
      included: number
      extra: number
      blocks: number
      quantityNumberCode?: string | undefined
      quantity?: number | undefined
      way?: 'lead' | undefined
    })
  | (HydratedTraceEntryBase & {
      kind: 'unrecognized'
      value: string
    })

export interface HydratedTraceTotal {
  of: string[]
  floored: boolean
  truncated: boolean
}

export interface HydratedPriceTrace {
  entries: HydratedTraceEntry[]
  total: HydratedTraceTotal
  truncated: boolean
}

export interface HydratedPriceLine {
  code: string
  name: string
  kind: PriceLineKind
  amount: Money
}

export interface HydratedPriceDetail {
  lineCode: string
  /** `rate`: a rate per unit times a formula's value, `formula` and `value` (a whole number in the formula's scale). */
  kind: 'slab' | 'range' | 'block' | 'rate'
  band?: number | undefined
  quantity?: number | undefined
  quantityNumberCode?: string | undefined
  way?: 'lead' | 'value' | undefined
  included?: number | undefined
  extra?: number | undefined
  blocks?: number | undefined
  /** The formula a line read (as its quantity or, for `rate`, its multiplier). */
  formula?: number | undefined
  /** The formula's value of a `rate` line, a whole number in the formula's scale. */
  value?: number | undefined
}

export interface HydratedConflict {
  selections: { feature: string; option: string }[]
  finished?: string[] | undefined
  limits?: string[] | undefined
  rules: { idx: number; message?: string | null | undefined }[]
  emptyFeature: string
  truncated: boolean
}

export interface HydratedAlternative {
  feature: string
  availableOptions: string[]
  reasons: Record<string, HydratedReason[]>
}

export interface HydratedNotice {
  ruleIdx: number
  /** `warning` or `info` today; a later release may add more (open list). */
  severity: 'warning' | 'info' | Open
  message: string
}

