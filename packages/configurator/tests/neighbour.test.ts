// @vitest-environment node
// Rule 296: a release directory holds the main script with its own lazy files, so they are never paired across releases. These are the
// names that cross between them, pinned so that a change to the interface between the files is made on purpose.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
// @ts-expect-error the build script is plain JavaScript
import { buildAll } from '../scripts/build.mjs'
import { BasketUi } from '../src/basket'

const source = (file: string): string => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8')
/** The member names of an exported interface: the lines at its first indentation level. */
const members = (file: string, name: string): string[] => {
  const body = new RegExp(`export interface ${name} \\{\\n([\\s\\S]*?)\\n\\}`).exec(source(file))![1]!
  return [...body.matchAll(/^ {2}(?:readonly )?(\w+)\??[(:<]/gm)].map((m) => m[1]!).sort()
}

describe('the interface between the script and its lazy files (rule 296)', () => {
  it('the files export what the script asks for', async () => {
    const out = (await buildAll({ write: false })) as Record<string, { outputFiles: { text: string }[] }>
    const exported = (file: string) => [...out[file]!.outputFiles[0]!.text.matchAll(/export\s*\{([^}]*)\}/g)]
      .flatMap((m) => m[1]!.split(',').map((part) => part.trim().split(/\s+as\s+/).at(-1)!)).filter(Boolean).sort()
    expect(exported('visuals')).toEqual(['load'])
    expect(exported('drawing')).toEqual(['load'])
    expect(exported('basket')).toEqual(['create'])
  })

  it('the script gives basket.js the same host and calls the same things on it', () => {
    expect(members('basket.ts', 'BasketHost')).toEqual(['catalog', 'config', 'el', 'fail', 'lang', 'money', 'render', 'restore', 'session', 't'])
    const own = Object.getOwnPropertyNames(BasketUi.prototype)
    for (const name of ['body', 'clear', 'dispose', 'panel', 'positions', 'refresh', 'refusal', 'size']) expect(own).toContain(name)
  })

  it('the script calls the same functions of the picture resolver and the drawing engine', () => {
    expect(members('visuals.ts', 'Resolver')).toEqual(['inspect_jpeg', 'inspect_png', 'inspect_svg', 'inspect_webp', 'resolve', 'resolve_with_alt'])
    expect(members('drawing.ts', 'DrawingEngine')).toEqual(['collect_facts_json', 'execute_drawing', 'families_json'])
  })
})
