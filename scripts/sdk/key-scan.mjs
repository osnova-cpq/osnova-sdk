// Finds Osnova API keys that could have been issued, for the scans of the npm tarballs, the public mirror and the docs site.
// A key is written in lowercase Crockford base32 (contracts/key-format.md); its last six characters are the first 30 bits of
// the SHA-256 of the text before them. Every issued key carries a valid check, so a string without one is a placeholder.
// The published test vectors (packages/api-types/examples/api-key-vectors.json) have valid checks and are never issued.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz'
const KEY = /\bosn_(?:sk|pk|ak)_(?:live|test)_[0-9a-hjkmnp-tv-z]{38}\b/g
// Authoring keys (`osn_ak_live_`, migration 0024) are written like the others, with the same check. A gate token (`osn_gt_` + 64 hex,
// spec 116) has no check: any string of its shape is a possible secret.
const GATE_TOKEN = /\bosn_gt_[0-9a-f]{64}\b/g
const VECTORS = join(fileURLToPath(new URL('.', import.meta.url)), '../../packages/api-types/examples/api-key-vectors.json')
const PUBLISHED = new Set(JSON.parse(readFileSync(VECTORS, 'utf8')).valid.map((v) => v.key))

/** The six check characters of `osn_<kind>_<env>_<random 32>`. */
export function checksum30(base) {
  const h = createHash('sha256').update(base, 'ascii').digest()
  const val30 = ((h[0] << 22) | (h[1] << 14) | (h[2] << 6) | (h[3] >>> 2)) >>> 0
  let out = ''
  for (let i = 0; i < 6; i++) out += ALPHABET[(val30 >>> (25 - 5 * i)) & 0x1f]
  return out
}

/** Keys in `text` with a valid check that are not published test vectors. */
export function issuableKeysIn(text) {
  const evaluation = [...text.matchAll(KEY)]
    .map((m) => m[0])
    .filter((k) => checksum30(k.slice(0, 44)) === k.slice(44) && !PUBLISHED.has(k))
  return [...evaluation, ...text.matchAll(GATE_TOKEN)].map((k) => (typeof k === 'string' ? k : k[0]))
}
