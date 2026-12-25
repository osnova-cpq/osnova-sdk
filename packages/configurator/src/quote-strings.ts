// Sentences for the lazy `quote.js` bundle (rule 277): kept apart from strings.ts so core stays under 40 KB.
export type Lang = 'en' | 'uk'

export interface QuoteStrings {
  quoteTitle: string
  yourName: string
  yourPhone: string
  yourEmail: string
  contactHint: string
  yourComment: string
  nameProblem: string
  contactProblem: string
  send: string
  sending: string
  sentTitle: string
  sentBody: string
  newRequest: string
}

const en: QuoteStrings = {
  quoteTitle: 'Request a quote',
  yourName: 'Your name',
  yourPhone: 'Phone',
  yourEmail: 'Email',
  contactHint: 'Give a phone number or an email so the seller can reach you.',
  yourComment: 'Comment (optional)',
  nameProblem: 'Enter your name.',
  contactProblem: 'Enter a phone number or an email.',
  send: 'Send request',
  sending: 'Sending your request…',
  sentTitle: 'Your request was sent',
  sentBody: 'The seller will contact you. Your request number is {id}.',
  newRequest: 'Start a new request',
}

const uk: QuoteStrings = {
  quoteTitle: 'Запит комерційної пропозиції',
  yourName: 'Ваше імʼя',
  yourPhone: 'Телефон',
  yourEmail: 'Електронна пошта',
  contactHint: 'Вкажіть телефон або електронну пошту, щоб продавець міг із вами звʼязатися.',
  yourComment: 'Коментар (необовʼязково)',
  nameProblem: 'Введіть ваше імʼя.',
  contactProblem: 'Вкажіть телефон або електронну пошту.',
  send: 'Надіслати запит',
  sending: 'Надсилання запиту…',
  sentTitle: 'Ваш запит надіслано',
  sentBody: 'Продавець звʼяжеться з вами. Номер вашого запиту: {id}.',
  newRequest: 'Новий запит',
}

export const quoteStrings = (lang: Lang): QuoteStrings => (lang === 'uk' ? uk : en)
export const fillQ = (template: string, values: Record<string, string | number> = {}): string =>
  template.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ''))
