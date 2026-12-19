// Runtime checks backed by the precompiled validators. A value is only a typed value after it
// passed one of these; they are the narrow gate between untrusted JSON and the generated types.
import type {
  AssetErrorResponse,
  CatalogDocument,
  CatalogList,
  CurrentPointer,
  ErrorResponse,
  EvaluateRequest,
  EvaluateResponse,
  OrdersEvaluateRequest,
  OrdersEvaluateResponse,
  ApprovalRequest,
  ApprovalSubmitReply,
  ApprovalDetail,
  QuoteFunnel,
  QuoteParts,
  DealEvaluation,
  DealSimulation,
  Quote,
  QuoteList,
  QuoteErrorResponse,
  QuoteIssueReply,
  QuoteLinkCreateRequest,
  QuoteLinkCreateReply,
  QuoteLinkRevokeReply,
  PlanUsage,
  OrganizationCatalogs,
  QuoteIssueRequest,
  VisualResolution,
} from './generated/types'
import * as v from './generated/validators.cjs'

export type Parsed<T> = { ok: true; value: T } | { ok: false; issues: string[] }

function check<T>(validator: v.Validator, data: unknown): Parsed<T> {
  if (validator(data)) return { ok: true, value: data as T }
  const issues = (validator.errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message ?? e.keyword}`)
  return { ok: false, issues: issues.length > 0 ? issues : ['does not match the schema'] }
}

export const parseEvaluateRequest = (d: unknown) => check<EvaluateRequest>(v.validateEvaluateRequest, d)
export const parseEvaluateResponse = (d: unknown) => check<EvaluateResponse>(v.validateEvaluateResponse, d)
export const parseOrdersEvaluateRequest = (d: unknown) => check<OrdersEvaluateRequest>(v.validateOrdersEvaluateRequest, d)
export const parseOrdersEvaluateResponse = (d: unknown) => check<OrdersEvaluateResponse>(v.validateOrdersEvaluateResponse, d)
export const parseErrorResponse = (d: unknown) => check<ErrorResponse>(v.validateErrorResponse, d)
export const parseCatalogDocument = (d: unknown) => check<CatalogDocument>(v.validateCatalogDocument, d)
export const parseCurrentPointer = (d: unknown) => check<CurrentPointer>(v.validateCurrentPointer, d)

export const parseQuoteIssueRequest = (d: unknown) => check<QuoteIssueRequest>(v.validateQuoteIssueRequest, d)
export const parseQuoteIssueReply = (d: unknown) => check<QuoteIssueReply>(v.validateQuoteIssueReply, d)
export const parseQuote = (d: unknown) => check<Quote>(v.validateQuote, d)
export const parseQuoteList = (d: unknown) => check<QuoteList>(v.validateQuoteList, d)
export const parseQuoteLinkCreateRequest = (d: unknown) => check<QuoteLinkCreateRequest>(v.validateQuoteLinkCreateRequest, d)
export const parseQuoteLinkCreateReply = (d: unknown) => check<QuoteLinkCreateReply>(v.validateQuoteLinkCreateReply, d)
export const parseQuoteLinkRevokeReply = (d: unknown) => check<QuoteLinkRevokeReply>(v.validateQuoteLinkRevokeReply, d)
export const parsePlanUsage = (d: unknown) => check<PlanUsage>(v.validatePlanUsage, d)
export const parseOrganizationCatalogs = (d: unknown) => check<OrganizationCatalogs>(v.validateOrganizationCatalogs, d)
export const parseApprovalRequest = (d: unknown) => check<ApprovalRequest>(v.validateApprovalRequest, d)
export const parseApprovalSubmitReply = (d: unknown) => check<ApprovalSubmitReply>(v.validateApprovalSubmitReply, d)
export const parseApprovalDetail = (d: unknown) => check<ApprovalDetail>(v.validateApprovalDetail, d)
export const parseQuoteFunnel = (d: unknown) => check<QuoteFunnel>(v.validateQuoteFunnel, d)
export const parseQuoteParts = (d: unknown) => check<QuoteParts>(v.validateQuoteParts, d)
export const parseDealEvaluation = (d: unknown) => check<DealEvaluation>(v.validateDealEvaluation, d)
export const parseDealSimulation = (d: unknown) => check<DealSimulation>(v.validateDealSimulation, d)
export const parseCatalogList = (d: unknown) => check<CatalogList>(v.validateCatalogList, d)
export const parseAssetError = (d: unknown) => check<AssetErrorResponse>(v.validateAssetErrorResponse, d)
export const parseVisualResolution = (d: unknown) => check<VisualResolution>(v.validateVisualResolution, d)
export const parseQuoteErrorResponse = (d: unknown) => check<QuoteErrorResponse>(v.validateQuoteErrorResponse, d)

export const isEvaluateResponse = (d: unknown): d is EvaluateResponse => parseEvaluateResponse(d).ok
export const isErrorResponse = (d: unknown): d is ErrorResponse => parseErrorResponse(d).ok
export const isCatalogDocument = (d: unknown): d is CatalogDocument => parseCatalogDocument(d).ok
export const isCurrentPointer = (d: unknown): d is CurrentPointer => parseCurrentPointer(d).ok
