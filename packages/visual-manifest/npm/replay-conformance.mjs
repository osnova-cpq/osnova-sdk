// Installs the packed tarball into a clean temporary project and replays tests/conformance.json through the real package
// (the same files an external storefront would import). Exit code 1 on the first difference.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = join(here, 'pkg');
const tmp = mkdtempSync(join(tmpdir(), 'visual-resolver-'));
const tarball = execFileSync('npm', ['pack', '--silent', '--pack-destination', tmp], { cwd: pkg }).toString().trim().split('\n').pop();
writeFileSync(join(tmp, 'package.json'), JSON.stringify({ name: 'consumer', private: true, type: 'module' }));
execFileSync('npm', ['install', '--silent', '--no-audit', '--no-fund', join(tmp, tarball)], { cwd: tmp });

const mod = await import(join(tmp, 'node_modules', '@osnova-cpq', 'visual-resolver', 'visual_resolver.js'));
const wasm = readFileSync(join(tmp, 'node_modules', '@osnova-cpq', 'visual-resolver', 'visual_resolver_bg.wasm'));
await mod.default({ module_or_path: wasm });

const table = JSON.parse(readFileSync(join(here, '..', 'tests', 'conformance.json'), 'utf8'));
let failures = 0;
for (const c of table.resolve) {
  const got = JSON.parse(mod.resolve(JSON.stringify(c.visuals), Uint32Array.from(c.selected)));
  if (!isDeepStrictEqual(got, c.expected)) { failures++; console.error('resolve differs:', c.name); }
}
for (const c of table.pictures) {
  const got = JSON.parse(mod.inspect_picture(Buffer.from(c.bytes_b64, 'base64')));
  const first = got.inspection.problems[0]?.code ?? null;
  if (got.kind !== c.kind || got.inspection.ok !== c.ok || (c.code && first !== c.code)) { failures++; console.error('picture differs:', c.name, got.kind, got.inspection.ok, first); }
}
for (const c of table.alt ?? []) {
  const probe = JSON.stringify({
    schema: 2,
    media: [{ kind: 'ours' }],
    combination_views: [{ idx: 0, title: '', on_screen: true, on_quote: false, alt_template: c.template, depends_on: [], slots: [{ base: 0, combinations: [] }] }],
  });
  const res = JSON.parse(mod.resolve_with_alt(probe, Uint32Array.from(c.selected), JSON.stringify(c.features)));
  const got = res.combination_views[0]?.alt ?? '';
  if (got !== c.expected) { failures++; console.error('alt differs:', c.name, JSON.stringify(got), 'vs', JSON.stringify(c.expected)); }
}
console.log(`${table.pictures.length} picture cases; ${table.alt?.length ?? 0} alt cases;`);
console.log(`${table.resolve.length} resolution cases replayed through the packed package, version ${mod.version()}: ${failures === 0 ? 'identical' : failures + ' differences'}`);
process.exit(failures === 0 ? 0 : 1);
