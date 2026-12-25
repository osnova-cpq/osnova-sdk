import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  AnswerOptions,
  AnswerValue,
  Configuration,
  OsnovaClient,
  Session,
  SessionOptions,
} from '@osnova-cpq/client'
import type { Catalog } from '@osnova-cpq/client'
import type { LinkState } from '@osnova-cpq/client/link'

export interface UseConfiguratorOptions extends SessionOptions {
  /** A catalog id (the session follows its current version) or a `ruleset_version` (the session is pinned to it). */
  catalogId: string
  /**
   * A parsed configuration address (`parseLink` from `@osnova-cpq/client/link`) the session starts from. Its version replaces
   * `catalogId`, its answers win over `initialAnswers`, and indexes the catalog does not know are dropped.
   */
  link?: LinkState | null
}

export interface UseConfiguratorResult {
  /** The newest configuration the engine confirmed, or `null` until the first reply. */
  configuration: Configuration | null
  /** Answers given but not yet confirmed by a reply: show them optimistically. Each leaves once its reply arrived. */
  pending: Record<string, AnswerValue>
  /** `true` while the catalog loads or an evaluation is in flight. */
  isEvaluating: boolean
  /** The last failure, or `null`; cleared by the next confirmed reply. */
  error: Error | null
  /** Answer questions by code. Answers given before the session is ready are sent with its first request. */
  answer: (answers: Record<string, AnswerValue>, options?: AnswerOptions) => void
  /** Withdraw the answer to one question. */
  unanswer: (code: string) => void
  /** Declare a multiple-choice question's chosen set final. */
  finish: (featureCode: string) => void
  /** Undo `finish`. */
  unfinish: (featureCode: string) => void
  /** Withdraw every answer. */
  reset: () => void
  /** The underlying session, for what the hook does not wrap; `null` until ready. */
  session: Session | null
}

/**
 * The session options that, when they change, need a new session (everything but the abort signal). Of a link, only what
 * seeds the session counts, by value: its step and approval may change without one.
 */
function optionsKey(catalogId: string, options: SessionOptions, link?: LinkState | null): string {
  const { signal: _signal, ...rest } = options
  const keys = Object.keys(rest).sort()
  const seed = link && [link.version, link.selections, link.finished, link.numbers, link.currency, link.region, link.defaults]
  return JSON.stringify([catalogId, keys.map((k) => [k, (rest as Record<string, unknown>)[k]]), seed ?? null])
}

/** The session options of a link: indexes become codes; whatever the catalog does not know is left out. */
function seeded(catalog: Catalog, options: SessionOptions, link: LinkState): SessionOptions {
  const answers: Record<string, AnswerValue> = {}
  for (const [fi, oi] of link.selections) {
    const feature = catalog.featureByIdx(fi)
    const option = catalog.optionByIdx(oi)
    if (!feature || !option || catalog.option(feature.code, option.code)?.idx !== oi) continue
    if (feature.kind !== 'multi_choice') answers[feature.code] = option.code
    else answers[feature.code] = [...((answers[feature.code] as string[] | undefined) ?? []), option.code]
  }
  for (const [ni, value] of link.numbers) {
    const number = catalog.numberByIdx(ni)
    if (number && Number.isSafeInteger(value)) answers[number.code] = value
  }
  const finished = link.finished.flatMap((fi) => {
    const feature = catalog.featureByIdx(fi)
    return feature?.kind === 'multi_choice' ? [feature.code] : []
  })
  const { currencies, regions } = catalog.document
  const applyDefaults = options.applyDefaults ?? (link.defaults ? false : undefined)
  return {
    ...options,
    initialAnswers: { ...options.initialAnswers, ...answers },
    initialFinished: [...(options.initialFinished ?? []), ...finished],
    currency: currencies?.some((c) => c.code === link.currency) ? link.currency! : options.currency,
    region: regions?.some((r) => r.code === link.region) ? link.region! : options.region,
    ...(applyDefaults === undefined ? {} : { applyDefaults }),
  }
}

export function useConfigurator(
  client: OsnovaClient,
  options: UseConfiguratorOptions,
): UseConfiguratorResult {
  const { catalogId, link, ...sessionOptions } = options
  const [configuration, setConfiguration] = useState<Configuration | null>(null)
  const [pending, setPending] = useState<Record<string, AnswerValue>>({})
  const [isEvaluating, setIsEvaluating] = useState<boolean>(true)
  const [error, setError] = useState<Error | null>(null)
  const [session, setSession] = useState<Session | null>(null)

  // Set only by the effect below: the state still holds the destroyed session while a new one is on its way.
  const sessionRef = useRef<Session | null>(null)
  const failedRef = useRef(false)

  const optionsRef = useRef(sessionOptions)
  optionsRef.current = sessionOptions

  const linkRef = useRef(link)
  linkRef.current = link

  // Answers given before the session exists; the first request carries them.
  const earlyRef = useRef<Record<string, AnswerValue>>({})

  const key = optionsKey(catalogId, sessionOptions, link)

  /** The answers of one call are confirmed (or refused): they leave `pending` unless a newer answer replaced them. */
  const settle = useCallback((answers: Record<string, AnswerValue>) => {
    setPending((prev) => {
      let changed = false
      const next = { ...prev }
      for (const [code, value] of Object.entries(answers)) {
        if (code in next && next[code] === value) {
          delete next[code]
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [])

  const deliver = useCallback((cfg: Configuration) => {
    setConfiguration(cfg)
    setError(null)
    setIsEvaluating(sessionRef.current?.inFlightCount ? sessionRef.current.inFlightCount > 0 : false)
  }, [])

  const fail = useCallback((err: unknown) => {
    if (err instanceof DOMException && err.name === 'AbortError') return
    if (err instanceof Error && err.name === 'AbortError') return
    setError(err instanceof Error ? err : new Error(String(err)))
    setIsEvaluating(false)
  }, [])

  useEffect(() => {
    let cancelled = false
    const abortController = new AbortController()
    failedRef.current = false
    setSession(null)
    setIsEvaluating(true)
    setError(null)
    setConfiguration(null)

    async function init() {
      let early: Record<string, AnswerValue> = {}
      try {
        const from = linkRef.current
        const catalog = await client.catalog(from?.version ?? catalogId, abortController.signal)
        if (cancelled) return

        const newSession = catalog.session(from ? seeded(catalog, optionsRef.current, from) : optionsRef.current)
        if (cancelled) {
          newSession.destroy()
          return
        }
        sessionRef.current = newSession
        setSession(newSession)

        early = earlyRef.current
        earlyRef.current = {}
        const initialConfig = Object.keys(early).length ? await newSession.answer(early) : await newSession.evaluate()
        if (cancelled) return
        settle(early)
        deliver(initialConfig)
      } catch (err) {
        if (cancelled) return
        failedRef.current = !sessionRef.current
        settle(early)
        fail(err)
      }
    }

    void init()

    return () => {
      cancelled = true
      abortController.abort()
      if (sessionRef.current) {
        sessionRef.current.destroy()
        sessionRef.current = null
      }
    }
    // `key` stands for every session option: a change of want, defaults, context or quantity makes a new session
  }, [client, key, settle, deliver, fail]) // eslint-disable-line react-hooks/exhaustive-deps

  const run = useCallback(
    (call: (s: Session) => Promise<Configuration>, answered: Record<string, AnswerValue> = {}) => {
      const s = sessionRef.current
      if (!s) return
      setIsEvaluating(true)
      call(s)
        .then((cfg) => {
          settle(answered)
          deliver(cfg)
        })
        .catch((err: unknown) => {
          settle(answered)
          fail(err)
        })
    },
    [settle, deliver, fail],
  )

  const answer = useCallback(
    (answers: Record<string, AnswerValue>, answerOpts?: AnswerOptions) => {
      setPending((prev) => ({ ...prev, ...answers }))
      if (!sessionRef.current) {
        earlyRef.current = { ...earlyRef.current, ...answers }
        // a catalog that could not be loaded is not being evaluated
        if (!failedRef.current) setIsEvaluating(true)
        return
      }
      run((s) => s.answer(answers, answerOpts), answers)
    },
    [run],
  )

  const unanswer = useCallback(
    (code: string) => {
      setPending((prev) => {
        if (!(code in prev)) return prev
        const next = { ...prev }
        delete next[code]
        return next
      })
      if (!sessionRef.current) {
        const { [code]: _dropped, ...rest } = earlyRef.current
        earlyRef.current = rest
        return
      }
      run((s) => s.unanswer(code))
    },
    [run],
  )

  const finish = useCallback((featureCode: string) => run((s) => s.finish(featureCode)), [run])
  const unfinish = useCallback((featureCode: string) => run((s) => s.unfinish(featureCode)), [run])

  const reset = useCallback(() => {
    setPending({})
    earlyRef.current = {}
    run((s) => s.reset())
  }, [run])

  return {
    configuration,
    pending,
    isEvaluating,
    error,
    answer,
    unanswer,
    finish,
    unfinish,
    reset,
    session,
  }
}
