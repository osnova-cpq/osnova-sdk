// How a catalog becomes a Jev-style typed question, and how engine replies feed back as typed state.
//
// Assumption (to confirm with the requester): Jev is TypeSafe AI's typed-decision model, described publicly as
// asking typed questions such as Choice (one of a fixed list of answers). This file builds and validates
// payloads only; it does not call Jev. A `ChoiceQuestion` carries exactly the answers a feature allows, so a
// model or a person cannot answer outside the catalog, and the engine remains the only authority on validity.
import {
  assertNever,
  type CatalogDocument,
  type EvaluateRequest,
  type EvaluateResponse,
  type FeatureIdx,
  type OptionIdx,
  type RulesetVersion,
} from '../../src'

interface Answer {
  readonly value: string
  readonly label: string
  /** The picture's fingerprint: fetch it from `GET /v1/assets/<sha256>` and check the hash before showing it. */
  readonly imageSha256: string | null
  /** Alternative text of the image; required by the catalog whenever there is an image. */
  readonly imageAlt: string | null
}

/** One of a fixed list of answers (a single-choice feature). */
export interface ChoiceQuestion {
  readonly kind: 'choice'
  /** The feature code: stable, usable as the question id. */
  readonly id: string
  readonly prompt: string
  /** Exactly the options of the feature, in display order. */
  readonly answers: ReadonlyArray<Answer>
  /** The catalog's default option, the initial answer, or null. */
  readonly initial: string | null
}

/** Several of a fixed list of answers, between `min` and `max` (a multiple-choice feature). */
export interface MultiQuestion {
  readonly kind: 'multi'
  readonly id: string
  readonly prompt: string
  readonly answers: ReadonlyArray<Answer>
  /** The catalog's default set. */
  readonly initial: readonly string[]
  readonly min: number
  readonly max: number
}

/** Yes or no (a checkbox feature). */
export interface CheckboxQuestion {
  readonly kind: 'checkbox'
  readonly id: string
  readonly prompt: string
  /** True when the catalog ticks the box by default. */
  readonly initial: boolean
}

export type Question = ChoiceQuestion | MultiQuestion | CheckboxQuestion

export function buildQuestions(doc: CatalogDocument): Question[] {
  return doc.features.flatMap((f): Question[] => {
    const options = f.options.flatMap((idx) => doc.options.filter((o) => o.idx === idx))
    const answers = options.map((o) => ({
      value: o.code,
      label: o.name,
      imageSha256: o.image?.sha256 ?? null,
      imageAlt: o.image?.alt ?? null,
    }))
    const defaults = options.filter((o) => f.default_options.includes(o.idx))
    switch (f.kind) {
      case 'single_choice':
        return [{ kind: 'choice', id: f.code, prompt: f.name, answers, initial: defaults[0]?.code ?? null }]
      case 'multi_choice':
        return [
          {
            kind: 'multi',
            id: f.code,
            prompt: f.name,
            answers,
            initial: defaults.map((o) => o.code),
            min: f.min_select ?? 0,
            max: f.max_select ?? options.length,
          },
        ]
      case 'boolean':
        // a checkbox has two options, unticked first
        return [{ kind: 'checkbox', id: f.code, prompt: f.name, initial: defaults[0]?.idx === options[1]?.idx }]
      case 'number':
      case 'text':
        return [] // reserved for later: the catalog cannot carry them yet
      default:
        return [] // a kind a later release added: the list is open (feature 027)
    }
  })
}

/** An answer: one code (choice), a list of codes (multi), or a tick (checkbox). */
export type AnswerValue = string | readonly string[] | boolean

/**
 * Turns answers keyed by question id into engine selections; unknown ids or answers are reported, never
 * guessed. An answered multi question is also reported as finished, so the engine checks its minimum.
 */
export function toSelections(
  doc: CatalogDocument,
  answers: Readonly<Record<string, AnswerValue>>,
): { ok: true; selections: Array<[FeatureIdx, OptionIdx]>; finished: FeatureIdx[] } | { ok: false; problem: string } {
  const selections: Array<[FeatureIdx, OptionIdx]> = []
  const finished: FeatureIdx[] = []
  for (const [question, answer] of Object.entries(answers)) {
    const feature = doc.features.find((f) => f.code === question)
    if (!feature) return { ok: false, problem: `unknown question: ${question}` }
    if (typeof answer === 'boolean') {
      if (feature.kind !== 'boolean') return { ok: false, problem: `${question} is not a checkbox` }
      const [off, on] = feature.options
      const option = answer ? on : off
      if (option === undefined) return { ok: false, problem: `${question} has no options` }
      selections.push([feature.idx, option])
      continue
    }
    const codes = typeof answer === 'string' ? [answer] : answer
    if (feature.kind === 'multi_choice') finished.push(feature.idx)
    else if (typeof answer !== 'string') return { ok: false, problem: `${question} takes one answer` }
    for (const code of codes) {
      const option = doc.options.find((o) => o.feature_idx === feature.idx && o.code === code)
      if (!option) return { ok: false, problem: `"${code}" is not an answer of ${question}` }
      selections.push([feature.idx, option.idx])
    }
  }
  return { ok: true, selections, finished }
}

export function buildRequest(
  version: RulesetVersion,
  selections: Array<[FeatureIdx, OptionIdx]>,
  finished: FeatureIdx[] = [],
): EvaluateRequest {
  return {
    v: 1,
    ruleset_version: version,
    context: { region: 'EU', currency: 'EUR' },
    selections,
    ...(finished.length > 0 ? { finished } : {}),
    want: ['domains'],
    apply_defaults: true,
  }
}

/** Typed state for the next turn: what blocks, what only warns, which answers are still allowed. */
export type TurnState =
  | { kind: 'blocked'; messages: string[] }
  | {
      kind: 'open'
      canFinalize: boolean
      advisories: Array<{ severity: 'warning' | 'info'; text: string }>
      /** Per question, the answers that may still be given (for a multi question, may still be added). */
      allowed: Record<string, string[]>
      /** Per multi question, the answers that are certainly given. */
      chosen: Record<string, string[]>
    }

export function toState(doc: CatalogDocument, reply: EvaluateResponse): TurnState {
  switch (reply.status) {
    case 'invalid':
      return {
        kind: 'blocked',
        messages: reply.conflicts.map((c) => {
          const parts = c.selections.map(([f, o]) => {
            const feature = doc.features.find((x) => x.idx === f)
            return `${feature?.name ?? String(f)} = ${doc.options.find((x) => x.idx === o)?.name ?? String(o)}`
          })
          const limits = (c.limits ?? []).map((f) => doc.features.find((x) => x.idx === f)?.name ?? String(f))
          const text = parts.length > 0 ? `Cannot combine ${parts.join(' and ')}` : 'This catalog has no valid configuration'
          return limits.length > 0 ? `${text} (the allowed number of choices of ${limits.join(', ')})` : text
        }),
      }
    case 'valid': {
      const allowed: Record<string, string[]> = {}
      for (const [feature, options] of reply.domains ?? []) {
        const f = doc.features.find((x) => x.idx === feature)
        if (f) allowed[f.code] = options.flatMap((idx) => doc.options.filter((o) => o.idx === idx).map((o) => o.code))
      }
      const chosen: Record<string, string[]> = {}
      for (const [feature, options] of reply.chosen ?? []) {
        const f = doc.features.find((x) => x.idx === feature)
        if (f) chosen[f.code] = options.flatMap((idx) => doc.options.filter((o) => o.idx === idx).map((o) => o.code))
      }
      return {
        kind: 'open',
        canFinalize: reply.can_finalize,
        advisories: reply.notices.entries.map((n) => ({
          severity: n.severity === 'warning' ? 'warning' : 'info',
          text: doc.rules.find((r) => r.idx === n.rule)?.message ?? '',
        })),
        allowed,
        chosen,
      }
    }
    default:
      return assertNever(reply)
  }
}
