import { describe, expect, it } from 'vitest'
import moneyFormatTable from '../../../../packages/api-types/examples/money-format.json' with { type: 'json' }
import { createOsnova } from '../../src/index'
import { daysFromIso } from '../../src/dates'
import { formatMinorUnits } from '../../src/money'

const EDGE_URL = process.env['EDGE_URL'] || 'http://127.0.0.1:8787'
const ASSET_URL = process.env['ASSET_URL'] || 'http://127.0.0.1:8789'
const API_KEY = process.env['OSNOVA_API_KEY']

describe('Real-Stack E2E Journey and Parity (T034 & Item 8)', () => {
  const requestedUrls: string[] = []
  const trackingFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : (input as Request).url
    requestedUrls.push(url)
    return globalThis.fetch(input, init)
  }

  const client = createOsnova({
    baseUrl: EDGE_URL,
    assetUrl: ASSET_URL,
    ...(API_KEY ? { apiKey: API_KEY } : {}),
    fetch: trackingFetch,
  })

  async function directRawPost(path: string, body: any): Promise<any> {
    const res = await fetch(`${EDGE_URL}${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(API_KEY ? { authorization: `Bearer ${API_KEY}` } : {}),
      },
      body: JSON.stringify(body),
    })
    if (!res.ok) {
      const errText = await res.text()
      throw new Error(`Raw POST ${path} failed (${res.status}): ${errText}`)
    }
    return res.json()
  }

  const SOLAR = 'e5000000-0000-4000-8000-0000000000c1' // English solar plants (UA/UAH): numbers, an inverter without a default

  it('lists public catalogs', async () => {
    const list = await client.catalogs()
    expect(list.length).toBeGreaterThanOrEqual(2)

    const solar = list.find((c) => c.catalog_id === SOLAR)
    expect(solar).toBeDefined()
    expect(solar?.name).toBe('Solar power plants')
  })

  it('runs the solar plants journey covering conditions, numbers, and raw engine parity', async () => {
    const catalog = await client.catalog(SOLAR)
    expect(catalog.version).toBeDefined()

    const todayDay = daysFromIso('2026-11-10')!
    const session = catalog.session({ region: 'UA', currency: 'UAH', today: todayDay, want: 'full' })

    // 1. Initial evaluation: the battery question is shown only for a hybrid plant.
    const initialConfig = await session.evaluate()
    expect(initialConfig.status).toBe('valid')
    expect(initialConfig.hidden.features).toContain('battery')

    const configHybrid = await session.answer({ system_type: 'hybrid' })
    expect(configHybrid.hidden.features).not.toContain('battery')
    await session.answer({ system_type: 'grid' })

    // 2. Number answer, with the inverter chosen.
    const configPanels = await session.answer({ inverter: 'i5_1p', panels_per_string: 12 })
    expect(configPanels.status).toBe('valid')
    const handBuiltPanels = {
      v: 1,
      ruleset_version: catalog.version,
      context: { region: 'UA', currency: 'UAH' },
      selections: [
        [catalog.feature('system_type')!.idx, catalog.option('system_type', 'grid')!.idx],
        [catalog.feature('inverter')!.idx, catalog.option('inverter', 'i5_1p')!.idx],
      ],
      numbers: [[catalog.number('panels_per_string')!.idx, 12]],
      today: todayDay,
      want: ['domains', 'price', 'why', 'price_detail'],
    }
    const sent = session.toRequest() as any
    const rawPanels = await directRawPost('/v1/evaluate', { ...handBuiltPanels, selections: sent.selections, numbers: sent.numbers })
    expect(configPanels.raw).toEqual(rawPanels)

    // 3. A number outside its range is refused by the engine, in the session's own words.
    const configOut = await session.answer({ panels_per_string: 99 })
    expect(configOut.numbers['panels_per_string']?.error).toBeDefined()
  })

  it('verifies pricing, quantity, and money-format parity on the solar plants (Item 8a, 8b, 8c)', async () => {
    const catalog = await client.catalog(SOLAR)
    const todayDay = daysFromIso('2026-11-10')!
    const session = catalog.session({ region: 'UA', currency: 'UAH', today: todayDay, applyDefaults: true, want: 'full' })

    await session.answer({ inverter: 'i5_1p' })
    const completeConfig = await session.evaluate()
    expect(completeConfig.complete).toBe(true)
    expect(completeConfig.price).not.toBeNull()

    const handBuiltCompleteReq = {
      v: 1,
      ruleset_version: catalog.version,
      context: { region: 'UA', currency: 'UAH' },
      selections: [[catalog.feature('inverter')!.idx, catalog.option('inverter', 'i5_1p')!.idx]],
      today: todayDay,
      apply_defaults: true,
      want: ['domains', 'price', 'why', 'price_detail'],
    }
    const rawCompleteRes = await directRawPost('/v1/evaluate', handBuiltCompleteReq)
    expect(completeConfig.raw).toEqual(rawCompleteRes)

    const rawTotalBigInt = BigInt(rawCompleteRes.price.total)
    expect(completeConfig.price?.total.amountMinor).toBe(rawTotalBigInt)
    expect(completeConfig.price?.total.formatted).toBe(formatMinorUnits(rawTotalBigInt, 2, true))

    const cases = moneyFormatTable.cases.filter((c) => c.decimals === 2)
    expect(cases.length).toBeGreaterThan(0)
    for (const ec of cases) {
      expect(formatMinorUnits(BigInt(ec.minor), ec.decimals, true)).toBe(ec.formatted)
      expect(formatMinorUnits(BigInt(ec.minor), ec.decimals, false)).toBe(ec.plain)
    }

    const sessionQty3 = catalog.session({ region: 'UA', currency: 'UAH', quantity: 3, today: todayDay, applyDefaults: true, want: 'full' })
    await sessionQty3.answer({ inverter: 'i5_1p' })
    const configQty3 = await sessionQty3.evaluate()
    const rawQty3Res = await directRawPost('/v1/evaluate', { ...handBuiltCompleteReq, quantity: 3 })
    expect(configQty3.raw).toEqual(rawQty3Res)
    expect(configQty3.price?.total.amountMinor).toBe(BigInt(rawQty3Res.price.total))
  })
})
