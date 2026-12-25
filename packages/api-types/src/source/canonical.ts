// Feature 037: the one writer of the canonical text of a catalog source document. The database returns the document as
// jsonb (its own key order); every surface that writes a file or shows the document (CLI pull, MCP export, Admin UI
// download) writes it through this function, so the same catalog always gives the same bytes and a change reads as a
// small diff. Members follow the schema's order (pinned by tests/source_canonical.test.ts against
// schemas/catalog-source.schema.json); maps keyed by codes are sorted by code point; lists keep their order.

type Json = null | boolean | number | string | Json[] | { [k: string]: Json }

/** Member order per object definition; a member's second entry names the definition of its value (or of its items). */
export const SOURCE_MEMBER_ORDER: Record<string, ReadonlyArray<readonly [string, string?]>> = {
  CatalogSource: [['format'], ['currencies'], ['regions'], ['features', 'SourceFeature'], ['numbers', 'SourceNumber'], ['texts', 'SourceText'],
    ['rules', 'SourceRule'], ['number_rules', 'SourceNumberRule'], ['conditions', 'SourceCondition'], ['parts', 'SourcePart'],
    ['prices', 'SourcePrice'], ['layout', 'SourceLayout'], ['visuals', 'SourceVisuals'], ['properties', 'SourceProperty'],
    ['formulas', 'SourceFormula'], ['formula_rules', 'SourceFormulaRule'], ['formula_prices', 'SourceFormulaPrice'],
    ['rate_prices', 'SourceRatePrice'], ['formula_conditions', 'SourceFormulaCondition'], ['quantity_mode'], ['order_prices', 'SourceOrderPrice'],
    ['product_drawing', 'SourceProductDrawing'], ['price_categories', 'SourcePriceCategory'], ['price_lists', 'SourcePriceList'], ['configurator_url'], ['price_tax'], ['exchange_rates', 'SourceExchangeRates']],
  SourceExchangeRates: [['rounding'], ['rates', 'SourceExchangeRate']],
  SourceExchangeRate: [['currency'], ['rate'], ['source'], ['date']],
  SourcePriceCategory: [['code'], ['name'], ['lines']],
  SourcePriceList: [['code'], ['name'], ['bps'], ['categories', 'map'], ['fixed', 'SourcePriceListFixed']],
  SourcePriceListFixed: [['price'], ['currency'], ['amount']],
  SourceProductBinding: [['number'], ['formula'], ['feature'], ['options', 'map'], ['text'], ['constant']],
  SourceProductDrawing: [['kind'], ['gen'], ['bindings', 'map:SourceProductBinding']],
  SourceProperty: [['feature'], ['code'], ['name'], ['unit'], ['scale'], ['values', 'map']],
  SourceFormula: [['code'], ['name'], ['unit'], ['scale'], ['rounding'], ['expression'], ['shown']],
  SourceFormulaRule: [['left'], ['op'], ['right'], ['kind'], ['then'], ['severity'], ['message']],
  SourceFormulaPrice: [['price'], ['quantity']],
  SourceRatePrice: [['code'], ['name'], ['formula'], ['when'], ['line'], ['total_input'], ['regions'], ['rates', 'map']],
  SourceFormulaCondition: [['target', 'SourceConditionTarget'], ['formula'], ['range']],
  SourceOrderPrice: [['code'], ['name'], ['kind'], ['formula'], ['bps'], ['amounts', 'map']],
  SourcePicture: [['url'], ['alt']],
  SourceOption: [['code'], ['name'], ['default'], ['picture', 'SourcePicture']],
  SourceFeature: [['code'], ['name'], ['kind'], ['min'], ['max'], ['options', 'SourceOption']],
  SourceNumber: [['code'], ['name'], ['display'], ['scale'], ['unit'], ['min'], ['max'], ['step'], ['default'], ['required'], ['relative'], ['help']],
  SourceText: [['code'], ['name'], ['form'], ['max_length'], ['required'], ['default'], ['constraint'], ['placeholder'], ['help']],
  SourceRule: [['kind'], ['if'], ['then'], ['severity'], ['message']],
  SourceNumberRule: [['number'], ['op'], ['operand'], ['value'], ['value_hi'], ['relative'], ['kind'], ['then'], ['severity'], ['message']],
  SourceConditionTarget: [['feature'], ['number'], ['text']],
  SourceConditionWhen: [['options'], ['number'], ['range'], ['relative']],
  SourceCondition: [['target', 'SourceConditionTarget'], ['when', 'SourceConditionWhen']],
  SourceBomLine: [['when'], ['qty'], ['formula']],
  SourcePart: [['code'], ['name'], ['unit'], ['lines', 'SourceBomLine']],
  SourceBand: [['from'], ['to'], ['rates', 'map']],
  SourceBlockAmount: [['base'], ['overage'], ['cap']],
  SourceBlock: [['included'], ['basis'], ['size'], ['amounts', 'map:SourceBlockAmount']],
  SourceQuantity: [['number'], ['way']],
  SourcePrice: [['code'], ['name'], ['kind'], ['when'], ['bps'], ['line'], ['total_input'], ['quantity', 'SourceQuantity'], ['regions'],
    ['amounts', 'map'], ['inputs'], ['bands', 'SourceBand'], ['block', 'SourceBlock']],
  SourceLayoutPlacement: [['feature'], ['number'], ['text'], ['control']],
  SourceLayoutGroup: [['id'], ['title'], ['help'], ['features', 'SourceLayoutPlacement']],
  SourceLayoutSection: [['id'], ['title'], ['help'], ['groups', 'SourceLayoutGroup']],
  SourceLayoutStep: [['id'], ['title'], ['help'], ['default_view'], ['sections', 'SourceLayoutSection']],
  SourceLayout: [['steps', 'SourceLayoutStep']],
  SourceMedia: [['sha256'], ['external']],
  SourceCombinationPicture: [['base'], ['when'], ['media', 'SourceMedia'], ['alt']],
  SourceCombinationView: [['code'], ['title'], ['on_screen'], ['on_quote'], ['alt_template'], ['allow_blank'], ['depends_on'],
    ['pictures', 'SourceCombinationPicture']],
  SourceVisuals: [['combination_views', 'SourceCombinationView']],
}

const byCodePoint = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

function order(value: Json, def: string | undefined): Json {
  if (Array.isArray(value)) return value.map((v) => order(v, def))
  if (value === null || typeof value !== 'object') return value
  if (def === 'map' || def?.startsWith('map:')) {
    const child = def === 'map' ? undefined : def.slice(4)
    const out: { [k: string]: Json } = {}
    for (const k of Object.keys(value).sort(byCodePoint)) out[k] = order(value[k] as Json, child)
    return out
  }
  const members = def ? SOURCE_MEMBER_ORDER[def] : undefined
  const out: { [k: string]: Json } = {}
  const known = new Set<string>()
  for (const [name, child] of members ?? []) {
    known.add(name)
    if (Object.prototype.hasOwnProperty.call(value, name)) out[name] = order(value[name] as Json, child)
  }
  // members the format does not know (an import refuses them) keep a stable place at the end
  for (const k of Object.keys(value).filter((k) => !known.has(k)).sort(byCodePoint)) out[k] = order(value[k] as Json, undefined)
  return out
}

/** The canonical text of a catalog source document: schema member order, two-space indent, LF, final newline. */
export function canonicalSource(source: unknown): string {
  return JSON.stringify(order(source as Json, 'CatalogSource'), null, 2) + '\n'
}
