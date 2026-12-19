// Scaled integer arithmetic without floating-point parsing (rule 71).

const FORMAT = /^(-?)(\d+)(?:\.(\d+))?$/

/**
 * Parses a decimal string representation into its scaled integer equivalent.
 * Returns null if invalid or if more decimal places than scale are provided.
 */
export function parseScaled(text: string, scale: number): number | null {
  const m = FORMAT.exec(text.trim())
  if (!m) return null
  const [, sign, whole, frac = ''] = m
  if (frac.length > scale) return null
  const digits = `${whole}${frac.padEnd(scale, '0')}`.replace(/^0+(?=\d)/, '')
  if (digits.length > 16) return null
  const n = Number(digits)
  return sign === '-' && n !== 0 ? -n : n
}

/**
 * Formats a scaled integer value back to a decimal string.
 */
export function formatScaled(value: number, scale: number, grouped = false): string {
  const abs = Math.abs(value).toString().padStart(scale + 1, '0')
  let whole = abs.slice(0, abs.length - scale)
  if (grouped) whole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  const frac = scale > 0 ? `.${abs.slice(abs.length - scale)}` : ''
  return `${value < 0 ? '-' : ''}${whole}${frac}`
}
