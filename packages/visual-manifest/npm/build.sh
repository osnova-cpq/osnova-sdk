#!/usr/bin/env bash
# Builds @osnova-cpq/visual-resolver: an ES module for browsers and bundlers (web target) and a CommonJS build for Node tests.
# Output: npm/pkg (published shape) and npm/pkg-node (tests only). Needs wasm-pack.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf npm/pkg npm/pkg-node
# Panic locations embed the absolute path of each dependency's source (for example /home/runner/.cargo/registry/src/
# index.crates.io-<hash>/serde_json-1.0.154/src/de.rs). Remapping the registry prefix away makes the size the same on
# every machine (about 570 bytes smaller in CI) and keeps the builder's home directory out of the published package.
remap=""
for dir in "${CARGO_HOME:-$HOME/.cargo}"/registry/src/*/; do
  [ -d "$dir" ] && remap="$remap --remap-path-prefix=$dir="
done
export RUSTFLAGS="${RUSTFLAGS:-}$remap"
wasm-pack build --release --target web --out-dir npm/pkg --out-name visual_resolver -- --features wasm
wasm-pack build --release --target nodejs --out-dir npm/pkg-node --out-name visual_resolver -- --features wasm
# wasm-pack writes its own package.json; replace it with the published identity
node npm/finish-package.mjs
size=$(wc -c < npm/pkg/visual_resolver_bg.wasm | tr -d ' ')
echo "visual_resolver_bg.wasm: ${size} bytes"
test "$size" -lt 320000 || { echo "the resolver Wasm exceeds its 320,000 byte guard"; exit 1; }
