const TRANSIENT_STATUSES = [408, 429, 500, 502, 503, 504]
const TRANSIENT_CODES = [
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET'
]

export type RetryOptions = {
  attempts: number
  baseDelayMs: number
  onRetry?: (error: unknown, attempt: number, delayMs: number) => void
  sleep?: (ms: number) => Promise<void>
}

/**
 * Is this the kind of error that's likely to go away if we just try again?
 *
 * Octokit's RequestError carries an HTTP `status` (network failures surface as
 * 500), and Node network errors carry a `code`, possibly nested in `cause`.
 */
function isTransientError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false
  }

  const {status, code, cause} = error as {status?: unknown; code?: unknown; cause?: unknown}

  if (typeof status === 'number' && TRANSIENT_STATUSES.includes(status)) {
    return true
  }

  if (typeof code === 'string' && TRANSIENT_CODES.includes(code)) {
    return true
  }

  return cause !== undefined && cause !== error && isTransientError(cause)
}

/**
 * Run `fn`, retrying transient failures with exponential backoff.
 *
 * Non-transient errors (bad token, 404, etc.) are thrown immediately.
 */
export async function withRetry<T>(fn: () => Promise<T>, options: RetryOptions): Promise<T> {
  const {attempts, baseDelayMs, onRetry, sleep = defaultSleep} = options

  for (let attempt = 1; ; attempt++) {
    try {
      return await fn()
    } catch (error) {
      if (attempt >= attempts || !isTransientError(error)) {
        throw error
      }

      const delayMs = baseDelayMs * 2 ** (attempt - 1)
      onRetry?.(error, attempt, delayMs)
      await sleep(delayMs)
    }
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}
