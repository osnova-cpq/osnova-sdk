import * as fs from 'node:fs'
import * as path from 'node:path'
import type { CatalogDocument } from '@osnova-cpq/api-types'
import { createOsnova } from '@osnova-cpq/client'
import { checkCatalogTypes } from './check'
import { runInit } from './init'
import { generateCatalogTypes } from './typegen'
import { runSourceCommand } from './source'

export { checkCatalogTypes } from './check'
export { generateCatalogTypes } from './typegen'
export { runSourceCommand } from './source'

export interface ParsedArgs {
  command?: string | undefined
  catalog?: string | undefined
  baseUrl?: string | undefined
  out?: string | undefined
  file?: string | undefined
  stdout?: boolean | undefined
  help?: boolean | undefined
  check?: boolean | undefined
  revision?: string | undefined
  wait?: string | undefined
}

export function parseArgs(rawArgs: string[]): ParsedArgs {
  const parsed: ParsedArgs = {}
  let i = 0

  if (rawArgs.length > 0 && !rawArgs[0]?.startsWith('-')) {
    parsed.command = rawArgs[0]
    i = 1
  }

  while (i < rawArgs.length) {
    const arg = rawArgs[i]
    if (!arg) {
      i++
      continue
    }

    if (arg === '--help' || arg === '-h') {
      parsed.help = true
      i++
    } else if (arg === '--check') {
      parsed.check = true
      i++
    } else if (arg === '--revision') {
      parsed.revision = rawArgs[i + 1]
      i += 2
    } else if (arg === '--wait') {
      parsed.wait = rawArgs[i + 1]
      i += 2
    } else if (arg === '--stdout') {
      parsed.stdout = true
      i++
    } else if (arg === '--catalog' || arg === '-c') {
      parsed.catalog = rawArgs[i + 1]
      i += 2
    } else if (arg === '--base-url' || arg === '-u') {
      parsed.baseUrl = rawArgs[i + 1]
      i += 2
    } else if (arg === '--out' || arg === '-o') {
      parsed.out = rawArgs[i + 1]
      i += 2
    } else if (arg === '--file' || arg === '-f') {
      parsed.file = rawArgs[i + 1]
      i += 2
    } else {
      i++
    }
  }

  return parsed
}

/**
 * The catalog document from a local file, or from the evaluation API. An unlisted catalog needs a key: it is read from the
 * environment (OSNOVA_API_KEY), never from a flag, so it stays out of shell history and CI logs.
 */
async function loadCatalogDocument(
  catalogTarget: string,
  baseUrl?: string,
  apiKey?: string,
): Promise<CatalogDocument> {
  // Check if it's a local file path
  if (fs.existsSync(catalogTarget)) {
    const raw = fs.readFileSync(catalogTarget, 'utf8')
    return JSON.parse(raw) as CatalogDocument
  }

  if (!baseUrl) {
    throw new Error(
      `Catalog "${catalogTarget}" is not a local file. --base-url (or OSNOVA_BASE_URL) is required to fetch it from the evaluation API.`,
    )
  }

  const client = createOsnova({ baseUrl, ...(apiKey ? { apiKey } : {}) })
  const catalog = await client.catalog(catalogTarget)
  return catalog.document
}

function printUsage(): void {
  console.log(`
Osnova CLI - CPQ tooling

Usage:
  osnova init [dir] --catalog <uuid> [--key <osn_pk_...>] [--base-url <url>] [--lang uk|en]
  osnova typegen --catalog <id|version|path> [--base-url <url>] --out <path>
  osnova check   --catalog <id|version|path> [--base-url <url>] --file <path>
  osnova check   --catalog <uuid> [--wait <seconds>]
  osnova publish --catalog <uuid> [--wait <seconds>]
  osnova pull    --catalog <uuid> --file <catalog.json>
  osnova diff    --catalog <uuid> --file <catalog.json>
  osnova push    --catalog <uuid> --file <catalog.json> [--check] [--revision <n>]

Options:
  -c, --catalog   Catalog UUID, ruleset version, or path to CatalogDocument JSON file
  -u, --base-url  Evaluation API base URL (required if catalog is remote; default: OSNOVA_BASE_URL)
  -o, --out       Output file path for generated TypeScript declarations
  -f, --file      Path to existing TypeScript file to verify against drift
  --check         push: check only, write nothing
  --revision      push/diff: the draft revision the file was pulled at (default: <file>.revision)
  --wait          check/publish: maximum seconds to wait for the publish worker (default: 60)
  --stdout        Print generated declarations to stdout
  --key           init: a publishable key (osn_pk_) for an unlisted catalog (default: OSNOVA_API_KEY, if publishable)
  --lang          init: the language of the generated page, en (default) or uk

typegen and check environment:
  OSNOVA_BASE_URL  the evaluation API address, when --base-url is not given
  OSNOVA_API_KEY   an API key (osn_pk_ or osn_sk_) for an unlisted catalog; keep a secret key secret

Catalog authoring (pull, diff, push, check, publish) environment:
  OSNOVA_SUPABASE_URL, OSNOVA_ANON_KEY (public), and OSNOVA_AUTHORING_KEY (osn_ak_..., keep it secret;
  OSNOVA_SESSION or OSNOVA_REFRESH_TOKEN also work for interactive use)
  -h, --help      Show this help message
`)
}

export async function runCli(rawArgs: string[]): Promise<number> {
  const args = parseArgs(rawArgs)
  const baseUrl = args.baseUrl ?? process.env.OSNOVA_BASE_URL
  const apiKey = process.env.OSNOVA_API_KEY || undefined

  if (args.help || !args.command) {
    printUsage()
    return 0
  }

  if (args.command === 'init') {
    try {
      await runInit(rawArgs.slice(1), { env: process.env, load: loadCatalogDocument, log: (l) => console.log(l) })
      return 0
    } catch (err) {
      console.error(`init failed: ${err instanceof Error ? err.message : String(err)}`)
      return 1
    }
  }

  if (args.command === 'pull' || args.command === 'diff' || args.command === 'push' || args.command === 'publish') {
    return runSourceCommand(args.command, args, { fetch: globalThis.fetch, env: process.env, log: (l) => console.log(l) })
  }

  if (args.command === 'typegen') {
    if (!args.catalog) {
      console.error('Error: --catalog is required for typegen')
      return 1
    }
    if (!args.out && !args.stdout) {
      console.error('Error: --out or --stdout is required for typegen')
      return 1
    }

    try {
      const doc = await loadCatalogDocument(args.catalog, baseUrl, apiKey)
      const code = generateCatalogTypes(doc)

      if (args.stdout) {
        process.stdout.write(code)
      }
      if (args.out) {
        const outDir = path.dirname(path.resolve(args.out))
        if (!fs.existsSync(outDir)) {
          fs.mkdirSync(outDir, { recursive: true })
        }
        fs.writeFileSync(path.resolve(args.out), code, 'utf8')
        console.log(`Generated types successfully written to ${args.out}`)
      }
      return 0
    } catch (err) {
      console.error(`typegen failed: ${err instanceof Error ? err.message : String(err)}`)
      return 1
    }
  }

  if (args.command === 'check') {
    if (!args.file && (process.env.OSNOVA_AUTHORING_KEY || process.env.OSNOVA_SESSION || process.env.OSNOVA_REFRESH_TOKEN || process.env.OSNOVA_SUPABASE_URL)) {
      return runSourceCommand('check', args, { fetch: globalThis.fetch, env: process.env, log: (l) => console.log(l) })
    }
    if (!args.catalog) {
      console.error('Error: --catalog is required for check')
      return 1
    }
    if (!args.file) {
      console.error('Error: --file is required for check')
      return 1
    }

    try {
      const filePath = path.resolve(args.file)
      if (!fs.existsSync(filePath)) {
        console.error(`Error: target file does not exist: ${args.file}`)
        return 1
      }
      const existing = fs.readFileSync(filePath, 'utf8')
      const doc = await loadCatalogDocument(args.catalog, baseUrl, apiKey)
      const res = checkCatalogTypes(doc, existing)

      if (res.inSync) {
        console.log(`PASS: ${args.file} is in sync with catalog.`)
        return 0
      } else {
        console.error(`FAIL: drift detected in ${args.file}:`)
        if (res.diff) {
          console.error(res.diff)
        }
        return 1
      }
    } catch (err) {
      console.error(`check failed: ${err instanceof Error ? err.message : String(err)}`)
      return 1
    }
  }

  console.error(`Unknown command: ${args.command}`)
  printUsage()
  return 1
}
