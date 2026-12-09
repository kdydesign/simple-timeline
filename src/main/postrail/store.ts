import type {PortableLibrary, PortableRequest} from './transfer'
import {postRailRepeatVariables, repeatVariablesError, validPostRailNumber} from '../../shared/postrail-run'
import type {PrRepeatVariable} from '../../shared/postrail'
import {requestOptions} from './request-options'
import {randomUUID} from 'node:crypto'
import {environmentLoginErrors,validPostRailAuthMode} from '../../shared/postrail-environment'
import {closeSync, constants, fstatSync, mkdirSync, openAsBlob, openSync} from 'node:fs'
import {basename, isAbsolute, join, posix, win32} from 'node:path'
import {DatabaseSync, type SQLOutputValue} from 'node:sqlite'
import {postRailCopyName, type PrEnv, type PrEnvSave, type PrFile, type PrLibrary, type PrMutation, type PrRequest} from '../../shared/postrail'

export class PostRailStoreError extends Error {
  readonly name = 'PostRailStoreError'
}

export function portableFileName(path:string) {
  const drive = /^[a-z]:[/\\]/i
  const network = /^\\\\[^?.\\][^\\]*\\[^\\]+\\/
  const extended = /^\\\\\?\\(?:[a-z]:\\|UNC\\[^\\]+\\[^\\]+\\)/i
  if (drive.test(path) || network.test(path) || extended.test(path)) return win32.basename(path)
  return posix.isAbsolute(path) ? posix.basename(path) : ''
}

function checkRegularFile(path:string) {
  let fd:number
  try {fd = openSync(path,constants.O_RDONLY | constants.O_NONBLOCK)}
  catch {throw new PostRailStoreError('첨부 파일을 다시 선택하세요.')}
  try {
    if (!fstatSync(fd).isFile()) throw new PostRailStoreError('첨부 파일을 다시 선택하세요.')
  } finally {
    closeSync(fd)
  }
}

interface PasswordProtector {
  isEncryptionAvailable(): boolean
  decryptString(ciphertext: Buffer): string
  getSelectedStorageBackend?(): string
}

const schema = `
  CREATE TABLE groups (id TEXT PRIMARY KEY, name TEXT NOT NULL) STRICT;
  CREATE TABLE requests (
    id TEXT PRIMARY KEY, group_id TEXT REFERENCES groups(id) ON DELETE SET NULL,
    definition TEXT NOT NULL, next_index TEXT NOT NULL DEFAULT '1'
  ) STRICT;
  CREATE TABLE environments (id TEXT PRIMARY KEY, definition TEXT NOT NULL, ciphertext BLOB) STRICT;
  CREATE TABLE selection (
    singleton INTEGER PRIMARY KEY CHECK(singleton = 1),
    environment_id TEXT REFERENCES environments(id) ON DELETE SET NULL
  ) STRICT;
  INSERT INTO selection VALUES(1, NULL);
  PRAGMA user_version = 1;
`

function text(value: unknown): string {
  if (typeof value !== 'string') throw new PostRailStoreError('입력한 값을 확인하세요.')
  return value
}

function required(value: unknown): string {
  const trimmed = text(value).trim()
  if (!trimmed) throw new PostRailStoreError('이름과 필수 입력값을 확인하세요.')
  return trimmed
}

function bool(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new PostRailStoreError('선택 항목을 확인하세요.')
  return value
}

function stringMap(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new PostRailStoreError('이름과 값을 확인하세요.')
  const entries = Object.entries(value)
  if (entries.some(([key, item]) => !key.trim() || key !== key.trim() || typeof item !== 'string')) {
    throw new PostRailStoreError('이름과 값을 확인하세요.')
  }
  return Object.fromEntries(entries)
}

export function requestDefinition(request: PrRequest) {
  const {method, timeoutMs} = request
  if (!['GET','POST','DELETE'].includes(method)) throw new PostRailStoreError('HTTP 메서드를 확인하세요.')
  if (timeoutMs !== null && (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2_147_483_647)) {
    throw new PostRailStoreError('응답 대기 시간을 확인하세요.')
  }
  if (request.authMode!==undefined && !validPostRailAuthMode(request.authMode)) throw new PostRailStoreError('요청 인증 설정을 확인하세요.')
  const options = requestOptions(request)
  const headers = options.headerRows
    ? Object.fromEntries(options.headerRows.filter(row => row.enabled).map(row => [row.name,row.value]))
    : stringMap(request.headers)
  return {
    ...options, name:required(request.name), method, url:required(request.url), headers,
    body:text(request.body), useAuth:bool(request.useAuth), ...(request.authMode && {authMode:request.authMode}), timeoutMs, favorite:bool(request.favorite),
  }
}

export function envDefinition(env: PrEnv) {
  const variables = stringMap(env.variables)
  if (Object.hasOwn(variables,'index')) throw new PostRailStoreError('index는 예약된 변수 이름입니다.')
  return {
    name:required(env.name), variables, apiOrigin:text(env.apiOrigin), loginUrl:text(env.loginUrl),
    loginHeaders:stringMap(env.loginHeaders), loginBody:text(env.loginBody), tokenPath:text(env.tokenPath),
    tokenHeader:text(env.tokenHeader), tokenPrefix:text(env.tokenPrefix),
    defaultUseAuth:env.defaultUseAuth === undefined ? true : bool(env.defaultUseAuth),
    skipCertificateVerification:env.skipCertificateVerification === undefined ? false : bool(env.skipCertificateVerification),
  }
}

type Row = Record<string, SQLOutputValue>

function reconcilePendingPassword(variables: Record<string,string>, stored: Row, beforeEdit: string | null | undefined) {
  const next = Object.hasOwn(variables,'password') ? variables.password : null
  if (beforeEdit === undefined && next === null) {
    // A draft opened without a password may outlive migration or a manual entry.
    if (typeof stored.password === 'string') variables.password = stored.password
    return false
  }
  if (beforeEdit === undefined && stored.pending === 1 && stored.password === null) return false
  if (stored.password !== (beforeEdit === undefined ? next : beforeEdit)) {
    throw new PostRailStoreError('저장된 비밀번호가 달라졌습니다. 환경 관리를 다시 열어 확인하세요.')
  }
  return next === null && typeof beforeEdit === 'string'
}

function readRequest(row: Row): PrRequest {
  const definition=requestDefinition(JSON.parse(text(row.definition)))
  const nextIndex=decimal(row.next_index)
  // Older versions advance only this column. Keep it authoritative when reopening their data.
  const index=definition.repeatVariables?.find(variable=>variable.name==='index')
  if (index) index.next=nextIndex
  return {...definition,id:text(row.id),groupId:row.group_id===null ? null : text(row.group_id),nextIndex}
}

function decimal(value: unknown): string {
  if (!validPostRailNumber(value)) throw new PostRailStoreError('저장된 다음 번호를 읽을 수 없습니다.')
  return value
}

function requireRow(row: Row | undefined): Row {
  if (!row) throw new PostRailStoreError('저장된 항목을 찾을 수 없습니다.')
  return row
}

export class PostRailStore {
  private readonly db: DatabaseSync
  private readonly pickedFiles = new Map<string, Map<string,string>>()

  constructor(profile: string, private readonly protector: PasswordProtector) {
    mkdirSync(profile, {recursive:true, mode:0o700})
    this.db = new DatabaseSync(join(profile, 'postrail.sqlite'))
    try {
      this.db.exec('PRAGMA foreign_keys = ON; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 3000')
      const versionQuery = this.db.prepare('PRAGMA user_version')
      if (versionQuery.get()!.user_version === 3) return
      this.transaction('BEGIN IMMEDIATE', () => {
        const version = versionQuery.get()!.user_version
        if (version === 3) return
        if (version !== 0 && version !== 1 && version !== 2) throw new PostRailStoreError('지원하지 않는 PostRail 저장 형식입니다.')
        if (version === 0) this.db.exec(schema)
        if (version === 2) this.db.exec('ALTER TABLE request_files RENAME TO previous_request_files')
        this.db.exec(`CREATE TABLE request_files (
          request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
          id TEXT NOT NULL, path TEXT, imported_name TEXT, PRIMARY KEY (request_id,id),
          CHECK (path IS NOT NULL OR imported_name IS NOT NULL)
        ) STRICT;`)
        if (version === 2) {
          this.db.exec(`INSERT INTO request_files (request_id,id,path) SELECT request_id,id,path FROM previous_request_files;
            DROP TABLE previous_request_files`)
        }
        this.db.exec(`CREATE TABLE imported_requests (
          request_id TEXT PRIMARY KEY REFERENCES requests(id) ON DELETE CASCADE
        ) STRICT;
        CREATE TABLE import_approvals (
          request_id TEXT NOT NULL REFERENCES imported_requests(request_id) ON DELETE CASCADE,
          environment_id TEXT NOT NULL REFERENCES environments(id) ON DELETE CASCADE,
          scope TEXT NOT NULL, PRIMARY KEY (request_id,environment_id)
        ) STRICT; PRAGMA user_version = 3;`)
      })
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  private transaction<T>(begin: 'BEGIN' | 'BEGIN IMMEDIATE', apply: () => T): T {
    this.db.exec(begin)
    try {
      const result = apply()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK')
      throw error
    }
  }

  private migratePasswords() {
    const pending = this.db.prepare('SELECT id, ciphertext FROM environments WHERE ciphertext IS NOT NULL').all()
    for (const {id,ciphertext} of pending) {
      try {
        if (!this.protector.isEncryptionAvailable() ||
            (process.platform === 'linux' && this.protector.getSelectedStorageBackend?.() === 'basic_text')) return
        const password = text(this.protector.decryptString(Buffer.from(ciphertext as Uint8Array)))
        this.transaction('BEGIN IMMEDIATE', () => {
          // Insert only into the latest definition. Another editor may already have supplied a password.
          this.db.prepare(`UPDATE environments SET definition = json_insert(definition, '$.variables.password', ?), ciphertext = NULL
            WHERE id = ? AND ciphertext = ? AND json_type(definition, '$.variables') = 'object'`).run(password,id,ciphertext)
        })
      } catch {
        // A locked keyring or failed commit leaves this row pending for the next load.
      }
    }
  }

  read(): PrLibrary {
    this.migratePasswords()
    return this.transaction('BEGIN', () => this.readSnapshot())
  }

  private readSnapshot(): PrLibrary {
    const groups = this.db.prepare('SELECT * FROM groups ORDER BY rowid').all()
      .map(row => ({id:text(row.id),name:text(row.name)}))
    const requests = this.db.prepare('SELECT * FROM requests ORDER BY rowid').all().map(readRequest)
    const environments = this.db.prepare('SELECT id, definition, ciphertext IS NOT NULL AS pending FROM environments ORDER BY rowid').all()
      .map(row => ({
        ...envDefinition(JSON.parse(text(row.definition))), id:text(row.id),
        passwordMigrationPending:row.pending === 1,
      }))
    const selected = this.db.prepare('SELECT environment_id FROM selection WHERE singleton = 1').get()!.environment_id
    return {groups, requests, environments, environmentId:selected === null ? null : text(selected)}
  }

  mutate(cmd: PrMutation): PrLibrary {
    this.migratePasswords()
    const {library, afterCommit} = this.transaction('BEGIN IMMEDIATE', () => {
      const afterCommit = this.apply(cmd)
      return {library:this.readSnapshot(), afterCommit}
    })
    afterCommit?.()
    return library
  }

  private transferSnapshot():PortableLibrary {
    const library = this.readSnapshot()
    const paths = new Map<string,Map<string,string|null>>()
    for (const row of this.db.prepare('SELECT request_id, id, path FROM request_files').all()) {
      const requestId = text(row.request_id)
      const files = paths.get(requestId) ?? new Map<string,string|null>()
      files.set(text(row.id),row.path === null ? null : text(row.path))
      paths.set(requestId,files)
    }
    const requests:PortableRequest[] = library.requests.map(request => {
      const files = [request.binaryFile,...(request.parts ?? []).map(part=>part.file)].filter((f):f is PrFile=>!!f)
      const distinct = new Map(files.map(file=>[file.id,file]))
      const attachments = Array.from(distinct.values(),file=>{
        const path = paths.get(request.id)?.get(file.id)
        return path === null ? {...file} : {...file,path:text(path)}
      })
      return {...request,attachments}
    })
    return {...library,requests}
  }

  readTransfer():PortableLibrary {
    this.migratePasswords()
    return this.transaction('BEGIN',()=>this.transferSnapshot())
  }

  importLibrary(select:(current:PortableLibrary)=>PortableLibrary) {
    this.migratePasswords()
    const changes = this.transaction('BEGIN IMMEDIATE',()=>{
      const changes = select(this.transferSnapshot())
      const group = this.db.prepare('INSERT INTO groups VALUES (?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name')
      for (const item of changes.groups) group.run(item.id,item.name)
      const env = this.db.prepare(`INSERT INTO environments (id,definition) VALUES (?,?)
        ON CONFLICT(id) DO UPDATE SET definition=excluded.definition, ciphertext=NULL`)
      for (const item of changes.environments) {
        env.run(item.id,JSON.stringify(envDefinition(item)))
        this.db.prepare('DELETE FROM import_approvals WHERE environment_id=?').run(item.id)
      }
      const request = this.db.prepare(`INSERT INTO requests (id,group_id,definition,next_index) VALUES (?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET group_id=excluded.group_id, definition=excluded.definition, next_index=excluded.next_index`)
      const clearFiles = this.db.prepare('DELETE FROM request_files WHERE request_id=?')
      const saveFile = this.db.prepare('INSERT INTO request_files (request_id,id,path,imported_name) VALUES (?,?,?,?)')
      for (const item of changes.requests) {
        request.run(item.id,item.groupId,JSON.stringify(requestDefinition(item)),item.nextIndex)
        this.db.prepare('INSERT OR IGNORE INTO imported_requests VALUES (?)').run(item.id)
        this.db.prepare('DELETE FROM import_approvals WHERE request_id=?').run(item.id)
        clearFiles.run(item.id)
        for (const file of item.attachments) saveFile.run(item.id,file.id,file.path ?? null,file.name)
      }
      if (changes.environmentId !== null) {
        this.db.prepare('UPDATE selection SET environment_id=? WHERE environment_id IS NULL').run(changes.environmentId)
      }
      return changes
    })
    for (const request of changes.requests) this.pickedFiles.delete(request.id)
    return changes
  }

  importApproval(requestId:string, environmentId:string, scope:string):'local'|'approved'|'required' {
    const row = this.db.prepare(`SELECT a.scope FROM imported_requests i
      LEFT JOIN import_approvals a ON a.request_id=i.request_id AND a.environment_id=?
      WHERE i.request_id=?`).get(environmentId,requestId)
    if (!row) return 'local'
    return row.scope===scope ? 'approved' : 'required'
  }

  approveImportSend(requestId:string, environmentId:string, scope:string) {
    this.db.prepare(`INSERT INTO import_approvals (request_id,environment_id,scope) VALUES (?,?,?)
      ON CONFLICT(request_id,environment_id) DO UPDATE SET scope=excluded.scope`).run(requestId,environmentId,scope)
  }

  private apply(cmd: PrMutation): (() => void) | undefined {
    switch (cmd.type) {
      case 'group.save': {
        const name = required(cmd.name)
        if (cmd.id === undefined || cmd.id === '') {
          this.db.prepare('INSERT INTO groups VALUES (?, ?)').run(randomUUID(), name)
        } else {
          requireRow(this.db.prepare('UPDATE groups SET name = ? WHERE id = ? RETURNING id').get(name, text(cmd.id)))
        }
        break
      }
      case 'group.delete':
        requireRow(this.db.prepare('DELETE FROM groups WHERE id = ? RETURNING id').get(text(cmd.id)))
        break
      case 'request.save':
        return this.saveRequest(cmd.request, cmd.request.id === '' ? cmd.copyFilesFrom : undefined)
      case 'request.repeat':
        this.editRepeatVariables(cmd.id,cmd.variables,cmd.baseRepeatVariables)
        break
      case 'request.content': {
        if (cmd.baseRepeatVariables!==undefined) this.editRepeatVariables(cmd.request.id,cmd.request.repeatVariables!,cmd.baseRepeatVariables)
        const current = this.storedRequest(cmd.request.id)
        const edited = {...cmd.request, name:current.name, groupId:current.groupId}
        // A metadata URL edit supersedes the editor's older address and its parameter rows.
        if (current.url !== text(cmd.baseUrl)) {
          edited.url = current.url
          edited.queryRows = current.queryRows
          edited.pathValues = current.pathValues
        }
        return this.saveRequest(edited)
      }
      case 'request.metadata': {
        const current = this.storedRequest(cmd.id)
        if (cmd.name !== undefined) current.name = cmd.name
        if (cmd.groupId !== undefined) current.groupId = cmd.groupId
        if (cmd.address !== undefined) {
          current.url = cmd.address.url
          current.queryRows = cmd.address.queryRows
          current.pathValues = cmd.address.pathValues
        }
        return this.saveRequest(current)
      }
      case 'request.move': {
        const groupId = cmd.groupId === null ? null : text(cmd.groupId)
        if (groupId !== null) requireRow(this.db.prepare('SELECT id FROM groups WHERE id = ?').get(groupId))
        requireRow(this.db.prepare('UPDATE requests SET group_id = ? WHERE id = ? RETURNING id').get(groupId, text(cmd.id)))
        break
      }
      case 'request.favorite':
        requireRow(this.db.prepare("UPDATE requests SET definition = json_set(definition, '$.favorite', json(?)) WHERE id = ? RETURNING id")
          .get(JSON.stringify(bool(cmd.favorite)), text(cmd.id)))
        break
      case 'request.delete':
        requireRow(this.db.prepare('DELETE FROM requests WHERE id = ? RETURNING id').get(text(cmd.id)))
        return () => {this.pickedFiles.delete(cmd.id)}
      case 'request.duplicate': {
        const original = this.storedRequest(cmd.id)
        const names = this.db.prepare("SELECT json_extract(definition, '$.name') AS name FROM requests WHERE group_id IS ?")
          .all(cmd.groupId).map(row => text(row.name))
        this.saveRequest({...original, groupId:cmd.groupId, name:postRailCopyName(original.name, names), id:'', favorite:false},original.id)
        break
      }
      case 'env.batch': {
        if (!Array.isArray(cmd.saves) || !Array.isArray(cmd.deletedIds)) throw new PostRailStoreError('환경 변경 목록을 확인하세요.')
        const ids = [...cmd.deletedIds.map(required), ...cmd.saves.map(item => text(item.environment.id)).filter(Boolean)]
        if (new Set(ids).size !== ids.length) throw new PostRailStoreError('같은 환경에 중복 변경이 있습니다.')
        for (const id of cmd.deletedIds) this.deleteEnvironment(id)
        for (const save of cmd.saves) this.saveEnvironment(save, false)
        this.db.exec('UPDATE selection SET environment_id = (SELECT id FROM environments ORDER BY rowid LIMIT 1) WHERE environment_id IS NULL')
        break
      }
      case 'env.save':
        this.saveEnvironment(cmd)
        break
      case 'env.delete':
        this.deleteEnvironment(text(cmd.id))
        this.db.exec('UPDATE selection SET environment_id = (SELECT id FROM environments ORDER BY rowid LIMIT 1) WHERE environment_id IS NULL')
        break
      case 'env.select':
        requireRow(this.db.prepare('SELECT id FROM environments WHERE id = ?').get(text(cmd.id)))
        this.db.prepare('UPDATE selection SET environment_id = ? WHERE singleton = 1').run(cmd.id)
        break
      default:
        throw new PostRailStoreError('지원하지 않는 PostRail 변경입니다.')
    }
    return undefined
  }

  private storedRequest(id:string):PrRequest {
    return readRequest(requireRow(this.db.prepare('SELECT * FROM requests WHERE id = ?').get(text(id))))
  }

  private saveRequest(request: PrRequest, copyFrom?:string) {
    const id = text(request.id)
    // The runner owns committed counters. Only explicit counter edits can replace them.
    let repeatVariables=id ? this.storedRequest(id).repeatVariables : request.repeatVariables
    if (copyFrom) repeatVariables=repeatVariables?.map(row=>row.name==='index' ? {...row,next:'1'} : row)
    const definition = JSON.stringify(requestDefinition({...request,repeatVariables}))
    const groupId = request.groupId === null ? null : text(request.groupId)
    if (groupId !== null) requireRow(this.db.prepare('SELECT id FROM groups WHERE id = ?').get(groupId))
    const destination = id || randomUUID()
    if (id === '') {
      const nextIndex=repeatVariables?.find(row=>row.name==='index')?.next ?? '1'
      this.db.prepare('INSERT INTO requests (id, group_id, definition, next_index) VALUES (?, ?, ?, ?)').run(destination, groupId, definition, nextIndex)
      if (copyFrom) {
        // A clipboard snapshot may outlive its source. Only an existing local source can skip review.
        this.db.prepare(`INSERT INTO imported_requests SELECT ? WHERE
          NOT EXISTS (SELECT 1 FROM requests WHERE id=?) OR
          EXISTS (SELECT 1 FROM imported_requests WHERE request_id=?)`).run(destination,copyFrom,copyFrom)
      }
    } else {
      // The sidebar owns the star; a stale editor snapshot cannot undo that change.
      requireRow(this.db.prepare("UPDATE requests SET group_id = ?, definition = json_set(?, '$.favorite', definition -> '$.favorite') WHERE id = ? RETURNING id")
        .get(groupId, definition, id))
    }
    const files=[request.binaryFile,...(request.parts ?? []).map(p=>p.file)].filter((f):f is PrFile=>!!f)
    const bindings = new Map(files.map(file=>[file.id, this.fileBinding(copyFrom ?? id,file)]))
    this.db.prepare('DELETE FROM request_files WHERE request_id = ?').run(destination)
    const insert=this.db.prepare('INSERT INTO request_files (request_id,id,path,imported_name) VALUES (?,?,?,?)')
    for (const [fileId,binding] of bindings) insert.run(destination,fileId,binding.path,binding.importedName)
    return () => {
      const pending = this.pickedFiles.get(destination)
      if (!pending) return
      for (const id of bindings.keys()) pending.delete(id)
      if (!pending.size) this.pickedFiles.delete(destination)
    }
  }

  private requireFileOwner(id:string) {
    const owner = this.db.prepare('SELECT id FROM requests WHERE id = ?').get(id)
    if (!owner) this.pickedFiles.delete(id)
    requireRow(owner)
  }

  selectFile(requestId:string, path:string, retainedIds:string[]=[]):PrFile {
    this.requireFileOwner(requestId)
    // Keep picks still referenced in other draft slots, including inactive body modes.
    // Saved grants live in SQLite and are independent of the current editor draft.
    const retained = new Set(retainedIds)
    const pending = this.pickedFiles.get(requestId) ?? new Map<string,string>()
    for (const id of pending.keys()) {
      if (!retained.has(id)) pending.delete(id)
    }
    const id = randomUUID()
    pending.set(id,path)
    this.pickedFiles.set(requestId,pending)
    return {id,name:basename(path)}
  }

  private fileBinding(requestId:string, file:PrFile):{path:string|null;importedName:string|null} {
    this.requireFileOwner(requestId)
    const row = this.db.prepare('SELECT path, imported_name FROM request_files WHERE request_id=? AND id=?').get(requestId,file.id)
    if (row && row.imported_name !== null) {
      if (row.imported_name !== file.name) throw new PostRailStoreError('요청의 첨부 파일을 다시 선택하세요.')
      return {path:row.path === null ? null : text(row.path),importedName:file.name}
    }
    const path = row ? row.path : this.pickedFiles.get(requestId)?.get(file.id)
    if (typeof path !== 'string' || (basename(path) !== file.name && portableFileName(path) !== file.name)) {
      throw new PostRailStoreError('요청의 첨부 파일을 다시 선택하세요.')
    }
    return {path,importedName:null}
  }

  openFile(requestId:string, file:PrFile):()=>Promise<Blob> {
    const selectedPath = () => {
      const {path,importedName} = this.fileBinding(requestId,file)
      if (importedName !== null || !path || !isAbsolute(path) || (process.platform === 'win32' && path.startsWith('/'))) {
        throw new PostRailStoreError('첨부 파일을 다시 선택하세요.')
      }
      checkRegularFile(path)
      return path
    }
    selectedPath()
    return () => openAsBlob(selectedPath())
  }

  private deleteEnvironment(id: string) {
    requireRow(this.db.prepare('DELETE FROM environments WHERE id = ? RETURNING id').get(id))
  }

  private saveEnvironment({environment:input, pendingPasswordBeforeEdit}: PrEnvSave, selectNew = true) {
    const existingId = text(input.id)
    const environment = envDefinition(input)
    const id = existingId || randomUUID()
    const stored = existingId ? requireRow(this.db.prepare(`SELECT ciphertext IS NOT NULL AS pending,
      json_extract(definition, '$.variables.password') AS password FROM environments WHERE id = ?`).get(id)) : undefined
    const pending = stored?.pending === 1
    const clearCiphertext = !!stored && (pending || input.passwordMigrationPending === true || pendingPasswordBeforeEdit !== undefined) &&
      reconcilePendingPassword(environment.variables, stored, pendingPasswordBeforeEdit)
    const error = Object.values(environmentLoginErrors({...environment, passwordMigrationPending:pending && !clearCiphertext}))[0]
    if (error) throw new PostRailStoreError(error)
    this.db.prepare(`
      INSERT INTO environments (id, definition) VALUES (?, ?)
      ON CONFLICT(id) DO UPDATE SET definition = excluded.definition, ciphertext = CASE WHEN ? THEN NULL ELSE ciphertext END
    `).run(id, JSON.stringify(environment), Number(clearCiphertext))
    if (selectNew && !existingId) this.db.prepare('UPDATE selection SET environment_id = ? WHERE singleton = 1').run(id)
  }

  private editRepeatVariables(id:string,rows:PrRepeatVariable[],base:PrRepeatVariable[]) {
    const error=repeatVariablesError(rows) || repeatVariablesError(base)
    if (error) throw new PostRailStoreError(error)
    const current=postRailRepeatVariables(this.storedRequest(id))
    const before=new Map(base.map(row=>[row.name,row.next]))
    const after=new Map(rows.map(row=>[row.name,row.next]))
    const latest=new Map(current.map(row=>[row.name,row.next]))
    for (const key of new Set([...before.keys(),...after.keys()])) {
      if (before.get(key)===after.get(key)) continue
      if (before.get(key)!==latest.get(key)) throw new PostRailStoreError('다음 번호가 변경되었습니다. 최신 값을 확인한 뒤 다시 편집하세요.')
      if (after.has(key)) latest.set(key,after.get(key)!)
      else latest.delete(key)
    }
    this.writeRepeatVariables(id,[...latest].map(([name,next])=>({name,next})))
  }

  private writeRepeatVariables(id:string,rows:PrRepeatVariable[]) {
    const nextIndex=rows.find(row=>row.name==='index')!.next
    this.db.prepare("UPDATE requests SET next_index=?, definition=json_set(definition,'$.repeatVariables',json(?)) WHERE id=?")
      .run(nextIndex,JSON.stringify(rows),id)
  }

  reserveVariables(id:string,names:string[]):Record<string,string> {
    return this.transaction('BEGIN IMMEDIATE', () => {
      const request=this.storedRequest(id)
      const rows=postRailRepeatVariables(request)
      const wanted=new Set(names)
      const reserved=rows.filter(row=>wanted.has(row.name))
      if (reserved.length!==wanted.size) throw new PostRailStoreError('요청의 반복 키가 변경되었습니다.')
      const next=rows.map(row=>wanted.has(row.name) ? {...row,next:String(BigInt(row.next)+1n)} : row)
      if (request.repeatVariables) this.writeRepeatVariables(id,next)
      else this.db.prepare('UPDATE requests SET next_index=? WHERE id=?').run(next[0].next,id)
      return Object.fromEntries(reserved.map(row=>[row.name,row.next]))
    })
  }

  reserveIndex(id:string):string {return this.reserveVariables(id,['index']).index}

  close() {
    this.pickedFiles.clear()
    if (this.db.isOpen) this.db.close()
  }
}
