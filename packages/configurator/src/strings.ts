// The element's sentences, English and Ukrainian (rule 277). Interface words only: every availability reason, price and
// refusal comes from the engine; here they are only worded. Error sentences follow the storefront's table (rule 58): a plain
// sentence plus what to do next, never a raw code, field path or server text.
import { messageFor } from '@osnova-cpq/client'
import { messageForUk } from '@osnova-cpq/client/locales/uk'

export type Lang = 'en' | 'uk'

export interface Strings {
  loading: string
  loadFailed: string
  steps: string
  back: string
  next: string
  review: string
  reviewTitle: string
  reviewHelp: string
  optional: string
  chooseOne: string
  price: string
  total: string
  calculating: string
  makeRemainingChoices: string
  currency: string
  region: string
  missingTitle: string
  conflictTitle: string
  conflictList: string
  conflictNone: string
  goTo: string
  numberRange: string
  numberRangeStep: string
  dateReal: string
  timeReal: string
  numberDigits: string
  numberDigitsScale: string
  textCount: string
  picture: string
  pictureFailed: string
  views: string
  drawing: string
  drawingPending: string
  drawingIncomplete: string
  drawingInvalid: string
  drawingAbsent: string
  drawingFailed: string
  reasonExcludedBy: string
  reasonRequiredBy: string
  reasonNoCompatible: string
  reasonMax: string
  reasonOther: string
  requestQuote: string
  copyLink: string
  linkCopied: string
  quoteTitle: string
  quoteIncomplete: string
  yourName: string
  yourPhone: string
  yourEmail: string
  contactHint: string
  yourComment: string
  quantity: string
  quantityProblem: string
  nameProblem: string
  contactProblem: string
  send: string
  sending: string
  cancel: string
  sentTitle: string
  sentBody: string
  newRequest: string
  keyNotPublishable: string
  missingCatalog: string
  missingApi: string
  unblockAction: string
  unblockChecking: string
  unblockIntro: string
  unblockChange: string
  unblockSet: string
  unblockClear: string
  unblockTotal: string
  unblockApply: string
  unblockByNumber: string
  unblockUnavailable: string
  unblockFailed: string
}

const en: Strings = {
  loading: 'Loading the configurator…',
  loadFailed: 'The configurator could not be loaded.',
  steps: 'Configuration steps',
  back: 'Back',
  next: 'Next',
  review: 'Review',
  reviewTitle: 'Review',
  reviewHelp: 'Check your configuration, then request a quote.',
  optional: 'optional',
  chooseOne: 'Choose…',
  price: 'Price',
  total: 'Total',
  calculating: 'Calculating…',
  makeRemainingChoices: 'Make the remaining choices to see the price.',
  currency: 'Currency',
  region: 'Region',
  missingTitle: 'Still to answer',
  conflictTitle: 'These choices cannot go together',
  conflictList: 'These choices cannot go together: {names}.',
  conflictNone: 'This catalog has no valid configuration at all.',
  goTo: 'Go to {name}',
  numberRange: 'From {min} to {max}{unit}.',
  numberRangeStep: 'From {min} to {max}{unit}, in steps of {step}.',
  dateReal: 'Enter a real date.',
  timeReal: 'Enter a time such as 14:30.',
  numberDigits: 'Enter digits only.',
  numberDigitsScale: 'Enter a number with at most {scale} digits after the decimal mark.',
  textCount: '{n} of {max} characters',
  picture: 'Picture',
  pictureFailed: 'The picture could not be shown.',
  views: 'Views',
  drawing: 'Drawing',
  drawingPending: 'The drawing appears once the configuration is complete.',
  drawingIncomplete: 'Answer the remaining questions to see the drawing.',
  drawingInvalid: 'This combination of choices cannot be drawn. Change a choice to see the drawing.',
  drawingAbsent: 'This view is not part of the drawing for the current choices.',
  drawingFailed: 'The drawing could not be shown.',
  reasonExcludedBy: 'Not available with {name}.',
  reasonRequiredBy: 'Required by {name}.',
  reasonNoCompatible: 'Not available with your other choices.',
  reasonMax: 'You cannot choose more.',
  reasonOther: 'Not available with your answers.',
  requestQuote: 'Request a quote',
  copyLink: 'Copy link',
  linkCopied: 'Link copied.',
  quoteTitle: 'Request a quote',
  quoteIncomplete: 'Complete the configuration to request a quote.',
  yourName: 'Your name',
  yourPhone: 'Phone',
  yourEmail: 'Email',
  contactHint: 'Give a phone number or an email so the seller can reach you.',
  yourComment: 'Comment (optional)',
  quantity: 'Quantity',
  quantityProblem: 'Enter a whole number from 1 to 1,000,000,000.',
  nameProblem: 'Enter your name.',
  contactProblem: 'Enter a phone number or an email.',
  send: 'Send request',
  sending: 'Sending your request…',
  cancel: 'Cancel',
  sentTitle: 'Your request was sent',
  sentBody: 'The seller will contact you. Your request number is {id}.',
  newRequest: 'Start a new request',
  keyNotPublishable: 'This page uses a key that must not be used in a browser. Use a publishable key (osn_pk_…).',
  missingCatalog: 'The catalog attribute is missing.',
  missingApi: 'The api attribute is missing.',
  unblockAction: 'How to choose this?',
  unblockChecking: 'Checking…',
  unblockIntro: 'To choose this option:',
  unblockChange: 'change {question} to {option}',
  unblockSet: 'choose {option} for {question}',
  unblockClear: 'clear {question}',
  unblockTotal: 'New total: {amount}',
  unblockApply: 'Apply',
  unblockByNumber: 'To choose this option, change {name}.',
  unblockUnavailable: 'Could not find a valid combination with this option.',
  unblockFailed: 'Could not check this option right now. Try again.',
}

const uk: Strings = {
  loading: 'Завантаження конфігуратора…',
  loadFailed: 'Не вдалося завантажити конфігуратор.',
  steps: 'Кроки конфігурації',
  back: 'Назад',
  next: 'Далі',
  review: 'Перевірка',
  reviewTitle: 'Перевірка',
  reviewHelp: 'Перевірте конфігурацію, а потім надішліть запит на комерційну пропозицію.',
  optional: 'необовʼязково',
  chooseOne: 'Виберіть…',
  price: 'Ціна',
  total: 'Разом',
  calculating: 'Розрахунок…',
  makeRemainingChoices: 'Зробіть решту виборів, щоб побачити ціну.',
  currency: 'Валюта',
  region: 'Регіон',
  missingTitle: 'Ще потрібно відповісти',
  conflictTitle: 'Ці варіанти є несумісними',
  conflictList: 'Ці варіанти є несумісними: {names}.',
  conflictNone: 'У цьому каталозі немає жодної допустимої конфігурації.',
  goTo: 'Перейти до «{name}»',
  numberRange: 'Від {min} до {max}{unit}.',
  numberRangeStep: 'Від {min} до {max}{unit}, із кроком {step}.',
  dateReal: 'Вкажіть дійсну дату.',
  timeReal: 'Введіть час, наприклад, 14:30.',
  numberDigits: 'Вводьте лише цифри.',
  numberDigitsScale: 'Введіть число; знаків після коми — не більше {scale}.',
  textCount: '{n} із {max} символів',
  picture: 'Зображення',
  pictureFailed: 'Не вдалося показати зображення.',
  views: 'Ракурси',
  drawing: 'Креслення',
  drawingPending: 'Креслення з’явиться, коли конфігурацію буде завершено.',
  drawingIncomplete: 'Дайте відповідь на решту питань, щоб побачити креслення.',
  drawingInvalid: 'Цю комбінацію вибору не можна накреслити. Змініть вибір, щоб побачити креслення.',
  drawingAbsent: 'Цього виду немає на кресленні за поточного вибору.',
  drawingFailed: 'Не вдалося показати креслення.',
  reasonExcludedBy: 'Недоступно разом із «{name}».',
  reasonRequiredBy: 'Потрібно для «{name}».',
  reasonNoCompatible: 'Недоступно за ваших інших виборів.',
  reasonMax: 'Більше вибрати не можна.',
  reasonOther: 'Недоступно за ваших відповідей.',
  requestQuote: 'Запросити комерційну пропозицію',
  copyLink: 'Скопіювати посилання',
  linkCopied: 'Посилання скопійовано.',
  quoteTitle: 'Запит комерційної пропозиції',
  quoteIncomplete: 'Завершіть конфігурацію, щоб запросити комерційну пропозицію.',
  yourName: 'Ваше імʼя',
  yourPhone: 'Телефон',
  yourEmail: 'Електронна пошта',
  contactHint: 'Вкажіть телефон або електронну пошту, щоб продавець міг із вами зв’язатися.',
  yourComment: 'Коментар (необовʼязково)',
  quantity: 'Кількість',
  quantityProblem: 'Введіть ціле число від 1 до 1 000 000 000.',
  nameProblem: 'Введіть ваше імʼя.',
  contactProblem: 'Вкажіть телефон або електронну пошту.',
  send: 'Надіслати запит',
  sending: 'Надсилання запиту…',
  cancel: 'Скасувати',
  sentTitle: 'Ваш запит надіслано',
  sentBody: 'Продавець звʼяжеться з вами. Номер вашого запиту: {id}.',
  newRequest: 'Новий запит',
  keyNotPublishable: 'Ця сторінка використовує ключ, який не можна застосовувати в браузері. Використайте публічний ключ (osn_pk_…).',
  missingCatalog: 'Не вказано атрибут catalog.',
  missingApi: 'Не вказано атрибут api.',
  unblockAction: 'Як вибрати цей варіант?',
  unblockChecking: 'Перевірка…',
  unblockIntro: 'Щоб вибрати цей варіант:',
  unblockChange: 'змінити «{question}» на «{option}»',
  unblockSet: 'вибрати «{option}» для «{question}»',
  unblockClear: 'скинути «{question}»',
  unblockTotal: 'Нова сума: {amount}',
  unblockApply: 'Застосувати',
  unblockByNumber: 'Щоб вибрати цей варіант, змініть «{name}».',
  unblockUnavailable: 'Не вдалося знайти сумісну комбінацію з цим варіантом.',
  unblockFailed: 'Не вдалося перевірити цей варіант. Повторіть спробу.',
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
  QUOTE_REQUEST_DAILY_LIMIT_REACHED: { en: { sentence: 'The store has reached its daily limit for quote requests.', next: 'Try again tomorrow.' }, uk: { sentence: 'Магазин досяг денного ліміту запитів на комерційну пропозицію.', next: 'Повторіть спробу завтра.' } },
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

export const BUYER_ERROR_CODES: readonly string[] = Object.keys(BUYER)
