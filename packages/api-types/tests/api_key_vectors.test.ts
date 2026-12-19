import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import vectors from '../examples/api-key-vectors.json';

const KEY_RE = /^osn_(sk|pk)_(live|test)_[0-9a-hjkmnp-tv-z]{38}$/;

function checksum30(base: string): string {
  const hash = createHash('sha256').update(base, 'ascii').digest();
  const val30 = ((hash[0]! << 22) | (hash[1]! << 14) | (hash[2]! << 6) | (hash[3]! >>> 2)) >>> 0;
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += vectors.alphabet[(val30 >>> (25 - 5 * i)) & 0x1f]!;
  }
  return out;
}

describe('api-key-vectors.json', () => {
  it('has well-formed valid vectors with matching checksums and SHA-256 hashes', () => {
    expect(vectors.valid.length).toBeGreaterThanOrEqual(4);
    for (const v of vectors.valid) {
      expect(v.key).toHaveLength(50);
      expect(KEY_RE.test(v.key)).toBe(true);
      expect(v.key.startsWith(v.prefix)).toBe(true);
      expect(v.key.endsWith(v.last4)).toBe(true);
      expect(checksum30(v.key.slice(0, 44))).toBe(v.checksum);
      expect(v.key.slice(44)).toBe(v.checksum);
      expect(createHash('sha256').update(v.key, 'utf8').digest('hex')).toBe(v.sha256);
    }
  });

  it('has all required invalid vector categories', () => {
    const names = new Set(vectors.invalid.map((v) => v.name));
    for (const required of [
      'wrong_checksum',
      'length_49',
      'length_51',
      'uppercase',
      'unknown_kind_xk',
      'unknown_env_prod',
      'missing_prefix',
      'supabase_jwt',
      'empty',
    ]) {
      expect(names.has(required), `missing invalid vector ${required}`).toBe(true);
    }
  });

});
