# Changelog

All notable changes to the public Osnova CPQ SDK packages are documented in this file.
Each package follows [Semantic Versioning](https://semver.org/) tied to the `/v1/` HTTP contract (see `docs/reference/compatibility.md`).

## @osnova-cpq/api-types

### 1.0.0

- Initial public Apache-2.0 release.
- Public JSON Schemas, OpenAPI specifications (`openapi.yaml`, `quote-api.yaml`, `asset-api.yaml`), generated TypeScript types, and precompiled Ajv validators for `/v1/`.

## @osnova-cpq/client

### 1.2.0

- Added `errorInfo(code)` (`{ retryable, docs }`, type `ErrorInfo`) and the matching `retryable` and `docs` fields on every
  `OsnovaError`. Both come from the same dictionary as the MCP server's tool refusals, generated from the error reference
  (`docs/public/reference/errors.md`): `retryable` says whether repeating the same request can help, `docs` is the path of
  the code's row on the documentation site. The SDK's own codes (`NETWORK`, `ABORTED`, `CONTRACT_VIOLATION`, ...) link to
  the page; only `NETWORK` is retryable. `messageFor` and `Message` are unchanged.
- Fixed: `createOsnova` works in a browser without a `fetch` option. The global `fetch`, or the one passed in, was called
  as a method of the transport, which browsers refuse ("Illegal invocation", reported as `NETWORK`).
- Added the session option `explainAnswered`: `options[code].reasons` also says why an option cannot replace an answer or a
  default. The engine gives no reasons inside a decided question, so the session sends follow-up requests.

### 1.1.0

- Added opt-in Ukrainian error message table at `@osnova-cpq/client/locales/uk` (`MESSAGES_UK`, `messageForUk`, `SUPPORTED_LANGUAGES`) while keeping the core `@osnova-cpq/client` bundle English-only and within its 15 KB size guard.

### 1.0.0

- Initial public Apache-2.0 release targeting the `/v1/` HTTP contract.
- Race-safe `Session` with monotonic sequencing, request cancellation, microtask batching, input debouncing, `Money` value object, and optional `@osnova-cpq/client/validate` entry.

## @osnova-cpq/client-react

### 1.0.0

- Initial public Apache-2.0 release.
- `useConfigurator` React hook (`react >= 18` peer dependency) with StrictMode-safe lifecycle and optimistic `pending` state.

## @osnova-cpq/configurator

### 1.0.0

- Initial public Apache-2.0 release (not yet published).
- `<osnova-configurator>` custom element: configure a catalog, see the price and the pictures, and send a quote request without an account, from one script tag. Shadow DOM, theming by CSS custom properties and `::part`, no cookies or storage, works under a strict Content-Security-Policy.
- Events `osnova-change`, `osnova-complete`, `osnova-quote-requested` and `osnova-error`; English and Ukrainian.

## @osnova-cpq/cli

### 1.0.0

- Initial public Apache-2.0 release.
- `osnova typegen` for deterministic catalog TypeScript definitions and `osnova check` for CI schema drift detection.
- `osnova init` writes a Vite + React + TypeScript configurator for a published catalog, in English or Ukrainian.

## @osnova-cpq/visual-resolver

### 1.0.0

- Initial public Apache-2.0 release.
- Deterministic Wasm resolver (`resolve`, `apply_svg`, `inspect_svg`, `inspect_gltf`, `inspect_png`, `check_manifest`, `version`) for catalog visual manifests.
