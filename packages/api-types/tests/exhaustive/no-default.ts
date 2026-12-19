// The same switch without a `default`: it must NOT compile, because the list is open (a value from a later release has no
// branch). This is the compile-time half of "clients must tolerate unknown values".
import type { Severity } from '../../src'

export function severityLabel(s: Severity): string {
  switch (s) {
    case 'error':
      return 'blocks'
    case 'warning':
      return 'warns'
    case 'info':
      return 'informs'
  }
}
