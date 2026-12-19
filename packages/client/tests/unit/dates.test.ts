import { describe, expect, it } from 'vitest'
import civilTable from '../../../api-types/examples/civil-days.json' with { type: 'json' }
import { civilFromDays, daysFromCivil, daysFromIso, dayText, isoFromDays, MAX_DAY } from '../../src/dates'

describe('civil dates and Howard Hinnant algorithm (T006)', () => {
  it('pins all cases against civil-days.json', () => {
    for (const r of civilTable.rows) {
      expect(isoFromDays(r.days)).toBe(r.iso)
      expect(daysFromIso(r.iso)).toBe(r.days)
      expect(dayText(r.days)).toBe(r.text)
    }
  })

  it('handles epoch and extreme bounds', () => {
    expect(isoFromDays(0)).toBe('1970-01-01')
    expect(daysFromIso('1970-01-01')).toBe(0)

    expect(isoFromDays(MAX_DAY)).toBe('9999-12-31')
    expect(daysFromIso('9999-12-31')).toBe(MAX_DAY)

    expect(isoFromDays(-1)).toBeNull()
    expect(isoFromDays(MAX_DAY + 1)).toBeNull()
    expect(daysFromIso('10000-01-01')).toBeNull()
  })

  it('rejects invalid calendar dates', () => {
    expect(daysFromIso('2027-02-29')).toBeNull() // 2027 not leap
    expect(daysFromIso('2024-02-29')).toBe(daysFromCivil(2024, 2, 29)) // 2024 leap
    expect(daysFromIso('2027-04-31')).toBeNull() // April has 30 days
    expect(daysFromIso('not-a-date')).toBeNull()
  })

  it('round-trips days and civil components', () => {
    const days = 12345
    const civil = civilFromDays(days)
    expect(daysFromCivil(civil.y, civil.m, civil.d)).toBe(days)
  })
})
