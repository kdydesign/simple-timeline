import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, readdir, realpath, rename, rmdir, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import path, { posix } from 'node:path'
import { Writable } from 'node:stream'
import type { FileEntryWithStats, SFTPWrapper, Stats } from 'ssh2'
import type { FileRailEntry, FileRailListing } from '../../shared/filerail'
import { tr } from '../../shared/locale'
import { FileRailServiceError } from './errors'
import { transferStat, validateTransferName, type TransferFileSystem } from './transfer'

type PathApi = typeof posix
type EntryKind = FileRailEntry['kind']
type CreateKind = 'file' | 'directory'
type Complete = (error?: Error | null) => void

const exists = () => new FileRailServiceError(tr("같은 이름의 파일이나 폴더가 있습니다."))

function absolute(paths: PathApi, input: string) {
  if (typeof input !== 'string' || input.includes('\0') || !paths.isAbsolute(input)) {
    throw new FileRailServiceError(tr("폴더 경로를 확인하세요."))
  }
  return paths.normalize(input)
}

function child(paths: PathApi, parent: string, name: string) {
  validateTransferName(paths, name)
  return paths.join(absolute(paths, parent), name)
}

// Listings expose canonical paths. Recheck the listed folder before mutating its children.
function checkFolder(paths: PathApi, folder: string, current: string) {
  if (paths.relative(folder, current) !== '') throw new FileRailServiceError(tr("폴더 경로를 확인하세요."))
}

function kind(stat: {isDirectory(): boolean; isFile(): boolean; isSymbolicLink(): boolean}): EntryKind {
  if (stat.isDirectory()) return 'directory'
  if (stat.isFile()) return 'file'
  return stat.isSymbolicLink() ? 'symlink' : 'other'
}

function listing(paths: PathApi, folder: string, home: string, entries: FileRailEntry[]): FileRailListing {
  entries.sort((a, b) => Number(b.kind === 'directory') - Number(a.kind === 'directory') ||
    a.name.localeCompare(b.name, undefined, {numeric: true}))
  return {path: folder, root: paths.parse(folder).root, parent: paths.dirname(folder), home, entries}
}

export class LocalFileSystem {
  readonly home = homedir()
  constructor(private readonly trashItem: (item: string) => Promise<void>) {}

  async browse(input: string): Promise<FileRailListing> {
    const folder = await realpath(absolute(path, input))
    const names = await readdir(folder)
    const entries: FileRailEntry[] = []
    // Limit simultaneous stat operations when a folder contains many thousands of files.
    for (let start = 0; start < names.length; start += 32) {
      const batch = await Promise.all(names.slice(start, start + 32).map(async name => {
        const target = path.join(folder, name)
        try {
          const stat = await lstat(target)
          return {name, path: target, kind: kind(stat), size: stat.size, modifiedAt: stat.mtimeMs}
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
        }
      }))
      for (const entry of batch) if (entry) entries.push(entry)
    }
    return listing(path, folder, this.home, entries)
  }

  async create(parent: string, name: string, type: CreateKind) {
    const target = child(path, parent, name)
    checkFolder(path, parent, await realpath(parent))
    if (type === 'directory') await mkdir(target)
    else await (await open(target, 'wx')).close()
  }

  async rename(parent: string, name: string, newName: string) {
    const source = child(path, parent, name)
    const target = child(path, parent, newName)
    if (source === target) return
    checkFolder(path, parent, await realpath(parent))
    const directory = (await lstat(source)).isDirectory()
    // Windows refuses to replace a directory with MoveFileEx. POSIX rename
    // can replace an existing empty directory or file, so reserve the name.
    if (directory && process.platform === 'win32') return rename(source, target)
    let reserved
    try {
      if (directory) {
        await mkdir(target)
        reserved = await lstat(target)
      } else {
        const handle = await open(target, 'wx', 0o600)
        try { reserved = await handle.stat() }
        finally { await handle.close() }
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw exists()
      throw error
    }
    try {
      await rename(source, target)
    } catch (error) {
      // Restore the previously absent name if this reservation still owns it.
      const current = await lstat(target).catch(() => undefined)
      if (current && current.dev === reserved.dev && current.ino === reserved.ino) {
        if (directory) await rmdir(target)
        else if (current.size === 0) await unlink(target)
      }
      throw error
    }
  }

  async remove(parent: string, name: string) {
    const target = child(path, parent, name)
    checkFolder(path, parent, await realpath(parent))
    return this.trashItem(target)
  }
}

function request<T>(run: (done: (err: Error | undefined, result: T) => void) => void): Promise<T> {
  return new Promise((resolve, reject) => run((err, result) => err ? reject(err) : resolve(result)))
}

function command(run: (done: Complete) => void): Promise<void> {
  return new Promise((resolve, reject) => run(err => err ? reject(err) : resolve()))
}

function missing(error: unknown) {
  return (error as {code?: number})?.code === 2
}

export class SftpFileSystem implements TransferFileSystem {
  readonly paths = posix
  constructor(private readonly sftp: SFTPWrapper, readonly home: string, readonly identity: string) {}

  realpath(target: string): Promise<string> {
    return request(done => this.sftp.realpath(target, done))
  }

  private async entries(folder: string) {
    const rows = await request<FileEntryWithStats[]>(done => this.sftp.readdir(folder, done))
    return rows.filter(row => row.filename !== '.' && row.filename !== '..').map(row => {
      // A directory response must only name immediate children, including during recursive deletion.
      validateTransferName(posix, row.filename)
      return row
    })
  }

  // Read one response at a time so transfer limits apply before ssh2 accumulates the whole directory.
  async scanNames(folder: string, visit: (name: string) => void, signal?: AbortSignal) {
    const handle = await request<Buffer>(done => this.sftp.opendir(folder, done))
    let emptyPages = 0
    try {
      for (;;) {
        signal?.throwIfAborted()
        let page: FileEntryWithStats[]
        try { page = await request(done => this.sftp.readdir(handle, done)) }
        catch (error) {
          if ((error as {code?: number}).code === 1) return // SSH_FX_EOF
          throw error
        }
        // ssh2 filters "." and ".."; those two names can each occupy a page.
        if (!page.length && ++emptyPages > 2) throw new FileRailServiceError(tr("폴더 경로를 확인하세요."))
        for (const row of page) visit(row.filename)
      }
    } finally {
      await command(done => this.sftp.close(handle, done))
    }
  }

  async list(folder: string) {
    return (await this.entries(folder)).map(row => row.filename)
  }

  async browse(input: string): Promise<FileRailListing> {
    const folder = absolute(posix, await this.realpath(absolute(posix, input)))
    const rows = await this.entries(folder)
    const entries: FileRailEntry[] = []
    for (let start = 0; start < rows.length; start += 32) {
      const batch = await Promise.all(rows.slice(start, start + 32).map(async ({filename: name, attrs}) => {
        const target = posix.join(folder, name)
        let stat = attrs
        // SFTP v3 allows READDIR to omit attributes. Some servers provide file
        // types only in LSTAT. Other missing metadata stays unknown in the list.
        if (!(attrs.mode & constants.S_IFMT)) {
          try {
            stat = await request<Stats>(done => this.sftp.lstat(target, done))
          } catch (error) {
            if (![2, 3, 8].includes((error as {code: number}).code)) throw error
          }
        }
        const size = stat.size ?? attrs.size
        const mtime = stat.mtime ?? attrs.mtime
        return {name, path: target, kind: kind(stat), size: Number.isFinite(size) ? size : null,
          modifiedAt: Number.isFinite(mtime) ? mtime * 1000 : null}
      }))
      entries.push(...batch)
    }
    return listing(posix, folder, this.home, entries)
  }

  private async attributes(target: string) {
    try {
      return await request<Stats>(done => this.sftp.lstat(target, done))
    } catch (error) {
      if (missing(error)) return null
      throw error
    }
  }

  async stat(target: string) {
    const stat = await this.attributes(target)
    return stat && transferStat(stat)
  }

  mkdir(target: string) {
    return command(done => this.sftp.mkdir(target, done))
  }

  async create(parent: string, name: string, type: CreateKind) {
    const target = child(posix, parent, name)
    checkFolder(posix, parent, await this.realpath(parent))
    if (type === 'directory') return this.mkdir(target)
    const handle = await request<Buffer>(done => this.sftp.open(target, 'wx', done))
    await command(done => this.sftp.close(handle, done))
  }

  async rename(parent: string, name: string, newName: string) {
    const source = child(posix, parent, name)
    const target = child(posix, parent, newName)
    if (source === target) return
    checkFolder(posix, parent, await this.realpath(parent))
    // SFTP v3 RENAME specifically requires the destination to be absent.
    return command(done => this.sftp.rename(source, target, done))
  }

  async remove(parent: string, name: string): Promise<void> {
    const target = child(posix, parent, name)
    if ((await this.stat(target))?.kind === 'directory') {
      checkFolder(posix, target, await this.realpath(target))
      for (const entry of await this.list(target)) await this.remove(target, entry)
      checkFolder(posix, parent, await this.realpath(parent))
      await command(done => this.sftp.rmdir(target, done))
    } else {
      checkFolder(posix, parent, await this.realpath(parent))
      await this.removeFile(target)
    }
  }

  removeFile(target: string) {
    return command(done => this.sftp.unlink(target, done))
  }

  read(target: string) {
    return this.sftp.createReadStream(target)
  }

  writeExclusive(target: string) {
    // The ssh2 WriteStream emits finish before the server acknowledges CLOSE.
    const sftp = this.sftp
    let handle: Buffer | undefined
    let offset = 0
    const close = (done: Complete) => {
      const opened = handle
      handle = undefined
      if (opened) sftp.close(opened, done)
      else done()
    }
    const writer = new Writable({
      construct(done) {
        sftp.open(target, 'wx', 0o600, (error, file) => {
          if (error) return done(error)
          handle = file
          writer.emit('open', file)
          done()
        })
      },
      write(data: Buffer, _encoding, done) {
        sftp.write(handle!, data, 0, data.length, offset, error => {
          if (!error) offset += data.length
          done(error)
        })
      },
      final: close,
      destroy(error, done) {
        close(closeError => done(error || closeError))
      },
    })
    return {stream: writer, get bytesWritten() { return offset }}
  }

  async publish(staged: string, target: string, overwrite: boolean) {
    const move = (from: string, to: string) => command(done => this.sftp.rename(from, to, done))
    if (!overwrite) return move(staged, target)
    const existing = await this.attributes(target)
    if (!existing) return move(staged, target)
    if (!existing.isFile()) throw exists()
    // Replacing a staged file also replaces its mode. Keep the original's
    // ordinary access bits on servers supporting POSIX file permissions.
    if (typeof existing.mode === 'number') {
      const permissions = existing.mode & 0o777
      const stage = await this.attributes(staged)
      if (!stage?.isFile()) throw new FileRailServiceError(tr("일반 파일과 폴더만 복사할 수 있습니다."))
      if ((stage.mode & 0o777) !== permissions) {
        try {
          await command(done => this.sftp.chmod(staged, permissions, done))
        } catch (error) {
          if ((error as {code?: number}).code !== 8) throw error
        }
      }
    }
    try {
      await command(done => this.sftp.ext_openssh_rename(staged, target, done))
      return
    } catch (error) {
      // ssh2 rejects synchronously when the server did not advertise POSIX rename.
      if ((error as Error).message !== 'Server does not support this extended request' &&
          (error as {code?: number}).code !== 8) throw error
    }
    const backup = posix.join(posix.dirname(target), '.workrail-backup-' + randomUUID())
    await move(target, backup)
    try {
      await move(staged, target)
    } catch (error) {
      try {
        await move(backup, target)
      } catch {
        throw new FileRailServiceError(tr("원본을 복원할 수 없습니다. 원본 보관 경로: {0}", backup))
      }
      throw error
    }
    await this.removeFile(backup)
  }
}
