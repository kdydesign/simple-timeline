import {constants} from 'node:fs'
import {open} from 'node:fs/promises'

export async function readBounded(file: string, limit: number) {
  const handle = await open(file, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.size > limit) throw Error()
    // One extra byte detects a file growing between stat and read without unbounded allocation.
    const data = Buffer.alloc(stat.size + 1)
    let offset = 0
    while (offset < data.length) {
      const {bytesRead} = await handle.read(data, offset, data.length - offset, null)
      if (!bytesRead) break
      offset += bytesRead
    }
    if (offset !== stat.size) throw Error()
    return data.subarray(0, offset)
  } finally {
    await handle.close()
  }
}
