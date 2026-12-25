# @osnova-cpq/configurator

`<osnova-configurator>`: a working Osnova CPQ configurator for any HTML page. One script tag, one element: the buyer
configures, sees the price (with breakdown, trace, RRP, recurring prices and order charges) and the pictures/drawings,
and sends a quote request without an account.

```html
<script src="https://YOUR-HOST/osnova-configurator.classic.js"></script>
<osnova-configurator
  catalog="e5000000-0000-4000-8000-0000000000c1"
  key="osn_pk_…"
  api="https://api.example.com"
  locale="en"
></osnova-configurator>
```

Use a publishable key (`osn_pk_…`) only. A secret or authoring key is refused by the element and must never be put in a page.

## Public API

- **Attributes / properties**: `catalog`, `key`, `api`, `assets`, `quotes`, `locale` (`en` | `uk`), `currency`, `region`, `link`, `basket`, `quantity`.
- **Host properties & methods**: `fetch` (custom transport, may be set before the element is defined), `refresh()`, `goToStep(id)`, `goToQuestion(code)`, `applyLink(link)`, `reset()`, `configuration`, `currentLink`, `currentStep`, `lastExchange`.
- **Events** (bubbling, `composed`): `osnova-change`, `osnova-complete`, `osnova-quote-requested`, `osnova-basket-change`, `osnova-exchange`, `osnova-error`.
- **Named slots**: `header`, `before-questions`, `after-questions`, `actions`.
- **Theming**: CSS custom properties (`--osnova-*`) and 14 `::part()` names (`root`, `stepper`, `step`, `question`, `button`, `primary`, `price`, `total`, `media`, `picture`, `drawing`, `nav`, `form`, `basket`).
- **Examples**: `examples/index.html` (minimal static embed) and `examples/host-app.html` (full host API: responsive layout, always-reachable basket, live link sync, Back/Forward, language switch, `osnova-exchange` log, slots).

## Element vs demo storefront

| Capability | `<osnova-configurator>` | Demo storefront only |
|---|---|---|
| Order charges, price breakdown, `price_trace`, RRP, recurring | Yes | — |
| Inline notices/conflicts/refusals, status & error summaries, `alternatives`, unblock | Yes | — |
| Swatches/photos, unit suffixes, help texts, multi-choice limits | Yes | — |
| Link notices, dropped choices, pinned-gone fallback, newer-version switch | Yes | — |
| Responsive layout (320–1366 px), wide stepper arrows, phone step sheet & sticky bar | Yes | — |
| Always-reachable basket, drawer, inline rename, qty stepper, in-place editing | Yes | — |
| Enlarged picture/drawing pinch, wheel, keyboard zoom & pan | Yes | — |
| `osnova-exchange`, `goToStep`, `goToQuestion`, `applyLink`, `fetch`, `refresh()`, named slots | Yes | — |
| Dealer auth/session, PDF quote issuing, approvals, twin-catalog language route, demo header & feedback | — | Host page |

The element draws in a shadow root, stores nothing in the browser and runs under a strict CSP.

Full guide (EN/UK), theming, events and CSP origins: `docs/public/build/embed-configurator.md` and `docs/public/uk/build/embed-configurator.md`.

Install from npm for a bundler: `npm install @osnova-cpq/configurator` and `import '@osnova-cpq/configurator'`. Apache-2.0.
