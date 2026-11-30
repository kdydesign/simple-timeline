import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {afterEach, beforeEach, expect, it} from 'vitest'
import {DeviceStore} from '../../src/main/devicerail/store'
import * as transfer from '../../src/main/devicerail/transfer'
import type {RailDevice} from '../../src/shared/device-rail'

const device: RailDevice = {id:'local-id', name:'검증', host:'test.example', port:22,
  favorite:true, alertsEnabled:true, service:{kind:'tcp',port:443}, location:'복도', description:'장비',
  macros:[{id:'local-macro', name:'상태', commands:' pwd\nls  '}]}
let profile: string
let store: DeviceStore
beforeEach(() => {
  profile = mkdtempSync(join(tmpdir(), 'device-transfer-'))
  store = new DeviceStore(profile)
})
afterEach(() => { store.close(); rmSync(profile, {recursive:true, force:true}) })

it('exports an explicit portable schema and preserves body whitespace while excluding private data', () => {
  const privateDevice = {...device, password:'SENSITIVE', knownHost:'SENSITIVE',
    service:{kind:'tcp' as const, port:443, private:'SENSITIVE'},
    macros:[{...device.macros[0], startup:{id:'SENSITIVE',name:'SENSITIVE'}, output:'SENSITIVE'}]}
  const json = transfer.encodeDevices([privateDevice])
  expect(json).not.toMatch(/local-id|local-macro|SENSITIVE/)
  expect(JSON.parse(json)).toEqual({version:1,devices:[{name:'검증',host:device.host,port:22,service:device.service,
    favorite:true,alertsEnabled:true,location:'복도',description:'장비',
    macros:[{name:'상태',commands:' pwd\nls  ',requiresStartup:true}]}]})
  const plan = transfer.previewImport(json, [])
  const [imported] = transfer.selectImport(plan, [], [])
  expect(imported.macros[0]).toMatchObject({requiresStartup:true,commands:' pwd\nls  '})
  expect(imported.macros[0].id).not.toBe('local-macro')
  expect(imported.macros[0]).not.toHaveProperty('startup')
})

it('skips duplicates by default, lists disappearing macros and refuses stale replacements', () => {
  const existing = store.save({...device, id:'',host:'TEST.Example.', macros:[{id:'old',name:'제거될 매크로',commands:'pwd'}]})
  const json = transfer.encodeDevices([device, {...device,name:'다른 장비',port:23}])
  const plan = transfer.previewImport(json,store.read())
  expect(plan.preview.rows[0].matches).toEqual([{id:existing.id,name:existing.name,removedMacros:['제거될 매크로']}])
  expect(transfer.selectImport(plan, [], store.read()).map(row=>row.port)).toEqual([23])
  expect(transfer.selectImport(plan, [{row:0,deviceId:existing.id}], store.read()).map(row=>row.id)).toEqual([existing.id,''])
  store.save({...existing,description:'이후 수정'})
  expect(() => transfer.selectImport(plan,[{row:0,deviceId:existing.id}],store.read())).toThrow(/변경/)
  expect(() => transfer.selectImport(plan,[{row:0,deviceId:'bogus'}],store.read())).toThrow()
})

it('rejects the entire file on invalid rows, unknown fields, oversized data or invalid JSON', () => {
  const data = JSON.parse(transfer.encodeDevices([device]))
  const invalid = {...data.devices[0],port:100000}
  const plan = transfer.previewImport(JSON.stringify({...data,devices:[data.devices[0],invalid,{...data.devices[0],name:null}]}), [])
  expect(plan.preview.errors).toHaveLength(2)
  expect(() => transfer.selectImport(plan, [], [])).toThrow()
  for (const bad of [JSON.stringify({...data,version:2}), JSON.stringify({...data,devices:[{...data.devices[0], password:'secret'}]}),
    JSON.stringify({...data,devices:[{...data.devices[0], macros:[{name:'a',commands:'pwd',requiresStartup:'false'}]}]}),
    'invalid', ' '.repeat(transfer.maxTransferBytes + 1)]) {
    expect(transfer.previewImport(bad, []).preview.errors.length).toBeGreaterThan(0)
  }
})

it('rolls back every write when a later registration fails during import', () => {
  const existing = store.save({...device,id:''})
  const db = new DatabaseSync(join(profile,'devicerail.sqlite'))
  db.exec("CREATE TRIGGER fail_insert BEFORE INSERT ON devices BEGIN SELECT RAISE(ABORT,'failed'); END")
  db.close()
  expect(() => store.saveBatch([{...existing,name:'교체'}, {...device,id:'',port:23}])).toThrow(/failed/)
  expect(store.read()).toEqual([existing])
})

it('round-trips multiple source registrations at one endpoint and explicitly maps each replacement', () => {
  const other = {...device, name:'같은 SSH의 다른 장비', macros:[{id:'another',name:'시간 확인',commands:'date'}]}
  const json = transfer.encodeDevices([device,other])
  const initial = transfer.previewImport(json,[])
  expect(initial.preview.errors).toEqual([])
  const saved = store.saveBatch(transfer.selectImport(initial,[],[]))
  expect(saved.map(item => item.name)).toEqual([device.name,other.name])
  const plan = transfer.previewImport(json, saved)
  expect(transfer.selectImport(plan,[],saved)).toEqual([])
  const paired = transfer.selectImport(plan,[{row:1,deviceId:saved[0].id}],saved)
  expect(paired).toHaveLength(1)
  expect(paired[0]).toMatchObject({id:saved[0].id,name:other.name,macros:[{name:'시간 확인'}]})
  expect(() => transfer.selectImport(plan,[{row:0,deviceId:saved[0].id},{row:1,deviceId:saved[0].id}],saved)).toThrow()
})

it('bounds repeated-endpoint preview expansion before returning replacement rows', () => {
  const sameEndpoint = Array.from({length:100}, (_,index) => ({...device,id:String(index),macros:[]}))
  const json = transfer.encodeDevices(sameEndpoint)
  expect(transfer.previewImport(json,[]).preview.rows).toHaveLength(100)
  const tooMany = transfer.previewImport(json,sameEndpoint)
  expect(tooMany.preview.errors).toEqual([expect.stringMatching(/나누어/)])
  expect(tooMany.preview.rows).toHaveLength(0)
  expect(tooMany.candidates).toHaveLength(0)
  expect(() => transfer.selectImport(tooMany,[],sameEndpoint)).toThrow()
})

it('bounds repeated comparisons of large macro bodies and rejects oversized error lists with one message', () => {
  const large = {...device,macros:[{...device.macros[0],commands:'x'.repeat(64*1024)}]}
  const devices = Array.from({length:24},(_,index) => ({...large,id:String(index)}))
  const repeated = transfer.previewImport(transfer.encodeDevices(devices),devices)
  expect(repeated.preview.errors).toEqual([expect.stringMatching(/나누어/)])
  expect(repeated.preview.rows).toHaveLength(0)
  const malformed = transfer.previewImport(JSON.stringify({version:1,devices:Array(5000).fill(null)}),[])
  expect(malformed.preview.errors).toEqual([expect.stringMatching(/나누어/)])
})
