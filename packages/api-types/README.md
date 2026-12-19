# @osnova-cpq/api-types

Public contract of the Osnova CPQ `/v1/` API: JSON Schemas, OpenAPI specifications, generated TypeScript types, and precompiled Ajv validators.

## Installation

```bash
npm install @osnova-cpq/api-types
```

Requires Node.js `>= 22`.

## Quickstart

```ts
import { parseEvaluateResponse, type EvaluateResponse } from '@osnova-cpq/api-types'

const parsed = parseEvaluateResponse(rawJson)
if (parsed.ok) {
  const reply: EvaluateResponse = parsed.value
  console.log(reply.status)
}
```

## Documentation & Agent Guide

- [Compatibility Promise](https://docs.osnovacpq.com/docs/reference/compatibility)
- [JSON Schemas](https://docs.osnovacpq.com/docs/reference/schemas)
- [Build with an AI Agent](https://docs.osnovacpq.com/docs/agents)

## License

Licensed under the [Apache License, Version 2.0](LICENSE).
