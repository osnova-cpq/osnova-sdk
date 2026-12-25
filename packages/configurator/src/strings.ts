// The element's sentences, English and Ukrainian (rule 277). Interface words only: every availability reason, price and
// refusal comes from the engine; here they are only worded. Error sentences follow the storefront's table (rule 58): a plain
// sentence plus what to do next, never a raw code, field path or server text.
import { messageFor } from '@osnova-cpq/client'
import { messageForUk } from '@osnova-cpq/client/locales/uk'
import type { LinkNoticeCode } from '@osnova-cpq/client/link'

export type Lang = 'en' | 'uk'

export interface Strings {
  loading: string
  loadFailed: string
  steps: string
  /** The phone's button that opens the list of steps. */
  stepsShort: string
  back: string
  next: string
  review: string
  reviewTitle: string
  reviewHelp: string
  reviewOnly: string
  optional: string
  chooseOne: string
  price: string
  yourPrice: string
  recommendedPrice: string
  recurringTitle: string
  priceBreakdown: string
  valuesTitle: string
  total: string
  /** After a price of a catalog whose prices are without VAT (rule 305). */
  withoutVat: string
  withVat: string
  calculating: string
  makeRemainingChoices: string
  currency: string
  region: string
  missingTitle: string
  conflictTitle: string
  conflictList: string
  conflictNone: string
  needsAttention: string
  notesTitle: string
  warnNext: string
  goTo: string
  numberRange: string
  numberRangeStep: string
  dateReal: string
  timeReal: string
  numberDigits: string
  numberDigitsScale: string
  textCount: string
  mediaFailed: string
  reasonExcludedBy: string
  reasonRequiredBy: string
  reasonNoCompatible: string
  reasonMax: string
  reasonOther: string
  requestQuote: string
  copyLink: string
  linkCopied: string
  quoteIncomplete: string
  quantity: string
  quantityProblem: string
  cancel: string
  keyNotPublishable: string
  missingCatalog: string
  missingApi: string
  unblockAction: string
  unblockFailed: string
  linkInvalidVersion: string
  linkInvalidSelection: string
  linkInvalidFinished: string
  linkInvalidNumber: string
  linkInvalidCurrency: string
  linkInvalidRegion: string
  linkInvalidStep: string
  linkInvalidApproval: string
  linkChoicesDropped: string
  linkPricesChanged: string
  linkSwitchFailed: string
  linkPinnedGone: string
  linkNewerVersion: string
  linkSwitchNewest: string
  stepOf: string
  stepsLeft: string
  stepsRight: string
  exclServices: string
  noPriceYet: string
}

const en: Strings = {
  loading: 'Loading the configurator…',
  loadFailed: 'The configurator could not be loaded.',
  steps: 'Configuration steps',
  stepsShort: 'Steps',
  back: 'Back',
  next: 'Next',
  review: 'Review',
  reviewTitle: 'Review',
  reviewHelp: 'Check your configuration, then request a quote.',
  reviewOnly: 'Check your configuration.',
  optional: 'optional',
  chooseOne: 'Choose…',
  price: 'Price',
  yourPrice: 'Your price',
  recommendedPrice: 'Recommended retail price',
  recurringTitle: 'Recurring',
  priceBreakdown: 'Price breakdown',
  valuesTitle: 'Calculated from your answers',
  total: 'Total',
  withoutVat: 'without VAT',
  withVat: 'with VAT',
  calculating: 'Calculating…',
  makeRemainingChoices: 'Make the remaining choices to see the price.',
  currency: 'Currency',
  region: 'Region',
  missingTitle: 'Still to answer',
  conflictTitle: 'These choices cannot go together',
  conflictList: 'These choices cannot go together: {names}.',
  conflictNone: 'This catalog has no valid configuration at all.',
  needsAttention: 'Needs your attention',
  notesTitle: 'Notes about your choices',
  warnNext: 'Problems on this step: {n}. You can still continue: choose “{next}” again.',
  goTo: 'Go to {name}',
  numberRange: 'From {min} to {max}{unit}.',
  numberRangeStep: 'From {min} to {max}{unit}, in steps of {step}.',
  dateReal: 'Enter a real date.',
  timeReal: 'Enter a time such as 14:30.',
  numberDigits: 'Enter digits only.',
  numberDigitsScale: 'Enter a number with at most {scale} digits after the decimal mark.',
  textCount: '{n} of {max} characters',
  mediaFailed: 'The picture could not be shown.',
  reasonExcludedBy: 'Not available with {name}.',
  reasonRequiredBy: 'Required by {name}.',
  reasonNoCompatible: 'Not available with your other choices.',
  reasonMax: 'You cannot choose more.',
  reasonOther: 'Not available with your answers.',
  requestQuote: 'Request a quote',
  copyLink: 'Copy link',
  linkCopied: 'Link copied.',
  quoteIncomplete: 'Complete the configuration to request a quote.',
  quantity: 'Quantity',
  quantityProblem: 'Enter a whole number from 1 to 1,000,000,000.',
  cancel: 'Cancel',
  keyNotPublishable: 'This page uses a key that must not be used in a browser. Use a publishable key (osn_pk_…).',
  missingCatalog: 'The catalog attribute is missing.',
  missingApi: 'The api attribute is missing.',
  unblockAction: 'How to choose this?',
  unblockFailed: 'Could not check this option right now. Try again.',
  linkInvalidVersion: 'The version in the link was not valid and was ignored.',
  linkInvalidSelection: 'Some choices in the link were not valid and were ignored.',
  linkInvalidFinished: 'Some finished sets in the link were ignored.',
  linkInvalidNumber: 'Some numbers in the link were not valid and were ignored.',
  linkInvalidCurrency: 'The currency in the link was ignored.',
  linkInvalidRegion: 'The region in the link was ignored.',
  linkInvalidStep: 'The step in the link was not valid and was ignored.',
  linkInvalidApproval: 'The approval reference in the link was ignored.',
  linkChoicesDropped: 'Some choices in the link do not exist in this version of the catalog and were removed.',
  linkPricesChanged: 'Prices may have changed in the newest version of the catalog.',
  linkSwitchFailed: 'The newest version could not be opened. Your choices are kept.',
  linkPinnedGone: 'The version in the link is no longer available. Showing the current version.',
  linkNewerVersion: 'A newer version of this catalog was published.',
  linkSwitchNewest: 'Switch to the newest version',
  stepOf: 'Step {n} of {total}',
  stepsLeft: 'Previous steps',
  stepsRight: 'Next steps',
  exclServices: 'excl. services',
  noPriceYet: 'No price yet',
}

const uk: Strings = {
  loading: 'Завантаження конфігуратора…',
  loadFailed: 'Не вдалося завантажити конфігуратор.',
  steps: 'Кроки конфігурації',
  stepsShort: 'Кроки',
  back: 'Назад',
  next: 'Далі',
  review: 'Перевірка',
  reviewTitle: 'Перевірка',
  reviewHelp: 'Перевірте конфігурацію, а потім надішліть запит на комерційну пропозицію.',
  reviewOnly: 'Перевірте конфігурацію.',
  optional: 'необовʼязково',
  chooseOne: 'Виберіть…',
  price: 'Ціна',
  yourPrice: 'Ваша ціна',
  recommendedPrice: 'Рекомендована роздрібна ціна',
  recurringTitle: 'Регулярні платежі',
  priceBreakdown: 'Склад ціни',
  valuesTitle: 'Розраховано за вашими відповідями',
  total: 'Разом',
  withoutVat: 'без ПДВ',
  withVat: 'з ПДВ',
  calculating: 'Розрахунок…',
  makeRemainingChoices: 'Зробіть решту виборів, щоб побачити ціну.',
  currency: 'Валюта',
  region: 'Регіон',
  missingTitle: 'Ще потрібно відповісти',
  conflictTitle: 'Ці варіанти є несумісними',
  conflictList: 'Ці варіанти є несумісними: {names}.',
  conflictNone: 'У цьому каталозі немає жодної допустимої конфігурації.',
  needsAttention: 'Потребує уваги',
  notesTitle: 'Примітки до ваших виборів',
  warnNext: 'Проблем на цьому кроці: {n}. Можна продовжити: натисніть «{next}» ще раз.',
  goTo: 'Перейти до «{name}»',
  numberRange: 'Від {min} до {max}{unit}.',
  numberRangeStep: 'Від {min} до {max}{unit}, із кроком {step}.',
  dateReal: 'Вкажіть дійсну дату.',
  timeReal: 'Введіть час, наприклад, 14:30.',
  numberDigits: 'Вводьте лише цифри.',
  numberDigitsScale: 'Введіть число; знаків після коми — не більше {scale}.',
  textCount: '{n} із {max} символів',
  mediaFailed: 'Не вдалося показати зображення.',
  reasonExcludedBy: 'Недоступно разом із «{name}».',
  reasonRequiredBy: 'Потрібно для «{name}».',
  reasonNoCompatible: 'Недоступно за ваших інших виборів.',
  reasonMax: 'Більше вибрати не можна.',
  reasonOther: 'Недоступно за ваших відповідей.',
  requestQuote: 'Запросити комерційну пропозицію',
  copyLink: 'Скопіювати посилання',
  linkCopied: 'Посилання скопійовано.',
  quoteIncomplete: 'Завершіть конфігурацію, щоб запросити комерційну пропозицію.',
  quantity: 'Кількість',
  quantityProblem: 'Введіть ціле число від 1 до 1 000 000 000.',
  cancel: 'Скасувати',
  keyNotPublishable: 'Ця сторінка використовує ключ, який не можна застосовувати в браузері. Використайте публічний ключ (osn_pk_…).',
  missingCatalog: 'Не вказано атрибут catalog.',
  missingApi: 'Не вказано атрибут api.',
  unblockAction: 'Як вибрати цей варіант?',
  unblockFailed: 'Не вдалося перевірити цей варіант. Повторіть спробу.',
  linkInvalidVersion: 'Версія в посиланні некоректна, її пропущено.',
  linkInvalidSelection: 'Деякі відповіді в посиланні некоректні, їх пропущено.',
  linkInvalidFinished: 'Деякі завершені набори в посиланні пропущено.',
  linkInvalidNumber: 'Деякі числа в посиланні некоректні, їх пропущено.',
  linkInvalidCurrency: 'Валюту з посилання пропущено.',
  linkInvalidRegion: 'Регіон із посилання пропущено.',
  linkInvalidStep: 'Крок у посиланні некоректний, його пропущено.',
  linkInvalidApproval: 'Посилання на погодження пропущено.',
  linkChoicesDropped: 'Деяких виборів із посилання немає в цій версії каталогу, тож їх вилучено.',
  linkPricesChanged: 'У новішій версії каталогу ціни могли змінитися.',
  linkSwitchFailed: 'Не вдалося відкрити найновішу версію. Ваш вибір збережено.',
  linkPinnedGone: 'Версія з посилання більше недоступна. Показано поточну версію.',
  linkNewerVersion: 'Опубліковано новішу версію цього каталогу.',
  linkSwitchNewest: 'Перейти на найновішу версію',
  stepOf: 'Крок {n} із {total}',
  stepsLeft: 'Попередні кроки',
  stepsRight: 'Наступні кроки',
  exclServices: 'без послуг',
  noPriceYet: 'Ціни ще немає',
}

const byLang: Record<Lang, Strings> = { en, uk }

export function strings(lang: Lang): Strings {
  return byLang[lang]
}

/** `{name}` placeholders. */
export function fill(template: string, values: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ''))
}

interface Sentence {
  sentence: string
  next: string
}

// The codes a buyer can meet while pricing or sending a request: the storefront's wording (apps/storefront/src/api/messages.ts),
// kept here because the client's table words some of them for developers. Anything else falls back to the client's table.
const BUYER: Record<string, { en: Sentence; uk: Sentence }> = {
  KEY_REQUIRED: { en: { sentence: 'An API key is required to use this catalog.', next: 'Tell the store owner.' }, uk: { sentence: 'Для використання цього каталогу потрібен ключ API.', next: 'Повідомте власника магазину.' } },
  KEY_INVALID: { en: { sentence: 'The store API key is not valid.', next: 'Tell the store owner.' }, uk: { sentence: 'Ключ API магазину недійсний.', next: 'Повідомте власника магазину.' } },
  KEY_REVOKED: { en: { sentence: 'The store API key has been revoked.', next: 'Tell the store owner.' }, uk: { sentence: 'Ключ API магазину відкликано.', next: 'Повідомте власника магазину.' } },
  KEY_EXPIRED: { en: { sentence: 'The store API key has expired.', next: 'Tell the store owner.' }, uk: { sentence: 'Термін дії ключа API магазину вичерпано.', next: 'Повідомте власника магазину.' } },
  KEY_KIND_NOT_ALLOWED: { en: { sentence: 'This API key cannot be used for this request.', next: 'Tell the store owner.' }, uk: { sentence: 'Цей ключ API не можна використати для цього запиту.', next: 'Повідомте власника магазину.' } },
  UNAUTHENTICATED: { en: { sentence: 'This store does not accept quote requests from this page.', next: 'Tell the store owner.' }, uk: { sentence: 'Цей магазин не приймає запити з цієї сторінки.', next: 'Повідомте власника магазину.' } },
  CATALOG_NOT_RELEASED: { en: { sentence: 'This catalog is not open for public quote requests yet.', next: 'Contact the seller directly.' }, uk: { sentence: 'Цей каталог ще не відкрито для публічних запитів на комерційну пропозицію.', next: 'Зверніться до продавця напряму.' } },
  QUOTE_REQUEST_DAILY_LIMIT_REACHED: { en: { sentence: 'The store has reached its daily limit for quote requests.', next: 'Contact the seller directly.' }, uk: { sentence: 'Магазин досяг денного ліміту запитів на комерційну пропозицію.', next: 'Зверніться до продавця напряму.' } },
  CONFIGURATION_NOT_QUOTABLE: { en: { sentence: 'The configuration is not complete or not valid.', next: 'Answer the questions that are still open.' }, uk: { sentence: 'Конфігурація неповна або некоректна.', next: 'Дайте відповідь на запитання, що лишилися.' } },
  PAYLOAD_TOO_LARGE: { en: { sentence: 'This request is too large to send.', next: 'Remove some choices.' }, uk: { sentence: 'Цей запит завеликий для надсилання.', next: 'Видаліть деякі варіанти.' } },
  TEXT_NOT_SUPPORTED: { en: { sentence: 'Your name or comment contains characters that cannot be accepted.', next: 'Use plain letters and digits.' }, uk: { sentence: 'Імʼя або коментар містять символи, які неможливо прийняти.', next: 'Використовуйте звичайні літери та цифри.' } },
  PLAN_QUOTE_LIMIT_REACHED: { en: { sentence: 'This store cannot take more quote requests right now.', next: 'Contact the seller directly.' }, uk: { sentence: 'Цей магазин наразі не може приймати нові запити.', next: 'Зверніться до продавця напряму.' } },
  QUOTE_REQUEST_CLOSED: { en: { sentence: 'This quote request has already been handled.', next: 'Start a new request if needed.' }, uk: { sentence: 'Цей запит на комерційну пропозицію вже оброблено.', next: 'За потреби надішліть новий запит.' } },
  QUOTE_ERASED: { en: { sentence: 'The buyer data of this quote was erased, so it takes no link and no revision.', next: 'Contact the seller if you need a new quote.' }, uk: { sentence: 'Дані покупця в цій пропозиції видалено, тому для неї не можна створити посилання чи нову редакцію.', next: 'Якщо потрібна нова пропозиція, зверніться до продавця.' } },
  QUOTE_RESPONSE_INVALID: { en: { sentence: 'The answer to this request is no longer valid.', next: 'Contact the seller for an updated quote.' }, uk: { sentence: 'Відповідь на цей запит більше недійсна.', next: 'Зверніться до продавця за оновленою пропозицією.' } },
  MALFORMED_REQUEST: { en: { sentence: 'The request was not understood.', next: 'Check the contact details and try again.' }, uk: { sentence: 'Запит не вдалося розпізнати.', next: 'Перевірте контактні дані та повторіть спробу.' } },
  RATE_LIMITED: { en: { sentence: 'Too many requests right now.', next: 'Wait a moment and try again.' }, uk: { sentence: 'Перевищено ліміт запитів.', next: 'Зачекайте мить і повторіть спробу.' } },
  NETWORK: { en: { sentence: 'Could not reach the server.', next: 'Check your connection and try again.' }, uk: { sentence: 'Не вдалося підключитися до сервера.', next: 'Перевірте зʼєднання та повторіть спробу.' } },
  SERVICE_UNAVAILABLE: { en: { sentence: 'The quote service is temporarily unavailable.', next: 'Try again later. Nothing was sent.' }, uk: { sentence: 'Сервіс комерційних пропозицій тимчасово недоступний.', next: 'Спробуйте пізніше. Нічого не надіслано.' } },
  INTERNAL: { en: { sentence: 'Something went wrong on our side.', next: 'Try again in a moment. Nothing was sent.' }, uk: { sentence: 'Виникла внутрішня помилка.', next: 'Зачекайте мить і повторіть спробу. Нічого не надіслано.' } },
}

/** The sentence and the next step for an error code, in the buyer's language. Never the raw code or the server's text. */
export function errorSentence(code: string, lang: Lang): string {
  const own = BUYER[code]?.[lang]
  const m = own ?? (lang === 'uk' ? messageForUk(code) : messageFor(code))
  return `${m.sentence} ${m.next}`
}

const RECURRING: Record<string, readonly [string, string]> = {
  day: ['Every day', 'Щодня'],
  week: ['Every week', 'Щотижня'],
  month: ['Every month', 'Щомісяця'],
  quarter: ['Every quarter', 'Щокварталу'],
  year: ['Every year', 'Щороку'],
}
export function recurringLabel(period: string, lang: Lang): string {
  const p = RECURRING[period]
  return p ? p[lang === 'uk' ? 1 : 0] : lang === 'uk' ? 'Регулярно' : 'Recurring'
}

export const BUYER_ERROR_CODES: readonly string[] = Object.keys(BUYER)

const LINK_NOTICE_KEYS: Record<LinkNoticeCode, keyof Strings> = {
  invalid_version: 'linkInvalidVersion',
  invalid_selection: 'linkInvalidSelection',
  invalid_finished: 'linkInvalidFinished',
  invalid_number: 'linkInvalidNumber',
  invalid_currency: 'linkInvalidCurrency',
  invalid_region: 'linkInvalidRegion',
  invalid_step: 'linkInvalidStep',
  invalid_approval: 'linkInvalidApproval',
}

export function linkNoticeText(code: LinkNoticeCode, lang: Lang): string {
  return byLang[lang][LINK_NOTICE_KEYS[code]]
}

/** How many options a question with several answers takes. */
export function limitsText(min: number, max: number | null, lang: Lang): string {
  if (min === max) return lang === 'uk' ? `Виберіть рівно ${min}.` : `Choose exactly ${min}.`
  return lang === 'uk' ? `Виберіть від ${min}${max !== null ? ` до ${max}` : ''}.` : `Choose ${min}${max !== null ? ` to ${max}` : ''}.`
}

export const finishedText = (name: string, lang: Lang): string => (lang === 'uk' ? `Вибір «${name}» завершено` : `I have finished choosing ${name.toLowerCase()}`)

export function textLimitText(max: number, allowed: string, fallback: string | null | undefined, lang: Lang): string {
  if (lang === 'uk') return `До ${max} символів (${allowed}).${fallback ? ` Якщо залишити порожнім, буде використано «${fallback}».` : ''}`
  return `Up to ${max} characters (${allowed}).${fallback ? ` If you leave it empty, “${fallback}” is used.` : ''}`
}
