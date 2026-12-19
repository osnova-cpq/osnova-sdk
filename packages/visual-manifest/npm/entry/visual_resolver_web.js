// Entry for browsers, bundlers and Workers (the default condition). Same API as the wasm-bindgen module, with an init that is
// idempotent: concurrent and repeated calls share one load. `init()` fetches `visual_resolver_bg.wasm` beside this file;
// `init({ module_or_path })` takes a URL, a Response, bytes or a compiled WebAssembly.Module (Workers pass the imported module).
import wasmInit from './visual_resolver.js'
export * from './visual_resolver.js'

let pending
export default function init(input) {
  pending ??= wasmInit(input).catch((error) => {
    pending = undefined
    throw error
  })
  return pending
}
