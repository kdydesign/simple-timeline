import path from 'node:path'
import {randomUUID} from 'node:crypto'
import type {FileRailEntry, FileRailListing, FileRailSide} from '../../shared/filerail'
import {tr} from '../../shared/locale'
import {FileRailServiceError} from './errors'
import type {TransferFileSystem} from './transfer'

export const invalid = () => new FileRailServiceError(tr("파일 작업 요청을 확인하세요."))

export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid()
  return value as Record<string, unknown>
}

export function identifier(value: unknown) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(value)) throw invalid()
  return value
}

export function entryName(value: unknown) {
  if (typeof value !== 'string' || !value) throw invalid()
  return value
}

// Typed addresses authorize a directory lookup. Mutation targets still come from recordListing.
export function browseAddress(paths: typeof path.posix, value: unknown) {
  if (typeof value !== 'string' || value.length > 32767 || value.includes('\0') || !paths.isAbsolute(value)) {
    throw new FileRailServiceError(tr("폴더의 절대 경로를 입력하세요."))
  }
  if (paths.sep === '\\') {
    const windowsPath = value.replaceAll('/', '\\')
    const drive = /^[a-z]:\\/i.test(windowsPath)
    const share = /^\\\\(?![?.]\\)[^\\]+\\[^\\]+/.test(windowsPath)
    if (!drive && !share) throw new FileRailServiceError(tr("폴더의 절대 경로를 입력하세요."))
  }
  return value
}

// A previously browsed folder was already canonical. Reject an intervening
// redirect instead of pasting into (or reading from) its new target.
export async function assertListedDirectory(fs: Pick<TransferFileSystem, 'paths' | 'realpath'>, directory: string) {
  if (fs.paths.relative(directory, await fs.realpath(directory)) !== '') {
    throw new FileRailServiceError(tr("폴더 경로를 확인하세요."))
  }
}

export class DirectoryScope {
  readonly token = randomUUID()
  private readonly reachable = new Set<string>()
  private readonly listed = new Map<string, Map<string, FileRailEntry>>()
  constructor(readonly side: FileRailSide, readonly remoteStart?: string) {}

  recordListing(listing: FileRailListing) {
    const paths = this.side.side === 'local' ? path : path.posix
    this.reachable.add(listing.home)
    this.reachable.add(listing.root)
    for (let current = listing.path; ; current = paths.dirname(current)) {
      this.reachable.add(current)
      if (paths.dirname(current) === current) break
    }
    const children = new Map<string, FileRailEntry>()
    for (const entry of listing.entries) {
      children.set(entry.name, entry)
      if (entry.kind === 'directory') this.reachable.add(entry.path)
    }
    this.listed.set(listing.path, children)
  }

  navigationPath(value: unknown) {
    if (typeof value !== 'string' || !this.reachable.has(value)) throw invalid()
    return value
  }

  listedDirectory(value: unknown) {
    if (typeof value !== 'string' || !this.listed.has(value)) throw invalid()
    return value
  }

  transferDirectory(value: unknown) {
    if (typeof value !== 'string') throw invalid()
    if (this.listed.has(value)) return value
    // A folder row is a valid drop target even before its contents have been opened.
    const paths = this.side.side === 'local' ? path : path.posix
    const entry = this.listed.get(paths.dirname(value))?.get(paths.basename(value))
    if (entry?.kind !== 'directory' || entry.path !== value) throw invalid()
    return value
  }

  child(directory: string, name: unknown) {
    if (typeof name !== 'string') throw invalid()
    const found = this.listed.get(directory)?.get(name)
    if (!found) throw invalid()
    return found.path
  }
}
