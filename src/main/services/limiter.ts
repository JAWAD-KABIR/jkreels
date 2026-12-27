/** Runs at most `max` jobs at once; the rest wait in line and can be cancelled while waiting. */
export function createLimiter(max: number) {
  let active = 0
  const queue: Array<() => void> = []

  return async function run<T>(fn: () => Promise<T>, opts: { signal?: AbortSignal; onWait?: () => void } = {}): Promise<T> {
    if (opts.signal?.aborted) throw new Error('Cancelled')
    if (active < max) active++
    else {
      opts.onWait?.()
      // A finishing job hands its slot straight to the next one in line
      await new Promise<void>((resolve, reject) => {
        const start = (): void => {
          opts.signal?.removeEventListener('abort', abort)
          resolve()
        }
        const abort = (): void => {
          queue.splice(queue.indexOf(start), 1)
          reject(new Error('Cancelled'))
        }
        opts.signal?.addEventListener('abort', abort, { once: true })
        queue.push(start)
      })
    }
    try {
      return await fn()
    } finally {
      const next = queue.shift()
      if (next) next()
      else active--
    }
  }
}
