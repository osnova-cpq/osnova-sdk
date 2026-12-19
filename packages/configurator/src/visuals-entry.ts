// The picture resolver (Rust, built to Wasm) with its loader: the separate file dist/visuals.js, fetched only when a catalog has
// pictures. Kept apart so a page without pictures never downloads it.
import init, * as resolver from '@osnova-cpq/visual-resolver'

export async function load(): Promise<unknown> {
  await init()
  return resolver
}
