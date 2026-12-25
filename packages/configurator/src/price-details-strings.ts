// Sentences for the lazy `price-details.js` bundle (rule 277): order charges (A1) and price breakdown/trace (A2).
// Exact storefront wording (OrderChargesNote.tsx, PricePanel.tsx, wizard/strings.ts, i18n/nouns.ts).
export type Lang = 'en' | 'uk'

export interface PriceDetailsStrings {
  orderLine: string
  quoteMayInclude: string
  quoteTotal: string
  priceLines: string
  item: string
  amount: string
  slab: string
  range: string
  withinIncluded: string
  includedExtra: string
  basedOn: string
  valuesTitle: string
  traceToggle: string
  tracePending: string
  traceSubtotal: string
  traceAdjustment: string
  traceCauseAlways: string
  traceCauseRegion: string
  tracePercent: string
  traceTruncated: string
  traceFloored: string
  traceTotalLabel: string
}

const en: PriceDetailsStrings = {
  orderLine: 'Order line',
  quoteMayInclude: 'The quote may also include',
  quoteTotal: 'Total in the quote',
  priceLines: 'Price lines',
  item: 'Item',
  amount: 'Amount',
  slab: 'Volume band {band} prices every unit.',
  range: 'Graduated price, up to band {band}.',
  withinIncluded: 'Within the {included} included.',
  includedExtra: '{included} included, {extra} more in {blocks}.',
  basedOn: '{base} Based on {what}.',
  valuesTitle: 'Calculated from your answers',
  traceToggle: 'How is this price made?',
  tracePending: 'Loading price breakdown…',
  traceSubtotal: 'Subtotal',
  traceAdjustment: 'Adjustment',
  traceCauseAlways: 'Always',
  traceCauseRegion: 'Region: {region}',
  tracePercent: '{pct} of {base} = {amount}',
  traceTruncated: 'Showing the first 256 steps.',
  traceFloored: 'Floored at zero.',
  traceTotalLabel: 'Total',
}

const uk: PriceDetailsStrings = {
  orderLine: 'Рядок замовлення',
  quoteMayInclude: 'У пропозиції також можуть бути',
  quoteTotal: 'Разом у пропозиції',
  priceLines: 'Рядки ціни',
  item: 'Позиція',
  amount: 'Сума',
  slab: 'Діапазон обсягу {band}: така ціна діє для кожної одиниці.',
  range: 'Ступінчаста ціна, до діапазону {band}.',
  withinIncluded: 'У межах {included} включених.',
  includedExtra: 'Включено {included}, ще {extra} у {blocks}.',
  basedOn: '{base} Враховано {what}.',
  valuesTitle: 'Розраховано за вашими відповідями',
  traceToggle: 'Як складається ця ціна?',
  tracePending: 'Завантаження деталізації ціни…',
  traceSubtotal: 'Проміжний підсумок',
  traceAdjustment: 'Коригування',
  traceCauseAlways: 'Завжди',
  traceCauseRegion: 'Регіон: {region}',
  tracePercent: '{pct} від {base} = {amount}',
  traceTruncated: 'Показано перші 256 кроків.',
  traceFloored: 'Нижня межа — нуль.',
  traceTotalLabel: 'Разом',
}

const ukRules = new Intl.PluralRules('uk')
function plural(n: number, lang: Lang, enForms: readonly [string, string], ukForms: readonly [string, string, string, string]): string {
  if (lang === 'uk') {
    const c = ukRules.select(n)
    const tpl = c === 'one' ? ukForms[0] : c === 'few' ? ukForms[1] : c === 'many' ? ukForms[2] : ukForms[3]
    return tpl.replace('{n}', String(n))
  }
  return (n === 1 ? enForms[0] : enForms[1]).replace('{n}', String(n))
}

export const daysAheadText = (n: number, lang: Lang): string =>
  plural(n, lang, ['{n} day ahead', '{n} days ahead'], ['{n} день наперед', '{n} дні наперед', '{n} днів наперед', '{n} дня наперед'])

export const billedBlocksText = (n: number, lang: Lang): string =>
  plural(n, lang, ['{n} billed block', '{n} billed blocks'], ['{n} оплачуваному блоці', '{n} оплачуваних блоках', '{n} оплачуваних блоках', '{n} оплачуваного блоку'])

export const traceSumText = (count: number, amount: string, lang: Lang): string => {
  const s = plural(
    count,
    lang,
    ['Sum of {n} items = {amount}', 'Sum of {n} items = {amount}'],
    ['Сума за {n} позицію = {amount}', 'Сума за {n} позиції = {amount}', 'Сума за {n} позицій = {amount}', 'Сума за {n} позиції = {amount}'],
  )
  return s.replace('{amount}', amount)
}

export const priceDetailsStrings = (lang: Lang): PriceDetailsStrings => (lang === 'uk' ? uk : en)
export const fillPd = (template: string, values: Record<string, string | number> = {}): string =>
  template.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ''))
