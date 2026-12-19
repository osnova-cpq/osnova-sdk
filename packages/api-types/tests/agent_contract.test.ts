import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const yaml = require('js-yaml') as { load: (src: string) => unknown };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OPENAPI_DIR = path.join(ROOT, 'openapi');
const SCHEMAS_DIR = path.join(ROOT, 'schemas');

const OPENAPI_FILES = ['openapi.yaml', 'quote-api.yaml', 'asset-api.yaml'];
const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'options', 'head'];

const REQUEST_REPLY_SCHEMAS = [
  'evaluate-request.schema.json',
  'evaluate-response.schema.json',
  'error-response.schema.json',
  'quote-issue-request.schema.json',
  'quote-issue-reply.schema.json',
  'quote-link-create-request.schema.json',
  'quote-link-create-reply.schema.json',
  'quote-request-create-request.schema.json',
  'quote-request-create-reply.schema.json',
  'quote-link-revoke-reply.schema.json',
  'quote-error.schema.json',
  'plan-usage.schema.json',
  'organization-catalogs.schema.json',
  'approval-request.schema.json',
  'approval-reply.schema.json',
  'approval-detail.schema.json',
  'quote-funnel.schema.json',
  'quote-parts.schema.json',
  'replay-request.schema.json',
  'replay-report.schema.json',
  'asset-error.schema.json',
  'common.schema.json',
];

const UNIT_HINT_RE =
  /(index|minor|unit|count|version|ms|millisecond|second|day|byte|px|pixel|mm|pt|percent|basis|ratio|quantity|number|integer|depth|limit|cap|slot|code|status|id|width|height|size|line|page|step|rank|score|amount|price|total|subtotal|rate|tax|discount|band|tier|block|included|extra|min|max|step|value|coordinate|offset|length)/i;

function collectProperties(
  node: unknown,
  trail: string,
  out: Array<{ path: string; schema: Record<string, unknown> }>,
) {
  if (!node || typeof node !== 'object') return;
  const obj = node as Record<string, unknown>;

  if (obj['properties'] && typeof obj['properties'] === 'object') {
    for (const [key, val] of Object.entries(obj['properties'] as Record<string, unknown>)) {
      if (val && typeof val === 'object') {
        const propPath = `${trail}.properties.${key}`;
        out.push({ path: propPath, schema: val as Record<string, unknown> });
        collectProperties(val, propPath, out);
      }
    }
  }

  if (obj['$defs'] && typeof obj['$defs'] === 'object') {
    for (const [key, val] of Object.entries(obj['$defs'] as Record<string, unknown>)) {
      collectProperties(val, `${trail}.$defs.${key}`, out);
    }
  }

  for (const kw of ['items', 'additionalProperties']) {
    if (obj[kw] && typeof obj[kw] === 'object') {
      collectProperties(obj[kw], `${trail}.${kw}`, out);
    }
  }

  for (const kw of ['oneOf', 'anyOf', 'allOf']) {
    if (Array.isArray(obj[kw])) {
      (obj[kw] as unknown[]).forEach((branch, idx) => {
        collectProperties(branch, `${trail}.${kw}[${idx}]`, out);
      });
    }
  }
}

describe('Section 4: agent-facing OpenAPI and schema documentation', () => {
  it('every OpenAPI operation has operationId, one-line summary, description, and JSON examples', () => {
    const missing: string[] = [];

    for (const file of OPENAPI_FILES) {
      const doc = yaml.load(fs.readFileSync(path.join(OPENAPI_DIR, file), 'utf8')) as {
        paths?: Record<string, Record<string, Record<string, unknown>>>;
      };
      for (const [route, pathItem] of Object.entries(doc.paths ?? {})) {
        for (const method of HTTP_METHODS) {
          const op = pathItem[method];
          if (!op) continue;
          const label = `${file} ${method.toUpperCase()} ${route}`;

          const opId = op['operationId'];
          const summary = op['summary'];
          const description = op['description'];

          if (typeof opId !== 'string' || opId.trim().length === 0) {
            missing.push(`${label}: missing operationId`);
          }
          if (typeof summary !== 'string' || summary.trim().length === 0 || summary.includes('\n')) {
            missing.push(`${label}: missing or multi-line summary`);
          }
          if (typeof description !== 'string' || description.trim().length === 0) {
            missing.push(`${label}: missing description`);
          }

          const reqBody = op['requestBody'] as
            | { content?: Record<string, Record<string, unknown>> }
            | undefined;
          const reqJson = reqBody?.content?.['application/json'];
          if (reqJson && reqJson['example'] === undefined && reqJson['examples'] === undefined) {
            missing.push(`${label}: requestBody application/json missing example/examples`);
          }

          const responses = (op['responses'] ?? {}) as Record<
            string,
            { content?: Record<string, Record<string, unknown>> }
          >;
          for (const [status, resp] of Object.entries(responses)) {
            const respJson = resp?.content?.['application/json'];
            if (respJson && respJson['example'] === undefined && respJson['examples'] === undefined) {
              missing.push(`${label} response ${status}: application/json missing example/examples`);
            }
          }
        }
      }
    }

    expect(missing).toEqual([]);
  });

  it('every property in request/reply schemas has a non-empty description (and numeric fields state units)', () => {
    const missing: string[] = [];

    for (const file of REQUEST_REPLY_SCHEMAS) {
      const raw = JSON.parse(fs.readFileSync(path.join(SCHEMAS_DIR, file), 'utf8'));
      const props: Array<{ path: string; schema: Record<string, unknown> }> = [];
      collectProperties(raw, file, props);

      for (const { path: propPath, schema } of props) {
        const desc = schema['description'];
        if (typeof desc !== 'string' || desc.trim().length === 0) {
          missing.push(`${propPath}: missing description`);
          continue;
        }
        const t = schema['type'];
        if ((t === 'integer' || t === 'number') && !UNIT_HINT_RE.test(desc)) {
          missing.push(`${propPath}: numeric property description does not state units`);
        }
      }
    }

    expect(missing).toEqual([]);
  });
});
