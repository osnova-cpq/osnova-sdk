// Constructors for the opaque identifier types. Values normally enter the typed world through the
// validators (`parse*`); these are for identifiers a program builds itself, and they check the same
// bounds as the schema (`x-brand` definitions in schemas/common.schema.json).
import type {
  CatalogId,
  FeatureIdx,
  NumberIdx,
  OptionIdx,
  PartIdx,
  PriceLineIdx,
  RuleIdx,
  RulesetVersion,
  TextIdx,
} from './generated/types'

const fail = (what: string, value: unknown): never => {
  throw new RangeError(`not a valid ${what}: ${String(value)}`)
}

const index = <T>(what: string, max: number) => (n: number): T =>
  (Number.isInteger(n) && n >= 0 && n <= max ? n : fail(what, n)) as T

export const featureIdx = index<FeatureIdx>('FeatureIdx', 65535)
export const optionIdx = index<OptionIdx>('OptionIdx', 4294967295)
export const ruleIdx = index<RuleIdx>('RuleIdx', 4294967295)
export const partIdx = index<PartIdx>('PartIdx', 4294967295)
export const priceLineIdx = index<PriceLineIdx>('PriceLineIdx', 65535)
export const numberIdx = index<NumberIdx>('NumberIdx', 63)
export const textIdx = index<TextIdx>('TextIdx', 15)

export const rulesetVersion = (s: string): RulesetVersion =>
  (/^[0-9a-f]{32}$/.test(s) ? s : fail('RulesetVersion', s)) as RulesetVersion

export const catalogId = (s: string): CatalogId =>
  (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s) ? s : fail('CatalogId', s)) as CatalogId
