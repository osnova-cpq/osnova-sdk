// Verifying an outbound webhook (Package P2, rule 286; Standard Webhooks v1.0.0). The `webhook-signature` header carries
// space-delimited `v1,<base64>` tokens, where each token is the base64 HMAC-SHA256 of `<webhook-id>.<webhook-timestamp>.<raw body>`
// keyed with the base64-decoded signing secret (stripping the `whsec_` prefix). Verify the RAW bytes you received before any JSON
// parsing; reject an old timestamp (replay); dedup on `webhook-id` because delivery is at-least-once. Web Crypto only.
const enc = new TextEncoder()

function decodeSecret(secret: string): Uint8Array<ArrayBuffer> | null {
  if (typeof secret !== 'string') return null
  const raw = secret.startsWith('whsec_') ? secret.slice(6) : secret
  if (raw.length === 0 || raw.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) return null
  let bin: string
  try {
    bin = atob(raw)
  } catch {
    return null
  }
  if (bin.length === 0) return null
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i)
  return bytes
}

export async function webhookSignature(secret: string, id: string, timestamp: number | string, rawBody: string): Promise<string> {
  if (typeof id !== 'string' || id.length === 0 || id.includes('.')) throw new Error('Invalid webhook id')
  const keyBytes = decodeSecret(secret)
  if (!keyBytes) throw new Error('Invalid webhook secret')
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${id}.${timestamp}.${rawBody}`)))
  return 'v1,' + btoa(String.fromCharCode(...mac))
}

function timingSafeEqualUtf8(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) diff |= a[i]! ^ b[i]!
  return diff === 0
}

/** True when any `v1,<b64>` token in `signature` matches and `timestamp` is within `toleranceSecs` (default 300) of `nowSecs`. Constant-time comparison. */
export async function verifyWebhook(
  secret: string,
  headers: { id: string | null; timestamp: string | null; signature: string | null },
  rawBody: string,
  options: { toleranceSecs?: number; nowSecs?: number } = {},
): Promise<boolean> {
  if (!decodeSecret(secret)) return false
  const tolerance = options.toleranceSecs ?? 300
  if (!Number.isFinite(tolerance) || tolerance <= 0) return false
  const { id, timestamp, signature } = headers
  if (!id || id.includes('.')) return false
  if (!timestamp || !signature || !/^\d{1,12}$/.test(timestamp)) return false
  const now = options.nowSecs ?? Math.floor(Date.now() / 1000)
  if (!Number.isFinite(now)) return false
  if (Math.abs(now - Number(timestamp)) > tolerance) return false
  const want = enc.encode(await webhookSignature(secret, id, timestamp, rawBody))
  for (const token of signature.trim().split(/\s+/)) {
    if (!token.startsWith('v1,')) continue
    if (timingSafeEqualUtf8(want, enc.encode(token))) return true
  }
  return false
}
