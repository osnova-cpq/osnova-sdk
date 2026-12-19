import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { root } from './load'

const file = join(root, 'openapi/openapi.yaml')

describe('openapi', () => {
  it('lints clean with redocly', () => {
    const run = spawnSync('npx', ['redocly', 'lint', file], { cwd: root, encoding: 'utf8' })
    const out = `${run.stdout}${run.stderr}`
    expect(run.status, out).toBe(0)
    expect(out).toMatch(/is valid/)
    expect(out).not.toMatch(/warning/i)
  }, 120_000)

  it('lints the quote API clean too and serves examples that exist', () => {
    const quote = join(root, 'openapi/quote-api.yaml')
    const run = spawnSync('npx', ['redocly', 'lint', quote], { cwd: root, encoding: 'utf8' })
    const out = `${run.stdout}${run.stderr}`
    expect(run.status, out).toBe(0)
    expect(out).not.toMatch(/warning/i)
    const text = readFileSync(quote, 'utf8')
    for (const s of ['quote-issue-request', 'quote-issue-reply', 'quote-error', 'plan-usage', 'replay-request', 'replay-report']) expect(text, s).toContain(`../schemas/${s}.schema.json`)
    for (const m of text.matchAll(/externalValue: "?\.\.\/examples\/([a-z-]+\.json)/g)) {
      expect(() => readFileSync(join(root, 'examples', m[1]!)), m[1]).not.toThrow()
    }
  }, 120_000)

  it('lints the asset API clean and serves examples that exist', () => {
    const assets = join(root, 'openapi/asset-api.yaml')
    const run = spawnSync('npx', ['redocly', 'lint', assets], { cwd: root, encoding: 'utf8' })
    const out = `${run.stdout}${run.stderr}`
    expect(run.status, out).toBe(0)
    expect(out).not.toMatch(/warning/i)
    const text = readFileSync(assets, 'utf8')
    expect(text).toContain('../schemas/asset-error.schema.json')
    for (const m of text.matchAll(/externalValue: "?\.\.\/examples\/([a-z-]+\.json)/g)) {
      expect(() => readFileSync(join(root, 'examples', m[1]!)), m[1]).not.toThrow()
    }
  }, 120_000)

  it('declares the licence of the package that ships the files', () => {
    const { license } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { license: string }
    for (const f of ['openapi.yaml', 'quote-api.yaml', 'asset-api.yaml']) {
      expect(readFileSync(join(root, 'openapi', f), 'utf8'), f).toContain(`  license: { name: ${license}, identifier: ${license} }\n`)
    }
  })

  it('references every schema file and only by $ref', () => {
    const text = readFileSync(file, 'utf8')
    for (const s of ['evaluate-request', 'evaluate-response', 'error-response', 'catalog-document', 'current-pointer', 'catalog-list']) {
      expect(text, s).toContain(`../schemas/${s}.schema.json`)
    }
    expect(text).not.toMatch(/\btype: object\b[\s\S]{0,20}\bproperties:/)
  })

  it('serves examples that exist', () => {
    const text = readFileSync(file, 'utf8')
    for (const m of text.matchAll(/externalValue: "?\.\.\/examples\/([a-z-]+\.json)/g)) {
      expect(() => readFileSync(join(root, 'examples', m[1]!)), m[1]).not.toThrow()
    }
  })
})
