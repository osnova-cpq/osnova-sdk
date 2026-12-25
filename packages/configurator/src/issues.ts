// Port of apps/storefront/src/wizard/issues.ts and conflictText onto @osnova-cpq/client types (rule 64).
// Reads the engine reply and catalog document only; decides nothing about what is possible (rules 2, 56, 276).
import type { Catalog, Configuration } from '@osnova-cpq/client'
import { formatScaled } from '@osnova-cpq/client'
import { hmFromMinutes } from '@osnova-cpq/client/dates'
import { formatDate } from '@osnova-cpq/client/format'
import { fill, type Lang } from './strings'

export type IssueKind = 'conflict' | 'missing' | 'finish' | 'warning' | 'info' | 'number' | 'text'

export interface Issue {
  id: string
  kind: IssueKind
  /** Question codes involved (features, numbers, texts). */
  questions: string[]
  text: string
}

export const isBlocking = (i: Issue): boolean =>
  i.kind === 'conflict' || i.kind === 'missing' || i.kind === 'finish' || i.kind === 'number' || i.kind === 'text'

const ukRules = new Intl.PluralRules('uk')

export function summaryTitle(n: number, lang: Lang): string {
  if (lang === 'uk') {
    if (n === 1) return '1 запитання потребує вашої уваги'
    const c = ukRules.select(n)
    return c === 'one'
      ? `${n} запитання потребує вашої уваги`
      : c === 'few'
        ? `${n} запитання потребують вашої уваги`
        : `${n} запитань потребують вашої уваги`
  }
  return n === 1 ? 'There is 1 thing to look at' : `There are ${n} things to look at`
}

export function issueLabel(i: Issue, lang: Lang): string {
  if (lang === 'uk') {
    return isBlocking(i) ? (i.kind === 'conflict' ? 'Проблема: ' : 'Потрібна увага: ') : i.kind === 'warning' ? 'Попередження: ' : 'Примітка: '
  }
  return isBlocking(i) ? (i.kind === 'conflict' ? 'Problem: ' : 'Needs attention: ') : i.kind === 'warning' ? 'Warning: ' : 'Note: '
}

export function issueTone(kind: IssueKind): 'problem' | 'attention' | 'warning' | 'note' {
  return kind === 'conflict' || kind === 'number' || kind === 'text' ? 'problem' : kind === 'warning' ? 'warning' : kind === 'info' ? 'note' : 'attention'
}

export function constraintLabel(c: string, form: string, lang: Lang): string {
  const uk = lang === 'uk'
  switch (c) {
    case 'alphanumeric': return uk ? 'літери, цифри та пробіли' : 'letters, digits and spaces'
    case 'code': return uk ? 'літери латинського алфавіту (ASCII), цифри, дефіси, символи підкреслення та крапки' : 'ASCII letters, digits, hyphens, underscores and dots'
    case 'digits': return uk ? 'лише цифри (0–9)' : 'digits only (0–9)'
    case 'email': return uk ? 'електронна адреса (наприклад, buyer@example.com)' : 'an email address (such as buyer@example.com)'
    default: return form === 'long'
      ? (uk ? 'літери, цифри, розділові знаки та розриви рядків' : 'letters, digits, basic punctuation and line breaks')
      : (uk ? 'літери, цифри та базові розділові знаки' : 'letters, digits and basic punctuation')
  }
}

function fmtNumVal(display: string | undefined, value: number, scale: number, lang: Lang): string {
  if (display === 'date') return formatDate(value, lang, 'long')
  if (display === 'time') return hmFromMinutes(value) ?? String(value)
  return formatScaled(value, scale)
}

export function numberRefusalText(catalog: Catalog, code: string, errCode: string, lang: Lang): string {
  const n = catalog.number(code)
  const uk = lang === 'uk'
  if (!n) return uk ? 'Недопустиме число.' : 'That number is not accepted.'
  const min = n.min !== undefined ? fmtNumVal(n.display, n.min, n.scale, lang) : ''
  const max = n.max !== undefined ? fmtNumVal(n.display, n.max, n.scale, lang) : ''
  const step = n.step !== undefined ? fmtNumVal(n.display, n.step, n.scale, lang) : ''
  const unit = n.unit ? ` ${n.unit}` : ''
  if (errCode === 'NUMBER_OFF_STEP') {
    return uk ? `Введіть значення від ${min} до ${max}${unit} із кроком ${step}.` : `Enter a value from ${min} to ${max}${unit} in steps of ${step}.`
  }
  if (errCode === 'NUMBER_OUT_OF_RANGE') {
    return uk ? `Введіть значення від ${min} до ${max}${unit}.` : `Enter a value from ${min} to ${max}${unit}.`
  }
  return uk ? `Недопустиме число. Введіть значення від ${min} до ${max}${unit}.` : `That number is not accepted. Enter a value from ${min} to ${max}${unit}.`
}

export function textRefusalText(catalog: Catalog, code: string, errCode: string, lang: Lang): string {
  const q = catalog.text(code)
  const uk = lang === 'uk'
  if (!q) return uk ? 'Текст містить недопустимі символи. Використовуйте лише літери, цифри та базові розділові знаки.' : 'That text is not accepted. Enter allowed letters, digits and basic punctuation only.'
  const constraint = constraintLabel(q.constraintKind, q.form, lang)
  if (errCode === 'TEXT_TOO_LONG') {
    return uk ? `Використовуйте щонайбільше ${q.maxLength} символів.` : `Use at most ${q.maxLength} characters.`
  }
  if (errCode === 'TEXT_INVALID') {
    return uk ? `Введіть ${constraint} (до ${q.maxLength} символів).` : `Enter ${constraint} (up to ${q.maxLength} characters).`
  }
  return uk ? 'Текст містить недопустимі символи. Використовуйте лише літери, цифри та базові розділові знаки.' : 'That text is not accepted. Enter allowed letters, digits and basic punctuation only.'
}

export function questionNameByCode(catalog: Catalog, code: string, lang: Lang): string {
  return catalog.feature(code)?.name ?? catalog.number(code)?.name ?? catalog.text(code)?.name ?? (lang === 'uk' ? 'запитання' : 'question')
}

export function collectIssues(catalog: Catalog, cfg: Configuration | null, lang: Lang): Issue[] {
  if (!cfg) return []
  const doc = catalog.document
  const uk = lang === 'uk'
  const out: Issue[] = []

  // Refused numbers & texts
  for (const n of Object.values(cfg.numbers)) {
    if (n.error) out.push({ id: `number-${n.code}`, kind: 'number', questions: [n.code], text: numberRefusalText(catalog, n.code, n.error.code, lang) })
  }
  for (const t of Object.values(cfg.texts)) {
    if (t.error) out.push({ id: `text-${t.code}`, kind: 'text', questions: [t.code], text: textRefusalText(catalog, t.code, t.error.code, lang) })
  }

  const reads = (ruleIdx: number): string[] => {
    const r = (doc as { formula_rules?: { idx: number; numbers?: number[]; features?: number[] }[] }).formula_rules?.find((x) => x.idx === ruleIdx)
    if (!r) return []
    const outCodes: string[] = []
    for (const ni of r.numbers ?? []) { const c = catalog.numberByIdx(ni)?.code; if (c) outCodes.push(c) }
    for (const fi of r.features ?? []) { const c = catalog.featureByIdx(fi)?.code; if (c) outCodes.push(c) }
    return outCodes
  }

  if (cfg.status === 'invalid') {
    cfg.conflicts.forEach((c, i) => {
      const qs = new Set<string>()
      for (const r of c.rules) for (const code of reads(r.idx)) qs.add(code)
      for (const s of c.selections) qs.add(s.feature)
      if (c.emptyFeature) qs.add(c.emptyFeature)
      const names = c.selections.map((s) => catalog.option(s.feature, s.option)?.name ?? (uk ? 'інший варіант' : 'another choice'))
      const messages = c.rules.map((r) => r.message).filter((m): m is string => !!m)
      const onlyFormulaRules = c.rules.length > 0 && c.rules.every((r) => !doc.rules.some((x) => x.idx === r.idx))
      let text: string
      if (onlyFormulaRules && names.length < 2 && messages.length) {
        text = messages.join(' ')
      } else {
        const head = names.length
          ? (uk ? `Ці варіанти є несумісними: ${names.join(', ')}.` : `These choices cannot go together: ${names.join(', ')}.`)
          : (uk ? 'У цьому каталозі немає жодної допустимої конфігурації.' : 'This catalog has no valid configuration at all.')
        text = messages.length ? `${head} ${messages.join(' ')}` : head
      }
      const same = out.find((x) => x.kind === 'conflict' && x.text === text)
      if (same) { for (const q of qs) if (!same.questions.includes(q)) same.questions.push(q) }
      else out.push({ id: `conflict-${i}`, kind: 'conflict', questions: [...qs], text })
    })
    return out
  }

  // Warning & info notices tied to the rule's features and formula reads
  for (const n of cfg.notices) {
    const rule = doc.rules.find((r) => r.idx === n.ruleIdx) as { if?: { feature_idx?: number }; then?: { feature_idx?: number }; message?: string | null } | undefined
    const qs = new Set<string>()
    for (const fi of [rule?.if?.feature_idx, rule?.then?.feature_idx]) {
      if (typeof fi === 'number') { const c = catalog.featureByIdx(fi)?.code; if (c) qs.add(c) }
    }
    for (const code of reads(n.ruleIdx)) qs.add(code)
    const text = n.message || (uk ? 'До ваших виборів застосовується правило цього каталогу.' : 'A rule of this catalog applies to your choices.')
    out.push({ id: `rule-${n.ruleIdx}`, kind: n.severity === 'warning' ? 'warning' : 'info', questions: [...qs], text })
  }

  // Missing numbers & texts (skip hidden questions so StatusPanel never leaks hidden fields)
  for (const code of cfg.missing.numbers) {
    if (cfg.hidden.has(code) || cfg.numbers[code]?.error) continue
    const name = catalog.number(code)?.name ?? (uk ? 'число' : 'a number')
    out.push({ id: `missing-n-${code}`, kind: 'missing', questions: [code], text: fill(uk ? 'Для «{name}» ще потрібна відповідь.' : '{name} still needs an answer.', { name }) })
  }
  for (const code of cfg.missing.texts) {
    if (cfg.hidden.has(code) || cfg.texts[code]?.error) continue
    const name = catalog.text(code)?.name ?? (uk ? 'запитання' : 'a question')
    out.push({ id: `missing-t-${code}`, kind: 'missing', questions: [code], text: fill(uk ? 'Для «{name}» ще потрібна відповідь.' : '{name} still needs an answer.', { name }) })
  }

  // Missing single/boolean features and multi-choice short/finish
  if (!cfg.complete) {
    for (const code of cfg.missing.features) {
      if (cfg.hidden.has(code)) continue
      const f = catalog.feature(code)
      if (!f || f.kind === 'multi_choice') continue
      out.push({ id: `missing-${code}`, kind: 'missing', questions: [code], text: fill(uk ? 'Для «{name}» ще потрібна відповідь.' : '{name} still needs an answer.', { name: f.name }) })
    }
    for (const f of cfg.featureList) {
      if (f.kind !== 'multi_choice' || cfg.hidden.has(f.code)) continue
      const meta = catalog.feature(f.code)
      if (!meta) continue
      const min = meta.minSelect ?? 0
      const have = f.selected.length
      if (min > have) {
        const rule = meta.minSelect === meta.maxSelect ? (uk ? 'рівно' : 'exactly') : (uk ? 'щонайменше' : 'at least')
        out.push({
          id: `short-${f.code}`,
          kind: 'missing',
          questions: [f.code],
          text: uk ? `«${f.name}»: виберіть ${rule} ${min} (вибрано ${have}).` : `Choose ${rule} ${min} in ${f.name} (you have chosen ${have}).`,
        })
      } else if (meta.minSelect !== meta.maxSelect && !f.isFinished) {
        out.push({
          id: `finish-${f.code}`,
          kind: 'finish',
          questions: [f.code],
          text: uk ? `Коли завершите, позначте «Вибір завершено» для «${f.name}».` : `Tick “I have finished choosing” for ${f.name} when you are done.`,
        })
      }
    }
  }

  return out
}

export function issuesByQuestion(issues: Issue[]): Map<string, Issue[]> {
  const m = new Map<string, Issue[]>()
  for (const i of issues) {
    for (const q of i.questions) {
      const list = m.get(q)
      if (list) list.push(i)
      else m.set(q, [i])
    }
  }
  return m
}
