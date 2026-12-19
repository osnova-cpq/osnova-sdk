// A consumer of the open lists (feature 027). Reply-side lists may gain values in a later release, so every `switch` has a
// `default` that treats a value it does not know as "unknown" instead of failing. tests/exhaustive.test.ts compiles this
// against the real schemas and against schemas with one more value in each list: both must compile.
import type { FeatureKind, ReasonCode, Severity } from '../../src'

export function severityLabel(s: Severity): string {
  switch (s) {
    case 'error':
      return 'blocks'
    case 'warning':
      return 'warns'
    case 'info':
      return 'informs'
    default:
      return 'unknown severity'
  }
}

export function reasonLabel(r: ReasonCode): string {
  switch (r) {
    case 'EXCLUDED_BY_SELECTION':
      return 'excluded'
    case 'NO_COMPATIBLE_OPTION':
      return 'nothing compatible'
    case 'MAX_REACHED':
      return 'maximum reached'
    case 'REQUIRED_BY_SELECTION':
      return 'required'
    case 'EXCLUDED_BY_NUMBER':
      return 'excluded by number'
    case 'REQUIRED_BY_NUMBER':
      return 'required by number'
    default:
      return 'unknown reason'
  }
}

export function kindLabel(k: FeatureKind): string {
  switch (k) {
    case 'single_choice':
      return 'one of several'
    case 'multi_choice':
      return 'several of several'
    case 'boolean':
      return 'yes or no'
    case 'number':
    case 'text':
      return 'typed input'
    default:
      return 'unknown kind'
  }
}

// a value the contract does not list yet is a valid value of the type
export const future: Severity = 'critical'
export const futureReason: ReasonCode = 'OUT_OF_STOCK'
