// Catalog manager, immutable document caching, and O(1) indexed code lookups (FR-002, FR-003, FR-007).
import type {
  CatalogDocument,
  Condition,
  CurrentPointer,
  FeatureKind,
  NumberRule,
  Option,
  PictureFile,
  PriceLineKind,
  Rule,
  TextConstraint,
  TextForm,
  Open,
} from '@osnova-cpq/api-types'
import { Basket, type BasketOptions } from './basket'
import { ContractError } from './errors'
import { defaultFractionDigits } from './money'
import { Session, type SessionOptions } from './session'
import type { Transport } from './transport'

export interface CatalogFeature {
  idx: number
  code: string
  name: string
  kind: FeatureKind
  minSelect?: number | null | undefined
  maxSelect?: number | null | undefined
  options: CatalogOption[]
  defaultOptions?: string[] | undefined
  visibleWhen?: Condition | undefined
}

export interface CatalogOption {
  idx: number
  code: string
  name: string
  picture?: PictureFile | undefined
}

export interface CatalogNumberQuestion {
  idx: number
  code: string
  name: string
  unit?: string | null | undefined
  scale: number
  display?: 'number' | 'year' | 'date' | 'time' | Open | undefined
  min?: number | undefined
  max?: number | undefined
  step?: number | undefined
  defaultValue?: number | null | undefined
  required: boolean
  visibleWhen?: Condition | undefined
}

export interface CatalogTextQuestion {
  idx: number
  code: string
  name: string
  form: TextForm
  maxLength: number
  required: boolean
  defaultValue?: string | null | undefined
  constraintKind: TextConstraint
  placeholder?: string | null | undefined
  help?: string | null | undefined
  visibleWhen?: Condition | undefined
}

export interface CatalogPriceLine {
  idx: number
  code: string
  name: string
  kind: PriceLineKind
}

export interface CatalogPart {
  idx: number
  code: string
  name: string
  /** A display label such as `mm` or `pcs`; absent when the part has none. */
  unit?: string
}

export class Catalog {
  readonly document: CatalogDocument
  readonly version: string
  readonly id?: string | undefined
  readonly assetBaseUrl: string
  readonly transport?: Transport | undefined

  // Lookups by code and by dense index; short names because the minifier keeps them in full (rule 108).
  private readonly fCode = new Map<string, CatalogFeature>()
  private readonly fIdx = new Map<number, CatalogFeature>()
  private readonly oCode = new Map<string, Map<string, CatalogOption>>()
  private readonly oIdx = new Map<number, CatalogOption>()
  private readonly ofIdx = new Map<number, CatalogFeature>()
  private readonly nCode = new Map<string, CatalogNumberQuestion>()
  private readonly nIdx = new Map<number, CatalogNumberQuestion>()
  private readonly tCode = new Map<string, CatalogTextQuestion>()
  private readonly tIdx = new Map<number, CatalogTextQuestion>()
  private readonly plCode = new Map<string, CatalogPriceLine>()
  private readonly plIdx = new Map<number, CatalogPriceLine>()
  private readonly pCode = new Map<string, CatalogPart>()
  private readonly pIdx = new Map<number, CatalogPart>()
  private readonly rIdx = new Map<number, Rule | NumberRule>()
  private readonly ruleMsgs = new Map<number, string>()
  private readonly curCode = new Map<string, { code: string; decimals: number }>()

  constructor(
    document: CatalogDocument,
    version: string,
    assetBaseUrl: string,
    id?: string | undefined,
    transport?: Transport | undefined,
  ) {
    this.document = document
    this.version = version
    this.assetBaseUrl = assetBaseUrl.replace(/\/+$/, '')
    this.id = id
    this.transport = transport
    this.indexDoc()
  }

  private indexDoc(): void {
    // 1. Index raw options by index first
    const rawOptionsByIdx = new Map<number, Option>()
    for (const opt of this.document.options) {
      rawOptionsByIdx.set(opt.idx, opt)
    }

    // 2. Index features & convert options
    for (const feat of this.document.features) {
      if (this.fCode.has(feat.code)) {
        throw new ContractError([`Duplicate feature code: ${feat.code}`])
      }

      const optionsForFeat: CatalogOption[] = []
      const featOptionsMap = new Map<string, CatalogOption>()

      for (const optIdx of feat.options) {
        const rawOpt = rawOptionsByIdx.get(optIdx)
        if (!rawOpt) continue

        let picture: PictureFile | undefined
        if (rawOpt.image) picture = rawOpt.image

        const catOpt: CatalogOption = {
          idx: rawOpt.idx,
          code: rawOpt.code,
          name: rawOpt.name,
          ...(picture ? { picture } : {}),
        }

        optionsForFeat.push(catOpt)
        featOptionsMap.set(rawOpt.code, catOpt)
        this.oIdx.set(rawOpt.idx, catOpt)
      }

      const defaultOptionCodes = feat.default_options
        ?.map((idx) => rawOptionsByIdx.get(idx)?.code)
        .filter((c): c is string => Boolean(c))

      const catalogFeat: CatalogFeature = {
        idx: feat.idx,
        code: feat.code,
        name: feat.name,
        kind: feat.kind,
        ...(feat.min_select !== undefined ? { minSelect: feat.min_select } : {}),
        ...(feat.max_select !== undefined ? { maxSelect: feat.max_select } : {}),
        options: optionsForFeat,
        ...(defaultOptionCodes && defaultOptionCodes.length > 0 ? { defaultOptions: defaultOptionCodes } : {}),
        ...(feat.visible_when ? { visibleWhen: feat.visible_when } : {}),
      }

      this.fCode.set(feat.code, catalogFeat)
      this.fIdx.set(feat.idx, catalogFeat)
      this.oCode.set(feat.code, featOptionsMap)
      for (const catOpt of optionsForFeat) {
        this.ofIdx.set(catOpt.idx, catalogFeat)
      }
    }

    // 3. Index number questions
    if (this.document.numbers) {
      for (const num of this.document.numbers) {
        if (this.nCode.has(num.code) || this.fCode.has(num.code)) {
          throw new ContractError([`Duplicate question code: ${num.code}`])
        }
        const catNum: CatalogNumberQuestion = {
          idx: num.idx,
          code: num.code,
          name: num.name,
          unit: num.unit,
          scale: num.scale,
          display: num.display,
          min: num.min,
          max: num.max,
          step: num.step,
          defaultValue: num.default,
          required: num.required,
          ...(num.visible_when ? { visibleWhen: num.visible_when } : {}),
        }
        this.nCode.set(num.code, catNum)
        this.nIdx.set(num.idx, catNum)
      }
    }

    // 4. Index text questions
    if (this.document.texts) {
      for (const txt of this.document.texts) {
        if (
          this.tCode.has(txt.code) ||
          this.fCode.has(txt.code) ||
          this.nCode.has(txt.code)
        ) {
          throw new ContractError([`Duplicate text question code: ${txt.code}`])
        }
        const catTxt: CatalogTextQuestion = {
          idx: txt.idx,
          code: txt.code,
          name: txt.name,
          form: txt.form,
          maxLength: txt.max_length,
          required: txt.required,
          defaultValue: txt.default ?? undefined,
          constraintKind: txt.constraint,
          placeholder: txt.placeholder ?? undefined,
          help: txt.help ?? undefined,
          ...(txt.visible_when ? { visibleWhen: txt.visible_when } : {}),
        }
        this.tCode.set(txt.code, catTxt)
        this.tIdx.set(txt.idx, catTxt)
      }
    }

    // 5. Index price lines
    if (this.document.price_lines) {
      for (const pl of this.document.price_lines) {
        const catPl: CatalogPriceLine = {
          idx: pl.idx,
          code: pl.code,
          name: pl.name,
          kind: pl.kind,
        }
        this.plCode.set(pl.code, catPl)
        this.plIdx.set(pl.idx, catPl)
      }
    }

    // 5b. Index parts
    if (this.document.parts) {
      for (const pt of this.document.parts) {
        const catPart: CatalogPart = {
          idx: pt.idx,
          code: pt.code,
          name: pt.name,
          ...(pt.unit === undefined ? {} : { unit: pt.unit }),
        }
        this.pCode.set(pt.code, catPart)
        this.pIdx.set(pt.idx, catPart)
      }
    }

    // 6. Index rules (regular and NumberRule)
    if (this.document.rules) {
      for (const r of this.document.rules) {
        this.rIdx.set(r.idx, r)
      }
    }
    for (const r of this.document.formula_rules ?? []) {
      this.ruleMsgs.set(r.idx, r.message)
    }

    // 7. Index currencies
    if (this.document.currencies) {
      for (const c of this.document.currencies) {
        this.curCode.set(c.code.toUpperCase(), {
          code: c.code.toUpperCase(),
          decimals: c.decimals,
        })
      }
    }
  }

  feature(code: string): CatalogFeature | undefined {
    return this.fCode.get(code)
  }

  featureByIdx(idx: number): CatalogFeature | undefined {
    return this.fIdx.get(idx)
  }

  option(featureCode: string, optionCode: string): CatalogOption | undefined {
    return this.oCode.get(featureCode)?.get(optionCode)
  }

  optionByIdx(idx: number): CatalogOption | undefined {
    return this.oIdx.get(idx)
  }

  featureForOptionIdx(idx: number): CatalogFeature | undefined {
    return this.ofIdx.get(idx)
  }

  number(code: string): CatalogNumberQuestion | undefined {
    return this.nCode.get(code)
  }

  numberByIdx(idx: number): CatalogNumberQuestion | undefined {
    return this.nIdx.get(idx)
  }

  text(code: string): CatalogTextQuestion | undefined {
    return this.tCode.get(code)
  }

  textByIdx(idx: number): CatalogTextQuestion | undefined {
    return this.tIdx.get(idx)
  }

  priceLine(code: string): CatalogPriceLine | undefined {
    return this.plCode.get(code)
  }

  /** The order-level price at `idx` of the catalog's order section, when the document names it. */
  orderPrice(idx: number): { idx: number; code: string; name: string } | undefined {
    return this.document.order_prices?.find((o) => o.idx === idx)
  }

  /** How a position's quantity counts on a quote: `per_item`, or `order` (the default). */
  get quantityMode(): string {
    return this.document.quantity_mode ?? 'order'
  }

  priceLineByIdx(idx: number): CatalogPriceLine | undefined {
    return this.plIdx.get(idx)
  }

  part(code: string): CatalogPart | undefined {
    return this.pCode.get(code)
  }

  partByIdx(idx: number): CatalogPart | undefined {
    return this.pIdx.get(idx)
  }

  rule(idx: number): Rule | NumberRule | undefined {
    return this.rIdx.get(idx)
  }

  /** The author's message of the rule at `idx`: an option or number rule, or a rule over formulas (their indexes follow). */
  ruleMessage(idx: number): string | undefined {
    return this.rIdx.get(idx)?.message ?? this.ruleMsgs.get(idx)
  }

  currency(code: string): { code: string; decimals: number } {
    const cur = code.toUpperCase()
    return this.curCode.get(cur) ?? { code: cur, decimals: defaultFractionDigits(cur) }
  }

  assetUrl(image: PictureFile | string): string {
    const sha256 = typeof image === 'string' ? image : image.sha256
    return `${this.assetBaseUrl}/v1/assets/${sha256}`
  }

  mediaUrl(mediaIdx: number):
    | { kind: 'ours'; url: string; sha256: string; format: string; alt: string }
    | { kind: 'external'; ref: string; alt: string }
    | { kind: 'unknown' }
    | undefined {
    const item = this.document.visuals?.media?.[mediaIdx]
    if (!item) return undefined
    if (item.kind === 'ours' && 'sha256' in item) {
      return {
        kind: 'ours',
        url: `${this.assetBaseUrl}/v1/assets/${item.sha256}`,
        sha256: item.sha256,
        format: item.format,
        alt: item.alt,
      }
    }
    if (item.kind === 'external' && 'ref' in item) {
      return { kind: 'external', ref: item.ref, alt: item.alt }
    }
    return { kind: 'unknown' }
  }

  async verifyAsset(bytes: Uint8Array, sha256: string): Promise<boolean> {
    const hashBuffer = await crypto.subtle.digest('SHA-256', bytes as unknown as ArrayBuffer)
    const hashArray = Array.from(new Uint8Array(hashBuffer))
    const computedHex = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('')
    return computedHex.toLowerCase() === sha256.toLowerCase()
  }

  /** @internal The same catalog (id, asset base, transport) rebuilt from a newer document; lets `Session` rebase without importing this module at run time. */
  successor(document: CatalogDocument, version: string): Catalog {
    return new Catalog(document, version, this.assetBaseUrl, this.id, this.transport)
  }

  /** A basket of positions of this catalog, evaluated together with its order section. */
  basket(options: BasketOptions): Basket {
    if (!this.transport) {
      throw new Error('Catalog instance has no transport configured for baskets')
    }
    return new Basket(this, this.transport, options)
  }

  session(options: SessionOptions): Session {
    if (!this.transport) {
      throw new Error('Catalog instance has no transport configured for sessions')
    }
    return new Session(this, this.transport, options)
  }
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export class CatalogManager {
  private readonly cache = new Map<string, Catalog>()
  private readonly docs = new Map<string, CatalogDocument>()

  constructor(
    readonly transport: Transport,
    readonly assetBaseUrl: string,
  ) {}

  async get(idOrVersion: string, signal?: AbortSignal): Promise<Catalog> {
    let version = idOrVersion
    let catalogId: string | undefined

    if (UUID_REGEX.test(idOrVersion)) {
      catalogId = idOrVersion
      const pointer = await this.transport.get<CurrentPointer>(
        `/v1/catalog/current/${idOrVersion}`,
        signal ? { signal } : undefined,
      )
      version = pointer.version
    }

    // a catalog read by id follows its current version, one read by version stays pinned: never one in place of the other
    const key = `${catalogId ?? ''} ${version}`
    const cached = this.cache.get(key)
    if (cached) {
      return cached
    }

    const data = this.docs.get(version) ?? (await this.transport.getCatalogWithEtag(`/v1/catalog/${encodeURIComponent(version)}`, undefined, signal)).data
    if (!data) {
      throw new Error(`Failed to load catalog document for version ${version}`)
    }

    const catalog = new Catalog(data, version, this.assetBaseUrl, catalogId, this.transport)
    this.docs.set(version, data)
    this.cache.set(key, catalog)
    return catalog
  }
}
