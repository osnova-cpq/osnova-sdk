# Contributing to Osnova CPQ SDK

Thank you for your interest in contributing to the Osnova CPQ public SDK packages (`@osnova-cpq/api-types`, `@osnova-cpq/client`, `@osnova-cpq/client-react`, `@osnova-cpq/configurator`, `@osnova-cpq/cli`, and `@osnova-cpq/visual-resolver`).

## License

All contributions are licensed under the Apache License, Version 2.0 (see [LICENSE](./LICENSE)).

## Development

1. Install dependencies (Node.js >= 22):
   ```bash
   npm install
   ```
2. Run typechecks and tests in any package:
   ```bash
   npm --workspace=@osnova-cpq/client run typecheck
   npm --workspace=@osnova-cpq/client run test
   ```
   Build `@osnova-cpq/cli` (`npm --workspace=@osnova-cpq/cli run build`) before its tests: one of them runs the built command.
   Some tests of the project's private repository compare a package with files that are not public; they are not here.
3. Build `@osnova-cpq/visual-resolver` from its crate (`packages/visual-manifest`). It needs Rust with the
   `wasm32-unknown-unknown` target and `wasm-pack`, and the configurator needs its output:
   ```bash
   packages/visual-manifest/npm/build.sh
   ```
4. Then the configurator (from `packages/configurator`):
   ```bash
   npx tsc --noEmit && npm run build && npx vitest run
   ```

`packages/drawing/npm/pkg` is the parametric drawing engine, compiled. Its source is not in the public repository, and the
configurator's test that drives the engine under Node is not there either; the element's own drawing tests are.

## Compatibility

Public packages follow Semantic Versioning tied to the `/v1/` HTTP contract. See the compatibility documentation before proposing changes to `@osnova-cpq/api-types` or `@osnova-cpq/client`.
