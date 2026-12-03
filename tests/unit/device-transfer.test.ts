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
  const privateDevice = {...device, services:[
    {id:'local-service',name:'API',check:{kind:'tcp' as const,port:443,private:'SENSITIVE'},alertsEnabled:false},
    {id:'local-queue',name:'작업 큐',check:{kind:'http' as const,url:'https://test.example/health'},alertsEnabled:true},
  ], password:'SENSITIVE', knownHost:'SENSITIVE',
    service:{kind:'tcp' as const, port:443, private:'SENSITIVE'},
    macros:[{...device.macros[0], startup:{id:'SENSITIVE',name:'SENSITIVE'}, output:'SENSITIVE'}]}
  const json = transfer.encodeDevices([privateDevice])
  expect(json).not.toMatch(/local-id|local-macro|local-service|local-queue|SENSITIVE/)
  expect(JSON.parse(json)).toEqual({version:2,devices:[{name:'검증',host:device.host,port:22,services:[
    {name:'API',check:{kind:'tcp',port:443},alertsEnabled:false},
    {name:'작업 큐',check:{kind:'http',url:'https://test.example/health'},alertsEnabled:true},
  ],
    favorite:true,alertsEnabled:true,location:'복도',description:'장비',
    macros:[{name:'상태',commands:' pwd\nls  ',requiresStartup:true}]}]})
  const plan = transfer.previewImport(json, [])
  const [imported] = transfer.selectImport(plan, [], [])
  expect(imported.services).toEqual([
    {id:expect.any(String),name:'API',check:{kind:'tcp',port:443},alertsEnabled:false},
    {id:expect.any(String),name:'작업 큐',check:{kind:'http',url:'https://test.example/health'},alertsEnabled:true},
  ])
  expect(imported.services?.[0].id).not.toBe('local-service')
  expect(imported.macros[0]).toMatchObject({requiresStartup:true,commands:' pwd\nls  '})
  expect(imported.macros[0].id).not.toBe('local-macro')
  expect(imported.macros[0]).not.toHaveProperty('startup')
})

it('skips duplicates by default, lists disappearing macros and refuses stale replacements', () => {
  const existing = store.save({...device, id:'',host:'TEST.Example.', macros:[{id:'old',name:'제거될 매크로',commands:'pwd'}]})
  const json = transfer.encodeDevices([device, {...device,name:'다른 장비',port:23}])
  const plan = transfer.previewImport(json,store.read())
  expect(plan.preview.rows[0].matches).toEqual([{id:existing.id,name:existing.name,removedMacros:['제거될 매크로'],serviceCount:1,
    sshAlertsEnabled:true,enabledServices: ['제품 서비스'],serviceAlertChanges:[]}])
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
  for (const bad of [JSON.stringify({...data,version:3}), JSON.stringify({...data,devices:[{...data.devices[0], password:'secret'}]}),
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

it('imports v1 single-service devices and preserves the legacy alert preference', () => {
  const {id:_id,macros:_macros,...legacy} = device
  const empty = {...legacy,name:'서비스 없음',port:23,alertsEnabled:false,service:{kind:'none'}}
  const plan = transfer.previewImport(JSON.stringify({version:1,devices:[
    {...legacy,macros:[]},{...empty,macros:[]},
  ]}), [])
  expect(plan.preview.errors).toEqual([])
  const [migrated, unconfigured] = transfer.selectImport(plan, [], [])
  expect(migrated).toMatchObject({alertsEnabled:true,services:[
    {id:expect.any(String),name:'제품 서비스',check:{kind:'tcp',port:443},alertsEnabled:true},
  ]})
  expect(unconfigured).toMatchObject({alertsEnabled:false,services:[]})
})

it('previews changed SSH alerts, service counts and alert changes before replacing duplicate devices', () => {
  const local = {...device,services:[
    {id:'local-alert',name:'기존 알림',check:{kind:'tcp' as const,port:443},alertsEnabled:true},
    {id:'local-api',name:'API',check:{kind:'tcp' as const,port:444},alertsEnabled:false},
  ]}
  const incoming = {...device,alertsEnabled:false,services:[
    {id:'incoming-api',name:'API',check:{kind:'tcp' as const,port:443},alertsEnabled:true},
  ]}
  const plan = transfer.previewImport(transfer.encodeDevices([incoming]),[local])
  expect(plan.preview.rows[0]).toMatchObject({
    serviceCount:1,sshAlertsEnabled:false,enabledServices:['API'],
    matches:[{serviceCount:2,sshAlertsEnabled:true,enabledServices:['기존 알림'],
      serviceAlertChanges:[{name:'API',alertsEnabled:true},{name:'기존 알림',alertsEnabled:false}]}],
  })
  expect(transfer.selectImport(plan,[],[local])).toEqual([])
})

it('rejects v2 services with duplicate names or local fields', () => {
  const portable = JSON.parse(transfer.encodeDevices([device]))
  const first = {name:'API',check:{kind:'tcp',port:5000},alertsEnabled:false}
  for (const services of [
    [first,{...first,name:' API '}],
    [{...first,id:'local'}],
    [{...first,check:{kind:'none'}}],
    [{...first,alertsEnabled:'true'}],
  ]) {
    portable.devices[0].services = services
    expect(transfer.previewImport(JSON.stringify(portable),[]).preview.errors).toHaveLength(1)
  }
})

it('bounds repeated service alert comparisons in duplicate previews', () => {
  const incoming = {...device,macros:[],services:Array.from({length:50}, (_,index) => ({
    id:String(index),name:`서비스 ${index + 1}`,check:{kind:'tcp' as const,port:5000 + index},alertsEnabled:true,
  }))}
  const existing = Array.from({length:100}, (_,index) => ({...device,id:String(index),macros:[],services:[]}))
  const json = transfer.encodeDevices([incoming])
  expect(transfer.previewImport(json,[]).preview.errors).toEqual([])
  const plan = transfer.previewImport(json,existing)
  expect(plan.preview).toMatchObject({rows:[],errors:[expect.stringMatching(/나누어/)]})
})
