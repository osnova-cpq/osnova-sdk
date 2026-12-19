# @osnova-cpq/visual-resolver

Picks the combination picture of an Osnova catalog document for the customer's selected options, in the browser, with no network call.

```ts
import init, { resolve } from '@osnova-cpq/visual-resolver'
await init()                                   // loads the .wasm next to the module; safe to call again, concurrent calls share one load

const doc = await (await fetch(`${API}/v1/catalog/${version}`)).json()   // the published catalog document
const resolution = JSON.parse(resolve(JSON.stringify(doc.visuals), new Uint32Array(selectedOptionIdx)))
// resolution.combination_views: the matching pictures, each pointing at an item of doc.visuals.media
```

Functions: `resolve`, `resolve_with_alt`, `inspect_svg`, `inspect_png`, `inspect_jpeg`, `inspect_webp`, `inspect_picture`, `check_manifest`, `version`. Errors are thrown as JSON `{ "code", "field", "message" }`.
The resolution is pure and identical on every platform; `tests/conformance.json` pins it. Layered pictures (`apply_svg`, glTF) no longer exist.

## Runtimes

- **Node (22.12+)**: the `node` entry reads `visual_resolver_bg.wasm` with `node:fs/promises` and compiles it with `initSync`, so `await init()` works without `fetch(file://…)`, which Node's fetch refuses. `require()` of the package works too (Node 22.12+ loads ES modules from `require`).
- **Browsers and bundlers**: `await init()` fetches the Wasm from beside the module (`new URL('visual_resolver_bg.wasm', import.meta.url)`). To control where it comes from, pass `init({ module_or_path: url })`. The file is also exported as `@osnova-cpq/visual-resolver/visual_resolver_bg.wasm`.
- **Cloudflare Workers**: import the Wasm as a module and pass it in: `import wasm from '@osnova-cpq/visual-resolver/visual_resolver_bg.wasm'` then `await init({ module_or_path: wasm })`.
- **Vite**: add the package to `optimizeDeps.exclude` (`optimizeDeps: { exclude: ['@osnova-cpq/visual-resolver'] }`), or the dev pre-bundle moves the JavaScript away from the `.wasm` it loads by relative URL.
- **esbuild** (and other bundlers that do not follow `new URL(…, import.meta.url)`): copy `node_modules/@osnova-cpq/visual-resolver/visual_resolver_bg.wasm` into your output folder next to the bundle (`--loader:.wasm=file` also works), or pass its URL to `init({ module_or_path })`.

## Installation

```bash
npm install @osnova-cpq/visual-resolver
```

## Documentation & Agent Guide

- [Draw Product Pictures](https://docs.osnovacpq.com/docs/build/guides/pictures)
- [Visual Resolver Reference](https://docs.osnovacpq.com/docs/reference/visual-resolver)
- [Build with an AI Agent](https://docs.osnovacpq.com/docs/agents)

## License

Licensed under the [Apache License, Version 2.0](LICENSE).
