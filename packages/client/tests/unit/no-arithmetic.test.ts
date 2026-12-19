import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

export function scanForArithmeticViolations(content: string): string[] {
  const violations: string[] = []

  // Strip single-line and multi-line comments
  const stripped = content
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')

  // 1. Forbid parseFloat anywhere
  if (/\bparseFloat\b/.test(stripped)) {
    violations.push('Disallowed parseFloat detected')
  }

  // 2. Forbid Number(...) on money-like identifiers
  const numberOnMoney = /\bNumber\s*\(\s*[^)]*?\b\w*(?:amount|total|price|minor|money)\w*[^)]*?\)/i
  if (numberOnMoney.test(stripped)) {
    violations.push('Disallowed Number() conversion on money-like identifier')
  }

  // 3. Forbid Math.round / floor / ceil / trunc on money-like identifiers
  const mathOnMoney = /\bMath\s*\.\s*(?:round|floor|ceil|trunc)\s*\(\s*[^)]*?\b\w*(?:amount|total|price|minor|money)\w*[^)]*?\)/i
  if (mathOnMoney.test(stripped)) {
    violations.push('Disallowed Math rounding/flooring on money-like identifier')
  }

  // 4. Forbid arithmetic operators applied to identifiers named like amount/total/price/minor
  // Check identifier followed by +, -, *, /, % (not ++, --, +=, -=, etc.)
  const opAfter = /\b\w*(?:amount|total|price|minor)\w*\s*[\+\-\*\/%](?![+=*/%-])/i
  // Check arithmetic operator before identifier
  const opBefore = /(?<![+=*/%-])[\+\-\*\/%]\s*\b\w*(?:amount|total|price|minor)\w*\b/i

  // Filter out type annotations like ": number" or import paths
  const lines = stripped.split('\n')
  for (const [lineIdx, line] of lines.entries()) {
    // Skip import/export lines and type definition lines
    if (/^\s*(?:import|export\s+type|type\s+|interface\s+)/.test(line)) continue
    if (opAfter.test(line) || opBefore.test(line)) {
      violations.push(`Arithmetic operator on money identifier at line ${lineIdx + 1}: ${line.trim()}`)
    }
  }

  return violations
}

function getAllSourceFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...getAllSourceFiles(fullPath))
    } else if (entry.isFile() && entry.name.endsWith('.ts') && entry.name !== 'money.ts') {
      files.push(fullPath)
    }
  }
  return files
}

describe('Zero arithmetic and no business rule leaks (T024 & Item 7)', () => {
  const srcDir = path.resolve(__dirname, '../../src')

  it('deliberate negative fixtures trigger violations in the scanner', () => {
    const fixture1 = 'const x = parseFloat(input);'
    expect(scanForArithmeticViolations(fixture1)).toContain('Disallowed parseFloat detected')

    const fixture2 = 'const x = Number(itemPrice);'
    expect(scanForArithmeticViolations(fixture2)).toContain('Disallowed Number() conversion on money-like identifier')

    const fixture3 = 'const x = Math.round(totalAmount);'
    expect(scanForArithmeticViolations(fixture3)).toContain('Disallowed Math rounding/flooring on money-like identifier')

    const fixture4 = 'const x = price + tax;'
    const v4 = scanForArithmeticViolations(fixture4)
    expect(v4.some((v) => v.includes('Arithmetic operator on money identifier'))).toBe(true)

    const fixture5 = 'const x = total * 2;'
    const v5 = scanForArithmeticViolations(fixture5)
    expect(v5.some((v) => v.includes('Arithmetic operator on money identifier'))).toBe(true)

    const fixture6 = 'const x = 500 - minorUnits;'
    const v6 = scanForArithmeticViolations(fixture6)
    expect(v6.some((v) => v.includes('Arithmetic operator on money identifier'))).toBe(true)
  })

  it('scans entire src recursively (excluding money.ts) and finds zero arithmetic or rounding leaks', () => {
    const files = getAllSourceFiles(srcDir)
    expect(files.length).toBeGreaterThanOrEqual(8)

    const allViolations: { file: string; violations: string[] }[] = []

    for (const file of files) {
      const relPath = path.relative(srcDir, file)
      const content = fs.readFileSync(file, 'utf-8')
      const violations = scanForArithmeticViolations(content)
      if (violations.length > 0) {
        allViolations.push({ file: relPath, violations })
      }
    }

    expect(allViolations).toEqual([])
  })
})
