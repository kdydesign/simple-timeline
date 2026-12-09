import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {PostRailRunner} from '../../src/main/postrail/runner'
import {PostRailStore} from '../../src/main/postrail/store'
import type {PrEnv, PrRequest} from '../../src/shared/postrail'
import {requestAuthMode} from '../../src/shared/postrail-environment'

const request: PrRequest = {
  id:'', groupId:null, name:'샘플 조회', method:'GET', url:'${deviceUrl}/samples', headers:{Accept:'application/json'},
  body:'', useAuth:true, timeoutMs:5000, favorite:true, nextIndex:'99',
}
const environment: PrEnv = {
  id:'', name:'개발', variables:{deviceUrl:'https://example.test'}, apiOrigin:'https://example.test', loginUrl:'',
  loginHeaders:{}, loginBody:'', tokenPath:'data.token', tokenHeader:'Authorization', tokenPrefix:'Bearer ',
}
const legacyDefinition = {
  name:'기존 환경', variables:{loginHost:'https://qa.test:8443', apiHost:'https://qa.test:8443'},
  apiOrigin:'${apiHost}', loginUrl:'${loginHost}/auth/login', loginHeaders:{'X-Tenant':'001'},
  loginBody:'{\n  "credentials": ["${password}", null], "n": 9007199254740993\n}',
  tokenPath:'data.token', tokenHeader:'Authorization', tokenPrefix:'Bearer ',
}

let dir: string
let store: PostRailStore
let protectedValues: Map<string,string>
const vault = {
  available:true,
  isEncryptionAvailable() {return this.available},
  decryptString(blob: Buffer) {
    const value = protectedValues.get(blob.toString())
    if (value === undefined) throw Error('private keyring diagnostics')
    return value
  },
}
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'postrail-store-'))
  protectedValues = new Map()
  vault.available = true
  store = new PostRailStore(dir, vault)
})
afterEach(() => {
  store.close()
  rmSync(dir, {force:true, recursive:true})
})
function reopen() {
  store.close()
  store = new PostRailStore(dir, vault)
}

function withDatabase<T>(run: (db: DatabaseSync) => T) {
  const db = new DatabaseSync(join(dir, 'postrail.sqlite'))
  try {return run(db)} finally {db.close()}
}

function seedLegacy(db: DatabaseSync, id: string, password: string | null) {
  if (password !== null) protectedValues.set(id, password)
  db.prepare('INSERT INTO environments (id, definition, ciphertext) VALUES (?, ?, ?)').run(
    id, JSON.stringify(legacyDefinition), password === null ? null : Buffer.from(id),
  )
}

function storedEnvironment(db: DatabaseSync, id: string) {
  return db.prepare('SELECT definition, ciphertext FROM environments WHERE id = ?').get(id)!
}

it('persists request edits without overwriting the reserved index and safely ungroups favorites', () => {
  const group = store.mutate({type:'group.save', name:'장비'}).groups[0]
  const saved = store.mutate({type:'request.save', request:{...request, groupId:group.id}}).requests[0]
  expect(saved.nextIndex).toBe('1')
  expect(store.reserveIndex(saved.id)).toBe('1')
  store.mutate({type:'request.save', request:{...saved, method:'POST', body:'{}'}})
  store.mutate({type:'group.save', id:group.id, name:'장비 2'})
  store.mutate({type:'group.delete', id:group.id})
  reopen()
  expect(store.read().requests).toEqual([{...saved, method:'POST', groupId:null, body:'{}', nextIndex:'2'}])
  expect(store.reserveIndex(saved.id)).toBe('2')
  expect(store.mutate({type:'request.delete', id:saved.id}).requests).toEqual([])
  expect(() => store.mutate({type:'request.save', request:saved})).toThrow()
})

it('duplicates only the saved definition with independent numbering and names per group', () => {
  const group = store.mutate({type:'group.save', name:'장비'}).groups[0]
  const original = store.mutate({type:'request.save', request}).requests[0]
  store.reserveIndex(original.id)
  function duplicate(groupId: string|null) {
    return store.mutate({type:'request.duplicate', id:original.id, groupId}).requests.at(-1)!
  }
  const first = duplicate(null)
  expect(first).toEqual({...original, id:expect.any(String), name:'샘플 조회 복사본', favorite:false, nextIndex:'1'})
  expect(first.id).not.toBe(original.id)
  expect(duplicate(null).name).toBe('샘플 조회 복사본 2')
  expect(duplicate(group.id)).toMatchObject({groupId:group.id, name:'샘플 조회 복사본'})
  expect(store.reserveIndex(first.id)).toBe('1')
  expect(store.reserveIndex(original.id)).toBe('2')
})

it('reserves exact large decimal indices across connections and restarts', () => {
  const saved = store.mutate({type:'request.save', request}).requests[0]
  const db = new DatabaseSync(join(dir, 'postrail.sqlite'))
  db.prepare('UPDATE requests SET next_index = ? WHERE id = ?').run('9007199254740993', saved.id)
  db.close()
  const other = new PostRailStore(dir, vault)
  try {
    expect(store.reserveIndex(saved.id)).toBe('9007199254740993')
    expect(other.reserveIndex(saved.id)).toBe('9007199254740994')
  } finally {
    other.close()
  }
  reopen()
  expect(store.read().requests[0].nextIndex).toBe('9007199254740995')
})

it('stores password as a normal variable and persists each environment’s certificate setting', () => {
  vault.available = false
  const first = store.mutate({type:'env.save', environment:{...environment,skipCertificateVerification:false}}).environments[0]
  const second = store.mutate({type:'env.save', environment:{...environment, name:'QA', variables:{password:'qa-value'},
    loginBody:'{"secret":"${password}"}', skipCertificateVerification:true}}).environments[1]
  reopen()
  expect(store.read().environments.map(env=>env.skipCertificateVerification)).toEqual([false,true])
  expect(store.read().environments[1].variables).toEqual({password:'qa-value'})
  withDatabase(db=>{
    const disk = storedEnvironment(db,second.id)
    expect(JSON.parse(String(disk.definition)).variables.password).toBe('qa-value')
    expect(disk.ciphertext).toBeNull()
  })
  expect(store.read().environmentId).toBe(second.id)
  expect(store.mutate({type:'env.select', id:first.id}).environmentId).toBe(first.id)
  store.mutate({type:'env.save', environment:{...second, skipCertificateVerification:false}})
  reopen()
  expect(store.read().environments[1].skipCertificateVerification).toBe(false)
  expect(store.read().environmentId).toBe(first.id)
})

it('rolls back an invalid certificate setting or reserved index variable', () => {
  const saved = store.mutate({type:'env.save', environment}).environments[0]
  for (const invalid of ['true',1,null]) {
    expect(() => store.mutate({type:'env.save', environment:{...saved, skipCertificateVerification:invalid as unknown as boolean}}))
      .toThrowError(expect.objectContaining({name:'PostRailStoreError'}))
  }
  expect(() => store.mutate({type:'env.save', environment:{...saved, variables:{index:'1'}}})).toThrow()
  expect(store.read().environments).toEqual([saved])
  expect(() => store.mutate({type:'request.save', request:{...request, groupId:'stale'}})).toThrow()
  expect(store.read().requests).toEqual([])
})

it('migrates a stored password once and leaves session-only login data unpopulated', () => withDatabase(db=>{
  seedLegacy(db,'remembered','fixture-"quoted"\\password')
  seedLegacy(db,'session',null)
  db.prepare('UPDATE selection SET environment_id = ?').run('remembered')
  const oldSession = storedEnvironment(db,'session')
  reopen()
  const {environments,environmentId} = store.read()
  expect(environmentId).toBe('remembered')
  expect(environments[0]).toMatchObject({...legacyDefinition, id:'remembered', skipCertificateVerification:false,
    variables:{...legacyDefinition.variables, password:'fixture-"quoted"\\password'}})
  expect(environments[1].variables).toEqual(legacyDefinition.variables)
  expect(storedEnvironment(db,'session')).toEqual(oldSession)
  const disk = storedEnvironment(db,'remembered')
  expect(disk.ciphertext).toBeNull()
  expect(JSON.parse(String(disk.definition))).toMatchObject({...legacyDefinition,
    variables:{...legacyDefinition.variables, password:'fixture-"quoted"\\password'}})
  store.mutate({type:'env.save', environment:{...environments[0], variables:{...legacyDefinition.variables, password:'edited'}}})
  reopen()
  expect(store.read().environments[0].variables.password).toBe('edited')
}))

it('reports a locked environment and retries its original ciphertext after unrelated edits and a restart', () => withDatabase(db=>{
  seedLegacy(db,'locked','restored')
  const encrypted = storedEnvironment(db,'locked')
  vault.available = false
  reopen()
  const locked = store.read().environments[0]
  expect(locked.passwordMigrationPending).toBe(true)
  expect(locked.variables).toEqual(legacyDefinition.variables)
  const library = store.mutate({type:'env.batch', saves:[{environment:{...environment, name:'QA'}}], deletedIds:[]})
  expect(library.environments[1].name).toBe('QA')
  expect(storedEnvironment(db,'locked')).toEqual(encrypted)
  store.mutate({type:'env.save', environment:{...locked, name:'변경'}})
  expect(storedEnvironment(db,'locked').ciphertext).toEqual(encrypted.ciphertext)
  vault.available = true
  reopen()
  const recovered = store.read().environments[0]
  expect(recovered).toMatchObject({name:'변경', variables:{password:'restored'}})
  expect(recovered.passwordMigrationPending).toBeFalsy()
  expect(storedEnvironment(db,'locked').ciphertext).toBeNull()
}))

it('rolls back a failed migration write independently and retries it on reopening', () => withDatabase(db=>{
  seedLegacy(db,'blocked','recover me')
  seedLegacy(db,'ready','available')
  const original = storedEnvironment(db,'blocked')
  db.exec(`CREATE TRIGGER fail_migration AFTER UPDATE ON environments
    WHEN OLD.id = 'blocked' AND OLD.ciphertext IS NOT NULL AND NEW.ciphertext IS NULL
    BEGIN SELECT RAISE(FAIL, 'unwritable'); END`)
  reopen()
  const [blocked, ready] = store.read().environments
  expect(blocked.passwordMigrationPending).toBe(true)
  expect(blocked.variables).toEqual(legacyDefinition.variables)
  expect(storedEnvironment(db,'blocked')).toEqual(original)
  expect(ready.variables.password).toBe('available')
  expect(storedEnvironment(db,'ready').ciphertext).toBeNull()
  db.exec('DROP TRIGGER fail_migration')
  reopen()
  expect(store.read().environments[0].variables.password).toBe('recover me')
  expect(storedEnvironment(db,'blocked').ciphertext).toBeNull()
}))

it('can open an existing library while another writer blocks password migration', () => withDatabase(db=>{
  seedLegacy(db,'busy','retry later')
  db.exec('BEGIN IMMEDIATE')
  try {
    reopen()
    const [pending] = store.read().environments
    expect(pending.passwordMigrationPending).toBe(true)
    expect(pending.variables).toEqual(legacyDefinition.variables)
  } finally {db.exec('ROLLBACK')}
  reopen()
  expect(store.read().environments[0].variables.password).toBe('retry later')
}))

it('keeps an explicitly edited password including an empty string when the keyring unlocks', () => withDatabase(db=>{
  seedLegacy(db,'locked','older secret')
  vault.available = false
  const locked = store.read().environments[0]
  store.mutate({type:'env.save', environment:{...locked, variables:{...locked.variables, password:''}}})
  expect(storedEnvironment(db,'locked').ciphertext).toEqual(new Uint8Array(Buffer.from('locked')))
  vault.available = true
  reopen()
  expect(store.read().environments[0].variables.password).toBe('')
  expect(storedEnvironment(db,'locked').ciphertext).toBeNull()
}))

it('deletes a visible password and its legacy ciphertext while the keyring is locked', () => withDatabase(db=>{
  seedLegacy(db,'locked','legacy')
  vault.available = false
  const locked = store.read().environments[0]
  const visible = store.mutate({type:'env.save', pendingPasswordBeforeEdit:null,
    environment:{...locked, variables:{...locked.variables, password:''}}}).environments[0]
  const removal = {type:'env.save' as const, pendingPasswordBeforeEdit:'',
    environment:{...visible, variables:{...legacyDefinition.variables}}}
  // Removing the password also requires removing any login references to it.
  expect(() => store.mutate(removal)).toThrowError(expect.objectContaining({name:'PostRailStoreError'}))
  expect(store.read().environments[0]).toEqual(visible)
  const saved = store.mutate({...removal, environment:{...removal.environment, loginBody:'{}'}})
  expect(saved.environments[0].variables).toEqual(legacyDefinition.variables)
  expect(saved.environments[0].passwordMigrationPending).toBe(false)
  expect(storedEnvironment(db,'locked').ciphertext).toBeNull()
  vault.available = true
  reopen()
  expect(store.read().environments[0].variables).toEqual(legacyDefinition.variables)
}))

it('rejects outdated password edits and deletions while the migration remains pending', () => withDatabase(db=>{
  seedLegacy(db,'locked','legacy')
  vault.available = false
  const locked = store.read().environments[0]
  const first = store.mutate({type:'env.save', pendingPasswordBeforeEdit:null,
    environment:{...locked, variables:{...locked.variables, password:'first'}}}).environments[0]
  const updated = store.mutate({type:'env.save', pendingPasswordBeforeEdit:'first',
    environment:{...first, variables:{...first.variables, password:'current'}}}).environments[0]
  const staleEdits = [
    {environment:{...first, variables:{...first.variables, password:'stale'}}},
    {environment:{...first, variables:{...legacyDefinition.variables}, loginBody:'{}'}},
  ]
  for (const edit of staleEdits) {
    expect(() => store.mutate({type:'env.batch', saves:[{...edit, pendingPasswordBeforeEdit:'first'}], deletedIds:[]}))
      .toThrowError(expect.objectContaining({name:'PostRailStoreError'}))
  }
  expect(store.read().environments[0]).toEqual(updated)
  expect(storedEnvironment(db,'locked').ciphertext).not.toBeNull()
}))

it('preserves a concurrently migrated password on save from an older pending draft', () => withDatabase(db=>{
  seedLegacy(db,'pending','migrated')
  vault.available = false
  const pending = store.read().environments[0]
  vault.available = true
  const other = new PostRailStore(dir,vault)
  try {
    expect(other.read().environments[0].variables.password).toBe('migrated')
    const updated = store.mutate({type:'env.batch', saves:[{environment:{...pending, name:'새 이름'}}], deletedIds:[]})
    expect(updated.environments[0]).toMatchObject({name:'새 이름', variables:{password:'migrated'}})
  } finally {other.close()}
}))

it('rejects a stale pending draft that would overwrite a newer password edit', () => withDatabase(db=>{
  seedLegacy(db,'pending','old keyring value')
  vault.available = false
  const locked = store.read().environments[0]
  const draft = store.mutate({type:'env.save', environment:{...locked, variables:{...locked.variables, password:'first edit'}}})
    .environments[0]
  vault.available = true
  const other = new PostRailStore(dir,vault)
  try {
    const migrated = other.read().environments[0]
    other.mutate({type:'env.save', environment:{...migrated, variables:{...migrated.variables, password:'new edit'}}})
    expect(() => store.mutate({type:'env.save', environment:{...draft, name:'이전 화면'}}))
      .toThrowError(expect.objectContaining({name:'PostRailStoreError'}))
    expect(other.read().environments[0].variables.password).toBe('new edit')
  } finally {other.close()}
}))

it('leaves a damaged database untouched', () => {
  store.close()
  const path = join(dir, 'postrail.sqlite')
  writeFileSync(path, 'damaged database')
  expect(() => new PostRailStore(dir, vault)).toThrow()
  expect(readFileSync(path, 'utf8')).toBe('damaged database')
})

it('identifies user-facing validation errors while hiding legacy decryption diagnostics', () => withDatabase(db=>{
  const badRequest = {...request, name:' '}
  expect(() => store.mutate({type:'request.save', request:badRequest})).toThrowError(expect.objectContaining({name:'PostRailStoreError'}))
  seedLegacy(db,'unreadable','key unavailable')
  protectedValues.clear()
  const library = store.read()
  expect(library.environments[0].passwordMigrationPending).toBe(true)
  expect(library.environments[0].variables).toEqual(legacyDefinition.variables)
  expect(JSON.stringify(library)).not.toContain('private keyring diagnostics')
  expect(storedEnvironment(db,'unreadable').ciphertext).toEqual(new Uint8Array(Buffer.from('unreadable')))
}))
it('keeps an editor save and a concurrent sidebar star change independent', () => {
  const current = store.mutate({type:'request.save', request}).requests[0]
  const draft = {...current, body:'{"change":true}', method:'POST' as const}
  store.mutate({type:'request.favorite', id:current.id, favorite:false})
  expect(store.mutate({type:'request.save', request:draft}).requests[0]).toMatchObject({body:draft.body, favorite:false})
  expect(store.mutate({type:'request.favorite', id:current.id, favorite:true}).requests[0]).toMatchObject({body:draft.body, favorite:true})
})

it('applies the environment editor in one transaction and keeps the execution selection', () => {
  const first = store.mutate({type:'env.save', environment:{...environment, variables:{password:'old'}}}).environments[0]
  const changed = {environment:{...first, name:'운영', variables:{password:'new'}}}
  const added = {environment:{...environment, name:'QA'}}
  expect(() => store.mutate({type:'env.batch', saves:[changed,{environment:{...environment,name:' '}}], deletedIds:[]})).toThrow()
  expect(store.read().environments).toEqual([first])
  const saved = store.mutate({type:'env.batch', saves:[changed, added], deletedIds:[]})
  expect(saved.environments.map(env=>env.name)).toEqual(['운영','QA'])
  expect(saved.environmentId).toBe(first.id)
  expect(saved.environments[0].variables.password).toBe('new')
  const remaining = store.mutate({type:'env.batch', saves:[], deletedIds:[first.id]})
  expect(remaining.environmentId).toBe(saved.environments[1].id)
  expect(store.mutate({type:'env.batch', saves:[], deletedIds:[remaining.environmentId!]}).environmentId).toBeNull()
})

it('rolls back an environment edit if its resulting library snapshot cannot be read', () => withDatabase(db=>{
  store.mutate({type:'request.save', request})
  const original = store.mutate({type:'env.save', environment:{...environment, skipCertificateVerification:true,
    variables:{password:'original'}}})
  db.exec(`CREATE TRIGGER break_snapshot AFTER UPDATE ON environments
    BEGIN UPDATE requests SET next_index = 'broken'; END`)
  expect(() => store.mutate({type:'env.save', environment:{...original.environments[0],
    skipCertificateVerification:false, variables:{password:'changed'}}})).toThrow()
  expect(store.read()).toEqual(original)
}))

it('keeps local attachments usable when upgrading a version 2 database',async()=>{
  const legacyDir=join(dir,'legacy')
  mkdirSync(legacyDir)
  const path=join(legacyDir,'local.txt')
  writeFileSync(path,'selected on this PC')
  const db=new DatabaseSync(join(legacyDir,'postrail.sqlite'))
  const file={id:'local-file',name:'local.txt'}
  try {
    db.exec(`CREATE TABLE groups (id TEXT PRIMARY KEY, name TEXT NOT NULL) STRICT;
      CREATE TABLE requests (id TEXT PRIMARY KEY, group_id TEXT REFERENCES groups(id),
        definition TEXT NOT NULL, next_index TEXT NOT NULL DEFAULT '1') STRICT;
      CREATE TABLE environments (id TEXT PRIMARY KEY, definition TEXT NOT NULL, ciphertext BLOB) STRICT;
      CREATE TABLE selection (singleton INTEGER PRIMARY KEY, environment_id TEXT REFERENCES environments(id)) STRICT;
      INSERT INTO selection VALUES (1,NULL);
      CREATE TABLE request_files (request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
        id TEXT NOT NULL, path TEXT NOT NULL, PRIMARY KEY(request_id,id)) STRICT;
      PRAGMA user_version=2`)
    db.prepare('INSERT INTO requests (id,definition) VALUES (?,?)').run('existing',JSON.stringify({...request,method:'POST',bodyMode:'binary',binaryFile:file}))
    db.prepare('INSERT INTO request_files VALUES (?,?,?)').run('existing',file.id,path)
  } finally {db.close()}
  const upgraded=new PostRailStore(legacyDir,vault)
  try {
    const saved=upgraded.read().requests[0]
    expect(await (await upgraded.openFile(saved.id,saved.binaryFile!)()).text()).toBe('selected on this PC')
  } finally {upgraded.close()}
})

it('persists only selected file references and binds copied files to the duplicate request', async () => {
  const first = store.mutate({type:'request.save', request:{...request,method:'POST'}}).requests[0]
  const second = store.mutate({type:'request.save', request}).requests[1]
  const path = join(dir,'첨부.bin')
  writeFileSync(path, new Uint8Array([0,255]))
  const file = store.selectFile(first.id, path)
  expect(file).toEqual({id:expect.any(String),name:'첨부.bin'})
  const upload:PrRequest = {...first, bodyMode:'binary', binaryFile:file, savedRepeatCount:'3',
    formRows:[{name:'saved',value:'draft',enabled:false}]}
  expect(() => store.mutate({type:'request.save', request:{...upload,id:second.id}})).toThrow()
  store.mutate({type:'request.save', request:upload})
  const copy = store.mutate({type:'request.duplicate', id:first.id, groupId:null}).requests.at(-1)!
  reopen()
  expect(store.read().requests[0]).toEqual(upload)
  expect(JSON.stringify(store.read())).not.toContain(dir)
  expect((await store.openFile(copy.id,copy.binaryFile!)()).size).toBe(2)
  rmSync(path)
  expect(() => store.openFile(first.id,file)).toThrow()
})

it('moves only the saved group while preserving the definition and latest reserved index', () => {
  const group = store.mutate({type:'group.save',name:'목적지'}).groups[0]
  const saved = store.mutate({type:'request.save',request:{...request,method:'POST',body:'{"sample":1}'}}).requests[0]
  store.reserveIndex(saved.id)
  expect(store.mutate({type:'request.move',id:saved.id,groupId:group.id}).requests)
    .toEqual([{...saved,groupId:group.id,nextIndex:'2'}])
  expect(()=>store.mutate({type:'request.move',id:saved.id,groupId:'missing'})).toThrow()
  expect(store.read().requests[0].groupId).toBe(group.id)
  expect(store.mutate({type:'request.move',id:saved.id,groupId:null}).requests)
    .toEqual([{...saved,groupId:null,nextIndex:'2'}])
})

it('validates active header rows on save and keeps disabled header drafts out of the effective headers', () => {
  const header={name:'Host',value:'example.test',enabled:true}
  expect(()=>store.mutate({type:'request.save',request:{...request,headerRows:[header]}})).toThrow()
  const rows=[{...header,enabled:false},{name:'X-Note',value:'a:b',enabled:true}]
  const saved=store.mutate({type:'request.save',request:{...request,headerRows:rows}}).requests[0]
  expect(saved.headers).toEqual({'X-Note':'a:b'})
  expect(saved.headerRows).toEqual(rows)
})

it('revokes picked and saved files when the owner is deleted, including stale drafts on another connection', async () => {
  const owner=store.mutate({type:'request.save',request:{...request,method:'POST'}}).requests[0]
  const path=join(dir,'attachment.txt')
  writeFileSync(path,'local')
  const saved=store.selectFile(owner.id,path)
  store.mutate({type:'request.save',request:{...owner,binaryFile:saved}})
  const pending=store.selectFile(owner.id,path)
  const other=new PostRailStore(dir,vault)
  try {
    const remoteDraft=other.selectFile(owner.id,path)
    const prepared=other.openFile(owner.id,remoteDraft)
    store.mutate({type:'request.delete',id:owner.id})
    expect(()=>store.openFile(owner.id,saved)).toThrow()
    expect(()=>store.openFile(owner.id,pending)).toThrow()
    expect(()=>other.openFile(owner.id,remoteDraft)).toThrow()
    await expect(async()=>prepared()).rejects.toThrow()
  } finally {other.close()}
})

it('drops superseded picks and preserves draft files in other body modes through an unrelated save', () => {
  const owner=store.mutate({type:'request.save',request:{...request,method:'POST'}}).requests[0]
  const path=join(dir,'attachment.txt')
  writeFileSync(path,'local')
  const first=store.selectFile(owner.id,path)
  const otherMode=store.selectFile(owner.id,path,[first.id])
  const replacement=store.selectFile(owner.id,path,[otherMode.id])
  expect(()=>store.openFile(owner.id,first)).toThrow()
  store.mutate({type:'request.save',request:{...owner,name:'rename'}})
  expect(()=>store.openFile(owner.id,otherMode)).not.toThrow()
  expect(()=>store.openFile(owner.id,replacement)).not.toThrow()
  store.mutate({type:'request.save',request:{...owner,binaryFile:replacement}})
  store.mutate({type:'request.save',request:owner})
  expect(()=>store.openFile(owner.id,replacement)).toThrow()
})

it('merges content, moved groups, and popup metadata when commands are based on the same saved request', () => {
  const group=store.mutate({type:'group.save',name:'목적지'}).groups[0]
  const create=()=>store.mutate({type:'request.save',request}).requests.at(-1)!
  for (const contentFirst of [false,true]) {
    const saved=create()
    const content={type:'request.content' as const,baseUrl:saved.url,
      request:{...saved,body:'{"new":true}',url:'https://editor.test/:old?stale=1',pathValues:{old:'old'},
        queryRows:[{enabled:true,name:'stale',value:'1'}]}}
    const address={url:'https://popup.test/:new?fresh=2',pathValues:{new:'two'},queryRows:[{enabled:true,name:'fresh',value:'2'}]}
    const metadata={type:'request.metadata' as const,id:saved.id,name:'새 이름',address}
    if (contentFirst) store.mutate(content)
    store.mutate({type:'request.move',id:saved.id,groupId:group.id})
    store.mutate(metadata)
    if (!contentFirst) store.mutate(content)
    expect(store.read().requests.at(-1)).toEqual({...saved,...address,body:'{"new":true}',groupId:group.id,name:'새 이름'})
  }
  const saved=create()
  store.mutate({type:'request.move',id:saved.id,groupId:group.id})
  store.mutate({type:'request.content',baseUrl:saved.url,request:{...saved,url:'https://edited.test'}})
  expect(store.mutate({type:'request.metadata',id:saved.id,name:'변경'}).requests.at(-1))
    .toEqual({...saved,url:'https://edited.test',name:'변경',groupId:group.id})
})

it('reserves referenced repeat keys atomically and keeps their committed values across stale edits and restart', () => {
  const variables=[{name:'index',next:'21'},{name:'sampleName',next:'10'},{name:'unused',next:'-2'}]
  const saved=store.mutate({type:'request.save',request:{...request,method:'POST',repeatVariables:variables}}).requests[0]
  expect(saved.nextIndex).toBe('21')
  expect(store.reserveVariables(saved.id,['index','sampleName'])).toEqual({index:'21',sampleName:'10'})
  expect(()=>store.reserveVariables(saved.id,['sampleName','missing'])).toThrow()
  store.mutate({type:'request.content',baseUrl:saved.url,request:{...saved,name:'edited',body:'{}'}})
  reopen()
  expect(store.read().requests[0].repeatVariables).toEqual([{name:'index',next:'22'},{name:'sampleName',next:'11'},{name:'unused',next:'-2'}])
})


it('preserves legacy authentication selections and persists the independent environment and request choices', () => {
  withDatabase(db=>{
    for (const useAuth of [true,false]) db.prepare('INSERT INTO requests(id, definition) VALUES(?, ?)').run(
      'legacy-'+useAuth,JSON.stringify({...request,useAuth}))
  })
  const saved = store.mutate({type:'env.save',environment}).environments[0]
  expect(saved).toMatchObject({defaultUseAuth:true,skipCertificateVerification:false})
  store.mutate({type:'env.save',environment:{...saved,defaultUseAuth:false}})
  store.mutate({type:'request.save',request:{...request,authMode:'inherit',useAuth:false}})
  reopen()
  const library=store.read()
  expect(library.requests.map(requestAuthMode)).toEqual(['environment','none','inherit'])
  expect(library.environments[0].defaultUseAuth).toBe(false)
})

it.each(['json','raw','urlencoded','multipart'] as const)('uses one number per POST %s body and keeps the environment value in headers and names',async bodyMode=>{
  const env=store.mutate({type:'env.save',environment:{...environment,variables:{sampleName:'demo'}}}).environments[0]
  const value='QA_${sampleName}:${sampleName}'
  const saved=store.mutate({type:'request.save',request:{...request,useAuth:false,method:'POST',url:'https://example.test/${sampleName}',
    bodyMode,body:JSON.stringify({'${sampleName}':value}),rawBody:value,headers:{'X-Key':'${sampleName}'},
    parts:[{enabled:true,name:'${sampleName}',value,kind:'text',mime:''}],formRows:[{enabled:true,name:'${sampleName}',value}],
    repeatVariables:[{name:'index',next:'1'},{name:'sampleName',next:'10'}]}}).requests[0]
  const payloads:{url:string,header:string|null,body:string}[]=[]
  const runner=new PostRailRunner(store,()=>async(url,init)=>{
    payloads.push({url,header:new Headers(init.headers).get('X-Key'),body:await new Response(init.body).text()})
    return new Response('ok')
  })
  try {
    runner.start({request:saved,environmentId:env.id,count:'3'})
    await vi.waitFor(()=>expect(runner.state().completed).toBe('3'))
    const current=store.read().requests[0]
    expect(current.repeatVariables).toEqual([{name:'index',next:'1'},{name:'sampleName',next:'13'}])
    runner.start({request:current,environmentId:env.id,count:'1'})
    await vi.waitFor(()=>expect(payloads).toHaveLength(4))
    payloads.forEach(({url,header,body},i)=>{
      expect(url).toBe('https://example.test/demo')
      expect(header).toBe('demo')
      const output='QA_'+(10+i)+':'+(10+i)
      if(bodyMode==='json') expect(JSON.parse(body)).toEqual({'${sampleName}':output})
      if(bodyMode==='raw') expect(body).toBe(output)
      if(bodyMode==='urlencoded') expect(new URLSearchParams(body).get('demo')).toBe(output)
      if(bodyMode==='multipart') expect(body).toContain('name="demo"\r\n\r\n'+output+'\r\n')
    })
  } finally {await runner.shutdown()}
})

it('keeps file preparation and authentication failures ahead of a multipart counter reservation',async()=>{
  const env=store.mutate({type:'env.save',environment:{...environment,loginUrl:'https://example.test/login'}}).environments[0]
  const rows=[{name:'index',next:'1'},{name:'sampleName',next:'10'}]
  const saved=store.mutate({type:'request.save',request:{...request,useAuth:false,url:'https://example.test/upload',method:'POST',repeatVariables:rows}}).requests[0]
  const withFile:PrRequest={...saved,bodyMode:'multipart',parts:[
    {enabled:true,name:'name',kind:'text',value:'${sampleName}',mime:''},
    {enabled:true,name:'file',kind:'file',value:'',mime:'',file:{id:'picked',name:'test.txt'}},
  ]}
  const fetch=vi.fn(async()=>new Response('denied',{status:403}))
  const runner=new PostRailRunner({
    read:()=>store.read(),reserveVariables:(id,names)=>store.reserveVariables(id,names),
    openFile:()=>async()=>{throw Error('removed')},
  },()=>fetch)
  try {
    runner.start({request:withFile,environmentId:env.id,count:'2'})
    await vi.waitFor(()=>expect(runner.state().phase).toBe('failed'))
    expect(fetch).not.toHaveBeenCalled()
    expect(store.read().requests[0].repeatVariables).toEqual(rows)
    runner.start({request:{...withFile,useAuth:true},environmentId:env.id,count:'2'})
    await vi.waitFor(()=>expect(runner.state().phase).toBe('failed'))
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(store.read().requests[0].repeatVariables).toEqual(rows)
  } finally {await runner.shutdown()}
})

it('merges an unrelated counter edit with a reservation and rejects a stale reset of a reserved number',()=>{
  const rows=[{name:'index',next:'1'},{name:'sampleName',next:'10'}]
  const saved=store.mutate({type:'request.save',request:{...request,repeatVariables:rows}}).requests[0]
  expect(store.reserveVariables(saved.id,['sampleName'])).toEqual({sampleName:'10'})
  const edits={type:'request.repeat' as const,id:saved.id,baseRepeatVariables:rows}
  const current=store.mutate({...edits,variables:[{name:'index',next:'8'},rows[1]]}).requests[0]
  expect(current.repeatVariables).toEqual([{name:'index',next:'8'},{name:'sampleName',next:'11'}])
  expect(()=>store.mutate({...edits,variables:[rows[0],{name:'sampleName',next:'4'}]})).toThrow(/최신 값/)
  expect(store.read().requests[0]).toEqual(current)
})

it('resolves a stale request snapshot against the currently saved repeat keys',async()=>{
  const env=store.mutate({type:'env.save',environment:{...environment,variables:{sampleName:'demo'}}}).environments[0]
  const snapshot=store.mutate({type:'request.save',request:{...request,useAuth:false,url:'https://example.test',
    method:'POST',body:'{"name":"QA_${sampleName}"}'}}).requests[0]
  const baseline=[{name:'index',next:snapshot.nextIndex}]
  store.mutate({type:'request.repeat',id:snapshot.id,baseRepeatVariables:baseline,
    variables:[...baseline,{name:'sampleName',next:'10'}]})
  const payloads:unknown[]=[]
  const runner=new PostRailRunner(store,()=>async(_url,init)=>{
    payloads.push(JSON.parse(await new Response(init.body).text()))
    return new Response('ok')
  })
  try {
    runner.start({request:snapshot,environmentId:env.id,count:'1'})
    await vi.waitFor(()=>expect(runner.state().completed).toBe('1'))
    expect(payloads).toEqual([{name:'QA_10'}])
    expect(store.read().requests[0].repeatVariables).toEqual([...baseline,{name:'sampleName',next:'11'}])
  } finally {await runner.shutdown()}
})
