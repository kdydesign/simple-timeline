import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import type {BrowserWindow} from 'electron'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {createDeviceService, type DeviceService} from '../../src/main/devicerail/service'
import {deviceTransferDialogs} from '../../src/main/devicerail/transfer-dialogs'
import type {RailDevice} from '../../src/shared/device-rail'

const picker = vi.hoisted(() => ({showSaveDialog:vi.fn(), showOpenDialog:vi.fn()}))
vi.mock('electron', () => ({dialog:picker}))
let profile:string
let service:DeviceService
let transfer:ReturnType<typeof deviceTransferDialogs>
let file:string
const allow = () => {}
const input:RailDevice = {id:'',name:'장비',host:'127.0.0.1',port:12000,location:'', description:'',
  favorite:false,service:{kind:'none'},macros:[{id:'test',name:'확인',commands:'pwd'}]}

beforeEach(() => {
  profile = mkdtempSync(join(tmpdir(),'device-transfer-dialogs-'))
  service = createDeviceService(profile,allow)
  service.suspend()
  transfer = deviceTransferDialogs({} as BrowserWindow)
  file = join(profile, 'chosen.json')
  picker.showOpenDialog.mockReset().mockResolvedValue({canceled:false,filePaths:[file]})
  picker.showSaveDialog.mockReset().mockResolvedValue({canceled:false,filePath:file})
})
afterEach(() => {service.close(); rmSync(profile,{recursive:true,force:true})})

it('transfers only explicitly selected registered equipment and keeps imported commands inert through confirmation', async () => {
  const original = service.save(input).device
  service.save({...input, name:'다른 장비',port:12001})
  await expect(transfer.export(service,[original.id,'missing'],allow)).rejects.toThrow()
  expect(picker.showSaveDialog).not.toHaveBeenCalled()
  await transfer.export(service,[original.id],allow)
  const json = readFileSync(file,'utf8')
  expect(json).not.toContain('다른 장비')
  const data = JSON.parse(json)
  data.devices[0].macros = [{name:'디버그',commands:'',requiresStartup:true}]
  writeFileSync(file,JSON.stringify(data))
  const first = (await transfer.preview(service,allow))!
  expect(first.rows[0].matches[0].removedMacros).toEqual(['확인'])
  expect(JSON.stringify(first)).not.toContain(profile)
  transfer.cancel(first.token)
  expect(() => transfer.apply(service,first.token,[{row:0,deviceId:original.id}])).toThrow()
  expect(service.snapshot().devices[0]).toEqual(original)

  const next = (await transfer.preview(service,allow))!
  transfer.apply(service,next.token,[{row:0,deviceId:original.id}])
  const updated = service.snapshot().devices[0]
  expect(updated.id).toBe(original.id)
  expect(updated.macros[0]).toMatchObject({requiresStartup:true,commands:''})
  expect(service.snapshot().macroState[original.id].runs).toEqual([])
  expect(() => service.runMacro(original.id,updated.macros[0].id)).toThrow(/시작 파일/)
  expect(() => transfer.apply(service,next.token,[{row:0,deviceId:original.id}])).toThrow()
})

it('rejects invalid UTF-8 and rechecks permissions when native dialogs return', async () => {
  writeFileSync(file,Buffer.from([0xc0,0x80]))
  await expect(transfer.preview(service,allow)).rejects.toThrow(/UTF-8/)
  const {device} = service.save(input)
  await expect(transfer.export(service,[device.id],() => {throw Error('blocked')})).rejects.toThrow('blocked')
  expect(readFileSync(file)).toEqual(Buffer.from([0xc0,0x80]))
})
