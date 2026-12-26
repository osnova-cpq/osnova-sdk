// The size budgets of rule 281 (packages/configurator/CLAUDE.md), in bytes, min+gzip. One place: check-size.mjs enforces them and
// tests/size_rules.test.ts checks that CLAUDE.md states the same numbers.
const KB = 1024
export const BUDGETS = { esm: 47 * KB, classic: 47 * KB, media: 10 * KB, visuals: 4 * KB, wasm: 320_000, drawing: 4 * KB, basket: 6 * KB, unblock: 5 * KB, priceDetails: 6 * KB, quote: 7 * KB, drawingWasm: 1_300_000 }
