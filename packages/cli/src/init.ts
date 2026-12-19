// `osnova init`: writes a configurator project for one published catalog (contract: specs/023 contracts/cli.md §1.3).
// Everything is checked before the first file is written, and no existing file is ever overwritten.
import * as fs from 'node:fs'
import * as path from 'node:path'
import type { CatalogDocument } from '@osnova-cpq/api-types'
import {
  CONFIGURATOR_TSX,
  GITIGNORE,
  indexHtml,
  MAIN_TSX,
  packageJson,
  readme,
  STRINGS,
  TSCONFIG_JSON,
  VITE_CONFIG_TS,
  VITE_ENV_DTS,
  type Lang,
} from './templates'
import { generateCatalogTypes } from './typegen'

export interface InitIo {
  env: Record<string, string | undefined>
  load: (catalogId: string, baseUrl: string, apiKey?: string) => Promise<CatalogDocument>
  log: (line: string) => void
}

export interface Project {
  name: string
  lang: Lang
  baseUrl: string
  catalogId: string
  key: string | undefined
  region: string
  currency: string
  types: string
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PUBLISHABLE_KEY = /^osn_pk_[A-Za-z0-9_-]+$/
const CONTEXT_CODE = /^[A-Za-z0-9_-]+$/

const FLAGS: Record<string, 'catalog' | 'baseUrl' | 'key' | 'lang'> = {
  '--catalog': 'catalog',
  '-c': 'catalog',
  '--base-url': 'baseUrl',
  '-u': 'baseUrl',
  '--key': 'key',
  '--lang': 'lang',
}

export function projectFiles(p: Project): Record<string, string> {
  const env = [
    `VITE_OSNOVA_BASE_URL=${p.baseUrl}`,
    `VITE_OSNOVA_CATALOG_ID=${p.catalogId}`,
    ...(p.key ? [`VITE_OSNOVA_KEY=${p.key}`] : []),
    `VITE_OSNOVA_REGION=${p.region}`,
    `VITE_OSNOVA_CURRENCY=${p.currency}`,
  ]
  return {
    'package.json': packageJson(p.name),
    'index.html': indexHtml(p.lang),
    'vite.config.ts': VITE_CONFIG_TS,
    'tsconfig.json': TSCONFIG_JSON,
    '.gitignore': GITIGNORE,
    'README.md': readme(p.name, p.catalogId, p.baseUrl),
    '.env.local': env.join('\n') + '\n',
    'src/main.tsx': MAIN_TSX,
    'src/Configurator.tsx': CONFIGURATOR_TSX,
    'src/strings.ts': STRINGS[p.lang],
    'src/vite-env.d.ts': VITE_ENV_DTS,
    'src/catalog-types.ts': p.types,
  }
}

// A refused value is never echoed: it may be a key typed in the wrong place.
function parseInitArgs(args: string[]) {
  const flags: Partial<Record<(typeof FLAGS)[string], string>> = {}
  const folders: string[] = []
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!
    if (!arg.startsWith('-')) {
      folders.push(arg)
      continue
    }
    const name = FLAGS[arg]
    if (!name) throw new Error(`unknown option ${arg.split('=')[0]}`)
    const value = args[++i]
    if (!value || value.startsWith('-')) throw new Error(`${arg} needs a value`)
    flags[name] = value
  }
  if (folders.length > 1) throw new Error('only one folder can be named')
  if (folders[0]?.startsWith('osn_')) throw new Error('the folder name looks like an API key; give a key with --key')
  return { ...flags, dir: folders[0] ?? '.' }
}

function serviceAddress(raw: string): string {
  let url: URL | undefined
  try {
    url = new URL(raw)
  } catch {
    url = undefined
  }
  const plain = url && !url.username && !url.password && !url.search && !url.hash && !/[$'"`#\\\s]/.test(url.href)
  if (!url || !plain || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
    throw new Error('the base URL must be a plain http or https address')
  }
  return url.href.replace(/\/+$/, '')
}

function requireEmpty(dir: string): void {
  if (!fs.existsSync(dir)) return
  if (!fs.statSync(dir).isDirectory()) throw new Error(`${dir} is not a folder`)
  if (fs.readdirSync(dir).some((entry) => entry !== '.git')) throw new Error(`${dir} is not empty; nothing was written`)
}

function packageName(dir: string): string {
  const name = path
    .basename(dir)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .slice(0, 214)
    .replace(/^[._-]+|[.-]+$/g, '')
  return name && name !== 'node_modules' ? name : 'osnova-configurator'
}

function firstCode(list: unknown): string | undefined {
  const first = Array.isArray(list) ? (list[0] as string | { code?: string } | undefined) : undefined
  const code = typeof first === 'string' ? first : first?.code
  return code && CONTEXT_CODE.test(code) ? code : undefined
}

export async function runInit(args: string[], io: InitIo): Promise<void> {
  const options = parseInitArgs(args)
  const catalogId = options.catalog
  if (!catalogId || !UUID.test(catalogId)) throw new Error('--catalog must be the catalog UUID')
  const lang = options.lang ?? 'en'
  if (lang !== 'en' && lang !== 'uk') throw new Error('--lang must be en or uk')
  const address = options.baseUrl ?? io.env.OSNOVA_BASE_URL
  if (!address) throw new Error('--base-url (or OSNOVA_BASE_URL) is required')
  const baseUrl = serviceAddress(address)
  if (options.key !== undefined && !PUBLISHABLE_KEY.test(options.key)) {
    throw new Error('--key must be a publishable key (osn_pk_...); a secret key never belongs in a web page')
  }
  const fromEnv = io.env.OSNOVA_API_KEY
  const key = options.key ?? (fromEnv && PUBLISHABLE_KEY.test(fromEnv) ? fromEnv : undefined)

  const dir = path.resolve(options.dir)
  requireEmpty(dir)

  const document = await io.load(catalogId, baseUrl, key)
  const region = firstCode(document.regions)
  const currency = firstCode(document.currencies)
  if (!region || !currency) throw new Error('the catalog needs at least one region and one currency')

  const files = projectFiles({
    name: packageName(dir),
    lang,
    baseUrl,
    catalogId,
    key,
    region,
    currency,
    types: generateCatalogTypes(document),
  })

  requireEmpty(dir)
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true })
  for (const [file, text] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, file), text, { encoding: 'utf8', flag: 'wx' })
  }

  io.log(`Created a configurator in ${dir}`)
  io.log('Next, in that folder: npm install, then npm run dev')
}
