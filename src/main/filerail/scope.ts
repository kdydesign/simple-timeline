import path from 'node:path'
import {randomUUID} from 'node:crypto'
import type {FileRailListing, FileRailSide} from '../../shared/filerail'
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
  private readonly listed = new Map<string, Map<string, string>>()
  constructor(readonly side: FileRailSide, readonly profileId?: string) {}

  recordListing(listing: FileRailListing) {
    const paths = this.side.side === 'local' ? path : path.posix
    this.reachable.add(listing.home)
    this.reachable.add(listing.root)
    for (let current = listing.path; ; current = paths.dirname(current)) {
      this.reachable.add(current)
      if (paths.dirname(current) === current) break
    }
    const children = new Map<string, string>()
    for (const entry of listing.entries) {
      children.set(entry.name, entry.path)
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

  child(directory: string, name: unknown) {
    if (typeof name !== 'string') throw invalid()
    const found = this.listed.get(directory)?.get(name)
    if (!found) throw invalid()
    return found
  }
}
