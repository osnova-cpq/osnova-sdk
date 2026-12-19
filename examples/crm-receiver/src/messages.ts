// SPDX-License-Identifier: Apache-2.0
import type { Lang } from './env';

export const MESSAGES: Record<Lang, Record<string, string>> = {
  en: {
    requestCreated: 'New quote request',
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

export const KEYCRM_COMMENTS: Record<Lang, { quote: string; revises: string; validUntil: string; address: string; quantity: string; link: string }> = {
  en: { quote: 'Osnova quote', revises: 'revises', validUntil: 'valid until', address: 'Address', quantity: 'Quantity', link: 'Admin UI' },
  uk: { quote: 'Пропозиція Osnova', revises: 'замінює', validUntil: 'діє до', address: 'Адреса', quantity: 'Кількість', link: 'Адмін-панель' },
};
