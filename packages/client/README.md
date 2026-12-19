# @osnova-cpq/client

Typed, hydrated, race-safe client SDK for Osnova CPQ headless configurators.

## Features

- **Zero Business Logic in TypeScript**: Business rules exist exclusively in the Rust/Wasm solver. The SDK handles input assembly, network transport, immutable caching, and view-model hydration.
- **Race-Safe Session**: Monotonic request sequencing, automatic cancellation of in-flight requests on superseding user input, microtask batching, and continuous input debouncing. Older callers' promises resolve with the newest delivered configuration without rejecting.
- **Strict Answer Validation**: Synchronous validation of all question answers via `InvalidAnswerError` (code `INVALID_ANSWER`). Number answers must strictly be safe integers in the question's scale (e.g. 25 for scale 1 where 25 means 2.5 mm; days from 1970-01-01 for dates; minutes from midnight for times). Floats like 2.5 are rejected before reaching the wire.
- **Input Error Isolation**: Refused numbers (`NUMBER_OUT_OF_RANGE`, `NUMBER_OFF_STEP`) and texts (`TEXT_TOO_LONG`, `TEXT_INVALID`) are strictly and non-guessingly attributed to individual question field errors, with auto-resend bounded by the number of answers.
- **Type-Safe Money**: `Money` class represents currencies and amounts as `bigint` minor units (or safe integer numbers) with deterministic grouping (`formatted`) and plain string formatting (`toString()`), with `CurrencyMismatchError` on cross-currency comparisons and zero client-side arithmetic.
- **Lightweight**: Core bundle is ~9.8 KB min+gzip (budget <= 15 KB), 0 external runtime dependencies. Optional validation entry (`@osnova-cpq/client/validate`).

## Installation

```bash
npm install @osnova-cpq/client
```

## Quickstart

```typescript
import { createOsnova } from '@osnova-cpq/client'

// 1. Initialize client
const osnova = createOsnova({
  baseUrl: 'https://edge.example.com',
  assetUrl: 'https://assets.example.com',
})

// 2. Fetch catalog by ID or version
const catalog = await osnova.catalog('c0000000-0000-0000-0000-000000000001')

// 3. Start a race-safe configurator session
const session = catalog.session({
  region: 'EU',
  currency: 'EUR',
  want: 'full',
})

// 4. Initial evaluation
const initialConfig = await session.evaluate()
console.log('Status:', initialConfig.status)

// 5. Submit user answers (discrete microtask-batched, or debounced)
const updatedConfig = await session.answer({
  frame: 'carbon',
  wheels: 'deep_dish_50',
  rider_weight: 78,
  engraving: 'OSNOVA 2026',
})

console.log('Total Price:', updatedConfig.price?.total.formatted)
```

## Wire-to-SDK Mapping Reference

| Wire Property (`EvaluateResponse`) | Hydrated Property (`Configuration`) | Description |
|---|---|---|
| `domains` | `features[code].options[code].state` | Mapped to `'available'`, `'unavailable'`, or `'chosen'`. |
| `why.entries` | `features[code].options[code].reasons` | Typed reasons (`EXCLUDED_BY_SELECTION`, `EXCLUDED_BY_NUMBER`, etc.). |
| `price.total` | `price.total` (`Money`) | Formatted minor units with currency symbol and precision. |
| `price.lines` | `price.lines` (`HydratedPriceLine[]`) | Line items with code, name, and `amount: Money`. |
| `hidden.features` | `hidden.features` & `hidden.has(code)` | O(1) membership check for hidden features. |
| `hidden.numbers` | `hidden.numbers` & `hidden.has(code)` | O(1) membership check for hidden numbers. |
| `hidden.texts` | `hidden.texts` & `hidden.has(code)` | O(1) membership check for hidden text questions. |
| `missing.features` | `missing.features` & `missing.has(code)` | Unselected features preventing complete pricing. |
| `missing_numbers` | `missing.numbers` & `missing.has(code)` | Unanswered required number questions. |
| `missing_texts` | `missing.texts` & `missing.has(code)` | Unanswered required text questions. |
| Refused input (400) | `numbers[code].error` / `texts[code].error` | Isolated question error while keeping configuration valid. |

## Error Hierarchy & Handling

All errors thrown by the SDK inherit from `OsnovaError`:

| Error Class | Code | Cause & Behavior |
|---|---|---|
| `InvalidAnswerError` | `INVALID_ANSWER` | Synchronously thrown when an unknown feature/number/text code is passed to `answer()`, `setAnswer()`, `finish()`, `unfinish()`, or `reset(featureCode)`, when a float/non-integer is passed to a number question, or when an invalid option code is supplied. |
| `ContractError` | `CONTRACT_VIOLATION` | Thrown when the server reply violates the contract: unknown feature/option/number/text/price-line indices or missing required members (`"the engine and this SDK may be out of step"`). Original error attached as `.cause`. Unknown reason kinds, notice severities, and error codes degrade gracefully without throwing. |
| `InvalidMoneyError` | `INVALID_MONEY` | Thrown when constructing `Money` with non-integer or NaN minor amounts. |
| `CurrencyMismatchError` | `CURRENCY_MISMATCH` | Thrown when comparing or equating `Money` instances with different currencies. |
| `NetworkError` | `NETWORK` | Thrown when transport/fetch fails to reach the edge API. |
| `HttpError` | *(HTTP status / wire code)* | Thrown when the edge API returns an unhandled HTTP error response. |
| `AbortError` | `ABORTED` | Thrown when a caller's `AbortSignal` aborts or when `session.destroy()` is invoked. Aborting stops waiting only: the answers stay in the session and the next evaluation sends them (use `unanswer` / `reset` to withdraw). |

Every `OsnovaError` also carries `retryable` (repeating the same request can help: at once, after `Retry-After`, or later) and
`docs` (the path of the code's row on the documentation site, e.g. `/docs/reference/errors#err-quote-ISSUE_CONFLICT`).
`errorInfo(code)` gives the same two for any code. They come from the error reference
(`docs/public/reference/errors.md`), the same dictionary the MCP server uses for its tool refusals. Show `userMessage` to
people, log `code`, and decide on a retry by `retryable`.

## React Hook (`@osnova-cpq/client-react`)

```tsx
import { useConfigurator } from '@osnova-cpq/client-react'

function AwningConfigurator({ osnova, catalogId }) {
  const {
    configuration,
    pending,
    isEvaluating,
    answer,
    reset,
  } = useConfigurator(osnova, {
    catalogId,
    region: 'EU',
    currency: 'EUR',
    want: 'price',
  })

  if (!configuration) return <div>Loading catalog...</div>

  return (
    <div>
      {/* Pending user feedback */}
      {isEvaluating && <span>Updating pricing...</span>}

      {/* Render features */}
      {configuration.featureList.map((feature) => (
        <fieldset key={feature.code}>
          <legend>{feature.name}</legend>
          {feature.optionList.map((opt) => (
            <button
              key={opt.code}
              disabled={opt.state === 'unavailable'}
              onClick={() => answer({ [feature.code]: opt.code })}
            >
              {opt.name} ({opt.state})
            </button>
          ))}
        </fieldset>
      ))}

      {configuration.price && (
        <h3>Total: {configuration.price.total.formatted}</h3>
      )}
    </div>
  )
}
```

## CLI Tooling (`@osnova-cpq/cli`)

### Type Generation

Generate deterministic TypeScript definitions from your catalog:

```bash
npx @osnova-cpq/cli typegen --catalog <id|version|path> --base-url <url> --out src/types/catalog.d.ts
```

### Schema Drift Detection

Verify in CI that generated types stay synchronized with published catalogs:

```bash
npx @osnova-cpq/cli check --catalog <id|version|path> --base-url <url> --file src/types/catalog.d.ts
```

## Supported HTTP Contract

`@osnova-cpq/client` `1.x` targets the Osnova CPQ **`/v1/`** HTTP contract (`v: 1`). See the [Compatibility Promise](https://docs.osnovacpq.com/docs/reference/compatibility) for stability guarantees.

## Documentation & Agent Guide

- [SDK Quickstart](https://docs.osnovacpq.com/docs/build/quickstart-sdk)
- [SDK Reference](https://docs.osnovacpq.com/docs/reference/sdk)
- [Build with an AI Agent](https://docs.osnovacpq.com/docs/agents)

## License

Licensed under the [Apache License, Version 2.0](LICENSE).
