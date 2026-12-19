// @vitest-environment node
// What ships must not need 'unsafe-eval' or 'unsafe-inline', and must not touch cookies or storage (rule 280).
import { describe, expect, it } from 'vitest'
// @ts-expect-error the build script is plain JavaScript
import { buildAll } from '../scripts/build.mjs'

describe('the built files', async () => {
  const out = (await buildAll({ write: false })) as Record<string, { outputFiles: { text: string }[] }>
  const files: [string, string][] = Object.entries(out).map(([name, r]) => [name, r.outputFiles[0]!.text])

  for (const [name, code] of files) {
    it(`${name}: no eval, no Function constructor, no inline markup sinks, no cookie or web storage`, () => {
      expect(code).not.toMatch(/\beval\s*\(/)
      expect(code).not.toMatch(/new Function\s*\(/)
      expect(code).not.toMatch(/\.innerHTML\s*=/)
      expect(code).not.toMatch(/insertAdjacentHTML|document\.write/)
      expect(code).not.toMatch(/document\.cookie|localStorage|sessionStorage|indexedDB/)
    })
  }

  it('the classic build is one self-running script (no import or export statement)', () => {
    const classic = files.find(([n]) => n === 'classic')![1]
    expect(classic).not.toMatch(/^\s*(import|export)\s/m)
    expect(classic.slice(0, 40)).toContain('(()=>{')
    expect(classic.trimEnd().endsWith('})();')).toBe(true)
  })
})
