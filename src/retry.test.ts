import {withRetry} from './retry.js'

const sleep = async () => {}
const options = {attempts: 3, baseDelayMs: 100, sleep}

function httpError(status: number) {
  return Object.assign(new Error(`HTTP ${status}`), {status})
}

test('returns immediately on success', async () => {
  const fn = vi.fn().mockResolvedValue('ok')

  await expect(withRetry(fn, options)).resolves.toBe('ok')
  expect(fn).toHaveBeenCalledTimes(1)
})

test('retries transient HTTP errors then succeeds', async () => {
  const fn = vi
    .fn()
    .mockRejectedValueOnce(httpError(502))
    .mockRejectedValueOnce(httpError(429))
    .mockResolvedValue('ok')

  await expect(withRetry(fn, options)).resolves.toBe('ok')
  expect(fn).toHaveBeenCalledTimes(3)
})

test('retries network errors, including nested causes', async () => {
  const fn = vi
    .fn()
    .mockRejectedValueOnce(Object.assign(new Error('reset'), {code: 'ECONNRESET'}))
    .mockRejectedValueOnce(new TypeError('fetch failed', {cause: {code: 'ETIMEDOUT'}}))
    .mockResolvedValue('ok')

  await expect(withRetry(fn, options)).resolves.toBe('ok')
  expect(fn).toHaveBeenCalledTimes(3)
})

test('does not retry non-transient errors', async () => {
  for (const error of [httpError(401), httpError(404), new Error('boom'), 'string', null]) {
    const fn = vi.fn().mockRejectedValue(error)

    await expect(withRetry(fn, options)).rejects.toBe(error)
    expect(fn).toHaveBeenCalledTimes(1)
  }
})

test('gives up after the configured attempts', async () => {
  const error = httpError(503)
  const fn = vi.fn().mockRejectedValue(error)

  await expect(withRetry(fn, options)).rejects.toBe(error)
  expect(fn).toHaveBeenCalledTimes(3)
})

test('backs off exponentially and reports each retry', async () => {
  const delays: number[] = []
  const onRetry = vi.fn()
  const fn = vi.fn().mockRejectedValue(httpError(500))

  await expect(
    withRetry(fn, {
      attempts: 4,
      baseDelayMs: 100,
      onRetry,
      sleep: async ms => {
        delays.push(ms)
      }
    })
  ).rejects.toThrow('HTTP 500')

  expect(delays).toEqual([100, 200, 400])
  expect(onRetry).toHaveBeenCalledTimes(3)
})

test('uses real timers by default', async () => {
  const fn = vi.fn().mockRejectedValueOnce(httpError(500)).mockResolvedValue('ok')

  await expect(withRetry(fn, {attempts: 2, baseDelayMs: 1})).resolves.toBe('ok')
})
