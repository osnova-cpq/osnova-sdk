// Optional runtime schema validators for development/testing (wraps @osnova-cpq/api-types/validate).
// Kept in a separate entry point to ensure core client stays under 15 KB min+gzip (FR-003, Rule 4).
export {
  isCatalogDocument,
  isCurrentPointer,
  isErrorResponse,
  isEvaluateResponse,
  parseApprovalRequest,
  parseApprovalSubmitReply,
  parseAssetError,
  parseCatalogDocument,
  parseCatalogList,
  parseCurrentPointer,
  parseDealEvaluation,
  parseErrorResponse,
  parseEvaluateRequest,
  parseEvaluateResponse,
  parseQuoteErrorResponse,
  parseQuoteIssueReply,
  parseQuoteIssueRequest,
  parseVisualResolution,
  type Parsed,
} from '@osnova-cpq/api-types'
