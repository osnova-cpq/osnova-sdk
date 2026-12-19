// @osnova-cpq/client - Typed, hydrated, race-safe client SDK for Osnova CPQ.

import type { ListedCatalog } from '@osnova-cpq/api-types'
import { Catalog, CatalogManager } from './catalog'
import { Transport, type RetryConfig } from './transport'

export { Catalog, CatalogManager } from './catalog'
export {
  Basket,
  type BasketEvaluation,
  type BasketOptions,
  type BasketOrder,
  type BasketOrderLine,
  type BasketPosition,
  type QuotePositionInput,
} from './basket'
export type {
  CatalogFeature,
  CatalogNumberQuestion,
  CatalogOption,
  CatalogPart,
  CatalogPriceLine,
  CatalogTextQuestion,
} from './catalog'
export {
  civilFromDays,
  daysFromCivil,
  daysFromIso,
  dayText,
  isoFromDays,
  MAX_DAY,
  MAX_MINUTE,
} from './dates'
export {
  AbortError,
  ContractError,
  CurrencyMismatchError,
  HttpError,
  InvalidAnswerError,
  InvalidMoneyError,
  NetworkError,
  OsnovaError,
  RequestTooLargeError,
} from './errors'
export {
  hydrateConfiguration,
  type Configuration,
  type HydratedAlternative,
  type HydratedBomEntry,
  type HydratedConflict,
  type HydratedFeature,
  type HydratedHidden,
  type HydratedMissing,
  type HydratedNotice,
  type HydratedNumber,
  type HydratedOption,
  type HydratedPrice,
  type HydratedPriceDetail,
  type HydratedPriceLine,
  type HydratedPriceTrace,
  type HydratedReason,
  type HydratedText,
  type HydratedValue,
  type HydratedTraceCause,
  type HydratedTraceEntry,
  type HydratedTraceTotal,
} from './hydrate'
export { errorInfo, messageFor, MESSAGES, type ErrorInfo, type Message } from './messages'
export { defaultFractionDigits, formatMinorUnits, Money } from './money'
export { formatScaled, parseScaled } from './scaled'
export {
  Session,
  type AnswerOptions,
  type AnswerValue,
  type RebaseReport,
  type SessionOptions,
  type WantPreset,
} from './session'
export { Transport, type RequestOptions, type RetryConfig, type TransportConfig } from './transport'

// Re-export core api-types needed by consumers
export type {
  CatalogDocument,
  CatalogId,
  CurrentPointer,
  ErrorResponse,
  EvaluateRequest,
  EvaluateResponse,
  FeatureKind,
  InvalidReply,
  ListedCatalog,
  OrdersEvaluateRequest,
  OrdersEvaluateResponse,
  PictureFile,
  PriceLineKind,
  ReasonCode,
  RulesetVersion,
  Selection,
  Severity,
  ValidReply,
} from '@osnova-cpq/api-types'

export interface OsnovaClientConfig {
  baseUrl?: string
  edgeUrl?: string
  assetUrl?: string
  assetBaseUrl?: string
  apiKey?: string
  fetch?: typeof fetch
  retry?: RetryConfig
  /** Per-attempt timeout in ms (default 30,000); 0 or Infinity disables it. */
  timeoutMs?: number
}

export interface OsnovaClient {
  readonly transport: Transport
  readonly catalogs: () => Promise<ListedCatalog[]>
  readonly catalog: (idOrVersion: string, signal?: AbortSignal) => Promise<Catalog>
}

export function createOsnova(config: OsnovaClientConfig): OsnovaClient {
  const url = config.baseUrl ?? config.edgeUrl
  if (!url) {
    throw new Error('baseUrl or edgeUrl is required to initialize OsnovaClient')
  }
  const transport = new Transport({
    baseUrl: url,
    ...(config.apiKey ? { apiKey: config.apiKey } : {}),
    ...(config.fetch ? { fetch: config.fetch } : {}),
    ...(config.retry ? { retry: config.retry } : {}),
    ...(config.timeoutMs === undefined ? {} : { timeoutMs: config.timeoutMs }),
  })

  const assetBase = config.assetUrl ?? config.assetBaseUrl ?? url
  const manager = new CatalogManager(transport, assetBase)

  return {
    transport,
    async catalogs(): Promise<ListedCatalog[]> {
      const res = await transport.get<{ catalogs: ListedCatalog[] }>('/v1/catalogs')
      return res.catalogs
    },
    async catalog(idOrVersion: string, signal?: AbortSignal): Promise<Catalog> {
      return manager.get(idOrVersion, signal)
    },
  }
}
