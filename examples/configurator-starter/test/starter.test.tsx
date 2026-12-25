// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createOsnova, type EvaluateResponse } from '@osnova-cpq/client'
import { afterEach, describe, expect, it } from 'vitest'
import { Configurator } from '../src/Configurator'
import { createSampleFetch, SAMPLE_CATALOG_ID } from '../src/sampleTransport'
import catalog from '../sample/catalog.json' with { type: 'json' }
import reply from '../sample/evaluate-reply.json' with { type: 'json' }

afterEach(() => cleanup())

describe('sample fixtures', () => {
  it('reference only feature, option, and price line indexes defined in sample/catalog.json', () => {
    const featureIndexes = new Set(catalog.features.map((f) => f.idx))
    const optionIndexes = new Set(catalog.options.map((o) => o.idx))
    const priceLineIndexes = new Set(catalog.price_lines.map((l) => l.idx))

    const chosen = reply.chosen as [number, number[]][]
    const domains = reply.domains as [number, number[]][]
    const priceLines = reply.price.lines as [number, number][]

    for (const [fIdx, oIdx] of reply.defaults_applied as [number, number][]) {
      expect(featureIndexes.has(fIdx)).toBe(true)
      expect(optionIndexes.has(oIdx)).toBe(true)
    }
    for (const [fIdx, opts] of chosen) {
      expect(featureIndexes.has(fIdx)).toBe(true)
      for (const oIdx of opts) expect(optionIndexes.has(oIdx)).toBe(true)
    }
    for (const [fIdx, opts] of domains) {
      expect(featureIndexes.has(fIdx)).toBe(true)
      for (const oIdx of opts) expect(optionIndexes.has(oIdx)).toBe(true)
    }
    for (const w of reply.why.entries) {
      expect(featureIndexes.has(w.feature)).toBe(true)
      expect(optionIndexes.has(w.option)).toBe(true)
    }
    for (const [plIdx] of priceLines) {
      expect(priceLineIndexes.has(plIdx)).toBe(true)
    }
  })
})

describe('Configurator (React useConfigurator path)', () => {
  it('renders engine-formatted price, disables unavailable options with reasons, and calls POST /v1/evaluate', async () => {
    const evalBodies: unknown[] = []
    const osnova = createOsnova({
      baseUrl: 'https://sample.example.invalid',
      fetch: createSampleFetch({ onEvaluate: (body) => evalBodies.push(body) }),
    })

    render(<Configurator osnova={osnova} catalogId={SAMPLE_CATALOG_ID} />)

    await waitFor(() => expect(screen.getAllByText('120.00').length).toBeGreaterThanOrEqual(1))
    expect(screen.getByText('Total (EUR)')).toBeTruthy()
    expect(screen.getByText('Base price')).toBeTruthy()
    expect(screen.getByText('Size')).toBeTruthy()
    expect(screen.getByText('Material')).toBeTruthy()

    const plastic = screen.getByRole('radio', { name: /Plastic/i }) as HTMLInputElement
    expect(plastic.disabled).toBe(true)
    expect(screen.getByText(/Not available with Large\./)).toBeTruthy()

    const quoteBtn = screen.getByRole('button', { name: 'Request a quote' }) as HTMLButtonElement
    expect(quoteBtn.disabled).toBe(false)

    const initialCalls = evalBodies.length
    fireEvent.click(screen.getByRole('radio', { name: 'Small' }))
    await waitFor(() => expect(evalBodies.length).toBeGreaterThan(initialCalls))

    fireEvent.click(quoteBtn)
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain(reply.ruleset_version))
  })

  it('disables the quote button when the engine reports can_finalize: false', async () => {
    const incompleteReply = {
      ...reply,
      complete: false,
      can_finalize: false,
    } as unknown as EvaluateResponse
    const osnova = createOsnova({
      baseUrl: 'https://sample.example.invalid',
      fetch: createSampleFetch({ reply: incompleteReply }),
    })

    render(<Configurator osnova={osnova} catalogId={SAMPLE_CATALOG_ID} />)

    await waitFor(() => expect(screen.getByRole('button', { name: 'Request a quote' })).toBeTruthy())
    const quoteBtn = screen.getByRole('button', { name: 'Request a quote' }) as HTMLButtonElement
    expect(quoteBtn.disabled).toBe(true)
  })
})

describe('embed.html (single-tag HTML path)', () => {
  it('uses <osnova-configurator> with a publishable key placeholder and wires events', () => {
    const html = readFileSync(resolve(import.meta.dirname, '..', 'embed.html'), 'utf8')
    expect(html).toContain('<osnova-configurator')
    expect(html).toContain('key="osn_pk_replace_me"')
    expect(html).toContain('osnova-quote-requested')
    expect(html).not.toMatch(/osn_sk_[A-Za-z0-9]/)
  })
})
