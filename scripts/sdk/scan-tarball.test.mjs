#!/usr/bin/env node
// Unit tests for scan-tarball.mjs: verifies one passing synthetic package (including placeholder key)
// and one failing synthetic package (with .env, real-shaped key, home path, and absolute-path source map).
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { scanTarball } from './scan-tarball.mjs'
import { checksum30, issuableKeysIn } from './key-scan.mjs'

const work = mkdtempSync(join(tmpdir(), 'osnova-scan-test-'))

try {
  // 0. The key finder: an issuable key is found; a placeholder with a wrong check and a published test vector are not
  {
    const base = 'osn_pk_test_' + '9a8b1c0d'.repeat(4)
    assert.deepEqual(issuableKeysIn(`x "${base}${checksum30(base)}" y`), [`${base}${checksum30(base)}`])
    const check = checksum30(base)
    const wrongCheck = check.slice(0, 5) + (check[5] === '0' ? '1' : '0')
    assert.deepEqual(issuableKeysIn(`"${base}${wrongCheck}"`), [])
    assert.deepEqual(issuableKeysIn('"osn_sk_live_abcdefghjkmnpqrstvwxyz0123456789abcdef"'), [])
    assert.deepEqual(issuableKeysIn('"osn_sk_live_k3m9x2q7vh8d4tn6w5b1c0yrfz8a2e5g8e10tq"'), [])
    // authoring keys and gate tokens of their real shape are found; placeholders are not
    const akBase = 'osn_ak_live_' + '0189abcd'.repeat(4)
    const ak = akBase + checksum30(akBase)
    const gt = 'osn_gt_' + 'ab01'.repeat(16)
    assert.deepEqual(issuableKeysIn(`"${ak}" "${gt}"`), [ak, gt])
    assert.deepEqual(issuableKeysIn('"osn_ak_live_xxxx" "osn_ak_live_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa123456" "osn_ak_live_..." "osn_gt_xxxx" "osn_gt_" + "a".repeat(63)'), [])
    console.log('PASS unit test: key finder takes issuable keys only')
  }

  // 1. Passing synthetic package (placeholder osn_pk_live_xxxx must be allowed)
  const goodDir = join(work, 'good', 'package')
  mkdirSync(join(goodDir, 'dist'), { recursive: true })
  writeFileSync(join(goodDir, 'package.json'), JSON.stringify({ name: '@osnova-cpq/good', version: '1.0.0' }))
  writeFileSync(
    join(goodDir, 'dist', 'index.js'),
    'export const exampleKey = "osn_pk_live_xxxx";\nexport const ok = true;\n'
  )
  const goodTgz = join(work, 'good.tgz')
  execFileSync('tar', ['-czf', goodTgz, '-C', join(work, 'good'), 'package'])

  const goodRes = scanTarball(goodTgz)
  assert.equal(goodRes.ok, true, `Expected clean tarball to pass, got: ${goodRes.violations.join('; ')}`)
  console.log('PASS unit test: clean package (with placeholder osn_pk_live_xxxx) passed scan')

  // 2. Failing synthetic package
  const badDir = join(work, 'bad', 'package')
  mkdirSync(join(badDir, 'dist'), { recursive: true })
  writeFileSync(join(badDir, 'package.json'), JSON.stringify({ name: '@osnova-cpq/bad', version: '1.0.0' }))
  writeFileSync(join(badDir, '.env'), 'SECRET=123\n')
  // a key as the database issues it: Crockford base32 (digits 0, 1, 8 and 9 included) and a valid check
  const realBase = 'osn_sk_live_' + '0189xyzw'.repeat(4)
  const realShapedKey = realBase + checksum30(realBase)
  writeFileSync(
    join(badDir, 'dist', 'index.js'),
    `export const leaked = "${realShapedKey}";\nexport const home = "/Users/alice/project";\n`
  )
  writeFileSync(
    join(badDir, 'dist', 'index.js.map'),
    JSON.stringify({ version: 3, sources: ['/Users/alice/project/src/index.ts'], mappings: '' })
  )
  const akBase = 'osn_ak_live_' + '0189abcd'.repeat(4)
  writeFileSync(join(badDir, 'dist', 'tokens.js'), `export const a = "${akBase}${checksum30(akBase)}";\nexport const g = "osn_gt_${'ab01'.repeat(16)}";\n`)
  const badTgz = join(work, 'bad.tgz')
  execFileSync('tar', ['-czf', badTgz, '-C', join(work, 'bad'), 'package'])

  const badRes = scanTarball(badTgz)
  assert.equal(badRes.ok, false, 'Expected dirty tarball to fail scan')
  assert.ok(badRes.violations.some((v) => v.includes('.env')), 'Expected .env violation')
  assert.ok(badRes.violations.some((v) => v.includes('real-shaped Osnova API key')), 'Expected real-shaped key violation')
  assert.ok(badRes.violations.some((v) => v.includes('authoring key')), 'Expected authoring key violation')
  assert.ok(badRes.violations.some((v) => v.includes('gate token')), 'Expected gate token violation')
  assert.ok(badRes.violations.some((v) => v.includes('home directory path')), 'Expected home path violation')
  assert.ok(badRes.violations.some((v) => v.includes('absolute source path')), 'Expected source map violation')
  console.log(`PASS unit test: dirty package rejected with ${badRes.violations.length} violations`)
} finally {
  rmSync(work, { recursive: true, force: true })
}
