import fs from 'fs'

/** Parses a single HTTP byte range. Returns null when it cannot be satisfied. */
export function parseByteRange(header: string, fileSize: number): { start: number; end: number } | null {
  const m = header.trim().match(/^bytes=(\d*)-(\d*)$/)
  if (!m || (!m[1] && !m[2]) || fileSize <= 0) return null

  if (!m[1]) {
    // Suffix range: last N bytes
    const suffix = parseInt(m[2], 10)
    if (suffix <= 0) return null
    return { start: Math.max(0, fileSize - suffix), end: fileSize - 1 }
  }

  const start = parseInt(m[1], 10)
  const end = m[2] ? Math.min(parseInt(m[2], 10), fileSize - 1) : fileSize - 1
  if (start >= fileSize || end < start) return null
  return { start, end }
}

/**
 * Streams a file with one read per pull. Seeking cancels responses constantly, and
 * Readable.toWeb() can throw "Controller is already closed" when that happens.
 */
export function fileToWebStream(filePath: string, start = 0, end?: number): ReadableStream<Uint8Array> {
  const CHUNK = 256 * 1024
  let handle: fs.promises.FileHandle | null = null
  let position = start
  let cancelled = false

  return new ReadableStream<Uint8Array>({
    async start() {
      const opened = await fs.promises.open(filePath, 'r')
      // cancel() can arrive while the file is still opening
      if (cancelled) await opened.close()
      else handle = opened
    },
    async pull(controller) {
      if (!handle) return
      try {
        const want = end === undefined ? CHUNK : Math.min(CHUNK, end - position + 1)
        const buf = new Uint8Array(Math.max(0, want))
        const { bytesRead } = want > 0 ? await handle.read(buf, 0, want, position) : { bytesRead: 0 }
        if (!handle) return // cancelled while reading
        if (bytesRead === 0) {
          const h = handle
          handle = null
          await h.close()
          controller.close()
          return
        }
        position += bytesRead
        controller.enqueue(buf.subarray(0, bytesRead))
      } catch (err) {
        const h = handle
        handle = null
        await h?.close().catch(() => undefined)
        // A cancelled stream has no handle left and needs no error
        if (h) controller.error(err)
      }
    },
    async cancel() {
      cancelled = true
      const h = handle
      handle = null
      await h?.close().catch(() => undefined)
    }
  })
}
