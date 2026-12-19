// Feature 027: the published validators tolerate what a later release adds (unknown values, unknown reply members). The
// tests that pin what OUR OWN code may emit use these: the same schemas with every documented object closed again
// (see closeReplyObjects in load.ts), so an undocumented member in a writer's output still fails.
import { join } from 'node:path'
import Ajv2020 from 'ajv/dist/2020.js'
import { readSchema, registerKeywords, schemaFiles, schemasDir } from './load'

export type Parsed<T = unknown> = { ok: true; value: T } | { ok: false; issues: string[] }

const ajv = new Ajv2020({ strict: true, allErrors: true, discriminator: true, validateFormats: false })
registerKeywords(ajv)
for (const f of schemaFiles()) ajv.addSchema(readSchema(join(schemasDir, f)), f)

function strict(file: string) {
  return (data: unknown): Parsed => {
    const v = ajv.getSchema(`${file}.schema.json`)
    if (v === undefined) throw new Error(`no schema ${file}`)
    if (v(data)) return { ok: true, value: data }
    return { ok: false, issues: (v.errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message ?? e.keyword}`) }
  }
}

export const parseEvaluateResponse = strict('evaluate-response')
export const parseEvaluateRequest = strict('evaluate-request')
export const parseErrorResponse = strict('error-response')
export const parseCatalogDocument = strict('catalog-document')
export const parseVisualResolution = strict('visual-resolution')
export const parseQuoteErrorResponse = strict('quote-error')
