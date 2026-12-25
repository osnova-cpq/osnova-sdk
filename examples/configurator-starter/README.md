# Osnova CPQ Configurator Starter

A cloneable, Apache-2.0 starter workspace (see [LICENSE](./LICENSE)) demonstrating two minimal integration paths against a sample catalog JSON (`sample/catalog.json`):

1. **Single-tag HTML embed** (`embed.html`) using `<osnova-configurator>`
2. **React configurator** (`src/Configurator.tsx`) using `useConfigurator` from `@osnova-cpq/client-react` plus CLI and `curl` quickstart commands

It contains no pricing, compatibility, or validation logic in TypeScript: every option state, reason, notice, completeness flag, and price comes from engine replies.

## Quick start (React + sample catalog)

Requires Node.js >= 22.

```bash
cd examples/configurator-starter
npm install
npx tsc --noEmit
npm run build
npm test
```

Open `dist/index.html` over a local static server to preview the React configurator in static sample mode (powered by `sample/catalog.json` and `sample/evaluate-reply.json`). Pass live credentials via query parameters to evaluate against a real Osnova CPQ endpoint:

```text
index.html?api=https://api.<your-domain>&key=osn_pk_...&catalog=<catalog-id>&region=EU&currency=EUR
```

Never place a secret key (`osn_sk_...`) in a browser page; always use a publishable key (`osn_pk_...`).

## Path (a): Single-tag HTML embed

Copy `embed.html` into any static page, CMS block, or product template. Replace the script origin, `api`, `catalog`, and publishable `key`:

```html
<script src="https://embed.<your-domain>/v1/osnova-configurator.classic.js"></script>

<osnova-configurator
  catalog="e5000000-0000-4000-8000-0000000000c1"
  key="osn_pk_replace_me"
  api="https://api.<your-domain>"
  locale="en"></osnova-configurator>
```

`embed.html` also shows how to pass `location.search` to the `link` attribute (reopening shared configurations) and listen for `osnova-change`, `osnova-complete`, `osnova-quote-requested`, and `osnova-error`.

## Path (b): React `useConfigurator`

`src/Configurator.tsx` uses `useConfigurator` from `@osnova-cpq/client-react` and renders:

- Non-hidden questions (`!c.hidden.has(f.code)`)
- Disabled unavailable options with engine-supplied `reasons[].message`
- Multi-choice `finish(code)`
- Conflicts, notices, missing questions, and engine-formatted price lines (`amount.formatted`)
- Quote button gated strictly on `c.canFinalize`

## CLI and `curl` quickstart

Generate strict TypeScript types from `sample/catalog.json` (or a live catalog URL) and detect schema drift in CI:

```bash
# Generate types from the local sample catalog
npx @osnova-cpq/cli typegen --catalog ./sample/catalog.json --out ./src/types/catalog.d.ts

# Check that generated types match the catalog (exit 0 = in sync, 1 = drift)
npx @osnova-cpq/cli check --catalog ./sample/catalog.json --file ./src/types/catalog.d.ts
```

Call the stateless HTTP API directly with a publishable key:

```bash
export OSNOVA_API="https://api.<your-domain>"
export OSNOVA_KEY="osn_pk_..."
export CATALOG_ID="e5000000-0000-4000-8000-0000000000c1"

# 1. Resolve the current ruleset version pointer
curl -sS "$OSNOVA_API/v1/catalog/current/$CATALOG_ID"

# 2. Evaluate a configuration by dense indexes
curl -sS -X POST "$OSNOVA_API/v1/evaluate" \
  -H "Authorization: Bearer $OSNOVA_KEY" \
  -H "Content-Type: application/json" \
  -d '{"v":1,"ruleset_version":"<version>","context":{"region":"EU","currency":"EUR"},"selections":[[0,1]],"want":["domains","why","price"]}'
```

## License

Apache-2.0. See [LICENSE](./LICENSE).
