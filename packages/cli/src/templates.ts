// The files `osnova init` writes, as text (the npm package ships only bin/ and dist/).
// The sources below use no backtick and no template placeholder, so String.raw keeps them exactly as written.

export type Lang = 'en' | 'uk'

export const CONFIGURATOR_TSX = String.raw`// Every decision on this page comes from the engine's replies: availability, reasons, conflicts, what is missing and the
// price. The page only shows them, so keep rules and arithmetic out of it.
import { useRef, useState, type KeyboardEvent } from 'react'
import type {
  Catalog,
  CatalogNumberQuestion,
  CatalogTextQuestion,
  Configuration,
  HydratedFeature,
  HydratedReason,
  Money,
  OsnovaClient,
} from '@osnova-cpq/client'
import { daysFromIso, deviceToday, hmFromMinutes, isoFromDays, minutesFromHm } from '@osnova-cpq/client/dates'
import { formatMoney, formatNumber, parseDecimal } from '@osnova-cpq/client/format'
import { useConfigurator } from '@osnova-cpq/client-react'
import { errorText, lang, t } from './strings'

const WANT = ['domains', 'why', 'price'] as const // a constant: a new array on every render would reopen the session
const TODAY = deviceToday() // once per page load, so one session asks about one day

interface Props {
  osnova: OsnovaClient
  catalogId: string
  region: string
  currency: string
}

const money = (m: Money) => formatMoney(m.amountMinor, m.currency, lang, { decimals: m.fractionDigits })

function featureName(catalog: Catalog, code: string): string {
  return catalog.feature(code)?.name ?? code
}

function optionName(catalog: Catalog, feature: string, option: string): string {
  return catalog.option(feature, option)?.name ?? option
}

/** Why an option cannot be chosen now. A number or formula rule speaks in its author's words. */
function reasonText(catalog: Catalog, r: HydratedReason): string {
  // the SDK words a reason with the rule's own message when it has one, and in English otherwise
  const rules = [...(catalog.document.rules ?? []), ...(catalog.document.formula_rules ?? [])]
  const authored = () => rules.find((rule) => rule.message === r.message)?.message
  switch (r.kind) {
    case 'EXCLUDED_BY_SELECTION':
      return t.excludedBy(r.byOption ? optionName(catalog, r.byFeature, r.byOption) : null)
    case 'REQUIRED_BY_SELECTION':
      return t.requiredBy(r.byOption ? optionName(catalog, r.byFeature, r.byOption) : null)
    case 'MAX_REACHED':
      return t.maxReached(r.max)
    case 'EXCLUDED_BY_NUMBER':
    case 'EXCLUDED_BY_FORMULA':
      return authored() ?? t.excludedByAnswers
    case 'REQUIRED_BY_NUMBER':
    case 'REQUIRED_BY_FORMULA':
      return authored() ?? t.requiredByAnswers
    default:
      return t.excludedBy(null)
  }
}

function noticeText(catalog: Catalog, c: Configuration, rule: number): string {
  const entry = c.raw.status === 'valid' ? c.raw.notices.entries.find((n) => n.rule === rule) : undefined
  return (entry as { message?: string } | undefined)?.message ?? catalog.ruleMessage(rule) ?? t.advisory
}

const blurOnEnter = (e: KeyboardEvent<HTMLInputElement>) => {
  if (e.key === 'Enter') e.currentTarget.blur()
}

interface FieldProps<Q, V> {
  question: Q
  hidden: boolean
  refused: string | undefined // the engine's error code for this answer
  onValue: (value: V) => void
  onClear: () => void
}

function NumberField({ question: q, hidden, refused, onValue, onClear }: FieldProps<CatalogNumberQuestion & { relative: boolean }, number>) {
  const start = typeof q.defaultValue === 'number' ? q.defaultValue + (q.relative ? TODAY : 0) : null
  const initial =
    start === null ? '' :
    q.display === 'date' ? isoFromDays(start) ?? '' :
    q.display === 'time' ? hmFromMinutes(start) ?? '' :
    q.display === 'year' ? String(start) :
    formatNumber({ scaled: start, scale: q.scale }, lang)
  const sent = useRef(initial)
  const [problem, setProblem] = useState('')

  const commit = (text: string) => {
    if (text === sent.current) return
    sent.current = text
    setProblem('')
    if (text.trim() === '') return onClear()
    // the answer is a whole number: days, minutes, or the typed number in the question's scale (no floats)
    let value: number | null = null
    let why = t.notNumber
    if (q.display === 'date') value = daysFromIso(text)
    else if (q.display === 'time') value = minutesFromHm(text)
    else {
      const parsed = parseDecimal(text, q.scale, lang)
      if (parsed.ok) value = Number(parsed.scaled)
      else if (parsed.reason === 'too_precise') why = t.tooPrecise
    }
    if (value !== null && Number.isSafeInteger(value)) return onValue(value)
    setProblem(why)
    onClear() // a price must not rest on an answer the field no longer shows
  }

  const message = problem || (refused ? errorText(refused) : '')
  return (
    <label hidden={hidden}>
      <span>{q.unit ? q.name + ', ' + q.unit : q.name}</span>
      <input
        type={q.display === 'date' || q.display === 'time' ? q.display : 'text'}
        inputMode={q.display === 'date' || q.display === 'time' ? undefined : 'decimal'}
        autoComplete="off"
        defaultValue={initial}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={blurOnEnter}
      />
      {message && <small role="alert">{message}</small>}
    </label>
  )
}

// A typed text lives in this field and in the session's memory only: never put it in the address or in browser storage.
function TextField({ question: q, hidden, refused, onValue, onClear }: FieldProps<CatalogTextQuestion, string>) {
  const initial = q.defaultValue ?? ''
  const sent = useRef(initial)
  const commit = (text: string) => {
    if (text === sent.current) return
    sent.current = text
    if (text === '') onClear()
    else onValue(text)
  }
  const common = {
    maxLength: q.maxLength,
    placeholder: q.placeholder ?? undefined,
    autoComplete: 'off',
    defaultValue: initial,
  }
  return (
    <label hidden={hidden}>
      <span>{q.name}</span>
      {q.form === 'long' ? (
        <textarea {...common} onBlur={(e) => commit(e.target.value)} />
      ) : (
        <input {...common} onBlur={(e) => commit(e.target.value)} onKeyDown={blurOnEnter} />
      )}
      {q.help && <small>{q.help}</small>}
      {refused && <small role="alert">{errorText(refused)}</small>}
    </label>
  )
}

export function Configurator({ osnova, catalogId, region, currency }: Props) {
  const { configuration: c, pending, isEvaluating, error, answer, unanswer, finish, reset, session } = useConfigurator(osnova, {
    catalogId,
    region,
    currency,
    today: TODAY,
    applyDefaults: true,
    want: [...WANT],
    explainAnswered: true, // say why an option cannot replace an answer or a default
    fallbackNames: false,
  })
  const [round, setRound] = useState(0) // "Start again" remounts the typed fields

  const failure = error && <p role="alert">{errorText('code' in error ? String(error.code) : 'INTERNAL')}</p>
  if (!c || !session) return failure || <p aria-busy="true">{t.loading}</p>

  const catalog = session.catalog
  const asked = session.toRequest().selections
  const isDefault = (f: HydratedFeature, code: string) => c.defaultsApplied.some((d) => d.feature === f.code && d.option === code)
  // Other answers can leave one option of a single choice: the engine prices it without a selection or a default.
  const isOnlyLeft = (f: HydratedFeature, code: string) =>
    f.kind !== 'multi_choice' && f.optionList.every((o) => (o.code === code) === (o.state !== 'unavailable'))
  const isChosen = (f: HydratedFeature, code: string): boolean => {
    const waiting = pending[f.code]
    if (waiting !== undefined) return ([] as unknown[]).concat(waiting).includes(code)
    if (c.status === 'valid') {
      return f.options[code]?.state === 'chosen' || isDefault(f, code) || isOnlyLeft(f, code)
    }
    // an invalid reply marks nothing as chosen: show what the session still holds, so the buyer can change it
    const idx = catalog.option(f.code, code)?.idx
    return asked.some(([, option]) => option === idx)
  }
  // Number and text questions come from the catalog document: an invalid reply carries none.
  const numbers = catalog.document.numbers ?? []
  const texts = catalog.document.texts ?? []
  const missing = [
    ...c.missing.features.map((code) => featureName(catalog, code)),
    ...c.missing.numbers.map((code) => catalog.number(code)?.name ?? code),
    ...c.missing.texts.map((code) => catalog.text(code)?.name ?? code),
  ]

  return (
    <form aria-busy={isEvaluating} onSubmit={(e) => e.preventDefault()}>
      {failure}

      {c.featureList.filter((f) => !c.hidden.has(f.code)).map((f) => {
        const ticked = f.optionList.map((o) => o.code).filter((code) => isChosen(f, code))
        // answered by the buyer or a default; a tick that other answers force is not an answer
        const answered =
          pending[f.code] !== undefined || f.isFinished || ticked.some((code) => f.options[code]?.state === 'chosen' || isDefault(f, code))
        return (
          <fieldset key={f.code}>
            <legend>{f.name}</legend>
            {f.optionList.map((o) => {
              const why = o.reasons.map((r) => reasonText(catalog, r)).join(' ')
              // Once a question is answered the engine leaves only the answer in it. An alternative it gives no reason
              // against stays clickable, so the buyer can change their mind.
              const refused = o.state === 'unavailable' && (!answered || o.reasons.length > 0)
              return (
                <label key={o.code}>
                  <input
                    type={f.kind === 'multi_choice' ? 'checkbox' : 'radio'}
                    name={f.code}
                    checked={isChosen(f, o.code)}
                    disabled={refused}
                    onChange={(e) => {
                      if (f.kind !== 'multi_choice') return answer({ [f.code]: o.code })
                      const now = new Set(ticked)
                      if (e.target.checked) now.add(o.code)
                      else now.delete(o.code)
                      answer({ [f.code]: [...now] })
                      // "none" is an answer too: left unfinished and empty, the question would take its defaults again
                      if (now.size === 0) finish(f.code)
                    }}
                  />
                  {o.name}
                  {refused && why && <small> {why}</small>}
                </label>
              )
            })}
            {f.kind === 'multi_choice' && !f.isFinished && (
              /* a finished question takes no defaults, so the ticks on screen are sent as the answer first */
              <button type="button" onClick={() => { answer({ [f.code]: ticked }); finish(f.code) }}>{t.finish(f.name)}</button>
            )}
          </fieldset>
        )
      })}

      {numbers.map((n) => {
        const question = catalog.number(n.code)
        return question && (
          <NumberField
            key={round + ':' + n.code}
            question={{ ...question, relative: Boolean((n as { relative?: boolean }).relative) }}
            hidden={c.hidden.has(n.code)}
            refused={c.numbers[n.code]?.error?.code}
            onValue={(value) => answer({ [n.code]: value })}
            onClear={() => unanswer(n.code)}
          />
        )
      })}

      {texts.map((x) => {
        const question = catalog.text(x.code)
        return question && (
          <TextField
            key={round + ':' + x.code}
            question={question}
            hidden={c.hidden.has(x.code)}
            refused={c.texts[x.code]?.error?.code}
            onValue={(value) => answer({ [x.code]: value })}
            onClear={() => unanswer(x.code)}
          />
        )
      })}

      {c.status === 'invalid' && (
        <div role="alert">
          <p>{t.conflict}</p>
          <ul>
            {c.conflicts.map((k, i) => (
              <li key={i}>
                {k.selections.map((s) => (
                  <div key={s.feature + ':' + s.option}>{featureName(catalog, s.feature) + ': ' + optionName(catalog, s.feature, s.option)}</div>
                ))}
                {k.rules.map((r) => r.message && <div key={r.idx}>{r.message}</div>)}
                <div>{t.nothingLeft(featureName(catalog, k.emptyFeature))}</div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {c.notices.map((n) => <p key={n.ruleIdx} role="note">{noticeText(catalog, c, n.ruleIdx)}</p>)}

      {c.status === 'valid' && (
        <p role="status">{c.complete ? t.complete : missing.length ? t.stillToAnswer(missing.join(', ')) : t.incomplete}</p>
      )}

      {c.price && (
        <table>
          <tbody>
            {c.price.lines.map((l) => <tr key={l.code}><td>{l.name || t.priceLine}</td><td>{money(l.amount)}</td></tr>)}
            <tr><th>{t.total}</th><th>{money(c.price.total)}</th></tr>
          </tbody>
        </table>
      )}

      <button type="button" onClick={() => { setRound(round + 1); reset() }}>{t.startAgain}</button>
    </form>
  )
}
`

const STRINGS_EN = String.raw`// The interface texts of this page. Names and rule messages come from the catalog, as its author wrote them.
import { messageFor } from '@osnova-cpq/client'

export const lang = 'en' as const

export function errorText(code: string): string {
  const message = messageFor(code)
  return message.sentence + ' ' + message.next
}

export const t = {
  loading: 'Loading…',
  finish: (name: string) => 'That is all for ' + name,
  excludedBy: (name: string | null) => (name ? 'Not available with ' + name + '.' : 'Not available with your other choices.'),
  requiredBy: (name: string | null) => (name ? 'Required by ' + name + '.' : 'Required by your other choices.'),
  maxReached: (max: number | undefined) => (max ? 'You can choose at most ' + max + '.' : 'The maximum has been reached.'),
  excludedByAnswers: 'Not available with your answers.',
  requiredByAnswers: 'Required by your answers.',
  conflict: 'These choices do not go together. Change one of them.',
  nothingLeft: (name: string) => 'No option is left for ' + name + '.',
  advisory: 'An advisory rule applies.',
  complete: 'The configuration is complete.',
  incomplete: 'The configuration is not complete yet.',
  stillToAnswer: (names: string) => 'Still to answer: ' + names,
  priceLine: 'Price line',
  total: 'Total',
  notNumber: 'Enter a number.',
  tooPrecise: 'Too many decimal places.',
  startAgain: 'Start again',
}
`

const STRINGS_UK = String.raw`// Тексти інтерфейсу цієї сторінки. Назви й повідомлення правил беруться з каталогу так, як їх написав автор.
import { messageForUk } from '@osnova-cpq/client/locales/uk'

export const lang = 'uk' as const

export function errorText(code: string): string {
  const message = messageForUk(code)
  return message.sentence + ' ' + message.next
}

export const t = {
  loading: 'Завантаження…',
  finish: (name: string) => 'Завершити вибір: ' + name,
  excludedBy: (name: string | null) => (name ? 'Недоступно разом із «' + name + '».' : 'Недоступно за ваших інших відповідей.'),
  requiredBy: (name: string | null) => (name ? 'Потрібно для «' + name + '».' : 'Потрібно за ваших інших відповідей.'),
  maxReached: (max: number | undefined) => (max ? 'Можна вибрати щонайбільше ' + max + '.' : 'Досягнуто максимуму.'),
  excludedByAnswers: 'Недоступно з вашими відповідями.',
  requiredByAnswers: 'Потрібно для ваших відповідей.',
  conflict: 'Ці відповіді несумісні. Змініть одну з них.',
  nothingLeft: (name: string) => 'Для «' + name + '» не лишилося жодного варіанта.',
  advisory: 'Діє інформаційне правило.',
  complete: 'Конфігурацію завершено.',
  incomplete: 'Конфігурацію ще не завершено.',
  stillToAnswer: (names: string) => 'Залишилося відповісти: ' + names,
  priceLine: 'Рядок ціни',
  total: 'Разом',
  notNumber: 'Введіть число.',
  tooPrecise: 'Забагато знаків після коми.',
  startAgain: 'Почати спочатку',
}
`

export const STRINGS: Record<Lang, string> = { en: STRINGS_EN, uk: STRINGS_UK }

const TITLES: Record<Lang, string> = { en: 'Configurator', uk: 'Конфігуратор' }

export const indexHtml = (lang: Lang) => `<!doctype html>
<html lang="${lang}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${TITLES[lang]}</title>
    <style>
      body { font-family: system-ui, sans-serif; max-width: 40rem; margin: 2rem auto; padding: 0 1rem; }
      fieldset, label, table { display: block; margin-bottom: 0.75rem; }
      label > span { display: block; }
      [hidden] { display: none; }
      td, th { text-align: left; padding-right: 1rem; }
    </style>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`

export const MAIN_TSX = String.raw`import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createOsnova } from '@osnova-cpq/client'
import { Configurator } from './Configurator'

const env = import.meta.env
const osnova = createOsnova({
  baseUrl: env.VITE_OSNOVA_BASE_URL,
  ...(env.VITE_OSNOVA_KEY ? { apiKey: env.VITE_OSNOVA_KEY } : {}),
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Configurator
      osnova={osnova}
      catalogId={env.VITE_OSNOVA_CATALOG_ID}
      region={env.VITE_OSNOVA_REGION}
      currency={env.VITE_OSNOVA_CURRENCY}
    />
  </StrictMode>,
)
`

export const VITE_ENV_DTS = String.raw`/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_OSNOVA_BASE_URL: string
  readonly VITE_OSNOVA_CATALOG_ID: string
  /** A publishable key (osn_pk_). Everything here ships to the browser: never put a secret key in this project. */
  readonly VITE_OSNOVA_KEY?: string
  readonly VITE_OSNOVA_REGION: string
  readonly VITE_OSNOVA_CURRENCY: string
}
`

export const VITE_CONFIG_TS = String.raw`import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({ plugins: [react()] })
`

export const TSCONFIG_JSON = String.raw`{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "types": [],
    "strict": true,
    "isolatedModules": true,
    "noEmit": true,
    "skipLibCheck": true
  },
  "include": ["src"]
}
`

export const GITIGNORE = '.env.local\nnode_modules\ndist\n'

// The @osnova-cpq ranges follow the workspace versions; tests/init.test.ts fails when they fall behind.
export const packageJson = (name: string) =>
  JSON.stringify(
    {
      name,
      private: true,
      type: 'module',
      scripts: { dev: 'vite', build: 'tsc --noEmit && vite build', preview: 'vite preview', typecheck: 'tsc --noEmit' },
      dependencies: {
        '@osnova-cpq/client': '^1.1.0',
        '@osnova-cpq/client-react': '^1.0.1',
        react: '^19.3.1',
        'react-dom': '^19.3.1',
      },
      devDependencies: {
        '@types/react': '^19.3.0',
        '@types/react-dom': '^19.3.0',
        '@vitejs/plugin-react': '^6.2.1',
        typescript: '~6.0',
        vite: '^8.3.6',
      },
    },
    null,
    2,
  ) + '\n'

export const readme = (name: string, catalogId: string, baseUrl: string) => `# ${name}

A product configurator for the Osnova CPQ catalog \`${catalogId}\`, created by \`osnova init\`.

\`\`\`bash
npm install
\`\`\`

\`\`\`bash
npm run dev
\`\`\`

- \`src/Configurator.tsx\`: the page. The engine decides availability, reasons, completeness and price; the page shows them.
- \`src/strings.ts\`: the interface texts.
- \`src/catalog-types.ts\`: the catalog's codes as types. Refresh with
  \`npx @osnova-cpq/cli typegen --catalog ${catalogId} --base-url ${baseUrl} --out src/catalog-types.ts\`
  (for an unlisted catalog, set \`OSNOVA_API_KEY\` first).
- \`.env.local\`: the service address, catalog, region, currency and, for an unlisted catalog, a publishable key.
  It is not committed. Its values are built into the page, so never put a secret key there.
`
