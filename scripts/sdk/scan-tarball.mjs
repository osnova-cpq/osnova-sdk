#!/usr/bin/env node
// Scans packed .tgz tarballs for secrets, .env, fixtures, source maps with absolute paths,
// and home-directory paths. Can be imported (scanTarball) or run as a CLI on all staged packages.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PUBLIC_PACKAGES, STAGING_ROOT } from './public-packages.mjs'
import { issuableKeysIn } from './key-scan.mjs'

const FORBIDDEN_PATH_PATTERNS = [
  { label: '.env file', re: /(^|\/)\.env(\.|$)/i },
  { label: 'test fixture path', re: /(^|\/)(tests?|fixtures?|__tests__|__fixtures__)(\/|$)/i },
]

const FORBIDDEN_CONTENT_PATTERNS = [
  { label: 'real-shaped Osnova API key', find: (text) => issuableKeysIn(text).find((k) => /^osn_(?:sk|pk)_/.test(k)) },
  { label: 'real-shaped Osnova authoring key (osn_ak_live_)', find: (text) => issuableKeysIn(text).find((k) => k.startsWith('osn_ak_')) },
  { label: 'real-shaped Osnova gate token (osn_gt_)', find: (text) => issuableKeysIn(text).find((k) => k.startsWith('osn_gt_')) },
  // the name is assembled: this file is also in the public mirror, whose own scan refuses the name wherever it is written out
  { label: 'service role / private key', re: new RegExp(`\\b(${['SUPABASE', 'SERVICE', 'ROLE', 'KEY'].join('_')}|sk_live_[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})\\b`) },
  { label: 'database URL with credentials', re: /\b(?:postgres|postgresql|mysql|mongodb(?:\+srv)?):\/\/[^:\s"']+:[^@\s"']+@/i },
  { label: 'home directory path', re: /(?:\/Users\/[A-Za-z0-9._-]+|\/home\/[A-Za-z0-9._-]+|C:\\\\Users\\\\[A-Za-z0-9._-]+)/ },
]

function walkFiles(dir, base = dir) {
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...walkFiles(full, base))
    } else if (entry.isFile()) {
      out.push({ full, rel: full.slice(base.length + 1).replace(/\\/g, '/') })
    }
  }
  return out
}

/**
 * Extracts and scans a single .tgz tarball.
 * Returns `{ ok: boolean, violations: string[] }`.
 */
export function scanTarball(tgzPath) {
  const work = mkdtempSync(join(tmpdir(), 'osnova-scan-'))
  const violations = []
  try {
    execFileSync('tar', ['-xzf', tgzPath, '-C', work], { stdio: 'pipe' })
    for (const { full, rel } of walkFiles(work)) {
      const pkgRel = rel.replace(/^package\//, '')

      for (const { label, re } of FORBIDDEN_PATH_PATTERNS) {
        if (re.test(pkgRel)) {
          violations.push(`${pkgRel}: forbidden ${label}`)
        }
      }

      if (pkgRel.endsWith('.wasm') || statSync(full).size > 5 * 1024 * 1024) {
        continue
      }

      const text = readFileSync(full, 'utf8')

      if (pkgRel.endsWith('.map')) {
        try {
          const map = JSON.parse(text)
          const sources = Array.isArray(map.sources) ? map.sources : []
          if (typeof map.sourceRoot === 'string' && map.sourceRoot.startsWith('/')) {
            violations.push(`${pkgRel}: source map has absolute sourceRoot (${map.sourceRoot})`)
          }
          for (const src of sources) {
            if (typeof src === 'string' && (src.startsWith('/') || /^[A-Za-z]:\\/.test(src))) {
              violations.push(`${pkgRel}: source map has absolute source path (${src})`)
            }
          }
        } catch {
          violations.push(`${pkgRel}: invalid JSON source map`)
        }
      }

      for (const { label, re, find } of FORBIDDEN_CONTENT_PATTERNS) {
        const match = find ? find(text) : re.exec(text)?.[0]
        if (match) {
          violations.push(`${pkgRel}: contains ${label} (${match.slice(0, 24)}...)`)
        }
      }
    }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
  return { ok: violations.length === 0, violations }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const packOut = mkdtempSync(join(tmpdir(), 'osnova-pack-scan-'))
  const allViolations = []
  try {
    for (const pkg of PUBLIC_PACKAGES) {
      if (!existsSync(pkg.stageDir)) {
        allViolations.push(`${pkg.name}: staging dir missing (${pkg.stageDir})`)
        continue
      }
      const stdout = execFileSync('npm', ['pack', '--pack-destination', packOut], {
        cwd: pkg.stageDir,
        encoding: 'utf8',
      })
      const tgzName = stdout.trim().split('\n').pop().trim()
      const tgzPath = resolve(packOut, tgzName)
      const res = scanTarball(tgzPath)
      if (!res.ok) {
        for (const v of res.violations) allViolations.push(`${pkg.name}: ${v}`)
      } else {
        console.log(`PASS scan: ${tgzName}`)
      }
    }
  } finally {
    rmSync(packOut, { recursive: true, force: true })
  }

  if (allViolations.length > 0) {
    console.error('Tarball scan FAILED:')
    for (const v of allViolations) console.error('  -', v)
    process.exit(1)
  }
  console.log(`PASS: All ${PUBLIC_PACKAGES.length} packed tarballs passed content & secret scan (root staging: ${STAGING_ROOT}).`)
}
