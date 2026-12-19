# @osnova-cpq/configurator

`<osnova-configurator>`: a working Osnova CPQ configurator for any HTML page. One script tag, one element: the buyer
configures, sees the price and the pictures, and sends a quote request without an account.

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

Attributes: `catalog`, `key`, `api`, `assets`, `quotes`, `locale` (`en` | `uk`), `currency`, `region`, `link`. Events:
`osnova-change`, `osnova-complete`, `osnova-quote-requested`, `osnova-error`. Theming: CSS custom properties (`--osnova-*`) and
`::part`. The element draws in a shadow root, stores nothing in the browser and runs under a strict CSP.

Full guide, theming, events and the CSP origins to allow: `docs/public/build/embed-configurator.md` on the documentation site.

Install from npm for a bundler: `npm install @osnova-cpq/configurator` and `import '@osnova-cpq/configurator'`. Apache-2.0.
