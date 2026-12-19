export * from './visual_resolver.js'
import type { InitInput, InitOutput } from './visual_resolver.js'

/** Loads and compiles the Wasm once; later and concurrent calls return the same result. With no argument it loads
 *  `visual_resolver_bg.wasm` from beside the package entry (Node reads the file; browsers fetch it). */
export default function init(module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>
