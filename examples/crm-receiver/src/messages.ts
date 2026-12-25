// SPDX-License-Identifier: Apache-2.0
import type { Lang } from './env';

export const MESSAGES: Record<Lang, Record<string, string>> = {
  en: {
    requestCreated: 'New quote request',
    overAllowance: 'The daily allowance of requests is passed: later requests today send no message. See Requests.',
    quoteAccepted: 'The buyer accepted the quote',
    quoteChanges: 'The buyer asked for changes to the quote',
    approvalRequested: 'Approval requested',
    catalog: 'Catalog',
    total: 'Total',
    quote: 'Quote',
    customer: 'Customer',
    buyer: 'Buyer',
    comment: 'Comment',
    needs: 'Needs',
    expires: 'Expires',
    open: 'Open in Osnova',
    digest: 'Quotes to call about today',
    opens: 'Opens',
    lastOpen: 'last',
    neverOpened: 'Not opened yet',
    andMore: 'More quotes',
  },
  uk: {
    requestCreated: 'Новий запит на пропозицію',
    overAllowance: 'Денну норму запитів перевищено: наступні запити сьогодні не надсилають повідомлень. Дивіться «Запити».',
    quoteAccepted: 'Покупець прийняв пропозицію',
    quoteChanges: 'Покупець просить змінити пропозицію',
    approvalRequested: 'Потрібне погодження',
    catalog: 'Каталог',
    total: 'Сума',
    quote: 'Пропозиція',
    customer: 'Клієнт',
    buyer: 'Покупець',
    comment: 'Коментар',
    needs: 'Погоджує',
    expires: 'Діє до',
    open: 'Відкрити в Osnova',
    digest: 'Кому зателефонувати сьогодні',
    opens: 'Відкриттів',
    lastOpen: 'останнє',
    neverOpened: 'Ще не відкривали',
    andMore: 'Ще пропозицій',
  },
};

export const KEYCRM_COMMENTS: Record<Lang, { quote: string; revises: string; validUntil: string; address: string; quantity: string; link: string; vat: string; vatIncluded: string }> = {
  en: { quote: 'Osnova quote', revises: 'revises', validUntil: 'valid until', address: 'Address', quantity: 'Quantity', link: 'Admin UI', vat: 'VAT', vatIncluded: 'Prices include VAT' },
  uk: { quote: 'Пропозиція Osnova', revises: 'замінює', validUntil: 'діє до', address: 'Адреса', quantity: 'Кількість', link: 'Адмін-панель', vat: 'ПДВ', vatIncluded: 'Ціни з ПДВ, у тому числі ПДВ' },
};

export const CRM_COMMENTS = KEYCRM_COMMENTS;
