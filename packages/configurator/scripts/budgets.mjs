// The size budgets of rule 281 (packages/configurator/CLAUDE.md), in bytes, min+gzip. One place: check-size.mjs enforces them and
// tests/size_rules.test.ts checks that CLAUDE.md states the same numbers.
const KB = 1024
export const BUDGETS = { esm: 41 * KB, classic: 41 * KB, visuals: 4 * KB, wasm: 320_000, drawing: 4 * KB, basket: 4 * KB, drawingWasm: 1_300_000 }
