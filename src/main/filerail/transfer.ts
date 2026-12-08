import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { constants, createWriteStream } from 'node:fs'
import { chmod, copyFile, link, lstat, mkdir, open, readdir, realpath, rename, unlink } from 'node:fs/promises'
import path from 'node:path'
import type { Readable, Writable } from 'node:stream'
import { finished, pipeline } from 'node:stream/promises'
import { tr } from '../../shared/locale'
import { FileRailServiceError } from './errors'

type PathOperations = Pick<typeof path, 'join' | 'basename' | 'dirname' | 'relative' | 'isAbsolute' | 'sep'>
type Kind = 'directory' | 'file' | 'other'

export interface TransferFileSystem {
  paths: PathOperations
  identity: string
  realpath(path: string): Promise<string>
  kind(path: string): Promise<Kind | null>
  list(path: string): Promise<string[]>
  mkdir(path: string): Promise<void>
  read(path: string): Readable | Promise<Readable>
  /** Emits open only after exclusive creation. A finished pipeline has closed the file. */
  writeExclusive(path: string): Writable
  /** Consumes the staged file on success. Without overwrite, an existing target must survive. */
  publish(staged: string, target: string, overwrite: boolean): Promise<void>
  removeFile(path: string): Promise<void>
}

export interface TransferConflict {
  sourcePath: string
  destinationPath: string
  kind: 'file' | 'directory'
  destinationKind: Kind
  canOverwrite: boolean
}
export type TransferDecision = {action: 'skip'} | {action: 'overwrite'} | {action: 'rename', name: string}

export const localTransferFileSystem: TransferFileSystem = {
  paths: path, identity: 'local', realpath, list: readdir, mkdir, removeFile: unlink,
  async kind(file) {
    try {
      const stat = await lstat(file)
      return stat.isDirectory() ? 'directory' : stat.isFile() ? 'file' : 'other'
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
  },
  async read(file) {
    const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
    try {
      if (!(await handle.stat()).isFile()) throw new FileRailServiceError(tr("일반 파일과 폴더만 복사할 수 있습니다."))
      return handle.createReadStream()
    } catch (error) { await handle.close(); throw error }
  },
  writeExclusive: file => createWriteStream(file, {flags:'wx', mode:0o600}),
  async publish(staged, target, overwrite) {
    if (overwrite) {
      const existing = await lstat(target)
      if (!existing.isFile()) throw new FileRailServiceError(tr("같은 종류의 파일만 덮어쓸 수 있습니다."))
      await chmod(staged, existing.mode & 0o777)
      await rename(staged, target)
    } else {
      try { await link(staged, target) }
      catch (error) {
        // FAT/exFAT and some shared drives do not implement hard links.
        if (!['ENOTSUP','EOPNOTSUPP','EPERM','ENOSYS'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
        await copyFile(staged, target, constants.COPYFILE_EXCL)
      }
      await unlink(staged)
    }
  },
}

export function validateTransferName(paths: PathOperations, name: string) {
  const windowsInvalid = paths.sep === '\\' && (
    /[<>:"|?*\u0000-\u001f]|[. ]$/u.test(name) || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/iu.test(name)
  )
  if (!name || name === '.' || name === '..' || name.includes('\0') || paths.basename(name) !== name || windowsInvalid)
    throw new FileRailServiceError(tr("유효한 파일 또는 폴더 이름을 입력하세요."))
}

async function assertUnredirected(fs: TransferFileSystem, file: string) {
  if (fs.paths.relative(file, await fs.realpath(file)) !== '') throw new FileRailServiceError(tr("폴더 경로를 확인하세요."))
}

async function removeStage(fs: TransferFileSystem, staged: string) {
  await assertUnredirected(fs, fs.paths.dirname(staged))
  await fs.removeFile(staged)
}

async function stageFile(source: TransferFileSystem, file: string, target: TransferFileSystem, parent: string, signal?: AbortSignal) {
  const staged = target.paths.join(parent, `.workrail-${randomUUID()}.part`)
  const writer = target.writeExclusive(staged)
  // Do not unlink an existing file if exclusive creation failed.
  await once(writer, 'open')
  try {
    signal?.throwIfAborted()
    await assertUnredirected(source, file)
    await pipeline(await source.read(file), writer, {signal})
    return staged
  } catch (error) {
    const closed = finished(writer, {cleanup:true}).catch(() => {})
    writer.destroy()
    await closed
    await removeStage(target, staged)
    throw error
  }
}

export async function copyEntries(
  source: TransferFileSystem, paths: readonly string[], target: TransferFileSystem, destinationDir: string,
  resolveConflict: (conflict: TransferConflict) => Promise<TransferDecision>, signal?: AbortSignal,
): Promise<void> {
  signal?.throwIfAborted()
  if (!target.paths.isAbsolute(destinationDir) || paths.some(file => !source.paths.isAbsolute(file)))
    throw new FileRailServiceError(tr("파일의 전체 경로를 확인하세요."))
  const destination = await target.realpath(destinationDir)
  if (await target.kind(destination) !== 'directory') throw new FileRailServiceError(tr("대상 폴더를 찾을 수 없습니다."))
  const sameFilesystem = source.identity === target.identity

  // Snapshot names before writing. A network mount and an SFTP tab can expose the
  // same directory under unrelated paths, including our newly created descendants.
  type Entry = {file:string, name:string, children?:Entry[]}
  async function snapshot(file: string, name: string): Promise<Entry> {
    signal?.throwIfAborted()
    const kind = await source.kind(file)
    if (!kind || kind === 'other') throw new FileRailServiceError(tr("일반 파일과 폴더만 복사할 수 있습니다."))
    await assertUnredirected(source, file)
    const entry: Entry = {file, name}
    if (kind === 'directory') {
      entry.children = []
      for (const child of await source.list(file)) {
        validateTransferName(source.paths, child)
        entry.children.push(await snapshot(source.paths.join(file, child), child))
      }
    }
    return entry
  }

  async function copyOne(entry: Entry, parent: string) {
    const {file, children} = entry
    const kind = children ? 'directory' : 'file'
    let name = entry.name
    let staged: string | undefined
    try {
      for (;;) {
        signal?.throwIfAborted()
        validateTransferName(target.paths, name)
        const dest = target.paths.join(parent, name)
        const destinationKind = await target.kind(dest)
        let sameEntry = false
        if (sameFilesystem) {
          const canonical = destinationKind === 'file' || destinationKind === 'directory' ? await target.realpath(dest) : dest
          const relative = target.paths.relative(file, canonical)
          sameEntry = relative === ''
          if (kind === 'directory' && relative && relative !== '..' && !relative.startsWith(`..${target.paths.sep}`) && !target.paths.isAbsolute(relative))
            throw new FileRailServiceError(tr("폴더를 자신의 하위 폴더로 복사할 수 없습니다."))
        }
        const merge = kind === 'directory' && destinationKind === 'directory' && !sameEntry
        let overwrite = false
        if (destinationKind && !merge) {
          const canOverwrite = kind === 'file' && destinationKind === 'file' && !sameEntry
          const decision = await resolveConflict({sourcePath:file, destinationPath:dest, kind, destinationKind, canOverwrite})
          signal?.throwIfAborted()
          if (decision.action === 'skip') return
          if (decision.action === 'rename') { name = decision.name; continue }
          if (decision.action !== 'overwrite' || !canOverwrite) throw new FileRailServiceError(tr("같은 종류의 파일만 덮어쓸 수 있습니다."))
          overwrite = true
        }
        await assertUnredirected(target, parent)
        if (children) {
          await assertUnredirected(source, file)
          if (!merge) {
            try { await target.mkdir(dest) }
            catch (error) { if (await target.kind(dest)) continue; throw error }
          }
          for (const child of children) await copyOne(child, dest)
        } else {
          staged ??= await stageFile(source, file, target, parent, signal)
          signal?.throwIfAborted()
          await assertUnredirected(target, staged)
          try { await target.publish(staged, dest, overwrite) }
          catch (error) {
            // A concurrent copy can win exclusive creation after the initial stat.
            if (!overwrite && await target.kind(dest)) continue
            throw error
          }
          staged = undefined
        }
        return
      }
    } finally {
      if (staged) await removeStage(target, staged)
    }
  }
  const entries: Entry[] = []
  for (const file of new Set(paths)) {
    const name = source.paths.basename(file)
    validateTransferName(source.paths, name)
    const parent = await source.realpath(source.paths.dirname(file))
    entries.push(await snapshot(source.paths.join(parent, name), name))
  }
  for (const entry of entries) await copyOne(entry, destination)
}
