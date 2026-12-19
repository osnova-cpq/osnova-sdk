// Entry for Node (the "node" condition). Node's fetch refuses file:// URLs, which is what the web build loads the Wasm with, so
// this reads the bytes with node:fs/promises and compiles them with initSync. Same API as the web entry; init is idempotent.
import { readFile } from 'node:fs/promises'
import wasmInit, { initSync } from './visual_resolver.js'
export * from './visual_resolver.js'

let pending
export default function init(input) {
  pending ??= (
    input === undefined
      ? readFile(new URL('./visual_resolver_bg.wasm', import.meta.url)).then((bytes) => initSync({ module: bytes }))
      : wasmInit(input)
  ).catch((error) => {
    pending = undefined
    throw error
  })
  return pending
}
