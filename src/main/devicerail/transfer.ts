import {randomUUID} from 'node:crypto'
import type {DeviceCheck, DeviceMacro, RailDevice} from '../../shared/device-rail'
import type {DeviceImportPreview} from '../../shared/device-transfer'
import {definition, DeviceInputError} from './store'

export const maxTransferBytes = 8 * 1024 * 1024
const maxPreviewItems = 4096
const maxComparisonCharacters = 16 * 1024 * 1024
const previewLimitError = '한 번에 표시할 장비와 매크로 비교 항목이 너무 많습니다. 파일을 나누어 가져오세요. 단일 장비의 중복 후보가 너무 많으면 장비 수정에서 변경하세요.'
const byteLimitError = '장비 JSON 파일은 8 MiB까지 지원합니다.'

function portableCheck(service:DeviceCheck):DeviceCheck {
  if (service.kind === 'http') return {kind:'http', url:service.url}
  if (service.kind === 'tcp') return {kind:'tcp', port:service.port}
  return {kind:'none'}
}

function endpoint(device:RailDevice) {
  let host = device.host.toLowerCase().replace(/\.$/, '')
  if (host.includes(':')) {
    const [address, zone] = device.host.split('%')
    host = new URL('http://[' + address + ']/').hostname + (zone ? '%' + zone : '')
  }
  return host + ':' + device.port
}

export function encodeDevices(devices:RailDevice[]):string {
  const portable = devices.map(device => ({
    name:device.name, host:device.host, port:device.port, service:portableCheck(device.service),
    description:device.description, location:device.location, favorite:device.favorite, alertsEnabled:!!device.alertsEnabled,
    macros:device.macros.map(macro => ({name:macro.name, commands:macro.commands, requiresStartup:!!(macro.startup || macro.requiresStartup)})),
  }))
  const json = JSON.stringify({version:1, devices:portable}, null, 2) + '\n'
  if (Buffer.byteLength(json) > maxTransferBytes) throw new DeviceInputError(byteLimitError)
  return json
}

function fields(input:unknown, keys:string[]) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || keys.length !== Object.keys(input).length ||
      !keys.every(key => Object.hasOwn(input, key))) throw new DeviceInputError('필수 항목 또는 필드 형식이 올바르지 않습니다.')
  return input as Record<string,unknown>
}

function portableDevice(input:unknown):RailDevice {
  const item = fields(input, ['name','host','port','service','description','location','favorite','alertsEnabled','macros'])
  const service = item.service as Record<string,unknown> | null
  fields(service, service?.kind === 'http' ? ['kind','url'] : service?.kind === 'tcp' ? ['kind','port'] : ['kind'])
  if (!Array.isArray(item.macros)) throw new DeviceInputError('매크로 목록을 확인하세요.')
  const macros = item.macros.map(input => {
    const {name,commands,requiresStartup} = fields(input, ['name','commands','requiresStartup'])
    if (typeof requiresStartup !== 'boolean') throw new DeviceInputError('시작 파일 필요 여부를 확인하세요.')
    return {id:'',name,commands,...(requiresStartup ? {requiresStartup} : {})}
  })
  return definition({...item,id:'',macros},true)
}

interface ImportPlan {
  preview:DeviceImportPreview
  candidates:{device:RailDevice; existing:RailDevice[]}[]
}

// Charge the complete comparison before constructing match lists or copying macro names into IPC output.
function checkPreviewSize(candidates:ImportPlan['candidates'], rows:number) {
  let remainingItems = maxPreviewItems - rows
  let remainingCharacters = maxComparisonCharacters
  function chargeMacros(macros:DeviceMacro[], repetitions:number) {
    remainingItems -= macros.length * repetitions
    if (remainingItems < 0) throw new DeviceInputError(previewLimitError)
    for (const macro of macros) {
      remainingCharacters -= repetitions * (macro.name.length + macro.commands.length)
      if (remainingCharacters < 0) throw new DeviceInputError(previewLimitError)
    }
  }
  for (const {device,existing} of candidates) {
    if (!existing.length) continue
    remainingItems -= existing.length
    chargeMacros(device.macros, existing.length)
    for (const local of existing) chargeMacros(local.macros, 1)
  }
}

function disappearing(local:RailDevice, incoming:RailDevice) {
  const counts = new Map<string,number>()
  const key = (macro:DeviceMacro) => JSON.stringify([macro.name,macro.commands,!!macro.requiresStartup])
  for (const macro of incoming.macros) {
    const identity = key(macro)
    counts.set(identity, (counts.get(identity) ?? 0) + 1)
  }
  return local.macros.filter(macro => {
    if (macro.startup) return true
    const identity = key(macro)
    const available = counts.get(identity) ?? 0
    if (!available) return true
    counts.set(identity, available - 1)
    return false
  }).map(macro => macro.name)
}

function byEndpoint(devices:RailDevice[]) {
  const byAddress = new Map<string,RailDevice[]>()
  for (const device of devices) {
    const key = endpoint(device)
    const matches = byAddress.get(key) ?? []
    matches.push(device)
    byAddress.set(key, matches)
  }
  return byAddress
}

export function previewImport(json:string, devices:RailDevice[]):ImportPlan {
  const plan:ImportPlan = {preview:{token:randomUUID(), rows:[], errors:[]}, candidates:[]}
  const {preview} = plan
  try {
    if (Buffer.byteLength(json) > maxTransferBytes) throw new DeviceInputError(byteLimitError)
    const document = fields(JSON.parse(json.replace(/^\uFEFF/,'')), ['version','devices'])
    if (document.version !== 1) throw new DeviceInputError('지원하지 않는 장비 JSON 버전입니다.')
    if (!Array.isArray(document.devices) || !document.devices.length) throw new DeviceInputError('가져올 장비 목록을 확인하세요.')
    if (document.devices.length > maxPreviewItems) throw new DeviceInputError(previewLimitError)
    const registered = byEndpoint(devices)
    document.devices.forEach((input, i) => {
      try {
        const device = portableDevice(input)
        const key = endpoint(device)
        const existing = registered.get(key) ?? []
        plan.candidates.push({device,existing})
      } catch (error) {
        preview.errors.push(`장비 ${i + 1} · ` + (error instanceof DeviceInputError ? error.message : '장비 형식을 확인하세요.'))
      }
    })
    checkPreviewSize(plan.candidates,document.devices.length)
    preview.rows = plan.candidates.map(({device,existing}) => ({
      name:device.name, host:device.host, port:device.port, macroCount:device.macros.length,
      matches:existing.map(local => ({id:local.id, name:local.name, removedMacros:disappearing(local,device)})),
    }))
  } catch (error) {
    plan.candidates = []
    preview.errors = [error instanceof DeviceInputError ? error.message : '올바른 JSON 파일을 선택하세요.']
  }
  return plan
}

export function selectImport(plan:ImportPlan, replacements:unknown, current:RailDevice[]):RailDevice[] {
  if (plan.preview.errors.length) throw new DeviceInputError('파일 오류를 수정한 뒤 다시 가져오세요.')
  const registered = byEndpoint(current)
  if (!Array.isArray(replacements)) throw new DeviceInputError('교체할 장비 목록을 확인하세요.')
  const selected = new Map<string,number>()
  for (const input of replacements) {
    const {row,deviceId} = fields(input,['row','deviceId'])
    if (typeof deviceId !== 'string' || selected.has(deviceId) || typeof row !== 'number' || !Number.isInteger(row)) {
      throw new DeviceInputError('각 등록 장비에 적용할 항목을 하나씩 선택하세요.')
    }
    selected.set(deviceId,row)
  }
  const result:RailDevice[] = []
  for (const [row,{device,existing}] of plan.candidates.entries()) {
    const now = registered.get(endpoint(device)) ?? []
    if (!existing.length) {
      if (now.length) throw new DeviceInputError('등록 장비가 변경되었습니다. 파일을 다시 선택하세요.')
      result.push(device)
    }
    for (const previous of existing) {
      if (selected.get(previous.id) !== row) continue
      selected.delete(previous.id)
      const match = now.find(item => item.id === previous.id)
      if (JSON.stringify(previous) !== JSON.stringify(match)) throw new DeviceInputError('등록 장비가 변경되었습니다. 파일을 다시 선택하세요.')
      result.push({...device,id:previous.id})
    }
  }
  if (selected.size) throw new DeviceInputError('갱신할 중복 장비를 다시 확인하세요.')
  return result
}
