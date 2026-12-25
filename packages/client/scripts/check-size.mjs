// Measures min+gzip bundle size of @osnova-cpq/client core (budget: <= 15 KB).
import { gzipSync } from 'node:zlib'
import { build } from 'esbuild'

const result = await build({
  entryPoints: ['src/index.ts'],
  bundle: true,
  minify: true,
  write: false,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  external: ['@osnova-cpq/api-types'],
})

const code = result.outputFiles[0].contents
const gzipped = gzipSync(code)
const sizeKb = (gzipped.length / 1024).toFixed(2)
const limitKb = 15.0

console.log(`@osnova-cpq/client core bundle size: ${gzipped.length} bytes (${sizeKb} KB min+gzip)`)

if (gzipped.length > 15 * 1024) {
  console.error(`FAILED: @osnova-cpq/client core bundle exceeded 15 KB budget (${sizeKb} KB > ${limitKb} KB)`)
  process.exit(1)
}

console.log(`PASS: @osnova-cpq/client core bundle is within ${limitKb} KB budget.`)

// Feature 050: the optional ./format entry has its own budget (<= 3 KB min+gzip) and adds nothing to the core.
const fmt = await build({ entryPoints: ['src/format.ts'], bundle: true, minify: true, write: false, format: 'esm', platform: 'browser', target: 'es2022' })
const fmtGz = gzipSync(fmt.outputFiles[0].contents).length
console.log(`@osnova-cpq/client/format bundle size: ${fmtGz} bytes (${(fmtGz / 1024).toFixed(2)} KB min+gzip)`)
if (fmtGz > 3 * 1024) {
  console.error('FAILED: @osnova-cpq/client/format exceeded its 3 KB budget')
  process.exit(1)
}
console.log('PASS: @osnova-cpq/client/format is within its 3 KB budget.')

// The optional ./link entry (configuration addresses) has its own budget (<= 2 KB min+gzip) and adds nothing to the core.
const link = await build({ entryPoints: ['src/link.ts'], bundle: true, minify: true, write: false, format: 'esm', platform: 'browser', target: 'es2022' })
const linkGz = gzipSync(link.outputFiles[0].contents).length
console.log(`@osnova-cpq/client/link bundle size: ${linkGz} bytes (${(linkGz / 1024).toFixed(2)} KB min+gzip)`)
if (linkGz > 2 * 1024) {
  console.error('FAILED: @osnova-cpq/client/link exceeded its 2 KB budget')
  process.exit(1)
}
console.log('PASS: @osnova-cpq/client/link is within its 2 KB budget.')

// The optional ./quotes entry (typed calls of the quote service, for a server) has its own budget (<= 6 KB min+gzip) and adds
// nothing to the core.
const quotes = await build({
  entryPoints: ['src/quotes.ts'],
  bundle: true,
  minify: true,
  write: false,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  external: ['@osnova-cpq/api-types'],
})
const quotesGz = gzipSync(quotes.outputFiles[0].contents).length
console.log(`@osnova-cpq/client/quotes bundle size: ${quotesGz} bytes (${(quotesGz / 1024).toFixed(2)} KB min+gzip)`)
if (quotesGz > 6 * 1024) {
  console.error('FAILED: @osnova-cpq/client/quotes exceeded its 6 KB budget')
  process.exit(1)
}
console.log('PASS: @osnova-cpq/client/quotes is within its 6 KB budget.')

// The optional ./resolve entry (shared greedy option resolver, Package P3) has its own budget (<= 3 KB min+gzip) and adds nothing to the core.
const resolve = await build({
  entryPoints: ['src/resolve.ts'],
  bundle: true,
  minify: true,
  write: false,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  external: ['@osnova-cpq/api-types'],
})
const resolveGz = gzipSync(resolve.outputFiles[0].contents).length
console.log(`@osnova-cpq/client/resolve bundle size: ${resolveGz} bytes (${(resolveGz / 1024).toFixed(2)} KB min+gzip)`)
if (resolveGz > 3 * 1024) {
  console.error('FAILED: @osnova-cpq/client/resolve exceeded its 3 KB budget')
  process.exit(1)
}
console.log('PASS: @osnova-cpq/client/resolve is within its 3 KB budget.')
