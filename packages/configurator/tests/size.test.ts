// @vitest-environment node
// The size budgets are enforced by `npm run check-size`; this keeps the script and the real size of the build in step.
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain JavaScript
import { buildAll } from '../scripts/build.mjs'
// @ts-expect-error plain JavaScript
import { BUDGETS } from '../scripts/budgets.mjs'

describe('size budgets', () => {
  it('the four built files are within them', async () => {
    const out = (await buildAll({ write: false })) as Record<string, { outputFiles: { contents: Uint8Array }[] }>
    const gz = (k: string) => gzipSync(out[k]!.outputFiles[0]!.contents).length
    expect(gz('esm')).toBeLessThanOrEqual(BUDGETS.esm)
    expect(gz('classic')).toBeLessThanOrEqual(BUDGETS.classic)
    expect(gz('visuals')).toBeLessThanOrEqual(BUDGETS.visuals)
    expect(gz('drawing')).toBeLessThanOrEqual(BUDGETS.drawing)
    expect(gz('basket')).toBeLessThanOrEqual(BUDGETS.basket)
    expect(gz('unblock')).toBeLessThanOrEqual(BUDGETS.unblock)
    expect(gz('priceDetails')).toBeLessThanOrEqual(BUDGETS.priceDetails)
    expect(gz('quote')).toBeLessThanOrEqual(BUDGETS.quote)
  })

  it('`npm run check-size` passes, and fails when a build is over its budget', async () => {
    const { spawnSync } = await import('node:child_process')
    const run = (scale: string) => spawnSync(process.execPath, ['scripts/check-size.mjs'], { cwd: new URL('..', import.meta.url).pathname, env: { ...process.env, OSNOVA_SIZE_BUDGET_SCALE: scale }, encoding: 'utf8' })
    const ok = run('1')
    expect(ok.status, ok.stdout + ok.stderr).toBe(0)
    expect(ok.stdout).toContain('PASS osnova-configurator.classic.js')
    const over = run('0.1')
    expect(over.status).toBe(1)
    expect(over.stdout).toContain('FAIL osnova-configurator.js (ESM)')
  }, 60_000)
})
