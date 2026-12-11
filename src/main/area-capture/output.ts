import {randomUUID} from 'node:crypto'
import {link, mkdir, mkdtemp, open, rename, rm} from 'node:fs/promises'
import {join} from 'node:path'

async function publishDirectory(temp: string, folder: string, base: string, extension: string) {
  // FAT/exFAT cannot hard-link a file. Publish the containing directory atomically instead.
  // A populated directory cannot replace a file or another nonempty directory.
  const stage = await mkdtemp(join(folder, '.workrail-'))
  const filename = base + '.' + extension
  const target = join(folder, base + '-' + randomUUID())
  try {
    await rename(temp, join(stage, filename))
    await rename(stage, target)
    return join(target, filename)
  } catch (error) {
    await rm(stage, {recursive:true, force:true})
    throw error
  }
}

export async function openCaptureOutput(folder: string, extension: 'mp4' | 'gif' | 'png', date = new Date()) {
  await mkdir(folder, {recursive:true})
  const temp = join(folder, '.workrail-' + randomUUID() + '.part')
  const handle = await open(temp, 'wx', 0o600)
  const base = 'WorkRail-' + date.toISOString().replace(/[:.]/g, '-')
  let bytesWritten = 0
  let clean = false
  let published = false
  const discard = async () => {
    if (clean) return
    try {
      await handle.close()
      await rm(temp, {force:true})
      clean = true
    } catch (error) {
      // A temporary-link cleanup failure after publication cannot undo a successful capture.
      if (!published) throw error
    }
  }
  return {
    async write(chunk: Uint8Array) {
      let offset = 0
      while (offset < chunk.byteLength) {
        const result = await handle.write(chunk, offset, chunk.byteLength - offset)
        if (!result.bytesWritten) throw new Error('Capture write stopped')
        offset += result.bytesWritten
        bytesWritten += result.bytesWritten
      }
    },
    async commit() {
      try {
        if (!bytesWritten) throw new Error('Capture produced no bytes')
        await handle.sync()
        await handle.close()
        for (let index = 0; ; index++) {
          const path = join(folder, base + (index ? '-' + index : '') + '.' + extension)
          try {
            await link(temp, path)
            published = true
            return path
          } catch (error) {
            const code = (error as NodeJS.ErrnoException).code ?? ''
            if (code === 'EEXIST') continue
            const unsupported = ['ENOTSUP','EOPNOTSUPP','EPERM','ENOSYS','EINVAL'].includes(code) ||
              (process.platform === 'win32' && code === 'EISDIR')
            if (!unsupported) throw error
            const file = await publishDirectory(temp, folder, base, extension)
            published = true
            return file
          }
        }
      } finally { await discard() }
    },
    discard,
  }
}
