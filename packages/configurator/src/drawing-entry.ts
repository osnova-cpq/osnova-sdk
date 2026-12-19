// The parametric drawing engine (Rust, built to Wasm) with its loader: the separate file dist/drawing.js, fetched only when a
// catalog has a `product_drawing` mapping. Kept apart so a page without drawings never downloads it.
import init, * as engine from '@osnova-cpq/drawing'

export async function load(): Promise<unknown> {
  await init()
  return engine
}
