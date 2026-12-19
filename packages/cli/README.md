# @osnova-cpq/cli

CLI tooling for Osnova CPQ: a starter configurator (`osnova init`), deterministic TypeScript type generation (`osnova typegen`) and CI schema drift detection (`osnova check`).

## Installation

```bash
npm install -D @osnova-cpq/cli
```

Requires Node.js `>= 22`.

## Start a configurator

Write a Vite + React + TypeScript configurator for a published catalog:

```bash
npx @osnova-cpq/cli init my-configurator --catalog <catalog id> --base-url <evaluation API address>
```

Add `--key osn_pk_...` for an unlisted catalog and `--lang uk` for a Ukrainian page. Then run `npm install` and `npm run dev` in the new folder.

## Quickstart

Generate TypeScript definitions from a published catalog or local catalog document:

```bash
npx @osnova-cpq/cli typegen --catalog ./catalog-document.json --out src/types/catalog.d.ts
```

Verify in CI that generated types match the catalog (exits `0` on sync, `1` on drift):

```bash
npx @osnova-cpq/cli check --catalog ./catalog-document.json --file src/types/catalog.d.ts
```

## Documentation & Agent Guide

- [Type Safety Guide](https://docs.osnovacpq.com/docs/build/guides/type-safety)
- [CLI Reference](https://docs.osnovacpq.com/docs/reference/cli)
- [Build with an AI Agent](https://docs.osnovacpq.com/docs/agents)

## License

Licensed under the [Apache License, Version 2.0](LICENSE).
