// The only producer of src/generated/*. Reads schemas/*.schema.json (the source of truth), flattens
// them into one definitions map, and writes
//   src/generated/types.ts          TypeScript types (branded identifiers, closed unions)
//   src/generated/validators.cjs    precompiled validators (ajv standalone, no eval)
//   src/generated/validators.d.cts   their signatures
// CI runs this and fails on any diff.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import Ajv2020 from 'ajv/dist/2020.js'
import standaloneCode from 'ajv/dist/standalone/index.js'
import { compile } from 'json-schema-to-typescript'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const schemasDir = join(root, 'schemas')
const outDir = join(root, 'src/generated')
mkdirSync(outDir, { recursive: true })

const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/
const TOP = {
  'evaluate-request': 'EvaluateRequest',
  'evaluate-response': 'EvaluateResponse',
  'orders-evaluate-request': 'OrdersEvaluateRequest',
  'orders-evaluate-response': 'OrdersEvaluateResponse',
  'error-response': 'ErrorResponse',
  'catalog-document': 'CatalogDocument',
  'current-pointer': 'CurrentPointer',
  'quote-issue-request': 'QuoteIssueRequest',
  'quote-issue-reply': 'QuoteIssueReply',
  'quote': 'Quote',
  'quote-list': 'QuoteList',
  'quote-link-create-request': 'QuoteLinkCreateRequest',
  'quote-link-create-reply': 'QuoteLinkCreateReply',
  'quote-request-create-request': 'QuoteRequestCreateRequest',
  'quote-request-create-reply': 'QuoteRequestCreateReply',
  'quote-request-detail': 'QuoteRequestDetail',
  'quote-request-list': 'QuoteRequestList',
  'quote-request-dismiss-request': 'QuoteRequestDismissRequest',
  'quote-request-dismiss-reply': 'QuoteRequestDismissReply',
  'quote-link-revoke-reply': 'QuoteLinkRevokeReply',
  'quote-error': 'QuoteErrorResponse',
  'approval-request': 'ApprovalRequest',
  'approval-reply': 'ApprovalSubmitReply',
  'approval-detail': 'ApprovalDetail',
  'quote-funnel': 'QuoteFunnel',
  'quote-parts': 'QuoteParts',
  'deal-evaluation': 'DealEvaluation',
  'deal-simulation': 'DealSimulation',
  'visual-resolution': 'VisualResolution',
  'catalog-list': 'CatalogList',
  'asset-error': 'AssetErrorResponse',
  'replay-request': 'ReplayRequest',
  'replay-report': 'ReplayReport',
  'plan-usage': 'PlanUsage',
  'organization-catalogs': 'OrganizationCatalogs',
  'catalog-source': 'CatalogSource',
  'import-result': 'ImportResult',
  'dealer-quote-request': 'DealerQuoteRequest',
  'dealer-evaluate-request': 'DealerEvaluateRequest',
  'webhook-event': 'WebhookEvent',
}

const read = (f) => JSON.parse(readFileSync(join(schemasDir, f), 'utf8').replaceAll('common.schema.json#/$defs/', '#/$defs/').replaceAll('"evaluate-response.schema.json"', '"#/$defs/EvaluateResponse"').replaceAll('"quote-request-detail.schema.json"', '"#/$defs/QuoteRequestDetail"'))

// ---- flatten into one definitions map -----------------------------------------------------------
const defs = {}
const add = (name, value, from) => {
  if (name in defs) throw new Error(`definition name collision: ${name} (${from})`)
  defs[name] = value
}
const common = read('common.schema.json')
for (const [k, v] of Object.entries(common.$defs)) add(k, v, 'common')
for (const file of readdirSync(schemasDir).filter((f) => f.endsWith('.schema.json')).sort()) {
  const key = file.replace('.schema.json', '')
  if (key === 'common') continue
  const schema = read(file)
  const { $defs = {}, $schema, ...top } = schema
  for (const [k, v] of Object.entries($defs)) add(k, v, key)
  add(TOP[key] ?? (() => { throw new Error(`unmapped schema ${file}`) })(), top, key)
}

// brands come from x-brand, then are removed so no tool sees an unknown keyword
const brands = {}
const walk = (node, fn) => {
  if (Array.isArray(node)) return node.forEach((n) => walk(n, fn))
  if (node && typeof node === 'object') {
    fn(node)
    Object.values(node).forEach((n) => walk(n, fn))
  }
}
for (const [name, def] of Object.entries(defs)) if (def['x-brand']) brands[name] = def['x-brand']

// tuples keep their bounds; other length bounds are checked by the validators, not the types
const forTypes = structuredClone(defs)
walk(forTypes, (n) => {
  // feature 027: an open list is a string whose known values are documented; the type keeps them for completion and adds an
  // open tail, so a `switch` over it needs a `default` (a value added by a later release is not a compile error or a refusal)
  if (Array.isArray(n['x-known-values'])) {
    const known = n['x-known-values'].map((v) => JSON.stringify(v).replaceAll('"', "'"))
    const nullable = Array.isArray(n.type) && n.type.includes('null')
    n.tsType = [...known, 'Open', ...(nullable ? ['null'] : [])].join(' | ')
    delete n['x-known-values']
  }
  // an unknown variant of a tagged union is accepted by the validators; the type lists the known variants only, because a
  // typed open member would stop `kind` from narrowing (the SDK handles an unknown kind at run time, see hydrate.ts)
  for (const key of ['oneOf', 'anyOf']) {
    if (Array.isArray(n[key])) n[key] = n[key].filter((b) => !(b && typeof b === 'object' && b['x-unknown-variant']))
  }
  delete n['x-brand']
  delete n['x-documented-members']
  delete n.discriminator
  // a $ref with siblings is read as an inline copy by the generator; keep the reference itself
  if (typeof n.$ref === 'string') for (const k of Object.keys(n)) if (k !== '$ref') delete n[k]
  if (Array.isArray(n.prefixItems)) {
    // json-schema-to-typescript reads the draft-07 spelling of tuples
    n.minItems = n.maxItems = n.prefixItems.length
    n.items = n.prefixItems
    n.additionalItems = false
    delete n.prefixItems
  } else {
    delete n.minItems
    delete n.maxItems
  }
})

// ---- types ---------------------------------------------------------------------------------------
const rootSchema = {
  title: 'ApiSchemas',
  type: 'object',
  additionalProperties: false,
  properties: Object.fromEntries(Object.values(TOP).map((n) => [n, { $ref: `#/$defs/${n}` }])),
  required: Object.values(TOP),
  $defs: forTypes,
}
let ts = await compile(rootSchema, 'ApiSchemas', {
  bannerComment:
    '/* GENERATED by scripts/generate.mjs from schemas/*.schema.json. Do not edit; CI fails on any diff. */',
  declareExternallyReferenced: true,
  unreachableDefinitions: true,
  additionalProperties: false,
  strictIndexSignatures: true,
  format: false,
  style: { singleQuote: true, semi: false, printWidth: 110 },
})
ts = ts.replace(/export interface ApiSchemas \{[\s\S]*?\n\}\n/, '')
// the open tail of every open list: any other string, without swallowing the completion of the known values
ts = ts.replace(/(\/\* GENERATED[^\n]*\*\/\n)/, "$1\n/** Marks a list that later releases may extend: known values are completed, any other string is accepted. */\nexport type Open = string & Record<never, never>\n")
for (const [name, brand] of Object.entries(brands)) {
  const re = new RegExp(`export type ${name} = (string|number)\\b[^\\n]*\\n`)
  if (!re.test(ts)) throw new Error(`branded type ${name} was not generated as a primitive`)
  ts = ts.replace(re, (_, prim) => `export type ${name} = ${prim} & { readonly __brand: '${brand}' }\n`)
}
writeFileSync(join(outDir, 'types.ts'), ts)

// ---- validators ----------------------------------------------------------------------------------
const ajv = new Ajv2020({
  strict: true,
  allErrors: false,
  discriminator: true,
  formats: { 'date-time': DATE_TIME },
  code: { source: true }, // CommonJS: the runtime helpers are require()d
})
ajv.addKeyword('x-brand')
ajv.addKeyword('x-known-values')
ajv.addKeyword('x-unknown-variant')
ajv.addKeyword('x-documented-members')
// Ajv keeps every annotation of a schema in the generated code; the validators never read them, so a copy without them goes
// in. Only keywords of a schema object are dropped: a property named `description` or `title` (a key of `properties`,
// `patternProperties`, `$defs` or `dependentSchemas`) stays.
const ANNOTATIONS = new Set(['description', 'title', 'examples', '$comment'])
const MAPS = new Set(['properties', 'patternProperties', '$defs', 'dependentSchemas'])
const LISTS = new Set(['allOf', 'anyOf', 'oneOf', 'prefixItems'])
const ONE = new Set(['items', 'additionalProperties', 'not', 'if', 'then', 'else', 'contains', 'propertyNames', 'unevaluatedProperties', 'unevaluatedItems'])
const bare = (schema) => {
  if (schema === null || typeof schema !== 'object' || Array.isArray(schema)) return schema
  const out = {}
  for (const [k, v] of Object.entries(schema)) {
    if (ANNOTATIONS.has(k)) continue
    if (MAPS.has(k)) out[k] = Object.fromEntries(Object.entries(v).map(([name, s]) => [name, bare(s)]))
    else if (LISTS.has(k)) out[k] = v.map(bare)
    else if (ONE.has(k)) out[k] = bare(v)
    else out[k] = v
  }
  return out
}
ajv.addSchema({ $id: 'api', $defs: Object.fromEntries(Object.entries(defs).map(([k, v]) => [k, bare(v)])) }, 'api')
const exports = Object.fromEntries(Object.values(TOP).map((n) => [`validate${n}`, `api#/$defs/${n}`]))
const code = standaloneCode(ajv, exports)
writeFileSync(join(outDir, 'validators.cjs'), `// GENERATED by scripts/generate.mjs. Do not edit.\n// @ts-nocheck\n${code}`)
const dts = [
  '// GENERATED by scripts/generate.mjs. Do not edit.',
  "export interface ValidationIssue { instancePath: string; message?: string; keyword: string }",
  'export interface Validator { (data: unknown): boolean; errors?: ValidationIssue[] | null }',
  ...Object.keys(exports).map((n) => `export const ${n}: Validator`),
  '',
].join('\n')
writeFileSync(join(outDir, 'validators.d.cts'), dts)
console.log(`generated ${Object.keys(defs).length} definitions, ${Object.keys(brands).length} branded types`)
