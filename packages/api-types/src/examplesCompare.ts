// Feature 071 (Feature 11): Shared pure comparison module for catalog control examples.
// Used by both Admin UI and apps/agent-api. Never computes prices or compatibility (rule 2):
// translates code-based examples to dense evaluation requests for the solver and compares
// the solver's actual output against the example's expected outcome.

export interface CatalogExampleAnswer {
  question: string;
  option?: string;
  options?: string[];
}

export interface CatalogExampleStringValue {
  question: string;
  value: string;
}

export interface CatalogExampleSpec {
  id?: string;
  name: string;
  region: string;
  currency: string;
  quantity: number;
  answers: CatalogExampleAnswer[];
  numbers?: CatalogExampleStringValue[];
  texts?: CatalogExampleStringValue[];
  finished?: string[];
  expected_complete: boolean;
  expected_total_minor?: number | null;
  expected_reason_codes?: string[];
}

export type ExampleProblemCode =
  | 'EXAMPLE_UNKNOWN_CODE'
  | 'EXAMPLE_INCOMPLETE'
  | 'EXAMPLE_UNEXPECTED_COMPLETE'
  | 'EXAMPLE_PRICE_MISMATCH'
  | 'EXAMPLE_REASON_MISMATCH';

export interface ExampleProblem {
  code: ExampleProblemCode;
  item: string;
  message: string;
  message_uk: string;
  params: Record<string, string>;
}

export interface ExampleComparisonResult {
  name: string;
  passed: boolean;
  actual_complete: boolean;
  actual_total_minor: number | null;
  actual_reason_codes: string[];
  problems: ExampleProblem[];
}

export interface CatalogDocumentLike {
  regions?: Array<{ code: string }>;
  currencies?: Array<{ code: string }>;
  features: Array<{
    idx: number;
    code: string;
    kind?: string;
    options?: Array<{ idx: number; code: string } | number>;
  }>;
  /** Top-level options array in CatalogDocument (GET /v1/catalog/{version}). */
  options?: Array<{
    idx: number;
    feature_idx: number;
    code: string;
  }>;
  numbers?: Array<{
    idx: number;
    code: string;
    scale?: number;
    display?: string;
  }>;
  texts?: Array<{
    idx: number;
    code: string;
  }>;
}

/** Integer-only decimal parser matching @osnova-cpq/client parseScaled (rule 8: never float). */
export function parseScaledInteger(raw: string, scale: number): number | null {
  const s = raw.trim();
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return null;
  const neg = m[1] === '-';
  const intPart = m[2]!;
  const fracPart = m[3] ?? '';
  if (fracPart.length > scale) return null;
  const digits = intPart + fracPart.padEnd(scale, '0');
  const num = Number(digits);
  if (!Number.isSafeInteger(num)) return null;
  return neg ? (num === 0 ? 0 : -num) : num;
}

/** Civil YYYY-MM-DD to days since 1970-01-01 (integer UTC arithmetic). */
export function parseIsoDateDays(raw: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return Math.floor(dt.getTime() / 86_400_000);
}

/** HH:MM to minutes since midnight. */
export function parseTimeMinutes(raw: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(raw.trim());
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

function unknownCodeProblem(exampleName: string, kind: string, code: string): ExampleProblem {
  return {
    code: 'EXAMPLE_UNKNOWN_CODE',
    item: exampleName,
    message: `Example "${exampleName}" references unknown ${kind} "${code}".`,
    message_uk: `Приклад «${exampleName}» посилається на невідомий код (${kind}): «${code}».`,
    params: { example: exampleName, kind, code },
  };
}

export interface PreviewBatchRequestItem {
  v: 1;
  context: { region: string; currency: string };
  selections: Array<[number, number]>;
  quantity: number;
  want: string[];
  numbers?: Array<[number, number]>;
  texts?: Array<[number, string]>;
  finished?: number[];
  today?: number;
}

export interface SolverReplyLike {
  v?: number;
  status?: string;
  error?: string;
  complete?: boolean;
  price?: { total?: number } | null;
  reasons?: Array<{ kind?: string; code?: string }>;
  why?: { entries?: Array<{ kind?: string; code?: string; reason?: string }> };
  number_errors?: Array<{ code?: string; kind?: string }>;
  text_errors?: Array<{ code?: string; kind?: string }>;
  missing?: unknown[] | { features?: unknown[]; numbers?: unknown[]; texts?: unknown[] };
  missing_numbers?: unknown[];
  missing_texts?: unknown[];
}

/**
 * Translates a code-based control example against the compiled catalog document into a dense
 * request body for `POST /v1/preview/batch`.
 */
export function buildPreviewBatchItem(
  doc: CatalogDocumentLike,
  ex: CatalogExampleSpec,
): { ok: true; request: PreviewBatchRequestItem } | { ok: false; problem: ExampleProblem } {
  const regions = doc.regions ?? [];
  if (regions.length > 0 && !regions.some((r) => r.code === ex.region)) {
    return { ok: false, problem: unknownCodeProblem(ex.name, 'region', ex.region) };
  }
  const currencies = doc.currencies ?? [];
  if (currencies.length > 0 && !currencies.some((c) => c.code === ex.currency)) {
    return { ok: false, problem: unknownCodeProblem(ex.name, 'currency', ex.currency) };
  }

  const featureByCode = new Map(doc.features.map((f) => [f.code, f]));
  const numberByCode = new Map((doc.numbers ?? []).map((n) => [n.code, n]));
  const textByCode = new Map((doc.texts ?? []).map((t) => [t.code, t]));

  const optionsForFeature = (feat: CatalogDocumentLike['features'][number]): Array<{ idx: number; code: string }> => {
    if (Array.isArray(doc.options) && doc.options.length > 0) {
      return doc.options.filter((o) => o.feature_idx === feat.idx).map((o) => ({ idx: o.idx, code: o.code }));
    }
    if (Array.isArray(feat.options)) {
      return feat.options.filter((o): o is { idx: number; code: string } => typeof o === 'object' && o !== null && 'code' in o);
    }
    return [];
  };

  const selections: Array<[number, number]> = [];
  for (const ans of ex.answers ?? []) {
    const feat = featureByCode.get(ans.question);
    if (!feat) return { ok: false, problem: unknownCodeProblem(ex.name, 'question', ans.question) };
    const featOptions = optionsForFeature(feat);
    const chosen: string[] = [];
    if (ans.option !== undefined) {
      if (feat.kind === 'boolean' && (ans.option === 'true' || ans.option === 'false') && featOptions.length === 2) {
        chosen.push(featOptions[ans.option === 'true' ? 1 : 0]!.code);
      } else {
        chosen.push(ans.option);
      }
    } else if (ans.options !== undefined) {
      chosen.push(...ans.options);
    }
    for (const optCode of chosen) {
      const opt = featOptions.find((o) => o.code === optCode);
      if (!opt) return { ok: false, problem: unknownCodeProblem(ex.name, `option of ${feat.code}`, optCode) };
      selections.push([feat.idx, opt.idx]);
    }
  }

  const numbers: Array<[number, number]> = [];
  for (const numAns of ex.numbers ?? []) {
    const nq = numberByCode.get(numAns.question);
    if (!nq) return { ok: false, problem: unknownCodeProblem(ex.name, 'number question', numAns.question) };
    let scaled: number | null;
    if (nq.display === 'date') {
      scaled = parseIsoDateDays(numAns.value);
    } else if (nq.display === 'time') {
      scaled = parseTimeMinutes(numAns.value);
    } else {
      scaled = parseScaledInteger(numAns.value, nq.scale ?? 0);
    }
    if (scaled === null) {
      return { ok: false, problem: unknownCodeProblem(ex.name, `number value of ${nq.code}`, numAns.value) };
    }
    numbers.push([nq.idx, scaled]);
  }

  const texts: Array<[number, string]> = [];
  for (const textAns of ex.texts ?? []) {
    const tq = textByCode.get(textAns.question);
    if (!tq) return { ok: false, problem: unknownCodeProblem(ex.name, 'text question', textAns.question) };
    texts.push([tq.idx, textAns.value]);
  }

  const finished: number[] = [];
  for (const fCode of ex.finished ?? []) {
    const feat = featureByCode.get(fCode);
    if (!feat) return { ok: false, problem: unknownCodeProblem(ex.name, 'finished question', fCode) };
    finished.push(feat.idx);
  }

  const request: PreviewBatchRequestItem = {
    v: 1,
    context: { region: ex.region, currency: ex.currency },
    selections,
    quantity: ex.quantity ?? 1,
    want: ['domains', 'why', 'price'],
  };
  if (numbers.length > 0) request.numbers = numbers;
  if (texts.length > 0) request.texts = texts;
  if (finished.length > 0) request.finished = finished;
  if ((doc.numbers ?? []).some((n) => n.display === 'date')) {
    const now = new Date();
    request.today = Math.floor(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) / 86_400_000);
  }

  return { ok: true, request };
}

/** Collects all refusal/reason codes emitted by the solver for a reply (or solver error object). */
export function extractSolverReasonCodes(reply: SolverReplyLike): string[] {
  const codes = new Set<string>();
  if (typeof reply.error === 'string' && reply.error.length > 0) {
    codes.add(reply.error);
  }
  if (reply.status === 'invalid') {
    codes.add('CONFLICT');
  }
  const reasons = Array.isArray(reply.reasons) ? reply.reasons : [];
  for (const r of reasons) {
    if (typeof r.kind === 'string' && r.kind.length > 0) codes.add(r.kind);
    if (typeof r.code === 'string' && r.code.length > 0) codes.add(r.code);
  }
  const whyEntries = Array.isArray(reply.why?.entries) ? reply.why.entries : [];
  for (const w of whyEntries) {
    if (typeof w.kind === 'string' && w.kind.length > 0) codes.add(w.kind);
    if (typeof w.code === 'string' && w.code.length > 0) codes.add(w.code);
    if (typeof w.reason === 'string' && w.reason.length > 0) codes.add(w.reason);
  }
  const numErrors = Array.isArray(reply.number_errors) ? reply.number_errors : [];
  for (const e of numErrors) {
    if (typeof e.code === 'string' && e.code.length > 0) codes.add(e.code);
    if (typeof e.kind === 'string' && e.kind.length > 0) codes.add(e.kind);
  }
  const textErrors = Array.isArray(reply.text_errors) ? reply.text_errors : [];
  for (const e of textErrors) {
    if (typeof e.code === 'string' && e.code.length > 0) codes.add(e.code);
    if (typeof e.kind === 'string' && e.kind.length > 0) codes.add(e.kind);
  }
  const missing = reply.missing;
  const hasMissingNum = Array.isArray(reply.missing_numbers) && reply.missing_numbers.length > 0;
  const hasMissingTxt = Array.isArray(reply.missing_texts) && reply.missing_texts.length > 0;
  if (hasMissingNum || hasMissingTxt) {
    codes.add('MISSING_REQUIRED');
  } else if (Array.isArray(missing) && missing.length > 0) {
    codes.add('MISSING_REQUIRED');
  } else if (missing && typeof missing === 'object') {
    const m = missing as { features?: unknown[]; numbers?: unknown[]; texts?: unknown[] };
    if ((m.features?.length ?? 0) > 0 || (m.numbers?.length ?? 0) > 0 || (m.texts?.length ?? 0) > 0) {
      codes.add('MISSING_REQUIRED');
    }
  }
  return [...codes].sort();
}

/** Compares a single solver reply against a control example's expectations. */
export function compareExampleOutcome(
  ex: CatalogExampleSpec,
  solverReply: SolverReplyLike,
): ExampleComparisonResult {
  const isError = typeof solverReply.error === 'string';
  const actualComplete = !isError && solverReply.complete === true;
  const priceObj = !isError && solverReply.price && typeof solverReply.price === 'object' ? solverReply.price : null;
  const actualTotalMinor =
    priceObj && typeof priceObj.total === 'number' && Number.isInteger(priceObj.total)
      ? priceObj.total
      : null;
  const actualReasons = extractSolverReasonCodes(solverReply);
  const problems: ExampleProblem[] = [];

  if (ex.expected_complete && !actualComplete) {
    const reasonText = actualReasons.length > 0 ? actualReasons.join(', ') : 'incomplete';
    problems.push({
      code: 'EXAMPLE_INCOMPLETE',
      item: ex.name,
      message: `Example "${ex.name}" expected complete configuration, but solver returned incomplete (${reasonText}).`,
      message_uk: `Приклад «${ex.name}» очікував повну конфігурацію, але солвер повернув неповну (${reasonText}).`,
      params: { example: ex.name, reasons: reasonText },
    });
  } else if (!ex.expected_complete && actualComplete) {
    problems.push({
      code: 'EXAMPLE_UNEXPECTED_COMPLETE',
      item: ex.name,
      message: `Example "${ex.name}" expected an invalid or incomplete configuration, but solver returned complete.`,
      message_uk: `Приклад «${ex.name}» очікував недопустиму або неповну конфігурацію, але солвер повернув повну.`,
      params: { example: ex.name },
    });
  }

  if (ex.expected_total_minor !== null && ex.expected_total_minor !== undefined) {
    if (actualTotalMinor !== ex.expected_total_minor) {
      const actualStr = actualTotalMinor === null ? 'none' : String(actualTotalMinor);
      problems.push({
        code: 'EXAMPLE_PRICE_MISMATCH',
        item: ex.name,
        message: `Example "${ex.name}" expected total ${ex.expected_total_minor} ${ex.currency} (minor units), got ${actualStr}.`,
        message_uk: `Приклад «${ex.name}» очікував суму ${ex.expected_total_minor} ${ex.currency} (мінорні одиниці), отримано ${actualStr}.`,
        params: {
          example: ex.name,
          expected: String(ex.expected_total_minor),
          actual: actualStr,
          currency: ex.currency,
        },
      });
    }
  }

  const expectedReasons = (ex.expected_reason_codes ?? []).filter((c) => typeof c === 'string' && c.length > 0);
  if (expectedReasons.length > 0) {
    const actualSet = new Set(actualReasons);
    const missingReasons = expectedReasons.filter((c) => !actualSet.has(c));
    if (missingReasons.length > 0) {
      problems.push({
        code: 'EXAMPLE_REASON_MISMATCH',
        item: ex.name,
        message: `Example "${ex.name}" expected reason code(s) [${missingReasons.join(', ')}], got [${actualReasons.join(', ')}].`,
        message_uk: `Приклад «${ex.name}» очікував коди відмов [${missingReasons.join(', ')}], отримано [${actualReasons.join(', ')}].`,
        params: {
          example: ex.name,
          expected: missingReasons.join(', '),
          actual: actualReasons.join(', '),
        },
      });
    }
  }

  return {
    name: ex.name,
    passed: problems.length === 0,
    actual_complete: actualComplete,
    actual_total_minor: actualTotalMinor,
    actual_reason_codes: actualReasons,
    problems,
  };
}
