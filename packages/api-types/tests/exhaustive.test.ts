// Feature 027 (replaces T041 of feature 003, which asserted the opposite). The reply-side lists are open: a value a later
// release adds must NOT stop a consumer that has a `default` branch from compiling, and a consumer without one must not
// compile, because it has no branch for a value it may meet. The test regenerates the types from a modified copy of the
// schemas into a scratch directory and compiles the example handlers against it with tsc.
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { root } from './load'

function compileAgainst(mutate: (common: Record<string, any>) => void, file = 'tests/exhaustive/handler.ts'): { ok: boolean; output: string } {
  const dir = mkdtempSync(join(tmpdir(), 'api-types-'))
  cpSync(join(root, 'schemas'), join(dir, 'schemas'), { recursive: true })
  cpSync(join(root, 'scripts'), join(dir, 'scripts'), { recursive: true })
  cpSync(join(root, 'src'), join(dir, 'src'), { recursive: true })
  cpSync(join(root, 'tests/exhaustive'), join(dir, 'tests/exhaustive'), { recursive: true })
  const commonPath = join(dir, 'schemas/common.schema.json')
  const common = JSON.parse(readFileSync(commonPath, 'utf8'))
  mutate(common)
  writeFileSync(commonPath, JSON.stringify(common, null, 2))
  // node resolves ajv and friends by walking up from the copy, so link the package's modules
  cpSync(join(root, 'package.json'), join(dir, 'package.json'))
  execFileSync('ln', ['-s', join(root, '../../node_modules'), join(dir, 'node_modules')])
  execFileSync('node', ['scripts/generate.mjs'], { cwd: dir })
  try {
    const output = execFileSync(
      join(root, '../../node_modules/.bin/tsc'),
      ['--noEmit', '--strict', '--module', 'esnext', '--moduleResolution', 'bundler', '--target', 'es2022',
        '--skipLibCheck', '--allowJs', '--types', 'node', file],
      { cwd: dir, encoding: 'utf8', stdio: 'pipe' },
    )
    return { ok: true, output }
  } catch (e) {
    return { ok: false, output: String((e as { stdout?: string }).stdout ?? e) }
  }
}

const add = (def: string, value: string) => (c: Record<string, any>) => c['$defs'][def]['x-known-values'].push(value)

describe('open lists and consumers', () => {
  it('a handler with a default compiles against the real schemas', () => {
    const r = compileAgainst(() => {})
    expect(r.ok, r.output).toBe(true)
  }, 120_000)

  it('still compiles when a severity, a reason code or a feature kind is added', () => {
    for (const [def, value] of [['Severity', 'critical'], ['ReasonCode', 'OUT_OF_STOCK'], ['FeatureKind', 'slider']] as const) {
      const r = compileAgainst(add(def, value))
      expect(r.ok, `${def}: ${r.output}`).toBe(true)
    }
  }, 120_000)

  it('a handler without a default does not compile: the list is open', () => {
    const r = compileAgainst(() => {}, 'tests/exhaustive/no-default.ts')
    expect(r.ok).toBe(false)
    expect(r.output).toContain('TS2366')
  }, 120_000)
})
