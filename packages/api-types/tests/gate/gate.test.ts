// Feature 027 (FR-027): the compatibility gate fails on a breaking change and passes on a compatible one. Twelve mutations of the
// real files (the table of research.md R6). The JSON Schema half always runs; the oasdiff half runs when `oasdiff` or Docker is
// available and is skipped, with the reason shown, when neither is.
import { execFile, spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterAll, describe, expect, it } from 'vitest'

const execFileAsync = promisify(execFile)
import { compare } from '../../scripts/contract-surface.mjs'
import { root } from '../load'

type Json = any // eslint-disable-line @typescript-eslint/no-explicit-any
const read = (dir: string, f: string): Json => JSON.parse(readFileSync(join(dir, 'schemas', f), 'utf8'))
const write = (dir: string, f: string, d: Json) => writeFileSync(join(dir, 'schemas', f), JSON.stringify(d, null, 2))

interface Case {
  name: string
  breaking: boolean
  /** oasdiff sees it (false: only the schema surface check can) */
  oasdiff: boolean
  mutate: (dir: string) => void
}

const cases: Case[] = [
  { name: 'remove an optional reply member', breaking: true, oasdiff: true, mutate: (d) => { const s = read(d, 'evaluate-response.schema.json'); delete s.$defs.ValidReply.properties.domains; write(d, 'evaluate-response.schema.json', s) } },
  { name: 'remove a required reply member of the catalog document', breaking: true, oasdiff: true, mutate: (d) => { const s = read(d, 'catalog-document.schema.json'); const k = s.required[0]; delete s.properties[k]; s.required = s.required.slice(1); write(d, 'catalog-document.schema.json', s) } },
  { name: 'add a required request member', breaking: true, oasdiff: true, mutate: (d) => { const s = read(d, 'evaluate-request.schema.json'); s.properties.newreq = { type: 'integer' }; s.required.push('newreq'); write(d, 'evaluate-request.schema.json', s) } },
  { name: 'tighten a request bound (quantity maximum)', breaking: true, oasdiff: true, mutate: (d) => { const s = read(d, 'evaluate-request.schema.json'); s.properties.quantity.maximum = 1000; write(d, 'evaluate-request.schema.json', s) } },
  { name: 'change the type of a reply member', breaking: true, oasdiff: true, mutate: (d) => { const s = read(d, 'evaluate-response.schema.json'); s.$defs.ValidReply.properties.complete = { type: 'string' }; write(d, 'evaluate-response.schema.json', s) } },
  { name: 'rename a request member', breaking: true, oasdiff: true, mutate: (d) => { const s = read(d, 'evaluate-request.schema.json'); s.properties.picks = s.properties.selections; delete s.properties.selections; s.required = s.required.map((x: string) => (x === 'selections' ? 'picks' : x)); write(d, 'evaluate-request.schema.json', s) } },
  { name: 'remove a value from a request list (want)', breaking: true, oasdiff: true, mutate: (d) => { const s = read(d, 'evaluate-request.schema.json'); s.properties.want.items.enum = s.properties.want.items.enum.slice(1); write(d, 'evaluate-request.schema.json', s) } },
  { name: 'remove a member in a schema no endpoint refers to (visual-resolution)', breaking: true, oasdiff: false, mutate: (d) => { const s = read(d, 'visual-resolution.schema.json'); const k = Object.keys(s.properties)[0]!; delete s.properties[k]; write(d, 'visual-resolution.schema.json', s) } },
  { name: 'add an optional reply member', breaking: false, oasdiff: true, mutate: (d) => { const s = read(d, 'evaluate-response.schema.json'); s.$defs.ValidReply.properties.extra = { type: 'integer' }; write(d, 'evaluate-response.schema.json', s) } },
  { name: 'add an optional request member', breaking: false, oasdiff: true, mutate: (d) => { const s = read(d, 'evaluate-request.schema.json'); s.properties.opt = { type: 'integer' }; write(d, 'evaluate-request.schema.json', s) } },
  { name: 'add a value to an open reply list', breaking: false, oasdiff: true, mutate: (d) => { const s = read(d, 'common.schema.json'); s.$defs.ReasonCode['x-known-values'].push('OUT_OF_STOCK'); write(d, 'common.schema.json', s) } },
  { name: 'add a value to a request list (want)', breaking: false, oasdiff: true, mutate: (d) => { const s = read(d, 'evaluate-request.schema.json'); s.properties.want.items.enum.push('telepathy'); write(d, 'evaluate-request.schema.json', s) } },
  { name: 'loosen a request bound (quantity maximum up)', breaking: false, oasdiff: true, mutate: (d) => { const s = read(d, 'evaluate-request.schema.json'); s.properties.quantity.maximum = 2_000_000_000; write(d, 'evaluate-request.schema.json', s) } },
  { name: 'a closed reply list that changes (the status discriminator gains a value)', breaking: true, oasdiff: false, mutate: (d) => { const s = read(d, 'evaluate-response.schema.json'); s.$defs.NestedResult.properties.status.enum.push('maybe'); write(d, 'evaluate-response.schema.json', s) } },
]

const scratch: string[] = []
function copyOfPackage(): string {
  const dir = mkdtempSync(join(tmpdir(), 'gate-'))
  scratch.push(dir)
  cpSync(join(root, 'schemas'), join(dir, 'schemas'), { recursive: true })
  cpSync(join(root, 'openapi'), join(dir, 'openapi'), { recursive: true })
  return dir
}
afterAll(() => scratch.forEach((d) => rmSync(d, { recursive: true, force: true })))

describe('the JSON Schema surface check (always runs)', () => {
  it('finds no difference between a revision and itself', () => {
    expect(compare(join(root, 'schemas'), join(root, 'schemas'))).toEqual([])
  })
  for (const c of cases) {
    it(`${c.breaking ? 'fails' : 'passes'}: ${c.name}`, () => {
      const rev = copyOfPackage()
      c.mutate(rev)
      const problems = compare(join(root, 'schemas'), join(rev, 'schemas'))
      if (c.breaking) expect(problems.length, 'expected the check to report it').toBeGreaterThan(0)
      else expect(problems, 'expected the check to pass').toEqual([])
    })
  }
})

// oasdiff: the same cases through the real tool, with the severity file of the repository
function oasdiffCommand(): string[] | null {
  if (spawnSync('oasdiff', ['--help'], { stdio: 'ignore' }).status === 0) return ['oasdiff']
  if (spawnSync('docker', ['version'], { stdio: 'ignore' }).status === 0 && process.env['SKIP_OASDIFF_DOCKER'] !== '1') {
    const image = process.env['OASDIFF_IMAGE'] ?? 'tufin/oasdiff@sha256:5c8c74b169cae3af1de9f2293baed9158cec0a8440b4de87782ed2f4131db623'
    const have = spawnSync('docker', ['image', 'inspect', image], { stdio: 'ignore' }).status === 0
    return have ? ['docker', 'run', '--rm', '-v', '', image] : null
  }
  return null
}
const tool = oasdiffCommand()

describe.skipIf(tool === null)('oasdiff over the OpenAPI files (runs when oasdiff or the pinned image is available)', () => {
  const severity = readFileSync(join(root, 'openapi/oasdiff-severity.txt'), 'utf8').split('\n').filter((l) => l !== '' && !l.startsWith('#')).join('\n')
  async function run(rev: string): Promise<{ code: number; out: string }> {
    const w = mkdtempSync(join(tmpdir(), 'oas-'))
    scratch.push(w)
    cpSync(root, join(w, 'base'), { recursive: true, filter: (s) => !s.includes('node_modules') && !s.includes('/src/') })
    cpSync(rev, join(w, 'rev'), { recursive: true })
    writeFileSync(join(w, 'severity.txt'), severity)
    const results = await Promise.all(
      ['openapi.yaml', 'quote-api.yaml', 'asset-api.yaml'].map(async (f) => {
        const args = ['breaking', `base/openapi/${f}`, `rev/openapi/${f}`, '--severity-levels', 'severity.txt', '--fail-on', 'ERR']
        const cmd = tool!.includes('docker') ? ['docker', 'run', '--rm', '-v', `${w}:/w`, '-w', '/w', tool![tool!.length - 1]!, ...args] : [...tool!, ...args]
        try {
          const { stdout, stderr } = await execFileAsync(cmd[0]!, cmd.slice(1), { cwd: w, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 })
          return { code: 0, out: stdout + stderr }
        } catch (err: unknown) {
          const e = err as { code?: number; stdout?: string; stderr?: string }
          return { code: typeof e.code === 'number' ? e.code : 1, out: (e.stdout ?? '') + (e.stderr ?? '') }
        }
      }),
    )
    const code = results.find((r) => r.code !== 0)?.code ?? 0
    const out = results.map((r) => r.out).join('')
    return { code, out }
  }
  for (const c of cases.filter((x) => x.oasdiff)) {
    it.concurrent(`${c.breaking ? 'fails' : 'passes'}: ${c.name}`, async () => {
      const rev = copyOfPackage()
      c.mutate(rev)
      const { code, out } = await run(rev)
      if (c.breaking) expect(code, out).not.toBe(0)
      else expect(code, out).toBe(0)
    }, 120_000)
  }
  it.concurrent('cannot see a schema that no endpoint refers to', async () => {
    const c = cases.find((x) => !x.oasdiff && x.name.includes('visual-resolution'))!
    const rev = copyOfPackage()
    c.mutate(rev)
    expect((await run(rev)).code, 'oasdiff alone passes this: the surface check exists for it').toBe(0)
  }, 120_000)
})

