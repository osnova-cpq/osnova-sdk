# @osnova-cpq/cli

CLI tooling for Osnova CPQ: a starter configurator (`osnova init`), deterministic TypeScript type generation (`osnova typegen`), CI schema drift detection (`osnova check`), and a catalog kept as a file: `osnova pull`, `diff`, `push` and `publish`.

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

## Keep a catalog in version control

Set `OSNOVA_SUPABASE_URL`, `OSNOVA_ANON_KEY` and `OSNOVA_AUTHORING_KEY` (an `osn_ak_...` key of the catalog, created by an owner), then:

```bash
npx @osnova-cpq/cli pull --catalog <catalog id> --file catalog.json
npx @osnova-cpq/cli diff --catalog <catalog id> --file catalog.json
npx @osnova-cpq/cli push --catalog <catalog id> --file catalog.json
npx @osnova-cpq/cli check --catalog <catalog id>
npx @osnova-cpq/cli publish --catalog <catalog id>
```

`diff` writes nothing, `push` replaces the draft, and `check` runs every check of a publish without storing anything.

## Flags, streams, and exit codes

- `-V`, `--version` prints the installed CLI version.
- `--json` (on `typegen`, `check`, `pull`, `diff`, `push`, and `publish`) prints a single JSON object to `stdout` on success, or `{ "error": { "code", "message" } }` to `stderr` (with nothing on `stdout`) on failure.
- Both `--flag value` and `--flag=value` are accepted; `--` ends option parsing. Unknown options are rejected without echoing values.
- Errors, drift reports, validation problems, and warnings go to `stderr`. The CLI exits via `process.exitCode` so large piped output flushes cleanly.
- Exit codes: `0` ok (in sync), `1` drift, validation, timeout, server, network, or I/O failure, `2` usage / bad arguments / invalid local JSON, `4` authentication refused (HTTP `401`).
- Authoring requests time out after 30 s; idempotent reads and polls (`pull`, `diff`, `push --check`, status polling) retry up to 3 times on `429`, `5xx`, timeout, or network errors while honoring RFC 9110 `Retry-After`.

## Documentation & Agent Guide

- [Type Safety Guide](https://docs.osnovacpq.com/docs/build/guides/type-safety)
- [CLI Reference](https://docs.osnovacpq.com/docs/reference/cli)
- [Build with an AI Agent](https://docs.osnovacpq.com/docs/agents)

## License

Licensed under the [Apache License, Version 2.0](LICENSE).
