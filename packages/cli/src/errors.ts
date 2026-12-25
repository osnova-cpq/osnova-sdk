// Internal error types and safe argument-parser error formatting for @osnova-cpq/cli.
// Secret values (keys, tokens, or inline flag values) are never echoed in error messages.

export class UsageError extends Error {
  readonly code: string
  constructor(message: string, code = 'USAGE_ERROR') {
    super(message)
    this.name = 'UsageError'
    this.code = code
  }
}

export class AuthError extends Error {
  readonly code: string
  constructor(message: string, code = 'AUTH_REFUSED') {
    super(message)
    this.name = 'AuthError'
    this.code = code
  }
}

export class RemoteError extends Error {
  readonly code: string
  constructor(message: string, code = 'REMOTE_ERROR') {
    super(message)
    this.name = 'RemoteError'
    this.code = code
  }
}

/** Formats node:util parseArgs errors using only the option name; never echoes an option value. */
export function formatParseArgsError(err: unknown): string {
  if (!(err instanceof Error)) return 'invalid arguments'
  const code = (err as { code?: unknown }).code
  const msg = err.message

  if (code === 'ERR_PARSE_ARGS_UNKNOWN_OPTION') {
    const match = /Unknown option '([^']+)'/.exec(msg)
    const opt = (match?.[1] ?? '').split('=')[0]
    return opt ? `unknown option ${opt}` : 'unknown option'
  }

  if (code === 'ERR_PARSE_ARGS_INVALID_OPTION_VALUE') {
    const match = /Option '([^']+)'/.exec(msg)
    const parts = (match?.[1] ?? '').split(',').map((s) => s.trim().split(/\s+/)[0] ?? '').filter(Boolean)
    const preferred = parts.find((p) => p.startsWith('--')) ?? parts[0] ?? ''
    const opt = preferred.split('=')[0] || 'option'
    if (msg.includes('does not take an argument')) return `${opt} does not take a value`
    return `${opt} needs a value`
  }

  if (code === 'ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL') {
    return 'unexpected argument'
  }

  return 'invalid arguments'
}

export function jsonErrorEnvelope(code: string, message: string, extra?: Record<string, unknown>): string {
  return JSON.stringify({ error: { code, message, ...extra } })
}
