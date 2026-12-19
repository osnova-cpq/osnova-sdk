/** Ends a `switch` over a discriminated union: a new variant makes this call fail to compile. */
export function assertNever(value: never): never {
  throw new Error(`unhandled variant: ${JSON.stringify(value)}`)
}
