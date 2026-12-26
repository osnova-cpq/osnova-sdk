// The basket's sentences, English and Ukrainian (rule 277). Kept apart from strings.ts so that a page without `basket` loads none of
// them: only basket.js imports this file. Interface words only; every amount and every refusal comes from the engine.
export type Lang = 'en' | 'uk'

export interface BasketStrings {
  title: string
  empty: string
  incomplete: string
  label: string
  add: string
  save: string
  cancelEdit: string
  editing: string
  position: string
  edit: string
  remove: string
  amount: string
  subtotal: string
  orderTotal: string
  stopped: string
  full: string
  refused: string
  updatePosition: string
  addedConfirm: string
  openBasket: string
  basketButton: string
  namePlaceholder: string
  charsLeft: string
  fewer: string
  more: string
  editingBanner: string
  close: string
}

const en: BasketStrings = {
  title: 'Your basket',
  empty: 'Nothing here yet. Add this configuration to ask for several items in one quote.',
  incomplete: 'Complete the configuration to add it to the basket.',
  label: 'Name (optional)',
  add: 'Add to basket',
  save: 'Save changes',
  cancelEdit: 'Cancel',
  editing: 'Editing {name}. Change the answers, come back to Review and save.',
  position: 'Item {n}',
  edit: 'Edit',
  remove: 'Remove',
  amount: 'Amount',
  subtotal: 'Subtotal',
  orderTotal: 'Order total',
  stopped: 'The order total could not be worked out for these items. Change an item and try again.',
  full: 'A quote has at most 50 items.',
  refused: '{name}: ',
  updatePosition: 'Update position',
  addedConfirm: 'Added to basket.',
  openBasket: 'Open basket',
  basketButton: 'Basket',
  namePlaceholder: 'Name, e.g. Bedroom',
  charsLeft: '{n} characters left',
  fewer: 'Fewer of {name}',
  more: 'More of {name}',
  editingBanner: 'You are changing position {n}.',
  close: 'Close',
}

const uk: BasketStrings = {
  title: 'Ваш кошик',
  empty: 'Поки порожньо. Додайте цю конфігурацію, щоб запросити кілька позицій в одній пропозиції.',
  incomplete: 'Завершіть конфігурацію, щоб додати її до кошика.',
  label: 'Назва (необов’язково)',
  add: 'Додати до кошика',
  save: 'Зберегти зміни',
  cancelEdit: 'Скасувати',
  editing: 'Редагуєте: {name}. Змініть відповіді, поверніться до перегляду й збережіть.',
  position: 'Позиція {n}',
  edit: 'Змінити',
  remove: 'Видалити',
  amount: 'Сума',
  subtotal: 'Проміжна сума',
  orderTotal: 'Разом за замовлення',
  stopped: 'Не вдалося розрахувати підсумок замовлення для цих позицій. Змініть позицію й спробуйте ще раз.',
  full: 'Пропозиція містить щонайбільше 50 позицій.',
  refused: '{name}: ',
  updatePosition: 'Оновити позицію',
  addedConfirm: 'Додано до кошика.',
  openBasket: 'Відкрити кошик',
  basketButton: 'Кошик',
  namePlaceholder: 'Назва, напр. Спальня',
  charsLeft: 'Залишилось символів: {n}',
  fewer: 'Менше: {name}',
  more: 'Більше: {name}',
  editingBanner: 'Ви змінюєте позицію {n}.',
  close: 'Закрити',
}

export const basketStrings = (lang: Lang): BasketStrings => (lang === 'uk' ? uk : en)
export const sub = (text: string, values: Record<string, string | number>): string => text.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ''))

const ukPlurals = new Intl.PluralRules('uk')
/** Ukrainian/English plural forms for remaining unanswered questions. */
export function questionsLeftText(n: number, lang: Lang): string {
  if (lang === 'uk') {
    const c = ukPlurals.select(n)
    return c === 'many' ? `Лишилося ${n} запитань` : `Лишилося ${n} запитання`
  }
  return n === 1 ? '1 question left' : `${n} questions left`
}
