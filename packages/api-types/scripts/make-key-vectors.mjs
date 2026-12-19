#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';

export function checksum30(prefixAndRandom) {
  const hash = createHash('sha256').update(prefixAndRandom, 'ascii').digest();
  const val30 = (((hash[0] << 22) | (hash[1] << 14) | (hash[2] << 6) | (hash[3] >>> 2)) >>> 0);
  let out = '';
  for (let i = 0; i < 6; i++) {
    const idx = (val30 >>> (25 - 5 * i)) & 0x1f;
    out += ALPHABET[idx];
  }
  return out;
}

export function sha256Hex(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function makeKey(kind, env, random32) {
  const base = `osn_${kind}_${env}_${random32}`;
  const check = checksum30(base);
  return { key: `${base}${check}`, check, base };
}

// Deterministic 32-char Crockford bodies for test vectors (never real secrets).
const skBody1 = 'k3m9x2q7vh8d4tn6w5b1c0yrfz8a2e5g';
const skBody2 = '00000000000000000000000000000001';
const pkBody1 = '9a4c7e2m5p8r1t3v6w9x0y2z4b6d8f1h';
const pkBody2 = 'zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz';

const sk1 = makeKey('sk', 'live', skBody1);
const sk2 = makeKey('sk', 'live', skBody2);
const pk1 = makeKey('pk', 'live', pkBody1);
const pk2 = makeKey('pk', 'live', pkBody2);
const skTest = makeKey('sk', 'test', skBody1);
const pkTest = makeKey('pk', 'test', pkBody1);
const prodEnvKey = makeKey('sk', 'prod', skBody1);
const unknownKindKey = makeKey('xk', 'live', skBody1);

const wrongChecksumChar = sk1.check[5] === '0' ? '1' : '0';
const wrongChecksumKey = `${sk1.base}${sk1.check.slice(0, 5)}${wrongChecksumChar}`;

const vectors = {
  alphabet: ALPHABET,
  regex: 'osn_(sk|pk)_(live|test)_[0-9a-hjkmnp-tv-z]{38}',
  valid: [
    {
      name: 'secret_live_1',
      key: sk1.key,
      kind: 'sk',
      environment: 'live',
      prefix: 'osn_sk_live_',
      last4: sk1.key.slice(-4),
      checksum: sk1.check,
      sha256: sha256Hex(sk1.key),
    },
    {
      name: 'secret_live_2',
      key: sk2.key,
      kind: 'sk',
      environment: 'live',
      prefix: 'osn_sk_live_',
      last4: sk2.key.slice(-4),
      checksum: sk2.check,
      sha256: sha256Hex(sk2.key),
    },
    {
      name: 'publishable_live_1',
      key: pk1.key,
      kind: 'pk',
      environment: 'live',
      prefix: 'osn_pk_live_',
      last4: pk1.key.slice(-4),
      checksum: pk1.check,
      sha256: sha256Hex(pk1.key),
    },
    {
      name: 'publishable_live_2',
      key: pk2.key,
      kind: 'pk',
      environment: 'live',
      prefix: 'osn_pk_live_',
      last4: pk2.key.slice(-4),
      checksum: pk2.check,
      sha256: sha256Hex(pk2.key),
    },
    {
      name: 'secret_test_1',
      key: skTest.key,
      kind: 'sk',
      environment: 'test',
      prefix: 'osn_sk_test_',
      last4: skTest.key.slice(-4),
      checksum: skTest.check,
      sha256: sha256Hex(skTest.key),
    },
    {
      name: 'publishable_test_1',
      key: pkTest.key,
      kind: 'pk',
      environment: 'test',
      prefix: 'osn_pk_test_',
      last4: pkTest.key.slice(-4),
      checksum: pkTest.check,
      sha256: sha256Hex(pkTest.key),
    },
  ],
  invalid: [
    { name: 'wrong_checksum', key: wrongChecksumKey, reason: 'checksum' },
    { name: 'length_49', key: sk1.key.slice(0, 49), reason: 'length' },
    { name: 'length_51', key: `${sk1.key}0`, reason: 'length' },
    { name: 'uppercase', key: sk1.key.toUpperCase(), reason: 'alphabet' },
    { name: 'excluded_letter_i', key: `osn_sk_live_${'i'.repeat(32)}${sk1.check}`, reason: 'alphabet' },
    { name: 'unknown_kind_xk', key: unknownKindKey.key, reason: 'kind' },
    { name: 'unknown_env_prod', key: prodEnvKey.key, reason: 'environment' },
    { name: 'missing_prefix', key: `${skBody1}${sk1.check}`, reason: 'prefix' },
    { name: 'supabase_jwt', key: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSJ9.signature', reason: 'prefix' },
    { name: 'empty', key: '', reason: 'empty' },
  ],
};

const here = dirname(fileURLToPath(import.meta.url));
const outPath = join(here, '..', 'examples', 'api-key-vectors.json');
writeFileSync(outPath, `${JSON.stringify(vectors, null, 2)}\n`, 'utf8');
console.log(`Wrote ${outPath}`);
