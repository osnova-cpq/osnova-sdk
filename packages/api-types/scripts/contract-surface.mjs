#!/usr/bin/env node
// Feature 027 (FR-025): the part of the compatibility gate that oasdiff cannot see. It compares the JSON Schema files of a base
// revision with the working tree and reports every BREAKING difference by the rules of docs/reference/compatibility.md:
//
//   request side  (evaluate-request, quote-issue-request, approval-request, replay-request, and common, conservatively):
//     a member removed, a type changed, a member that became required, a bound that tightened (minimum up, maximum down,
//     minLength up, maxLength down, minItems up, maxItems down), a pattern changed, an enum that lost a value,
//     additionalProperties set where it was not, a const changed
//   reply side (everything else):
//     a member removed, a type changed, a member that stopped being required, a const changed, a closed enum that changed,
//     an `x-known-values` list is documentation and may change freely
//
// Additions never break: new members, new optional request members, new values in open lists, new definitions.
// Usage: node scripts/contract-surface.mjs <base-schemas-dir> <revision-schemas-dir>     (exit 1 on a breaking difference)
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const REQUEST_FILES = new Set(['evaluate-request', 'quote-issue-request', 'approval-request', 'replay-request', 'common'])

function load(dir) {
  const out = {}
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.schema.json')).sort()) {
    out[f.replace('.schema.json', '')] = JSON.parse(readFileSync(join(dir, f), 'utf8'))
  }
  return out
}

const asSet = (t) => new Set(t === undefined ? [] : Array.isArray(t) ? t : [t])
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** Breaking differences between one node of the base and the same node of the revision. */
export function nodeProblems(b, r, request) {
  const problems = []
  const bt = asSet(b.type)
  const rt = asSet(r.type)
  // a base node with no `type` (a closed list written as a bare enum) may gain one: that states what was already true
  if (bt.size > 0 && !same([...bt].sort(), [...rt].sort()) && !(request && [...bt].every((t) => rt.has(t)))) problems.push(`type ${[...bt]} -> ${[...rt]}`)
  if (b.const !== undefined && !same(b.const, r.const)) problems.push(`const ${JSON.stringify(b.const)} -> ${JSON.stringify(r.const)}`)
  if (Array.isArray(b.enum)) {
    if (!Array.isArray(r.enum)) {
      // opening a reply list (feature 027) is compatible as long as every value stays documented
      const opened = Array.isArray(r['x-known-values']) && b.enum.filter((v) => v !== null).every((v) => r['x-known-values'].includes(v))
      if (!request && !opened) problems.push('closed list became something else')
    } else if (request) {
      const lost = b.enum.filter((v) => !r.enum.some((x) => same(x, v)))
      if (lost.length) problems.push(`enum lost ${JSON.stringify(lost)}`)
    } else if (!same(b.enum, r.enum)) problems.push('closed reply list changed (a third value changes how a reply is read)')
  } else if (Array.isArray(r.enum) && request) problems.push('a request member became a closed list')
  const bReq = new Set(b.required ?? [])
  const rReq = new Set(r.required ?? [])
  if (request) for (const k of rReq) if (!bReq.has(k)) problems.push(`new required request member "${k}"`)
  if (!request) for (const k of bReq) if (!rReq.has(k)) problems.push(`reply member "${k}" is no longer guaranteed`)
  if (request) {
    for (const [k, dir] of [['minimum', 1], ['minLength', 1], ['minItems', 1], ['exclusiveMinimum', 1], ['maximum', -1], ['maxLength', -1], ['maxItems', -1], ['exclusiveMaximum', -1]]) {
      if (r[k] !== undefined && (b[k] === undefined || (r[k] - b[k]) * dir > 0)) problems.push(`${k} tightened ${b[k]} -> ${r[k]}`)
    }
    if (r.pattern !== undefined && r.pattern !== b.pattern) problems.push(`pattern ${b.pattern} -> ${r.pattern}`)
    if (r.additionalProperties === false && b.additionalProperties !== false) problems.push('additionalProperties: false added')
  }
  return problems
}

function walk(b, r, path, request, out) {
  if (b === null || typeof b !== 'object') return
  if (r === null || typeof r !== 'object') return void out.push(`${path}: removed`)
  if (!Array.isArray(b)) {
    for (const p of nodeProblems(b, r, request)) out.push(`${path}: ${p}`)
    for (const key of Object.keys(b)) {
      if (['description', 'title', 'examples', 'example', 'x-known-values', 'x-brand', 'x-documented-members', '$comment'].includes(key)) continue
      if (!(key in r) && (key === 'properties' || key === '$defs' || key === 'items' || key === 'oneOf' || key === 'anyOf' || key === 'allOf' || key === 'prefixItems' || key === '$ref')) {
        out.push(`${path}/${key}: removed`)
        continue
      }
      if (key === 'properties' || key === '$defs') {
        for (const name of Object.keys(b[key])) {
          if (!(name in r[key])) out.push(`${path}/${key}/${name}: removed`)
          else walk(b[key][name], r[key][name], `${path}/${key}/${name}`, request, out)
        }
      } else if (key === 'oneOf' || key === 'anyOf' || key === 'prefixItems' || key === 'allOf') {
        // a branch the revision adds (an unknown-variant fallback, a new variant) is compatible; a base branch must still be there
        b[key].forEach((branch, i) => {
          const match = r[key].find((x) => same(x, branch)) ?? r[key][i]
          if (match === undefined) out.push(`${path}/${key}/${i}: removed`)
          else if (!same(match, branch)) walk(branch, match, `${path}/${key}/${i}`, request, out)
        })
      } else if (key === 'items' || key === 'not' || key === 'additionalProperties') {
        if (typeof b[key] === 'object') walk(b[key], r[key], `${path}/${key}`, request, out)
      }
    }
  }
}

export function compare(baseDir, revDir) {
  const base = load(baseDir)
  const rev = load(revDir)
  const out = []
  for (const name of Object.keys(base)) {
    if (!(name in rev)) {
      out.push(`${name}: schema file removed`)
      continue
    }
    walk(base[name], rev[name], name, REQUEST_FILES.has(name), out)
  }
  return out
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [baseDir, revDir] = process.argv.slice(2)
  if (!baseDir || !revDir) {
    console.error('usage: contract-surface.mjs <base-schemas-dir> <revision-schemas-dir>')
    process.exit(2)
  }
  const problems = compare(baseDir, revDir)
  for (const p of problems) console.log(`BREAKING ${p}`)
  console.log(problems.length === 0 ? 'contract surface: no breaking difference' : `contract surface: ${problems.length} breaking difference(s)`)
  process.exit(problems.length === 0 ? 0 : 1)
}
