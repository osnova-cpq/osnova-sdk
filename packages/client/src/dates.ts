// Calendar days and minutes of the day, by integer arithmetic only (feature 015b, rule 78). A date is the number of days since
// 1970-01-01 (day 0) and a time the number of minutes since midnight; no time zone. The conversion is the civil-date algorithm of
// Howard Hinnant, pinned by packages/api-types/examples/civil-days.json. The Admin UI and the storefront import it as
// `@osnova-cpq/client/dates`.

export const MAX_DAY = 2_932_896 // 9999-12-31
export const MAX_MINUTE = 1439 // 23:59

export function daysFromCivil(y: number, m: number, d: number): number {
  const yy = m <= 2 ? y - 1 : y
  const era = Math.floor(yy / 400)
  const yoe = yy - era * 400
  const doy = Math.floor((153 * (m > 2 ? m - 3 : m + 9) + 2) / 5) + d - 1
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy
  return era * 146_097 + doe - 719_468
}

export function civilFromDays(days: number): { y: number; m: number; d: number } {
  const z = days + 719_468
  const era = Math.floor(z / 146_097)
  const doe = z - era * 146_097
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36_524) - Math.floor(doe / 146_096)) / 365)
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100))
  const mp = Math.floor((5 * doy + 2) / 153)
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1
  const m = mp < 10 ? mp + 3 : mp - 9
  return { y: yoe + era * 400 + (m <= 2 ? 1 : 0), m, d }
}

const pad = (n: number, width: number) => String(n).padStart(width, '0')

/** Returns `YYYY-MM-DD` for a day count, or null outside 1970-01-01 to 9999-12-31. */
export function isoFromDays(days: number): string | null {
  if (!Number.isInteger(days) || days < 0 || days > MAX_DAY) return null
  const { y, m, d } = civilFromDays(days)
  return `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`
}

/** Parses `YYYY-MM-DD` to days since 1970-01-01, or null if invalid. */
export function daysFromIso(text: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim())
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const days = daysFromCivil(y, mo, d)
  return days >= 0 && days <= MAX_DAY && isoFromDays(days) === `${m[1]}-${m[2]}-${m[3]}` ? days : null
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

/** Returns "15 January 2027" in fixed English. */
export function dayText(days: number): string {
  const { y, m, d } = civilFromDays(days)
  return `${d} ${MONTHS[m - 1]} ${y}`
}

/** `09:30` for a minute count, or null outside 00:00 to 23:59. */
export function hmFromMinutes(minutes: number): string | null {
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > MAX_MINUTE) return null
  return `${pad(Math.floor(minutes / 60), 2)}:${pad(minutes % 60, 2)}`
}

/** The minute count of `HH:MM` (24-hour), or null. */
export function minutesFromHm(text: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(text.trim())
  if (!m) return null
  const [h, min] = [Number(m[1]), Number(m[2])]
  return h <= 23 && min <= 59 ? h * 60 + min : null
}

/** Today's calendar day on this device, as a day count. */
export function deviceToday(now: Date = new Date()): number {
  return daysFromCivil(now.getFullYear(), now.getMonth() + 1, now.getDate())
}
