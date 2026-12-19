// Shared by the tests: reads the schema and example files from disk.
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = join(dirname(fileURLToPath(import.meta.url)), '..')
export const schemasDir = join(root, 'schemas')
export const examplesDir = join(root, 'examples')

export function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'))
}

export function schemaFiles(): string[] {
  return readdirSync(schemasDir).filter((f) => f.endsWith('.schema.json')).sort()
}

// ---- feature 027: open schemas, closed again for our own conformance tests ----------------------------------------
// The published schemas let a reply carry members they do not know (a later release may add one). Our tests still want to
// catch an undocumented member in what our own code emits, so they read the schemas through this transform: every object
// marked `x-documented-members` (it was closed before feature 027) becomes closed again.
export function closeReplyObjects<T>(node: T): T {
  const walk = (n: unknown): void => {
    if (Array.isArray(n)) return n.forEach(walk)
    if (n === null || typeof n !== 'object') return
    const o = n as Record<string, unknown>
    if (o['x-documented-members'] === true) o['additionalProperties'] = false
    Object.values(o).forEach(walk)
  }
  walk(node)
  return node
}

/** A schema file as the tests use it: documented members only (see above). */
export function readSchema(path: string): object {
  return closeReplyObjects(readJson(path)) as object
}

/** The vendor keywords of the schemas; register them on every Ajv instance built over them. */
export function registerKeywords(ajv: { getKeyword(k: string): unknown; addKeyword(k: string): unknown }): void {
  for (const k of ['x-brand', 'x-known-values', 'x-unknown-variant', 'x-documented-members', 'discriminator']) if (!ajv.getKeyword(k)) ajv.addKeyword(k)
}
