/* tslint:disable */
/* eslint-disable */

/**
 * The inputs a mapping must give besides the required ones, because of what its other inputs can say (the publisher's own
 * rule). `options_json` is `{ questionCode: [optionCode, ...] }`.
 */
export function also_required_json(mapping_json: string, options_json: string): string;

/**
 * Collect normalized, hidden-filtered `Facts` JSON from raw catalog document, solver reply,
 * and evaluate request JSON.
 */
export function collect_facts_json(doc_json: string, reply_json: string, request_json: string): string;

/**
 * Return the drawing engine crate version.
 */
export function engine_version(): string;

/**
 * Execute the whole pipeline of the mapping's family (`bind -> describe -> validate -> scene -> render`) from the catalog
 * `DrawingMapping` JSON and normalized `Facts` JSON. Asking a window for its `inside` or `outside` view draws that side.
 * `bare: true` gives only the product with its overall dimensions, cut to its own size; without the argument it is the whole sheet.
 */
export function execute_drawing(mapping_json: string, facts_json: string, mode: string, lang: string, include_svg: boolean, view_filter: string | null | undefined, embed_metadata_in_svg: boolean, bare?: boolean | null): string;

/**
 * Every family the engine draws: `kind`, generation, names and views.
 */
export function families_json(): string;

/**
 * Declarative slot definitions of a family as JSON, each with the decimal places a number takes.
 */
export function family_slots_json(kind: string): string;

/**
 * Validate and render a `window` v3 description JSON into a `FamilyRenderResult` JSON.
 */
export function render_window_desc(desc_json: string, mode: string, lang: string, include_svg: boolean, view_filter: string | null | undefined, embed_metadata_in_svg: boolean): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly also_required_json: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly collect_facts_json: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly engine_version: (a: number) => void;
    readonly execute_drawing: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number, n: number) => void;
    readonly families_json: (a: number) => void;
    readonly family_slots_json: (a: number, b: number, c: number) => void;
    readonly render_window_desc: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number) => void;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
    readonly __wbindgen_export: (a: number, b: number) => number;
    readonly __wbindgen_export2: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_export3: (a: number, b: number, c: number) => void;
    readonly __wbindgen_export4: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;

/** Forget this instance: the next initSync() makes a fresh one (scripts/wasm-droppable.mjs). */
export function dropInstance(): void;
