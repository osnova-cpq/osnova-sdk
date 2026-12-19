import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { verifyWebhook, webhookSignature } from '../src/webhook'

const vec = JSON.parse(readFileSync(join(__dirname, '../examples/webhook-signature.json'), 'utf8')) as {
  secret: string
  id: string
  timestamp: number
  body: string
  signature: string
}

const OTHER_SECRET = 'whsec_k8mP3qR7tV2wX5yZ0aB4cD8eF1gH6jK9lM3nP7qR2sT='

describe('webhook signature (Standard Webhooks v1.0.0)', () => {
  it('matches the published test vector', async () => {
    expect(await webhookSignature(vec.secret, vec.id, vec.timestamp, vec.body)).toBe(vec.signature)
  })

  it('verifies, and refuses a tampered body, id, or timestamp, a wrong secret, an old timestamp, and missing headers', async () => {
    const h = { id: vec.id, timestamp: String(vec.timestamp), signature: vec.signature }
    const at = { nowSecs: vec.timestamp + 10 }
    expect(await verifyWebhook(vec.secret, h, vec.body, at)).toBe(true)
    expect(await verifyWebhook(vec.secret, h, vec.body + ' ', at)).toBe(false)
    expect(await verifyWebhook(vec.secret, { ...h, id: '5b1f6c0e-3d52-4a8e-9a3c-2f0e7d8a1b45' }, vec.body, at)).toBe(false)
    expect(await verifyWebhook(vec.secret, { ...h, timestamp: String(vec.timestamp + 1) }, vec.body, at)).toBe(false)
    expect(await verifyWebhook(OTHER_SECRET, h, vec.body, at)).toBe(false)
    expect(await verifyWebhook(vec.secret, h, vec.body, { nowSecs: vec.timestamp + 3600 })).toBe(false)
    expect(await verifyWebhook(vec.secret, { id: null, timestamp: null, signature: null }, vec.body, at)).toBe(false)
  })

  it('verifies space-delimited multi-signature rotation headers and skips unknown versions', async () => {
    const otherSig = await webhookSignature(OTHER_SECRET, vec.id, vec.timestamp, vec.body)
    const rotatedHeader = `${otherSig} ${vec.signature}`
    const withUnknownVersion = `v2,invalidToken ${vec.signature}`
    const at = { nowSecs: vec.timestamp }
    expect(await verifyWebhook(vec.secret, { id: vec.id, timestamp: String(vec.timestamp), signature: rotatedHeader }, vec.body, at)).toBe(true)
    expect(await verifyWebhook(OTHER_SECRET, { id: vec.id, timestamp: String(vec.timestamp), signature: rotatedHeader }, vec.body, at)).toBe(true)
    expect(await verifyWebhook(vec.secret, { id: vec.id, timestamp: String(vec.timestamp), signature: withUnknownVersion }, vec.body, at)).toBe(true)
    expect(await verifyWebhook(vec.secret, { id: vec.id, timestamp: String(vec.timestamp), signature: `${otherSig} v1,AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=` }, vec.body, at)).toBe(false)
  })

  it('rejects empty/invalid secrets, dots in id, and non-positive or non-finite toleranceSecs', async () => {
    const h = { id: vec.id, timestamp: String(vec.timestamp), signature: vec.signature }
    const at = { nowSecs: vec.timestamp }
    expect(await verifyWebhook('', h, vec.body, at)).toBe(false)
    expect(await verifyWebhook('   ', h, vec.body, at)).toBe(false)
    expect(await verifyWebhook('whsec_not-base64!', h, vec.body, at)).toBe(false)
    expect(await verifyWebhook(vec.secret, { ...h, id: 'bad.id' }, vec.body, at)).toBe(false)
    expect(await verifyWebhook(vec.secret, { ...h, id: '' }, vec.body, at)).toBe(false)
    await expect(webhookSignature(vec.secret, 'bad.id', vec.timestamp, vec.body)).rejects.toThrow()
    await expect(webhookSignature('', vec.id, vec.timestamp, vec.body)).rejects.toThrow()
    expect(await verifyWebhook(vec.secret, h, vec.body, { nowSecs: vec.timestamp, toleranceSecs: 0 })).toBe(false)
    expect(await verifyWebhook(vec.secret, h, vec.body, { nowSecs: vec.timestamp, toleranceSecs: -10 })).toBe(false)
    expect(await verifyWebhook(vec.secret, h, vec.body, { nowSecs: vec.timestamp, toleranceSecs: Number.NaN })).toBe(false)
    expect(await verifyWebhook(vec.secret, h, vec.body, { nowSecs: vec.timestamp, toleranceSecs: Number.POSITIVE_INFINITY })).toBe(false)
  })

  it('the example event body is the vector body', () => {
    const ex = JSON.parse(readFileSync(join(__dirname, '../examples/webhook-event.json'), 'utf8'))
    expect(JSON.parse(vec.body)).toEqual(ex)
    expect(vec.id).toBe(ex.id)
  })
})
