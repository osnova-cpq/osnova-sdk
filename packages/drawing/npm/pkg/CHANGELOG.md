# Changelog

All notable changes to the public Osnova CPQ SDK packages are documented in this file.
Each package follows [Semantic Versioning](https://semver.org/) tied to the `/v1/` HTTP contract (see `docs/reference/compatibility.md`).

## @osnova-cpq/api-types

### 1.1.0

- Prices that hold VAT: `price_tax` (`excluded` or `included`) in the catalog document and the catalog source;
  `totals.prices_include_vat` on a `Quote`; `prices_include_vat`, `vat_minor` and `gross_minor` in a deal simulation.
- `exchange_rates` in the catalog source: amounts entered in a reference currency with a rate.
- Quote error codes `PRICES_OUT_OF_DATE` (a quote or a request from a version replaced 30 days ago or longer is refused),
  `PRICE_TAX_MIXED` and `ACCESS_UNAVAILABLE`.
- Quote requests past an organization's daily allowance: `over_allowance` on a request (list items and the detail reply), `over_allowance_today` on the list reply, and `over_allowance: true` in the data of the `quote_request.created` webhook event that says the allowance was passed.
- `POST /v1/quote-requests` takes an `Idempotency-Key` header (OpenAPI).
- `GET /v1/quotes` and `GET /v1/quotes/{id}` take `organization_id`: a person in several organizations reads the quotes of one. A number that two of them have is refused without it; before, any of the quotes came back (OpenAPI).
- `language` (`en` or `uk`) on a quote, approval and dealer quote request, and on a `Quote`: the language it was issued in.
- Payment schedule: `payment_schedule` on a quote and approval request (2 to 4 stages of `label` and `percent_bps`, or `null`
  for none; left out: the organization's default), and on a `Quote` and in a deal simulation with each stage's `amount_minor`.
  `vat_minor` and `gross_minor` in a deal simulation now also come for a VAT payer whose prices are without VAT.

### 1.0.0

- Initial public Apache-2.0 release.
- Public JSON Schemas, OpenAPI specifications (`openapi.yaml`, `quote-api.yaml`, `asset-api.yaml`), generated TypeScript types, and precompiled Ajv validators for `/v1/`.

## @osnova-cpq/client

### 1.1.1

- Added `Basket.hydrate(reply, req)` so callers with an equivalent `/v1/orders/evaluate` reply reuse it without repeating the request.
- Added an `anySignal()` listener fallback in transport for browsers without `AbortSignal.any()` (Safari `< 17.4` and older WebViews).

### 1.1.0

- New optional entry `@osnova-cpq/client/quotes`, for a server: `createQuotesClient` issues a quote (with an idempotency
  key; `replayed` tells a repeat from a new quote), reads it, lists quotes with an iterator, fetches the PDF, creates and
  revokes buyer links, lists, reads and dismisses buyer requests, and asks for and reads approvals. It takes a secret key or
  a signed-in person's access token; it refuses a publishable key, and a secret key where there is a DOM. It never retries.
  A refusal is a `QuoteError` (`code`, `field`, `reason`, `position`, `violations`, `retryAfter`, `requestId`).
- `QuoteRequestError` of `./quote-request` is now a kind of `QuoteError`. A reply that breaks off is a `NetworkError` there
  too (it was a `ContractError`), and a `ContractError` no longer carries the parse error, which quoted the reply.
- `quotes.issue` and `requestApproval` take `payment_schedule`, and a read `Quote` carries it with each stage's amount (the
  types of `@osnova-cpq/api-types` 1.1.0).
- `HttpError` has `requestId`, the `x-request-id` of the refusing reply (`QuoteRequestError` already had it): send it to support.
- `npm install @osnova-cpq/client` alone now gives real types. The package imported the types of `@osnova-cpq/api-types`
  without declaring it, so they were `any` with `skipLibCheck` and `TS2307` without; they now ship inside the client.
- `@osnova-cpq/client/validate` declares `@osnova-cpq/api-types` as an optional peer dependency: install both to use it
  (it failed with `ERR_MODULE_NOT_FOUND` after installing the client alone). No other entry needs it.
- `requestQuote` of `@osnova-cpq/client/quote-request` takes `idempotencyKey`, sent as `Idempotency-Key`: retrying the same request with the same key stores it once.
- Messages, in English and in `./locales/uk`, for `PRICES_OUT_OF_DATE` (a quote refused because its prices are out of date) and `PRICE_TAX_MIXED` (prices with and without VAT on one quote); `errorInfo` also knows `HOSTED_CLIENT_NOT_ALLOWED` and `PLAN_CATALOG_LIMIT_REACHED`.
- Fixed: a reply body that stalls times out and is retried, and a successful reply that is not JSON is a `ContractError`.
- Fixed: `session.reset` also drops the answers still waiting to be sent.
- Fixed: aborting an `answer` whose request is already sent rejects with `AbortError` at once; it resolved with the reply. The answer stays in the session, as before.
- Fixed: `requestQuote` aborted while its reply is being read rejects with `AbortError`, not with a contract or HTTP error.
- Fixed: a catalog read by `ruleset_version` stays pinned to it, and one read by id follows the current version; neither is returned in place of the other.
- Fixed: the `InvalidAnswerError`s of a basket had their message and `field` swapped.
- Smaller core bundle.

### 1.0.0

- Initial public Apache-2.0 release targeting the `/v1/` HTTP contract.
- Race-safe `Session` with monotonic sequencing, request cancellation, microtask batching, input debouncing, `Money` value object, and optional `@osnova-cpq/client/validate` entry.
- Opt-in Ukrainian error message table at `@osnova-cpq/client/locales/uk` (`MESSAGES_UK`, `messageForUk`, `SUPPORTED_LANGUAGES`) while keeping the core `@osnova-cpq/client` bundle English-only and within its 15 KB size guard.
- `errorInfo(code)` (`{ retryable, docs }`, type `ErrorInfo`) and the matching `retryable` and `docs` fields on every
  `OsnovaError`. Both come from the same dictionary as the MCP server's tool refusals, generated from the error reference
  (`docs/public/reference/errors.md`): `retryable` says whether repeating the same request can help, `docs` is the path of
  the code's row on the documentation site. The SDK's own codes (`NETWORK`, `ABORTED`, `CONTRACT_VIOLATION`, ...) link to
  the page; only `NETWORK` is retryable. `messageFor` and `Message` are unchanged.
- `createOsnova` works in a browser without a `fetch` option: the global `fetch`, or the one passed in, is never called as a
  method of the transport, which browsers refuse ("Illegal invocation").
- The session option `explainAnswered`: `options[code].reasons` also says why an option cannot replace an answer or a
  default. The engine gives no reasons inside a decided question, so the session sends follow-up requests.

## @osnova-cpq/client-react

### 1.0.1

- Fixed: an answer given while `useConfigurator` is opening another catalog goes to the new session, not to the closed one.
- Fixed: when a catalog cannot be loaded, waiting answers are dropped from `pending` and `isEvaluating` stays `false`.

### 1.0.0

- Initial public Apache-2.0 release.
- `useConfigurator` React hook (`react >= 18` peer dependency) with StrictMode-safe lifecycle and optimistic `pending` state.

## @osnova-cpq/configurator

### 1.3.0

- Added cancelable, bubbling, composed `osnova-download` event (`{ filename, mimeType, blob }`) before the `<a download>` fallback so native WebViews (`WKWebView`, Android `WebView`, React Native) can intercept a drawing's file.
- Changed: only a drawing can be downloaded (SVG or PNG). A picture the shop provided is shown and enlarged, without a download button.
- Fewer redundant requests: number debounce raised to 750 ms and text to 600 ms (paste and `Enter` flush immediately), unchanged/empty inputs skip evaluation, quote form loads lazily on Review instead of prefetching on step 1, and adding the first basket position reuses an equivalent `price-details.js` `/v1/orders/evaluate` reply.
- Better cross-browser and WebView resilience: four-side `env(safe-area-inset-*)` padding, `vh` before `dvh`, solid color fallbacks before `color-mix()`, `open` attribute fallback when `dialog.showModal` is missing, `>= 44px` coarse-pointer option/tab targets, `minmax(0, 1fr)` / `overflow-wrap: anywhere` fixes for long unbreakable names at 320 px, sticky media specificity fix (`.narrow>.panel.media`) in short landscape viewports, and clearing `#resolveAfter` / media timers on disconnect.
- Fixed: inline basket rename no longer breaks subsequent quantity edits by stale item closure.
- Fixed: clicking a `<button>` or `<summary>` inside the `delegatesFocus: true` shadow root on WebKit when no control is focused no longer jumps focus upward and swallows the click.

### 1.2.2

- Fixed: `refresh()` clears the previous session's price, recommended price, `lastExchange` and basket total immediately before re-evaluating, so one person's prices never stay visible after another person signs in, after sign-out, or when the refresh fails.
- Fixed: refused numbers and texts are sent with `set_aside_refused: true` so the engine reports them in a single evaluation request instead of HTTP 400 + resend (via `@osnova-cpq/client`).
- Fixed: before the engine's first reply the number questions stood alone and the others pushed them down; now the questions appear together.
- Fixed: a step-probe reply arriving while an answer is pending no longer keeps stale alternatives for features restricted by the next reply.

### 1.2.1

- Fixed: the npm package holds every file the script loads. In 1.2.0 `quote.js`, `price-details.js`, `unblock.js` and the drawing engine
  (`drawing.js` with its Wasm) were missing, so quote requests, the price breakdown, the help with an unavailable option and
  drawings did not work from a copy of the package. The hosted script was not affected.

### 1.2.0

- The price: order charges and the total in the quote, the price breakdown and how the price is made, the recommended retail
  price and recurring prices.
- Questions: notices, conflicts and missing answers beside their question and in one summary, unavailable options worked out for
  the open step, units, help texts, limits and larger pictures of options.
- Links: a sentence for every part of a link that was left out, and a button to move to a newer version of the catalog. `link`
  is followed when it changes, without a new start for the same version.
- Layout: a stepper with arrows, a list of steps and a price bar on a phone, a basket within reach of every step, and zoom by
  pinch, wheel and keyboard.
- For the page: the `osnova-exchange` event, `lastExchange`, `currentStep`, `goToStep`, `goToQuestion`, `applyLink`, `refresh`,
  `fetch` as a documented property, and the slots `header`, `before-questions`, `after-questions` and `actions`.
- `osnova-change` is now also sent when the open step changes: the link holds the step.
- Calmer: a redraw keeps the page's nodes, so pictures, focus and scrolling stay where they are; defaults and fixed options are
  shown as chosen; an option is called unavailable only when it is; opening a step usually sends no request.
- Pictures and drawings take the panel's whole width, with the names of the views and the button that minimises the panel in
  one row, and icons over the picture: enlarge and download (SVG or PNG for a drawing). A click on the picture enlarges it.
- Steps look as in the storefront: rectangular, the open one framed, titles without numbers.
- A choice between two buttons shows no radio dots: the filled button is the chosen one.
- A drawing beside the questions shows only the product with its overall dimensions, as large as the frame allows; the enlarged view and the saved files are the whole sheet, with the dimensions of every part, the notes, the header and the legend.
- Short names of views: a picture's note in brackets stays out of its button, and the drawing engine's views have names of a word or two
  (the full title stays on the sheet).
- The panel's space is kept before its first picture, so the page does not jump, and the drawing engine loads after the picture.
- New files beside the script: `unblock.js`, `price-details.js` and `quote.js`. A page that serves its own copy needs them.

### 1.1.1

- With the hosted service (`api="https://api.osnovacpq.com"`) and no `assets` setting, pictures are loaded from `https://assets.osnovacpqusercontent.com`, a domain that holds nothing but catalog pictures. On an older version set `assets` to that address. A page with a strict Content-Security-Policy names it in `connect-src`.

### 1.1.0

- `osnova-error` has `requestId`, the `x-request-id` of the service reply that failed (quote requests included): send it to support.
- Pictures and the drawing share one panel with a button for each view: enlarge, download (a picture's file; the drawing as SVG or PNG) and minimise. It is a new lazy file, `media.js`: keep it beside the script if you host the files yourself.
- A view that has no picture for the current choices is left out instead of showing an empty frame.
- A narrow layout by the element's own width: the panel stays at the top, the total and the next step at the bottom. New: `::part(media)`, `::part(nav)` and `--osnova-sticky-top`.
- Sending a quote request again after a lost reply stores it once: the same request keeps its `Idempotency-Key`, an edited one gets a new key.
- When a store can take no more quote requests today, the buyer is told to contact the seller directly instead of trying again tomorrow.
- Beside its prices it says "without VAT" or "with VAT", for a catalog that says whether its prices hold VAT.
- A picture may depend on up to five questions (the resolver's 1.1.0).
- Fixed: a newer catalog version, a slow reply or a change of language never mixes old and new choices, amounts or sentences.
- Fixed: a refused answer does not leave the element waiting.
- A quote request whose reply breaks off is reported as `NETWORK`, which can be sent again (it was `INTERNAL`).

### 1.0.0

- Initial public Apache-2.0 release.
- `<osnova-configurator>` custom element: configure a catalog, see the price and the pictures, and send a quote request without an account, from one script tag. Shadow DOM, theming by CSS custom properties and `::part`, no cookies or storage, works under a strict Content-Security-Policy.
- Events `osnova-change`, `osnova-complete`, `osnova-quote-requested` and `osnova-error`; English and Ukrainian.

## @osnova-cpq/cli

### 1.1.0

- `osnova init` writes a project that asks for `@osnova-cpq/client` `^1.1.0` and `@osnova-cpq/client-react` `^1.0.1`.
- An unknown option or an extra argument stops the command instead of being ignored (a mistyped `push --check` replaced the draft).
- `check` and `publish` never report the result of a run that was already going when they were asked: they wait and run again.
- A refresh token is used once per run; a file that cannot be opened or written is named.
- `typegen` writes the same file whatever the machine's language.
- `--json` on `typegen`, `check`, `pull`, `diff`, `push` and `publish`: one JSON object on `stdout`, or `{ "error": { "code", "message" } }`
  on `stderr`. `--version` (`-V`) prints the version, and `--flag=value` works beside `--flag value`.
- Exit codes: `2` for a usage error (it was `1` in some commands) and `4` when the credential is refused; `1` stays for drift, a failed
  check, a network, server or file error. Errors, drift and warnings go to `stderr`.
- A request to the service stops after 30 seconds, and a read is tried up to three more times after a 429, a 5xx or a lost connection.

### 1.0.0

- Initial public Apache-2.0 release.
- `osnova typegen` for deterministic catalog TypeScript definitions and `osnova check` for CI schema drift detection.
- `osnova init` writes a Vite + React + TypeScript configurator for a published catalog, in English or Ukrainian.

## @osnova-cpq/visual-resolver

### 1.1.0

- A combination view may depend on up to five features (it was four).
- Fixed: a WebP part that claims 2^32 - 1 bytes is refused instead of crashing the module.

### 1.0.0

- Initial public Apache-2.0 release.
- Deterministic Wasm resolver (`resolve`, `apply_svg`, `inspect_svg`, `inspect_gltf`, `inspect_png`, `check_manifest`, `version`) for catalog visual manifests.
