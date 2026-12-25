// The wizard's shape, read from the catalog document's layout (or one step with every question when there is none), with the
// questions the engine says do not apply left out. Display structure only: no rule, price or availability is decided here
// (rules 2, 56). The derivation follows apps/storefront/src/wizard/layout.ts on the same document.
import type { Catalog, Configuration } from '@osnova-cpq/client'

export type Control = 'radio' | 'segmented' | 'dropdown' | 'checkboxes' | 'checkbox'
export type TextControl = 'input' | 'textarea'

/** From this many options a single choice is a dropdown (unless every option has a picture, up to PICTURED_CHOICES_MAX). */
export const DROPDOWN_FROM = 5
export const PICTURED_CHOICES_MAX = 8
/** A single choice of 2 to 4 short options without pictures is drawn as one row of choices. */
export const SEGMENT_MAX_OPTIONS = 4
export const SEGMENT_MAX_NAME = 24

export type Question =
  | { kind: 'feature'; code: string; control: Control }
  | { kind: 'number'; code: string }
  | { kind: 'text'; code: string; control: TextControl }

export interface Group {
  id: string
  title: string
  help: string | null
  questions: Question[]
}
export interface Section {
  id: string
  title: string
  help: string | null
  groups: Group[]
}
export interface Step {
  id: string
  title: string
  help: string | null
  defaultView: number | null
  sections: Section[]
}

type Hint = 'radio' | 'dropdown' | 'checkboxes' | 'multiselect' | 'input' | 'textarea' | string | null | undefined

export function controlFor(catalog: Catalog, code: string, hint: Hint): Control {
  const f = catalog.feature(code)
  if (!f) return 'radio'
  if (f.kind === 'boolean') return 'checkbox'
  // a multiple choice is always a list of checkboxes here, whatever the hint (a multi-select dropdown is not drawn)
  if (f.kind === 'multi_choice') return 'checkboxes'
  if (hint === 'radio') return 'radio'
  if (hint === 'dropdown') return 'dropdown'
  const pictured = f.options.length > 0 && f.options.every((o) => o.picture)
  if (f.options.length >= DROPDOWN_FROM && !(pictured && f.options.length <= PICTURED_CHOICES_MAX)) return 'dropdown'
  if (!pictured && f.options.length >= 2 && f.options.length <= SEGMENT_MAX_OPTIONS && f.options.every((o) => o.name.length <= SEGMENT_MAX_NAME)) return 'segmented'
  return 'radio'
}

function textControl(catalog: Catalog, code: string, hint: Hint): TextControl {
  if (hint === 'input' || hint === 'textarea') return hint
  return catalog.text(code)?.form === 'long' ? 'textarea' : 'input'
}

/** The steps for the current reply: `isHidden` is the engine's `hidden` set of the last valid reply. */
export function buildSteps(catalog: Catalog, isHidden: (code: string) => boolean): Step[] {
  const doc = catalog.document
  const idxToCode = {
    feature: (i: number) => catalog.featureByIdx(i)?.code,
    number: (i: number) => catalog.numberByIdx(i)?.code,
    text: (i: number) => catalog.textByIdx(i)?.code,
  }
  const make = (kind: 'feature' | 'number' | 'text', code: string | undefined, hint: Hint): Question | null => {
    if (!code || isHidden(code)) return null
    if (kind === 'feature') return { kind, code, control: controlFor(catalog, code, hint) }
    if (kind === 'number') return { kind, code }
    return { kind, code, control: textControl(catalog, code, hint) }
  }
  if (!doc.layout) {
    const questions = [
      ...doc.features.map((f) => make('feature', idxToCode.feature(f.idx), null)),
      ...(doc.numbers ?? []).map((n) => make('number', idxToCode.number(n.idx), null)),
      ...(doc.texts ?? []).map((t) => make('text', idxToCode.text(t.idx), null)),
    ].filter((q): q is Question => q !== null)
    if (!questions.length) return []
    return [{ id: 'all', title: '', help: null, defaultView: null, sections: [{ id: 'all', title: '', help: null, groups: [{ id: 'all', title: '', help: null, questions }] }] }]
  }
  const steps: Step[] = []
  for (const st of doc.layout.steps) {
    const sections: Section[] = []
    for (const sec of st.sections) {
      const groups: Group[] = []
      for (const g of sec.groups) {
        const questions = g.features
          .map((p) =>
            p.number_idx !== undefined
              ? make('number', idxToCode.number(p.number_idx), null)
              : p.text_idx !== undefined
                ? make('text', idxToCode.text(p.text_idx), p.control)
                : p.feature_idx === null
                  ? null
                  : make('feature', idxToCode.feature(p.feature_idx), p.control),
          )
          .filter((q): q is Question => q !== null)
        if (questions.length) groups.push({ id: g.id, title: g.title, help: g.help, questions })
      }
      if (groups.length) sections.push({ id: sec.id, title: sec.title, help: sec.help, groups })
    }
    if (sections.length) steps.push({ id: st.id, title: st.title, help: st.help, defaultView: st.default_view, sections })
  }
  return steps
}

export const questionsOf = (step: Step): Question[] => step.sections.flatMap((s) => s.groups.flatMap((g) => g.questions))

export type Status = 'todo' | 'done' | 'problem'

/** Per-question status from the engine's reply only: what it lists as missing, refused or in conflict. */
export function statusOf(q: Question, config: Configuration | null, catalog: Catalog): Status {
  if (!config) return 'todo'
  if (q.kind === 'number') {
    const n = config.numbers[q.code]
    if (n?.error) return 'problem'
    return config.missing.numbers.includes(q.code) ? 'todo' : 'done'
  }
  if (q.kind === 'text') {
    const t = config.texts[q.code]
    if (t?.error) return 'problem'
    return config.missing.texts.includes(q.code) ? 'todo' : 'done'
  }
  if (config.status === 'invalid' && config.conflicts.some((c) => c.selections.some((s) => s.feature === q.code) || c.emptyFeature === q.code)) return 'problem'
  void catalog
  return config.missing.features.includes(q.code) ? 'todo' : 'done'
}

export function stepStatus(step: Step, config: Configuration | null, catalog: Catalog): Status {
  const all = questionsOf(step).map((q) => statusOf(q, config, catalog))
  if (all.includes('problem')) return 'problem'
  if (all.includes('todo')) return 'todo'
  return 'done'
}

const MAX_ALTERNATIVES = 12

/** Single-choice features on the open step that an error rule can restrict, up to 12 (mirrors ConfiguratorPage.probeFor). */
export function probeFor(catalog: Catalog, step: string | null): string[] {
  const steps = buildSteps(catalog, () => false)
  const open = steps.find((s) => s.id === step) ?? steps[0]
  if (!open) return []
  const shown = new Set(questionsOf(open).filter((q) => q.kind === 'feature').map((q) => q.code))
  const doc = catalog.document
  const errors = doc.rules.filter((r) => r.severity === 'error')
  const named = (idx: number) => errors.some((r) => !('if' in r) || !r.if || !('then' in r) || !r.then || r.if.feature_idx === idx || r.then.feature_idx === idx)
  const hardFormula = ((doc as { formula_rules?: { severity: string }[] }).formula_rules ?? []).some((r) => r.severity === 'error')
  const cands = doc.features.filter((f) => shown.has(f.code) && f.kind !== 'multi_choice' && f.options.length > 1 && (hardFormula || named(f.idx)))
  return [...cands.filter((f) => named(f.idx)), ...cands.filter((f) => !named(f.idx))].slice(0, MAX_ALTERNATIVES).map((f) => f.code)
}
