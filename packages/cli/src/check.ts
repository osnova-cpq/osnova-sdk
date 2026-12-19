import type { CatalogDocument } from '@osnova-cpq/api-types'
import { generateCatalogTypes } from './typegen'

export interface CheckResult {
  inSync: boolean
  diff?: string
}

function normalize(s: string): string {
  return s.replace(/\r\n/g, '\n').trim()
}

export function checkCatalogTypes(
  document: CatalogDocument,
  existingFileContent: string,
): CheckResult {
  const generated = generateCatalogTypes(document)
  const normExpected = normalize(generated)
  const normActual = normalize(existingFileContent)

  if (normExpected === normActual) {
    return { inSync: true }
  }

  // Construct a readable diff summary
  const expectedLines = normExpected.split('\n')
  const actualLines = normActual.split('\n')

  const diffLines: string[] = ['--- existing', '+++ expected']
  const maxLines = Math.max(expectedLines.length, actualLines.length)
  for (let i = 0; i < maxLines; i++) {
    const act = actualLines[i]
    const exp = expectedLines[i]
    if (act !== exp) {
      if (act !== undefined) diffLines.push(`- ${act}`)
      if (exp !== undefined) diffLines.push(`+ ${exp}`)
    }
  }

  return {
    inSync: false,
    diff: diffLines.slice(0, 30).join('\n'),
  }
}
