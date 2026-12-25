// Sentences for the lazy `unblock.js` bundle (rule 277): kept apart from strings.ts so the main file stays under budget.
export type Lang = 'en' | 'uk'

export interface UnblockStrings {
  checking: string
  intro: string
  change: string
  set: string
  clear: string
  total: string
  apply: string
  cancel: string
  byNumber: string
  unavailable: string
  failed: string
}

const en: UnblockStrings = {
  checking: 'Checking…',
  intro: 'To choose this option:',
  change: 'change {question} to {option}',
  set: 'choose {option} for {question}',
  clear: 'clear {question}',
  total: 'New total: {amount}',
  apply: 'Apply',
  cancel: 'Cancel',
  byNumber: 'To choose this option, change {name}.',
  unavailable: 'Could not find a valid combination with this option.',
  failed: 'Could not check this option right now. Try again.',
}

const uk: UnblockStrings = {
  checking: 'Перевірка…',
  intro: 'Щоб вибрати цей варіант:',
  change: 'змінити «{question}» на «{option}»',
  set: 'вибрати «{option}» для «{question}»',
  clear: 'скинути «{question}»',
  total: 'Нова сума: {amount}',
  apply: 'Застосувати',
  cancel: 'Скасувати',
  byNumber: 'Щоб вибрати цей варіант, змініть «{name}».',
  unavailable: 'Не вдалося знайти сумісну комбінацію з цим варіантом.',
  failed: 'Не вдалося перевірити цей варіант. Повторіть спробу.',
}

export const unblockStrings = (lang: Lang): UnblockStrings => (lang === 'uk' ? uk : en)
export const sub = (template: string, values: Record<string, string | number> = {}): string =>
  template.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ''))
