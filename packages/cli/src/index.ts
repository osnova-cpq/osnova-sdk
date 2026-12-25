import * as fs from 'node:fs'
import * as path from 'node:path'
import { parseArgs as nodeParseArgs } from 'node:util'
import type { CatalogDocument } from '@osnova-cpq/api-types'
import { createOsnova, HttpError } from '@osnova-cpq/client'
import { checkCatalogTypes } from './check'
import { AuthError, UsageError, formatParseArgsError, jsonErrorEnvelope } from './errors'
import { parseInitArgs, runInit } from './init'
import { generateCatalogTypes } from './typegen'
import { runSourceCommand } from './source'

export { checkCatalogTypes } from './check'
export { generateCatalogTypes } from './typegen'
export { runSourceCommand } from './source'

export function readCliVersion(): string {
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version?: unknown }
  return typeof pkg.version === 'string' && pkg.version ? pkg.version : '0.0.0'
}

export interface ParsedArgs {
  command?: string | undefined
  catalog?: string | undefined
  baseUrl?: string | undefined
  out?: string | undefined
  file?: string | undefined
  stdout?: boolean | undefined
  help?: boolean | undefined
  version?: boolean | undefined
  json?: boolean | undefined
  check?: boolean | undefined
  revision?: string | undefined
  wait?: string | undefined
  /** What is wrong with the arguments; nothing runs then. */
  problem?: string | undefined
}

const CLI_OPTIONS = {
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'V' },
  json: { type: 'boolean' },
  check: { type: 'boolean' },
  stdout: { type: 'boolean' },
  catalog: { type: 'string', short: 'c' },
  'base-url': { type: 'string', short: 'u' },
  out: { type: 'string', short: 'o' },
  file: { type: 'string', short: 'f' },
  revision: { type: 'string' },
  wait: { type: 'string' },
} as const

function hasFlagBeforeTerminator(rawArgs: string[], flag: string): boolean {
  for (const arg of rawArgs) {
    if (arg === '--') return false
    if (arg === flag) return true
  }
  return false
}

export function parseArgs(rawArgs: string[]): ParsedArgs {
  if (rawArgs[0] === 'init') {
    try {
      const initArgs = parseInitArgs(rawArgs.slice(1))
      return {
        command: 'init',
        help: initArgs.help,
        version: initArgs.version,
        catalog: initArgs.catalog,
        baseUrl: initArgs.baseUrl,
      }
    } catch (err) {
      return {
        command: 'init',
        problem: err instanceof Error ? err.message : 'invalid arguments',
      }
    }
  }

  let result: ReturnType<typeof nodeParseArgs<{ args: string[]; options: typeof CLI_OPTIONS; strict: true; allowPositionals: true; tokens: true }>>
  try {
    result = nodeParseArgs({
      args: rawArgs,
      options: CLI_OPTIONS,
      strict: true,
      allowPositionals: true,
      tokens: true,
    })
  } catch (err) {
    const command = rawArgs[0] && !rawArgs[0].startsWith('-') ? rawArgs[0] : undefined
    const wantsJson = hasFlagBeforeTerminator(rawArgs, '--json')
    return {
      ...(command ? { command } : {}),
      ...(wantsJson ? { json: true } : {}),
      problem: formatParseArgsError(err),
    }
  }

  const { values, positionals } = result
  const parsed: ParsedArgs = {
    command: positionals[0],
    help: values.help,
    version: values.version,
    json: values.json,
    check: values.check,
    stdout: values.stdout,
    catalog: values.catalog,
    baseUrl: values['base-url'],
    out: values.out,
    file: values.file,
    revision: values.revision,
    wait: values.wait,
  }

  // never ignored: a mistyped `push --check` would replace the draft. Only the flag's name is said, a value may be a key.
  if (positionals.length > 1) parsed.problem ??= 'unexpected argument'
  if (parsed.command === 'publish' && parsed.check) parsed.problem ??= 'publish has no --check; use osnova check'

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
    throw new UsageError(
      `Catalog "${catalogTarget}" is not a local file. --base-url (or OSNOVA_BASE_URL) is required to fetch it from the evaluation API.`,
    )
  }

  const client = createOsnova({ baseUrl, ...(apiKey ? { apiKey } : {}) })
  const catalog = await client.catalog(catalogTarget)
  return catalog.document
}

function printUsage(write: (line: string) => void = console.log): void {
  write(`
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
  --json          Emit a single JSON object on stdout (or { "error": { "code", "message" } } on stderr)
  --key           init: a publishable key (osn_pk_) for an unlisted catalog (default: OSNOVA_API_KEY, if publishable)
  --lang          init: the language of the generated page, en (default) or uk

typegen and check environment:
  OSNOVA_BASE_URL  the evaluation API address, when --base-url is not given
  OSNOVA_API_KEY   an API key (osn_pk_ or osn_sk_) for an unlisted catalog; keep a secret key secret

Catalog authoring (pull, diff, push, check, publish) environment:
  OSNOVA_SUPABASE_URL, OSNOVA_ANON_KEY (public), and OSNOVA_AUTHORING_KEY (osn_ak_..., keep it secret;
  OSNOVA_SESSION or OSNOVA_REFRESH_TOKEN also work for interactive use)
  -V, --version   Show the CLI version
  -h, --help      Show this help message
`)
}

function exitCodeForError(err: unknown): number {
  if (err instanceof UsageError || err instanceof SyntaxError) return 2
  if (err instanceof AuthError) return 4
  if (err instanceof HttpError && err.status === 401) return 4
  return 1
}

function errorCodeFor(err: unknown): string {
  if (err instanceof UsageError) return err.code
  if (err instanceof SyntaxError) return 'INVALID_JSON'
  if (err instanceof AuthError) return err.code
  if (err instanceof HttpError) return err.status === 401 ? 'AUTH_REFUSED' : (err.code || 'REMOTE_ERROR')
  if (err instanceof Error && 'syscall' in err && 'path' in err) return 'IO_ERROR'
  if (err instanceof Error && err.name === 'TimeoutError') return 'TIMEOUT'
  return 'ERROR'
}

export async function runCli(rawArgs: string[]): Promise<number> {
  const args = parseArgs(rawArgs)
  const json = Boolean(args.json)
  const baseUrl = args.baseUrl ?? process.env.OSNOVA_BASE_URL
  const apiKey = process.env.OSNOVA_API_KEY || undefined

  if (args.problem) {
    if (json) {
      console.error(jsonErrorEnvelope('USAGE_ERROR', args.problem))
      return 2
    }
    if (args.command === 'init') {
      console.error(`init failed: ${args.problem}`)
      return 2
    }
    console.error(`Error: ${args.problem}`)
    return 2
  }

  if (args.version) {
    const version = readCliVersion()
    console.log(json ? JSON.stringify({ version }) : version)
    return 0
  }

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
      return exitCodeForError(err)
    }
  }

  if (args.command === 'pull' || args.command === 'diff' || args.command === 'push' || args.command === 'publish') {
    return runSourceCommand(args.command, args, {
      fetch: globalThis.fetch,
      env: process.env,
      log: (l) => console.log(l),
      error: (l) => console.error(l),
    })
  }

  if (args.command === 'typegen') {
    if (!args.catalog) {
      if (json) console.error(jsonErrorEnvelope('USAGE_ERROR', '--catalog is required for typegen'))
      else console.error('Error: --catalog is required for typegen')
      return 2
    }
    if (!args.out && !args.stdout) {
      if (json) console.error(jsonErrorEnvelope('USAGE_ERROR', '--out or --stdout is required for typegen'))
      else console.error('Error: --out or --stdout is required for typegen')
      return 2
    }

    try {
      const doc = await loadCatalogDocument(args.catalog, baseUrl, apiKey)
      const code = generateCatalogTypes(doc)

      if (args.out) {
        const outDir = path.dirname(path.resolve(args.out))
        if (!fs.existsSync(outDir)) {
          fs.mkdirSync(outDir, { recursive: true })
        }
        fs.writeFileSync(path.resolve(args.out), code, 'utf8')
      }
      if (json) {
        console.log(JSON.stringify({
          ok: true,
          command: 'typegen',
          catalog: args.catalog,
          ...(args.out ? { out: args.out } : {}),
          ...(args.stdout ? { content: code } : {}),
        }))
      } else {
        if (args.stdout) {
          process.stdout.write(code)
        }
        if (args.out) {
          console.log(`Generated types successfully written to ${args.out}`)
        }
      }
      return 0
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (json) console.error(jsonErrorEnvelope(errorCodeFor(err), msg))
      else console.error(`typegen failed: ${msg}`)
      return exitCodeForError(err)
    }
  }

  if (args.command === 'check') {
    if (!args.file && (process.env.OSNOVA_AUTHORING_KEY || process.env.OSNOVA_SESSION || process.env.OSNOVA_REFRESH_TOKEN || process.env.OSNOVA_SUPABASE_URL)) {
      return runSourceCommand('check', args, {
        fetch: globalThis.fetch,
        env: process.env,
        log: (l) => console.log(l),
        error: (l) => console.error(l),
      })
    }
    if (!args.catalog) {
      if (json) console.error(jsonErrorEnvelope('USAGE_ERROR', '--catalog is required for check'))
      else console.error('Error: --catalog is required for check')
      return 2
    }
    if (!args.file) {
      if (json) console.error(jsonErrorEnvelope('USAGE_ERROR', '--file is required for check'))
      else console.error('Error: --file is required for check')
      return 2
    }

    try {
      const filePath = path.resolve(args.file)
      if (!fs.existsSync(filePath)) {
        const msg = `target file does not exist: ${args.file}`
        if (json) console.error(jsonErrorEnvelope('IO_ERROR', msg))
        else console.error(`Error: ${msg}`)
        return 1
      }
      const existing = fs.readFileSync(filePath, 'utf8')
      const doc = await loadCatalogDocument(args.catalog, baseUrl, apiKey)
      const res = checkCatalogTypes(doc, existing)

      if (res.inSync) {
        if (json) {
          console.log(JSON.stringify({
            ok: true,
            command: 'check',
            mode: 'types',
            in_sync: true,
            file: args.file,
            catalog: args.catalog,
          }))
        } else {
          console.log(`PASS: ${args.file} is in sync with catalog.`)
        }
        return 0
      } else {
        if (json) {
          console.error(jsonErrorEnvelope('DRIFT', `Drift detected in ${args.file}.`, {
            file: args.file,
            ...(res.diff ? { diff: res.diff } : {}),
          }))
        } else {
          console.error(`FAIL: drift detected in ${args.file}:`)
          if (res.diff) {
            console.error(res.diff)
          }
        }
        return 1
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (json) console.error(jsonErrorEnvelope(errorCodeFor(err), msg))
      else console.error(`check failed: ${msg}`)
      return exitCodeForError(err)
    }
  }

  if (json) {
    console.error(jsonErrorEnvelope('USAGE_ERROR', `Unknown command: ${args.command}`))
    return 2
  }
  console.error(`Unknown command: ${args.command}`)
  printUsage(console.error)
  return 2
}
