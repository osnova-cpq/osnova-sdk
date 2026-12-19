# @osnova-cpq/client-react

React integration hook (`useConfigurator`) for the Osnova CPQ client SDK.

## Installation

```bash
npm install @osnova-cpq/client-react @osnova-cpq/client react
```

Requires `react >= 18` and Node.js `>= 22`.

## Quickstart

```tsx
import { createOsnova } from '@osnova-cpq/client'
import { useConfigurator } from '@osnova-cpq/client-react'

const osnova = createOsnova({ baseUrl: 'https://edge.example.com' })

export function Configurator({ catalogId }: { catalogId: string }) {
  const { configuration, isEvaluating, answer } = useConfigurator(osnova, {
    catalogId,
    region: 'EU',
    currency: 'EUR',
    want: 'price',
  })

  if (!configuration) return <div>Loading...</div>

  return (
    <div>
      {isEvaluating && <span>Updating...</span>}
      {configuration.price && <strong>{configuration.price.total.formatted}</strong>}
    </div>
  )
}
```

## Documentation & Agent Guide

- [React Quickstart](https://docs.osnovacpq.com/docs/build/quickstart-react)
- [React Reference](https://docs.osnovacpq.com/docs/reference/react)
- [Build with an AI Agent](https://docs.osnovacpq.com/docs/agents)

## License

Licensed under the [Apache License, Version 2.0](LICENSE).
