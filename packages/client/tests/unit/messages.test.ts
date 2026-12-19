import { describe, expect, it } from 'vitest'
import { messageFor, MESSAGES } from '../../src/messages'
import { messageForUk, MESSAGES_UK, SUPPORTED_LANGUAGES } from '../../src/locales/uk'

describe('@osnova-cpq/client/locales/uk completeness', () => {
  it('lists English and Ukrainian in SUPPORTED_LANGUAGES', () => {
    expect(SUPPORTED_LANGUAGES).toEqual(['en', 'uk'])
  })

  it('has a non-empty Ukrainian sentence and next step for every key in MESSAGES', () => {
    for (const key of Object.keys(MESSAGES)) {
      const uk = MESSAGES_UK[key]
      expect(uk, `Missing Ukrainian message for ${key}`).toBeDefined()
      if (!uk) continue
      expect(uk.sentence.trim().length, `Empty Ukrainian sentence for ${key}`).toBeGreaterThan(0)
      expect(uk.next.trim().length, `Empty Ukrainian next step for ${key}`).toBeGreaterThan(0)
    }
    expect(Object.keys(MESSAGES_UK).sort()).toEqual(Object.keys(MESSAGES).sort())
  })

  it('provides Ukrainian fallback for unknown codes without altering English fallback', () => {
    const en = messageFor('NON_EXISTENT_CODE')
    const uk = messageForUk('NON_EXISTENT_CODE')
    expect(en.sentence).toBe('Something went wrong.')
    expect(uk.sentence.length).toBeGreaterThan(0)
    expect(uk.sentence).not.toBe(en.sentence)
  })
})
