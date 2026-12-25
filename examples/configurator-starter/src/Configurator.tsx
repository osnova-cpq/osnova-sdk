// SPDX-License-Identifier: Apache-2.0
// Path (b): Minimal React configurator built on useConfigurator from @osnova-cpq/client-react.
// Every price, availability decision, reason, and completeness flag comes from the engine reply.
import { useState } from 'react'
import type { HydratedFeature, OsnovaClient } from '@osnova-cpq/client'
import { useConfigurator } from '@osnova-cpq/client-react'

const WANT = ['domains', 'why', 'price'] as const

export interface ConfiguratorProps {
  osnova: OsnovaClient
  catalogId: string
  region?: string
  currency?: string
}

export function Configurator({ osnova, catalogId, region = 'EU', currency = 'EUR' }: ConfiguratorProps) {
  const { configuration: c, pending, isEvaluating, error, answer, finish, reset, session } = useConfigurator(osnova, {
    catalogId,
    region,
    currency,
    applyDefaults: true,
    want: [...WANT],
    explainAnswered: true,
  })
  const [quoted, setQuoted] = useState(false)

  if (error && !c) return <p role="alert">Could not load catalog: {error.message}</p>
  if (!c || !session) return <p aria-busy="true">Loading...</p>

  const asked = session.toRequest().selections
  const isChosen = (f: HydratedFeature, code: string): boolean => {
    const waiting = pending[f.code]
    if (waiting !== undefined) return [waiting].flat().includes(code)
    if (c.status !== 'valid') {
      const idx = session.catalog.option(f.code, code)?.idx
      return asked.some(([, option]) => option === idx)
    }
    return (
      f.options[code]?.state === 'chosen' ||
      c.defaultsApplied.some((d) => d.feature === f.code && d.option === code) ||
      (f.kind !== 'multi_choice' && f.optionList.every((o) => (o.code === code) === (o.state !== 'unavailable')))
    )
  }

  const missing = [
    ...c.missing.features.map((code) => session.catalog.feature(code)?.name ?? code),
    ...c.missing.numbers.map((code) => session.catalog.number(code)?.name ?? code),
    ...c.missing.texts.map((code) => session.catalog.text(code)?.name ?? code),
  ]

  return (
    <form
      aria-busy={isEvaluating}
      onSubmit={(e) => {
        e.preventDefault()
        setQuoted(true)
      }}
    >
      {error && <p role="alert">{error.message}</p>}

      {c.featureList
        .filter((f) => !c.hidden.has(f.code))
        .map((f) => {
          const ticked = f.optionList.map((o) => o.code).filter((code) => isChosen(f, code))
          const answered =
            pending[f.code] !== undefined ||
            f.isFinished ||
            ticked.some(
              (code) =>
                f.options[code]?.state === 'chosen' ||
                c.defaultsApplied.some((d) => d.feature === f.code && d.option === code),
            )

          return (
            <fieldset key={f.code}>
              <legend>{f.name}</legend>
              {f.optionList.map((o) => {
                const why = o.reasons.map((r) => r.message).join(' ')
                const disabled = o.state === 'unavailable' && (!answered || o.reasons.length > 0)
                return (
                  <label key={o.code} title={why || undefined}>
                    <input
                      type={f.kind === 'multi_choice' ? 'checkbox' : 'radio'}
                      name={f.code}
                      checked={ticked.includes(o.code)}
                      disabled={disabled}
                      onChange={(e) => {
                        setQuoted(false)
                        if (f.kind !== 'multi_choice') {
                          void answer({ [f.code]: o.code })
                          return
                        }
                        const next = new Set(ticked)
                        if (e.target.checked) next.add(o.code)
                        else next.delete(o.code)
                        void answer({ [f.code]: [...next] })
                        if (next.size === 0) void finish(f.code)
                      }}
                    />{' '}
                    {o.name}
                    {disabled && why && <small> ({why})</small>}
                  </label>
                )
              })}
              {f.kind === 'multi_choice' && !f.isFinished && (
                <button
                  type="button"
                  onClick={() => {
                    void answer({ [f.code]: ticked })
                    void finish(f.code)
                  }}
                >
                  Done with {f.name}
                </button>
              )}
            </fieldset>
          )
        })}

      {c.status === 'invalid' && <p role="alert">These selections conflict. Change one of them.</p>}
      {c.notices.map((n) => (
        <p key={n.ruleIdx} role="note">
          {n.message}
        </p>
      ))}
      {c.status === 'valid' && !c.complete && <p>Still to answer: {missing.join(', ')}</p>}

      {c.price && (
        <table>
          <tbody>
            {c.price.lines.map((line) => (
              <tr key={line.code}>
                <td>{line.name}</td>
                <td>{line.amount.formatted}</td>
              </tr>
            ))}
            <tr>
              <th>Total ({c.price.currency})</th>
              <th>{c.price.total.formatted}</th>
            </tr>
          </tbody>
        </table>
      )}

      <button type="submit" disabled={!c.canFinalize || isEvaluating}>
        Request a quote
      </button>
      <button
        type="button"
        onClick={() => {
          setQuoted(false)
          void reset()
        }}
      >
        Reset
      </button>
      {quoted && <p role="status">Configuration {c.rulesetVersion} is ready to quote.</p>}
    </form>
  )
}
