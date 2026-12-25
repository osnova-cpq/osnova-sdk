// Builds the browser files into dist/: osnova-configurator.js (ESM, `<script type="module">`), osnova-configurator.classic.js (one
// classic script, `<script src>`), media.js (the panel of pictures and drawings, loaded only for a catalog that has any), visuals.js with visual_resolver_bg.wasm (loaded by either, only for a catalog with pictures) and drawing.js with drawing_bg.wasm
// (the parametric drawing engine, loaded only for a catalog with `product_drawing`) and basket.js (the basket, loaded only by a page with the `basket` attribute).
// Then `layout` arranges the same files as the hosted address serves them (releases/, v<version>/, v<major>/; rule 296).
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')
const DIST = join(ROOT, 'dist')

/** Everything one release of the element is made of: the two entry scripts and what they load from their own directory (rule 278). */
export const BUNDLE_FILES = [
  'osnova-configurator.classic.js',
  'osnova-configurator.js',
  'media.js',
  'visuals.js',
  'visual_resolver_bg.wasm',
  'drawing.js',
  'drawing_bg.wasm',
  'basket.js',
  'unblock.js',
  'price-details.js',
  'quote.js',
]
const ENTRIES = ['osnova-configurator.js', 'osnova-configurator.classic.js']

/** A classic script cannot import, so the loader adds the release's script after itself; the element is then defined a moment later
 *  than this tag runs. It copies the tag's CSP nonce and CORS mode. */
const classicLoader = (release) =>
  `(()=>{var s=document.currentScript,n=document.createElement('script');n.src=new URL('../releases/${release}/osnova-configurator.classic.js',s.src).href;n.async=false;if(s.nonce)n.nonce=s.nonce;if(s.crossOrigin!==null)n.crossOrigin=s.crossOrigin;(document.head||document.documentElement).append(n)})();\n`
const moduleLoader = (release) => `export * from '../releases/${release}/osnova-configurator.js';\n`

/**
 * The hosted layout inside `dist` (rule 296), from the files already built there:
 * `releases/<id>/` (the id is a hash of every file, so a release never changes), `v<version>/` (the same files, pinned, with
 * `integrity.json`) and `v<major>/` (the two small loaders, the only files that change at their address).
 */
export function layout(dist, version = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version) {
  const hash = createHash('sha256')
  const bytes = new Map(BUNDLE_FILES.map((f) => [f, readFileSync(join(dist, f))]))
  for (const [name, content] of bytes) hash.update(`${name}\0${content.length}\0`).update(content)
  const release = hash.digest('hex').slice(0, 16)
  const major = `v${version.split('.')[0]}`
  const pinned = `v${version}`
  rmSync(join(dist, 'releases'), { recursive: true, force: true })
  for (const dir of [join('releases', release), pinned]) {
    rmSync(join(dist, dir), { recursive: true, force: true })
    mkdirSync(join(dist, dir), { recursive: true })
    for (const [name, content] of bytes) writeFileSync(join(dist, dir, name), content)
  }
  const integrity = Object.fromEntries(ENTRIES.map((f) => [f, `sha384-${createHash('sha384').update(bytes.get(f)).digest('base64')}`]))
  writeFileSync(join(dist, pinned, 'integrity.json'), `${JSON.stringify({ version, release, integrity }, null, 2)}\n`)
  rmSync(join(dist, major), { recursive: true, force: true })
  mkdirSync(join(dist, major), { recursive: true })
  writeFileSync(join(dist, major, 'osnova-configurator.classic.js'), classicLoader(release))
  writeFileSync(join(dist, major, 'osnova-configurator.js'), moduleLoader(release))
  return { release, major, pinned, integrity }
}

export const common = { bundle: true, minify: true, target: 'es2022', platform: 'browser', legalComments: 'none', define: { __OSNOVA_BUNDLE__: 'true' } }

export async function buildAll({ write = true } = {}) {
  if (write) {
    rmSync(DIST, { recursive: true, force: true })
    mkdirSync(DIST, { recursive: true })
  }
  const run = (extra) => build({ ...common, write, absWorkingDir: ROOT, logLevel: 'warning', ...extra })
  const esm = await run({ entryPoints: ['src/index.ts'], format: 'esm', outfile: 'dist/osnova-configurator.js' })
  const classic = await run({ entryPoints: ['src/index.ts'], format: 'iife', outfile: 'dist/osnova-configurator.classic.js', define: { __OSNOVA_BUNDLE__: 'true', 'import.meta.url': '""' } })
  const media = await run({ entryPoints: ['src/media-entry.ts'], format: 'esm', outfile: 'dist/media.js' })
  const visuals = await run({ entryPoints: ['src/visuals-entry.ts'], format: 'esm', outfile: 'dist/visuals.js' })
  const drawing = await run({ entryPoints: ['src/drawing-entry.ts'], format: 'esm', outfile: 'dist/drawing.js' })
  const basket = await run({ entryPoints: ['src/basket-entry.ts'], format: 'esm', outfile: 'dist/basket.js' })
  const unblock = await run({ entryPoints: ['src/unblock-entry.ts'], format: 'esm', outfile: 'dist/unblock.js' })
  const priceDetails = await run({ entryPoints: ['src/price-details-entry.ts'], format: 'esm', outfile: 'dist/price-details.js' })
  const quote = await run({ entryPoints: ['src/quote-entry.ts'], format: 'esm', outfile: 'dist/quote.js' })
  if (write) cpSync(join(ROOT, '..', 'drawing', 'npm', 'pkg', 'drawing_bg.wasm'), join(DIST, 'drawing_bg.wasm'))
  if (write) cpSync(join(ROOT, '..', 'visual-manifest', 'npm', 'pkg', 'visual_resolver_bg.wasm'), join(DIST, 'visual_resolver_bg.wasm'))
  return { esm, classic, media, visuals, drawing, basket, unblock, priceDetails, quote }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildAll()
  const { release, pinned } = layout(DIST)
  console.log(`built packages/configurator/dist (release ${release}, pinned ${pinned})`)
}
