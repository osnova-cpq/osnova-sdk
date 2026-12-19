import { describe, expect, it } from 'vitest';
import {
  buildPreviewBatchItem,
  compareExampleOutcome,
  parseIsoDateDays,
  parseScaledInteger,
  parseTimeMinutes,
  type CatalogDocumentLike,
} from '../src/examplesCompare';

const DOC: CatalogDocumentLike = {
  regions: [{ code: 'UA' }],
  currencies: [{ code: 'UAH' }],
  features: [
    {
      idx: 0,
      code: 'frame',
      kind: 'single_choice',
      options: [
        { idx: 0, code: 'oak' },
        { idx: 1, code: 'steel' },
      ],
    },
    {
      idx: 1,
      code: 'armrests',
      kind: 'boolean',
      options: [
        { idx: 2, code: 'off' },
        { idx: 3, code: 'on' },
      ],
    },
  ],
  numbers: [
    { idx: 0, code: 'width', scale: 0 },
    { idx: 1, code: 'delivery_date', display: 'date' },
  ],
  texts: [{ idx: 0, code: 'note' }],
};

describe('examplesCompare (Feature 071)', () => {
  it('parses scaled integers, ISO dates, and HH:MM times without floats', () => {
    expect(parseScaledInteger('1200', 0)).toBe(1200);
    expect(parseScaledInteger('12.5', 2)).toBe(1250);
    expect(parseScaledInteger('12.505', 2)).toBeNull();
    expect(parseIsoDateDays('2026-01-01')).toBe(20454);
    expect(parseIsoDateDays('2026-02-30')).toBeNull();
    expect(parseTimeMinutes('09:30')).toBe(570);
    expect(parseTimeMinutes('25:00')).toBeNull();
  });

  it('builds a dense preview batch request and maps boolean true/false to [off, on]', () => {
    const built = buildPreviewBatchItem(DOC, {
      name: 'Standard',
      region: 'UA',
      currency: 'UAH',
      quantity: 2,
      answers: [
        { question: 'frame', option: 'oak' },
        { question: 'armrests', option: 'true' },
      ],
      numbers: [{ question: 'width', value: '1200' }],
      texts: [{ question: 'note', value: 'Hi' }],
      expected_complete: true,
      expected_total_minor: 50000,
    });
    expect(built.ok).toBe(true);
    if (built.ok) {
      expect(built.request.selections).toEqual([[0, 0], [1, 3]]);
      expect(built.request.numbers).toEqual([[0, 1200]]);
      expect(built.request.texts).toEqual([[0, 'Hi']]);
      expect(built.request.quantity).toBe(2);
    }
  });

  it('supports real CatalogDocument shape with top-level options array', () => {
    const built = buildPreviewBatchItem(
      {
        regions: [{ code: 'UA' }],
        currencies: [{ code: 'UAH' }],
        features: [{ idx: 0, code: 'model', kind: 'single_choice' }],
        options: [
          { idx: 0, feature_idx: 0, code: 'classic' },
          { idx: 1, feature_idx: 0, code: 'office' },
        ],
      },
      {
        name: 'Office',
        region: 'UA',
        currency: 'UAH',
        quantity: 1,
        answers: [{ question: 'model', option: 'office' }],
        expected_complete: true,
      },
    );
    expect(built.ok).toBe(true);
    if (built.ok) {
      expect(built.request.selections).toEqual([[0, 1]]);
    }
  });

  it('returns EXAMPLE_UNKNOWN_CODE when a question or option code no longer exists', () => {
    const built = buildPreviewBatchItem(DOC, {
      name: 'Stale',
      region: 'UA',
      currency: 'UAH',
      quantity: 1,
      answers: [{ question: 'frame', option: 'titanium' }],
      expected_complete: true,
    });
    expect(built.ok).toBe(false);
    if (!built.ok) {
      expect(built.problem.code).toBe('EXAMPLE_UNKNOWN_CODE');
      expect(built.problem.item).toBe('Stale');
    }
  });

  it('passes when solver output matches expected_complete and expected_total_minor', () => {
    const res = compareExampleOutcome(
      {
        name: 'Oak chair',
        region: 'UA',
        currency: 'UAH',
        quantity: 1,
        answers: [],
        expected_complete: true,
        expected_total_minor: 450000,
      },
      { v: 1, complete: true, price: { total: 450000 } },
    );
    expect(res.passed).toBe(true);
    expect(res.problems).toEqual([]);
  });

  it('emits EXAMPLE_PRICE_MISMATCH when total differs', () => {
    const res = compareExampleOutcome(
      {
        name: 'Oak chair',
        region: 'UA',
        currency: 'UAH',
        quantity: 1,
        answers: [],
        expected_complete: true,
        expected_total_minor: 450000,
      },
      { v: 1, complete: true, price: { total: 490000 } },
    );
    expect(res.passed).toBe(false);
    expect(res.problems.map((p) => p.code)).toEqual(['EXAMPLE_PRICE_MISMATCH']);
  });

  it('emits EXAMPLE_INCOMPLETE, EXAMPLE_UNEXPECTED_COMPLETE, and EXAMPLE_REASON_MISMATCH', () => {
    const inc = compareExampleOutcome(
      { name: 'Inc', region: 'UA', currency: 'UAH', quantity: 1, answers: [], expected_complete: true },
      { v: 1, error: 'CONFLICT' },
    );
    expect(inc.problems.map((p) => p.code)).toEqual(['EXAMPLE_INCOMPLETE']);

    const unexp = compareExampleOutcome(
      {
        name: 'Forbidden combo',
        region: 'UA',
        currency: 'UAH',
        quantity: 1,
        answers: [],
        expected_complete: false,
        expected_reason_codes: ['CONFLICT'],
      },
      { v: 1, complete: true, price: { total: 100 } },
    );
    expect(unexp.problems.map((p) => p.code)).toEqual(['EXAMPLE_UNEXPECTED_COMPLETE', 'EXAMPLE_REASON_MISMATCH']);
  });
});
