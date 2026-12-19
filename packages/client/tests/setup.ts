import { afterEach, beforeEach } from 'vitest'

let unhandledRejections: unknown[] = []

const rejectionHandler = (reason: unknown) => {
  unhandledRejections.push(reason)
}

beforeEach(() => {
  unhandledRejections = []
  process.on('unhandledRejection', rejectionHandler)
})

afterEach(() => {
  process.off('unhandledRejection', rejectionHandler)
  if (unhandledRejections.length > 0) {
    const err = unhandledRejections[0]
    const details = err instanceof Error ? err.stack ?? err.message : String(err)
    throw new Error(`Test failed due to unhandled promise rejection: ${details}`)
  }
})
