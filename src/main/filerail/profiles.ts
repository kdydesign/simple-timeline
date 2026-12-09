import { randomUUID } from 'node:crypto'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { posix, sep, win32 } from 'node:path'
import type { FileRailProfile, FileRailProfileInput } from '../../shared/filerail'
import { fileRailPathError } from '../../shared/filerail-path'
import { tr } from '../../shared/locale'
import { isTermRailEndpoint } from '../../shared/termrail-ssh'
import { FileRailServiceError } from './errors'

const invalid = () => new FileRailServiceError(tr("이름과 필수 입력값을 확인하세요."))

function field(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || /[\x00-\x1f\x7f]/u.test(value)) throw invalid()
  return value.trim()
}

function startPath(value: unknown, windows: boolean, stored: boolean) {
  if (value === undefined || value === '') return undefined
  if (typeof value !== 'string') throw invalid()
  if (stored) {
    // Keep profiles written with the original absolute-path rules readable and editable.
    if (value.includes('\0') || !(windows ? win32 : posix).isAbsolute(value)) throw invalid()
  } else {
    const error = fileRailPathError(value, windows)
    if (error) throw new FileRailServiceError(error)
  }
  return value
}

// Select fields explicitly so the password entered alongside a profile never reaches disk.
function definition(input: FileRailProfileInput, stored = false): FileRailProfileInput {
  if (!input || typeof input !== 'object') throw invalid()
  const { port } = input
  const host = field(input.host)
  const name = field(input.name)
  const username = field(input.username)
  if (!isTermRailEndpoint({host, port}) || username.length > 256) throw invalid()
  const localStart = startPath(input.localStart, sep === '\\', stored)
  const remoteStart = startPath(input.remoteStart, false, stored)
  return {name, host, port, username, ...(localStart && {localStart}), ...(remoteStart && {remoteStart})}
}

export class FileRailProfiles {
  constructor(private readonly file: string) {}

  list(): FileRailProfile[] {
    try {
      const rows: unknown = JSON.parse(readFileSync(this.file, 'utf8'))
      if (!Array.isArray(rows)) throw invalid()
      const ids = new Set<string>()
      return rows.map(row => {
        if (!row || typeof row.id !== 'string' || !row.id || ids.has(row.id)) throw invalid()
        ids.add(row.id)
        return {id: row.id, ...definition(row, true)}
      })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw new FileRailServiceError(tr("저장된 서버 목록을 읽을 수 없습니다."))
    }
  }

  get(id: string) {
    const profile = this.list().find(row => row.id === id)
    if (!profile) throw invalid()
    return profile
  }

  save(input: FileRailProfileInput): FileRailProfile {
    const profile = {id: randomUUID(), ...definition(input)}
    this.write([...this.list(), profile])
    return profile
  }

  update(id: string, input: FileRailProfileInput): FileRailProfile {
    const rows = this.list()
    const index = rows.findIndex(row => row.id === id)
    if (index < 0) throw invalid()
    const profile = {id, ...definition(input)}
    rows[index] = profile
    this.write(rows)
    return profile
  }

  delete(id: string): void {
    const rows = this.list()
    const remaining = rows.filter(profile => profile.id !== id)
    if (remaining.length === rows.length) throw invalid()
    this.write(remaining)
  }

  private write(rows: FileRailProfile[]) {
    const temp = this.file + '.' + randomUUID() + '.tmp'
    try {
      writeFileSync(temp, JSON.stringify(rows), {mode: 0o600, flag: 'wx', flush: true})
      renameSync(temp, this.file)
    } catch {
      throw new FileRailServiceError(tr("서버 목록을 저장할 수 없습니다."))
    } finally {
      rmSync(temp, {force: true})
    }
  }
}
