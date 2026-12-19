import { describe, expectTypeOf, it } from 'vitest'
import type {
  Conflict,
  ErrorResponse,
  EvaluateResponse,
  FeatureIdx,
  OptionIdx,
  ReasonCode,
  Severity,
} from '../src'

// Compile-time assertions: `npm run typecheck` is the test, the runtime body is a no-op.
describe('generated types', () => {
  it('narrow on the discriminators', () => {
    const f = (r: EvaluateResponse) => {
      if (r.status === 'valid') {
        expectTypeOf(r.notices.entries).toBeArray()
        expectTypeOf(r.can_finalize).toEqualTypeOf<boolean>()
        if (r.missing) expectTypeOf(r.missing.features).toBeArray()
      } else {
        expectTypeOf(r.conflicts).toEqualTypeOf<Conflict[]>()
        expectTypeOf(r.can_finalize).toEqualTypeOf<false>()
      }
    }
    const g = (e: ErrorResponse) => {
      expectTypeOf(e.error).toMatchTypeOf<string>()
      if (e.supported) expectTypeOf(e.supported).toBeArray()
    }
    void f
    void g
  })

  it('keep identifiers apart', () => {
    expectTypeOf<FeatureIdx>().not.toEqualTypeOf<OptionIdx>()
    expectTypeOf<FeatureIdx>().not.toMatchTypeOf<OptionIdx>()
    expectTypeOf<number>().not.toMatchTypeOf<FeatureIdx>()
  })

  it('make the reply-side code lists open: known values complete, any string is accepted (feature 027)', () => {
    expectTypeOf<'EXCLUDED_BY_SELECTION'>().toMatchTypeOf<ReasonCode>()
    expectTypeOf<'EXCLUDED_BY_NUMBER'>().toMatchTypeOf<ReasonCode>()
    expectTypeOf<'REQUIRED_BY_NUMBER'>().toMatchTypeOf<ReasonCode>()
    expectTypeOf<'error'>().toMatchTypeOf<Severity>()
    expectTypeOf<string>().toMatchTypeOf<Severity>()
  })
})
