import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { root } from './load'

describe('generated output', () => {
  it('contains no any', () => {
    const text = readFileSync(join(root, 'src/generated/types.ts'), 'utf8')
    expect(text).not.toMatch(/:\s*any\b|<any>|\bany\[\]/)
  })
})
