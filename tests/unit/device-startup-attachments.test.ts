import {randomUUID} from 'node:crypto'
import {existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {DatabaseSync} from 'node:sqlite'
import {join} from 'node:path'
import {afterEach, beforeEach, expect, it} from 'vitest'
import {createDeviceService} from '../../src/main/devicerail/service'
import {TermRailStartupFiles} from '../../src/main/termrail/startup-files'
import type {RailDevice} from '../../src/shared/device-rail'

let profile: string, source:string, files:TermRailStartupFiles, service:ReturnType<typeof createDeviceService>, device:RailDevice
const macro = {id:'service-info',name:'서비스 상태',commands:''}
const editorId = randomUUID()
const current = () => true
beforeEach(() => {
  profile = mkdtempSync(join(tmpdir(),'device-startup-'))
  source = join(profile,'setup.txt')
  writeFileSync(source,'# workrail-user: example\n# workrail-password: fixture-password\nshow status')
  const records = new Map<string,string>()
  files = new TermRailStartupFiles(profile, {
    isAsyncEncryptionAvailable:async () => true, getSelectedStorageBackend:() => 'gnome_libsecret',
    encryptStringAsync: async plain => { const id = randomUUID(); records.set(id, plain); return Buffer.from(id) },
    decryptStringAsync: async cipher => ({result:records.get(cipher.toString())!,shouldReEncrypt:false}),
  },'devicerail-startup')
  service = createDeviceService(profile,() => {},undefined,files)
  device = service.save({id:'',name:'QA',host:'127.0.0.1',port:22,location:'',description:'',favorite:false,service:{kind:'none'},macros:[]}).device
})
afterEach(() => { service.close(); rmSync(profile,{recursive:true,force:true}) })
const pick = () => service.pickStartup(device.id,macro.id,editorId,async () => source,current)
const save = () => service.saveWithStartup({...device,macros:[{...macro,requiresStartup:true}]},macro.id,editorId,current)

it('commits a file-only macro, keeps its source private and invalidates it when the endpoint changes', async () => {
  expect(await pick()).toBe('setup.txt')
  const attached = (await save()).device
  const ref = attached.macros[0].startup!
  const file = join(profile,'devicerail-startup',ref.id)
  expect(JSON.stringify(attached)).not.toContain('fixture-password')
  expect(readFileSync(file,'utf8')).not.toContain('fixture-password')
  await expect(files.resolve(ref.id,device)).resolves.toMatchObject({password:'fixture-password',body:'show status'})
  expect(() => service.save({...attached,macros:[{...attached.macros[0],id:'copy'}]})).toThrow()
  service.close()
  service = createDeviceService(profile,() => {},undefined,files)
  expect(service.snapshot().devices[0]).toEqual(attached)
  const changed = service.save({...attached,port:2222}).device
  expect(changed.macros[0]).toEqual({...macro,requiresStartup:true})
  expect(existsSync(file)).toBe(false)
  expect(() => service.runMacro(device.id,macro.id)).toThrow('시작 파일')
})

it('retains the committed attachment across cancelled and failed edits, and removes replaced and deleted copies', async () => {
  await pick()
  device = (await save()).device
  const saved = device.macros[0].startup!
  const directory = join(profile,'devicerail-startup')
  await pick()
  const changed = {...device,macros:[{...macro,requiresStartup:true}]}
  const db = new DatabaseSync(join(profile,'devicerail.sqlite'))
  try {
    db.exec("CREATE TRIGGER reject_device_update BEFORE UPDATE ON devices BEGIN SELECT RAISE(ABORT, 'rejected'); END;")
    await expect(service.saveWithStartup(changed,macro.id,editorId,current)).rejects.toThrow('rejected')
    expect(readdirSync(directory)).toEqual([saved.id])
    db.exec('DROP TRIGGER reject_device_update')
  } finally {db.close()}
  expect(readdirSync(directory)).toEqual([saved.id])
  service.finishStartup(editorId)
  await expect(service.saveWithStartup(changed,macro.id,editorId,current)).rejects.toThrow()
  expect(service.snapshot().devices[0]).toEqual(device)
  await pick()
  const replaced = (await save()).device
  expect(readdirSync(directory)).toEqual([replaced.macros[0].startup!.id])
  expect(replaced.macros[0].startup!.id).not.toBe(saved.id)
  service.remove(device.id)
  expect(readdirSync(directory)).toEqual([])
})

it('reclaims interrupted file writes during reopen and preserves the committed copy', async () => {
  await pick()
  const attached = (await save()).device
  const orphan = await files.bind(await files.stage(source),device,current)
  expect(readdirSync(join(profile,'devicerail-startup'))).toContain(orphan.id)
  service.close()
  service = createDeviceService(profile,() => {},undefined,files)
  expect(readdirSync(join(profile,'devicerail-startup'))).toEqual([attached.macros[0].startup!.id])
})

it('drops a draft when its editor closes during the native file dialog', async () => {
  let choose!: (source:string)=>void
  const picking = service.pickStartup(device.id,macro.id,editorId,() => new Promise(resolve => {choose = resolve}),current)
  service.finishStartup(editorId)
  choose(source)
  await expect(picking).rejects.toThrow('다시 선택')
  await expect(save()).rejects.toThrow('다시 선택')
  expect(service.snapshot().devices[0].macros).toEqual([])
})

it('persists a changed file mode on the existing device attachment and drops it when the endpoint changes', async () => {
  await pick()
  const attached = (await save()).device
  const original = attached.macros[0]
  expect(original.startupMode).toBeUndefined()
  service.save({...attached,macros:[{...original,startupMode:'lines'}]})
  service.close()
  service = createDeviceService(profile,() => {},undefined,files)
  const reopened = service.snapshot().devices[0]
  expect(reopened.macros[0]).toEqual({...original,startupMode:'lines'})
  expect(service.save({...reopened,port:2202}).device.macros[0]).toEqual({...macro,requiresStartup:true})
})
