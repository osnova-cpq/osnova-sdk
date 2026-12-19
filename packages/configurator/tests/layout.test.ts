// @vitest-environment node
// Rule 296: the hosted layout. A release directory holds every file and never changes at its address, the pinned directory's
// integrity hashes match its bytes, and the two loaders name that one release.
import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
// @ts-expect-error the build script is plain JavaScript
import { BUNDLE_FILES, layout } from '../scripts/build.mjs'

const dirs: string[] = []
function dist(extra: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'osnova-layout-'))
  dirs.push(dir)
  for (const f of BUNDLE_FILES as string[]) writeFileSync(join(dir, f), extra[f] ?? `content of ${f}`)
  return dir
}
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })
const read = (...p: string[]) => readFileSync(join(...p), 'utf8')

describe('layout', () => {
  it('copies every file into the release and pinned directories, and writes the two loaders', () => {
    const dir = dist()
    const { release, major, pinned } = layout(dir, '2.3.4')
    expect([major, pinned]).toEqual(['v2', 'v2.3.4'])
    expect(release).toMatch(/^[0-9a-f]{16}$/)
    expect(readdirSync(join(dir, 'releases'))).toEqual([release])
    expect(readdirSync(join(dir, 'releases', release)).sort()).toEqual([...BUNDLE_FILES].sort())
    expect(readdirSync(join(dir, pinned)).sort()).toEqual([...BUNDLE_FILES, 'integrity.json'].sort())
    expect(readdirSync(join(dir, major)).sort()).toEqual(['osnova-configurator.classic.js', 'osnova-configurator.js'])
    expect(read(dir, major, 'osnova-configurator.js')).toBe(`export * from '../releases/${release}/osnova-configurator.js';\n`)
  })

  it('gives another release id when any file changes, the Wasm included, and the same one otherwise', () => {
    const first = layout(dist(), '1.0.0').release
    expect(layout(dist(), '1.0.0').release).toBe(first)
    for (const f of BUNDLE_FILES as string[]) expect(layout(dist({ [f]: 'changed' }), '1.0.0').release, f).not.toBe(first)
  })

  it('writes SRI hashes of the pinned entry scripts that match their bytes', () => {
    const dir = dist()
    layout(dir, '1.0.0')
    const manifest = JSON.parse(read(dir, 'v1.0.0', 'integrity.json')) as { integrity: Record<string, string> }
    expect(Object.keys(manifest.integrity).sort()).toEqual(['osnova-configurator.classic.js', 'osnova-configurator.js'])
    for (const [f, sri] of Object.entries(manifest.integrity)) {
      expect(sri).toBe(`sha384-${createHash('sha384').update(readFileSync(join(dir, 'v1.0.0', f))).digest('base64')}`)
    }
  })

  it('the classic loader adds the release script next to itself, keeping the nonce and CORS mode', () => {
    const dir = dist()
    const { release, major } = layout(dir, '1.0.0')
    const code = read(dir, major, 'osnova-configurator.classic.js')
    expect(code).not.toMatch(/\beval\s*\(|new Function|innerHTML|document\.write|cookie|localStorage|sessionStorage/)
    const added: Record<string, unknown>[] = []
    const document = {
      currentScript: { src: 'https://embed.example.test/v1/osnova-configurator.classic.js', nonce: 'n0', crossOrigin: 'anonymous' },
      createElement: () => ({}),
      head: { append: (n: Record<string, unknown>) => added.push(n) },
    }
    new Function('document', code)(document)
    expect(added).toEqual([{ src: `https://embed.example.test/releases/${release}/osnova-configurator.classic.js`, async: false, nonce: 'n0', crossOrigin: 'anonymous' }])
  })
})
