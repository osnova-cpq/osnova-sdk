import * as fs from 'node:fs'
import * as path from 'node:path'
import * as os from 'node:os'
import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { runCli } from '../src/index'

describe('CLI execution (T029, T031, T033)', () => {
  it('executes typegen and check workflows end-to-end with temporary files', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'osnova-cli-test-'))
    const catalogPath = path.resolve(__dirname, '../../api-types/examples/catalog-document.json')
    const outPath = path.join(tmpDir, 'types.ts')

    // 1. Run typegen
    const typegenCode = await runCli(['typegen', '--catalog', catalogPath, '--out', outPath])
    expect(typegenCode).toBe(0)
    expect(fs.existsSync(outPath)).toBe(true)

    const content = fs.readFileSync(outPath, 'utf8')
    expect(content).toContain('export type FeatureCode =')

    // 2. Run check on freshly generated file -> should be in sync (exit code 0)
    const checkCodeInSync = await runCli(['check', '--catalog', catalogPath, '--file', outPath])
    expect(checkCodeInSync).toBe(0)

    // 3. Corrupt file and run check -> should report drift (exit code 1)
    fs.writeFileSync(outPath, '// drifted', 'utf8')
    const checkCodeDrift = await runCli(['check', '--catalog', catalogPath, '--file', outPath])
    expect(checkCodeDrift).toBe(1)

    // Clean up
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  it('prints help message on --help', async () => {
    const code = await runCli(['--help'])
    expect(code).toBe(0)
  })

  it('executes the built bin/osnova.js binary for --help and check', () => {
    const binPath = path.resolve(__dirname, '../bin/osnova.js')
    const catalogPath = path.resolve(__dirname, '../../api-types/examples/catalog-document.json')
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'osnova-cli-bin-'))
    const outPath = path.join(tmpDir, 'types.ts')

    try {
      const help = spawnSync(process.execPath, [binPath, '--help'], { encoding: 'utf8' })
      expect(help.status).toBe(0)
      expect(help.stdout).toContain('osnova typegen')

      const typegen = spawnSync(process.execPath, [binPath, 'typegen', '--catalog', catalogPath, '--out', outPath], { encoding: 'utf8' })
      expect(typegen.status).toBe(0)

      const inSync = spawnSync(process.execPath, [binPath, 'check', '--catalog', catalogPath, '--file', outPath], { encoding: 'utf8' })
      expect(inSync.status).toBe(0)

      fs.writeFileSync(outPath, '// drifted', 'utf8')
      const drift = spawnSync(process.execPath, [binPath, 'check', '--catalog', catalogPath, '--file', outPath], { encoding: 'utf8' })
      expect(drift.status).toBe(1)
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('fetches a remote catalog with the key from OSNOVA_API_KEY and the address from OSNOVA_BASE_URL', async () => {
    const doc = fs.readFileSync(path.resolve(__dirname, '../../api-types/examples/catalog-document.json'), 'utf8')
    const seen: Array<{ url: string; auth: string | null }> = []
    const realFetch = globalThis.fetch
    const env = { base: process.env.OSNOVA_BASE_URL, key: process.env.OSNOVA_API_KEY }
    process.env.OSNOVA_BASE_URL = 'https://api.example.test'
    process.env.OSNOVA_API_KEY = 'osn_pk_test_key'
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers)
      seen.push({ url: String(input), auth: headers.get('authorization') })
      return new Response(doc, { status: 200, headers: { 'content-type': 'application/json' } })
    }) as typeof fetch
    try {
      const code = await runCli(['typegen', '--catalog', '9f2c4e1ab07d3c58e61f0a2b4d7c9e13', '--stdout'])
      expect(code).toBe(0)
    } finally {
      globalThis.fetch = realFetch
      if (env.base === undefined) delete process.env.OSNOVA_BASE_URL
      else process.env.OSNOVA_BASE_URL = env.base
      if (env.key === undefined) delete process.env.OSNOVA_API_KEY
      else process.env.OSNOVA_API_KEY = env.key
    }
    expect(seen.length).toBeGreaterThan(0)
    expect(seen[0]!.url.startsWith('https://api.example.test/v1/catalog/')).toBe(true)
    expect(seen.every((r) => r.auth === 'Bearer osn_pk_test_key')).toBe(true)
  })
})
