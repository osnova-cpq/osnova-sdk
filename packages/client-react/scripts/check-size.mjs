// Measures min+gzip bundle size of @osnova-cpq/client-react (budget: <= 3 KB).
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
  external: ['react', 'react-dom', '@osnova-cpq/client', '@osnova-cpq/api-types'],
})

const code = result.outputFiles[0].contents
const gzipped = gzipSync(code)
const sizeKb = (gzipped.length / 1024).toFixed(2)
const limitKb = 3.0

console.log(`@osnova-cpq/client-react bundle size: ${gzipped.length} bytes (${sizeKb} KB min+gzip)`)

if (gzipped.length > 3 * 1024) {
  console.error(`FAILED: @osnova-cpq/client-react bundle exceeded 3 KB budget (${sizeKb} KB > ${limitKb} KB)`)
  process.exit(1)
}

console.log(`PASS: @osnova-cpq/client-react bundle is within ${limitKb} KB budget.`)
