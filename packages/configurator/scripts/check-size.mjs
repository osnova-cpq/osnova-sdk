// Measures min+gzip of the browser files (budgets: rule 274 in packages/configurator/CLAUDE.md).
import { gzipSync } from 'node:zlib'
import { statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildAll } from './build.mjs'
import { BUDGETS as LIMITS } from './budgets.mjs'

const KB = 1024
// OSNOVA_SIZE_BUDGET_SCALE only exists so a test can prove the script fails an over-budget build (it never raises a budget in CI)
const scale = Math.min(1, Number(process.env.OSNOVA_SIZE_BUDGET_SCALE ?? 1))
const BUDGETS = Object.fromEntries(Object.entries(LIMITS).map(([k, v]) => [k, k === 'wasm' || k === 'drawingWasm' ? v : Math.floor(v * scale)]))

const out = await buildAll({ write: false })
const gz = (r) => gzipSync(r.outputFiles[0].contents).length
const sizes = { esm: gz(out.esm), classic: gz(out.classic), media: gz(out.media), visuals: gz(out.visuals), drawing: gz(out.drawing), basket: gz(out.basket), unblock: gz(out.unblock), priceDetails: gz(out.priceDetails), quote: gz(out.quote) }
const names = { esm: 'osnova-configurator.js (ESM)', classic: 'osnova-configurator.classic.js', media: 'media.js (pictures and drawings)', visuals: 'visuals.js (resolver glue)', drawing: 'drawing.js (drawing engine glue)', basket: 'basket.js (the basket)', unblock: 'unblock.js (unblock option)', priceDetails: 'price-details.js (order charges and breakdown)', quote: 'quote.js (quote request form)' }

let failed = false
for (const key of Object.keys(sizes)) {
  const ok = sizes[key] <= BUDGETS[key]
  console.log(`${ok ? 'PASS' : 'FAIL'} ${names[key]}: ${sizes[key]} bytes min+gzip (${(sizes[key] / KB).toFixed(2)} KB, budget ${(BUDGETS[key] / KB).toFixed(0)} KB)`)
  if (!ok) failed = true
}
// the resolver Wasm is the visual-resolver package's own file: the size guard of rule 54 applies (< 320,000 bytes)
const wasm = statSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'visual-manifest', 'npm', 'pkg', 'visual_resolver_bg.wasm')).size
const wasmOk = wasm < BUDGETS.wasm
console.log(`${wasmOk ? 'PASS' : 'FAIL'} visual_resolver_bg.wasm: ${wasm} bytes (limit ${BUDGETS.wasm})`)
if (!wasmOk) failed = true
// the drawing engine Wasm is the drawing package's own file: the guard of rule 162 applies (< 1,300,000 bytes)
const drawingWasm = statSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'drawing', 'npm', 'pkg', 'drawing_bg.wasm')).size
const drawingWasmOk = drawingWasm < BUDGETS.drawingWasm
console.log(`${drawingWasmOk ? 'PASS' : 'FAIL'} drawing_bg.wasm: ${drawingWasm} bytes (limit ${BUDGETS.drawingWasm})`)
if (!drawingWasmOk) failed = true
if (failed) process.exit(1)
