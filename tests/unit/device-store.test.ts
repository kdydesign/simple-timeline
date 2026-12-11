import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {afterEach, beforeEach, expect, it} from 'vitest'
import {DeviceStore} from '../../src/main/devicerail/store'
import type {RailDevice} from '../../src/shared/device-rail'

const device: RailDevice = {id:'', name:'시험기', host:'localhost', port:22, service:{kind:'tcp',port:8080},
  favorite:true, description:'', location:'연구실', macros:[{id:'restart',name:'확인',commands:'pwd\nls'}]}
let profile: string
let store: DeviceStore
beforeEach(() => {
  profile = mkdtempSync(join(tmpdir(), 'workrail-devices-'))
  store = new DeviceStore(profile)
})
afterEach(() => { store.close(); rmSync(profile,{recursive:true, force:true}) })

it('persists a device and its own editable macros atomically across a restart', () => {
  const saved = store.save(device)
  expect(saved.id).toBeTruthy()
  store.close()
  store = new DeviceStore(profile)
  expect(store.read()).toEqual([saved])
  expect(() => store.save({...saved, name:'변경', macros:[...saved.macros,...saved.macros]})).toThrow()
  expect(store.read()).toEqual([saved])
  store.save({...saved, favorite:false, macros:[]})
  expect(store.read()[0]).toMatchObject({favorite:false,macros:[]})
  store.remove(saved.id)
  expect(store.read()).toEqual([])
  expect(() => store.save(saved)).toThrow()
})

it.each([{port:0},{host:'http://localhost'},{favorite:'true'},{alertsEnabled:1},{service:{kind:'tcp',port:65536}},
  {service:{kind:'http',url:'file:///etc/passwd'}},{service:{kind:'http',url:'http://me:pass@localhost/'}}])(
  'validates a registration before storing it %j', invalid => {
    expect(() => store.save({...device,...invalid})).toThrow()
    expect(store.read()).toEqual([])
  })

it('leaves an unreadable local device database intact', () => {
  store.close()
  const file = join(profile, 'devicerail.sqlite')
  const invalid = Buffer.from('손상된 시험 데이터')
  writeFileSync(file, invalid)
  expect(() => new DeviceStore(profile)).toThrow()
  expect(readFileSync(file)).toEqual(invalid)
})

const failed = {ok:false, detail:'연결에 실패했습니다.'}
const healthy = {ok:true, detail:'연결 성공'}
const bothFailed = {ssh:failed, 'service:legacy':failed}

it('migrates existing registrations to alerts off without losing macros', () => {
  store.close()
  const file = join(profile, 'devicerail.sqlite')
  rmSync(file)
  const legacy = new DatabaseSync(file)
  legacy.exec('CREATE TABLE devices (id TEXT PRIMARY KEY, definition TEXT NOT NULL) STRICT; PRAGMA user_version = 1')
  const previous = {...device, id:'legacy-device'}
  legacy.prepare('INSERT INTO devices VALUES (?, ?)').run(previous.id, JSON.stringify(previous))
  legacy.close()

  store = new DeviceStore(profile)
  expect(store.read()).toEqual([{...previous, alertsEnabled:false, services:[{id:'legacy', name:'제품 서비스', check:device.service, alertsEnabled:false}]}])
  expect(store.recordObservations(previous.id, bothFailed, true)).toEqual([])
  expect(store.recordObservations(previous.id, bothFailed, true)).toEqual([])
  expect(store.save(device).alertsEnabled).toBe(false)
  store.save({...previous, alertsEnabled:true})
  expect(store.recordObservations(previous.id, bothFailed, true)).toEqual([])
  expect(store.recordObservations(previous.id, bothFailed, true)).toEqual(['ssh','service:legacy'])
})

it('persists each axis streak and claim through restart until that axis recovers', () => {
  const {id} = store.save({...device, alertsEnabled:true})
  expect(store.recordObservations(id, {ssh:failed, 'service:legacy':healthy}, true)).toEqual([])
  expect(store.recordObservations(id, {ssh:healthy, 'service:legacy':failed}, true)).toEqual([])
  expect(store.recordObservations(id, bothFailed, true)).toEqual(['service:legacy'])
  store.close()
  store = new DeviceStore(profile)
  expect(store.recordObservations(id, bothFailed, true)).toEqual(['ssh'])
  expect(store.recordObservations(id, bothFailed, true)).toEqual([])
  expect(store.recordObservations(id, {'service:legacy':healthy}, true)).toEqual([])
  expect(store.recordObservations(id, bothFailed, true)).toEqual([])
  expect(store.recordObservations(id, bothFailed, true)).toEqual(['service:legacy'])
})

it('claims only observed ongoing failures after global mute ends', () => {
  const {id} = store.save({...device, alertsEnabled:true})
  expect(store.recordObservations(id, bothFailed, false)).toEqual([])
  expect(store.recordObservations(id, bothFailed, false)).toEqual([])
  expect(store.recordObservations(id, {ssh:healthy}, false)).toEqual([])
  expect(store.recordObservations(id, {ssh:failed}, true)).toEqual([])
  expect(store.recordObservations(id, {'service:legacy':failed}, true)).toEqual(['service:legacy'])
})

it('starts fresh when enabling after an opt-out and ignores observations after deletion', () => {
  const saved = store.save({...device, alertsEnabled:true})
  expect(store.recordObservations(saved.id, bothFailed, true)).toEqual([])
  store.save({...saved, alertsEnabled:false, services:saved.services!.map(item => ({...item, alertsEnabled:false}))})
  expect(store.recordObservations(saved.id, bothFailed, true)).toEqual([])
  store.save(saved)
  expect(store.recordObservations(saved.id, bothFailed, true)).toEqual([])
  expect(store.recordObservations(saved.id, bothFailed, true)).toEqual(['ssh','service:legacy'])
  store.remove(saved.id)
  expect(store.recordObservations(saved.id, bothFailed, true)).toEqual([])
})

it('preserves claims across metadata edits and resets only the changed probe target', () => {
  const saved = store.save({...device, alertsEnabled:true})
  const check = () => store.recordObservations(saved.id, bothFailed, true)
  expect(check()).toEqual([])
  expect(check()).toEqual(['ssh','service:legacy'])
  store.save({...saved, name:'수정', favorite:false})
  expect(check()).toEqual([])
  const http = store.save({...saved, services:[{...saved.services![0], check:{kind:'http', url:'https://localhost/status'}}]})
  expect(check()).toEqual([])
  expect(check()).toEqual(['service:legacy'])
  store.save({...http, host:'example.org'})
  expect(check()).toEqual([])
  expect(check()).toEqual(['ssh'])
  store.save({...http, services:[]})
  expect(check()).toEqual([])
  expect(check()).toEqual(['ssh'])
  expect(check()).toEqual([])
})

it('updates only the favorite field and preserves storage order, edited settings and incident claims', () => {
  const first = store.save({...device, alertsEnabled:true})
  const second = store.save({...device, name:'다음 장비'})
  const edited = store.save({...first, name:'새 이름', host:'new.example', macros:[]})
  const check = () => store.recordObservations(first.id, bothFailed, true)
  expect(check()).toEqual([])
  store.setFavorite(first.id, false)
  expect(check()).toEqual(['ssh','service:legacy'])
  store.setFavorite(first.id, true)
  expect(check()).toEqual([])
  store.setFavorite(first.id, false)
  expect(() => store.setFavorite('unknown', true)).toThrow()
  store.close()
  store = new DeviceStore(profile)
  expect(store.read()).toEqual([{...edited, favorite:false},second])
})

it('keeps v3 registration order until moved and persists both move directions across restart', () => {
  store.close()
  const file = join(profile, 'devicerail.sqlite')
  rmSync(file)
  const db = new DatabaseSync(file)
  db.exec(`CREATE TABLE devices (id TEXT PRIMARY KEY, definition TEXT NOT NULL) STRICT;
    CREATE TABLE device_alerts (device_id TEXT REFERENCES devices(id) ON DELETE CASCADE,
      axis TEXT, failures INTEGER, claim_id TEXT, PRIMARY KEY (device_id, axis));
    PRAGMA user_version = 3`)
  const insert = db.prepare('INSERT INTO devices (id, definition) VALUES (?, ?)')
  for (const id of ['z', 'm', 'a']) insert.run(id, JSON.stringify({...device, id, alertsEnabled:true}))
  db.close()

  store = new DeviceStore(profile)
  const [z, m, a] = store.read()
  expect([z.id, m.id, a.id]).toEqual(['z', 'm', 'a'])
  expect(store.recordObservations(z.id, bothFailed, true)).toEqual([])
  store.moveDevice(z.id, a.id)
  expect(store.read()).toEqual([m, a, z])
  expect(store.recordObservations(z.id, bothFailed, true)).toEqual(['ssh','service:legacy'])
  store.moveDevice(a.id, m.id)
  store.moveDevice(m.id, m.id)
  expect(() => store.moveDevice('missing', a.id)).toThrow()
  expect(() => store.moveDevice(a.id, 'missing')).toThrow()
  const [edited, appended] = store.saveBatch([{...m, name:'수정'}, device])
  store.close()
  store = new DeviceStore(profile)
  expect(store.read()).toEqual([a, edited, z, appended])
  expect(store.recordObservations(z.id, bothFailed, true)).toEqual([])
})

it('resets the TCP service on a host change but preserves it on an SSH port change', () => {
  const saved = store.save({...device, alertsEnabled:true})
  const check = () => store.recordObservations(saved.id, bothFailed, true)
  expect(check()).toEqual([])
  store.save({...saved, host:'example.org'})
  expect(check()).toEqual([])
  expect(check()).toEqual(['ssh','service:legacy'])
  store.save({...saved, host:'example.org', port:23})
  expect(check()).toEqual([])
  expect(check()).toEqual(['ssh'])
})

it('retries definite send failures without releasing claims for newer incidents', () => {
  const {id} = store.save({...device, alertsEnabled:true})
  expect(store.recordObservations(id, bothFailed, true)).toEqual([])
  expect(store.recordObservations(id, bothFailed, true, 'first')).toEqual(['ssh','service:legacy'])
  expect(store.recordObservations(id, {ssh:healthy}, true)).toEqual([])
  expect(store.recordObservations(id, {ssh:failed}, true)).toEqual([])
  expect(store.recordObservations(id, {ssh:failed}, true, 'second')).toEqual(['ssh'])
  store.releaseAlertClaim(id, 'first')
  expect(store.recordObservations(id, bothFailed, true, 'third')).toEqual(['service:legacy'])
  store.releaseAlertClaim(id, 'first')
  expect(store.recordObservations(id, bothFailed, true)).toEqual([])
})

it('migrates v2 alert streaks and existing claims to the named service identity', () => {
  store.close()
  const file = join(profile, 'devicerail.sqlite')
  rmSync(file)
  const previous = {...device, id:'previous', alertsEnabled:true}
  const db = new DatabaseSync(file)
  db.exec(`CREATE TABLE devices (id TEXT PRIMARY KEY, definition TEXT NOT NULL) STRICT;
    CREATE TABLE device_alerts (device_id TEXT, axis TEXT, failures INTEGER, claim_id TEXT);
    PRAGMA user_version = 2`)
  db.prepare('INSERT INTO devices VALUES (?, ?)').run(previous.id, JSON.stringify(previous))
  db.exec("INSERT INTO device_alerts VALUES ('previous','ssh',1,NULL), ('previous','service',2,'delivered')")
  db.close()
  store = new DeviceStore(profile)
  const [migrated] = store.read()
  expect(migrated).toMatchObject({...previous, services:[{id:'legacy', name:'제품 서비스', check:previous.service, alertsEnabled:true}]})
  expect(store.recordObservations(previous.id, bothFailed, true)).toEqual(['ssh'])
  store.save({...migrated, services:[{...migrated.services![0], name:'API'}]})
  expect(store.recordObservations(previous.id, bothFailed, true)).toEqual([])
})

it('keeps the v2 schema and definitions when conversion fails', () => {
  store.close()
  const file = join(profile, 'devicerail.sqlite')
  rmSync(file)
  const db = new DatabaseSync(file)
  db.exec(`CREATE TABLE devices (id TEXT PRIMARY KEY, definition TEXT NOT NULL) STRICT;
    CREATE TABLE device_alerts (device_id TEXT, axis TEXT, failures INTEGER, claim_id TEXT);
    INSERT INTO devices VALUES ('broken','{}');
    PRAGMA user_version = 2`)
  db.close()
  expect(() => new DeviceStore(profile)).toThrow()
  const restored = new DatabaseSync(file)
  expect(restored.prepare('PRAGMA user_version').get()?.user_version).toBe(2)
  expect(restored.prepare('SELECT definition FROM devices').get()?.definition).toBe('{}')
  expect(restored.prepare('SELECT * FROM device_alerts').all()).toEqual([])
  restored.close()
})

it('assigns identities and validates trimmed names per device without partially saving a batch', () => {
  const first = {name:' API ', check:{kind:'tcp', port:5000}}
  const second = {name:'Queue', check:{kind:'tcp', port:5001}, alertsEnabled:true}
  const saved = store.save({...device, services:[first, second]})
  expect(saved.services?.map(item => [item.name,item.alertsEnabled])).toEqual([['API',false],['Queue',true]])
  expect(new Set(saved.services?.map(item => item.id)).size).toBe(2)
  expect(() => store.saveBatch([{...device, services:[first]}, {...device, services:[first, {...second, name:'API'}]}])).toThrow()
  expect(store.read()).toEqual([saved])
  expect(() => store.save({...device, services:[{...first, name:' '}]})).toThrow()
  expect(() => store.save({...device, services:[{...first, check:{kind:'none'}}]})).toThrow()
  expect(() => store.save({...device, services:[{...first, id:'a'}, {...second,id:'a'}]})).toThrow()
})

it('keeps streaks during rename and reorder and resets only a disabled or removed service', () => {
  const api = {id:'api', name:'API', check:{kind:'tcp',port:5000}, alertsEnabled:true}
  const queue = {id:'queue', name:'Queue', check:{kind:'tcp',port:5001}, alertsEnabled:true}
  const saved = store.save({...device, services:[api,queue]})
  const observe = () => store.recordObservations(saved.id, {ssh:failed,'service:api':failed,'service:queue':failed}, true)
  expect(observe()).toEqual([])
  store.save({...saved, services:[{...queue,name:'New Queue'}, {...api, alertsEnabled:false}]})
  expect(observe()).toEqual(['service:queue'])
  store.save({...saved, services:[api]})
  expect(observe()).toEqual([])
  store.save(saved)
  expect(observe()).toEqual(['service:api'])
  expect(observe()).toEqual(['service:queue'])
})
