import {tr} from '../../shared/locale'
import {randomUUID} from 'node:crypto'
import {rename, unlink, writeFile} from 'node:fs/promises'
import {dialog, type BrowserWindow} from 'electron'
import {readBounded} from '../bounded-file'
import type {DeviceService} from './service'
import {DeviceInputError} from './store'
import {encodeDevices, maxTransferBytes, previewImport, selectImport} from './transfer'

const filters = [{name:'DeviceRail JSON', extensions:['json']}]

async function readJson(path:string):Promise<string> {
  const bytes = await readBounded(path,maxTransferBytes).catch(() => {
    throw new DeviceInputError(tr("8 MiB 이하의 읽을 수 있는 장비 JSON 파일을 선택하세요."))
  })
  try { return new TextDecoder('utf-8',{fatal:true}).decode(bytes) }
  catch { throw new DeviceInputError(tr("UTF-8 형식의 장비 JSON 파일을 선택하세요.")) }
}

function checkIds(input:unknown):string[] {
  if (!Array.isArray(input) || !input.every(id => typeof id === 'string' && id.length > 0 && id.length <= 128) ||
      new Set(input).size !== input.length) throw new DeviceInputError(tr("선택한 장비 목록을 확인하세요."))
  return input
}

export function deviceTransferDialogs(window:BrowserWindow) {
  let pending:ReturnType<typeof previewImport> | undefined
  let selecting = false
  return {
    async export(service:DeviceService, ids:unknown, checkOpen:()=>void) {
      const selected = checkIds(ids)
      if (!selected.length) throw new DeviceInputError(tr("내보낼 장비를 선택하세요."))
      const devices = new Map(service.snapshot().devices.map(device => [device.id,device]))
      const json = encodeDevices(selected.map(id => {
        const device = devices.get(id)
        if (!device) throw new DeviceInputError(tr("등록된 장비를 찾을 수 없습니다."))
        return device
      }))
      const picked = await dialog.showSaveDialog(window,{title:tr('장비 JSON 내보내기'), defaultPath:'devicerail.json', filters})
      if (picked.canceled || !picked.filePath) return
      checkOpen()
      const temp = picked.filePath + '.' + randomUUID() + '.tmp'
      try {
        await writeFile(temp,json,{flag:'wx',mode:0o600})
        checkOpen()
        await rename(temp,picked.filePath)
      } finally { await unlink(temp).catch(() => {}) }
    },
    async preview(service:DeviceService, checkOpen:()=>void) {
      if (selecting) throw new DeviceInputError(tr("파일 선택 창이 열려 있습니다."))
      selecting = true
      pending = undefined
      try {
        const picked = await dialog.showOpenDialog(window,{title:tr('장비 JSON 가져오기'),filters,properties:['openFile']})
        if (picked.canceled || !picked.filePaths[0]) return null
        checkOpen()
        const json = await readJson(picked.filePaths[0])
        checkOpen()
        pending = previewImport(json,service.snapshot().devices)
        return pending.preview
      } finally { selecting = false }
    },
    apply(service:DeviceService, token:unknown, replacements:unknown) {
      if (!pending || pending.preview.token !== token) throw new DeviceInputError(tr("가져올 파일을 다시 선택하세요."))
      const values = selectImport(pending,replacements,service.snapshot().devices)
      service.importDevices(values)
      pending = undefined
    },
    cancel(token:unknown) {
      if (pending?.preview.token === token) pending = undefined
    },
  }
}
