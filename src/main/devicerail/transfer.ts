import {tr} from '../../shared/locale'
import {randomUUID} from 'node:crypto'
import {deviceServices, type DeviceMacro, type NamedDeviceService, type RailDevice} from '../../shared/device-rail'
import type {DeviceImportPreview} from '../../shared/device-transfer'
import {definition, DeviceInputError} from './store'

export const maxTransferBytes = 8 * 1024 * 1024
const maxPreviewItems = 4096
const maxComparisonCharacters = 16 * 1024 * 1024
const previewLimitError = '한 번에 표시할 장비, 서비스 또는 매크로 비교 항목이 너무 많습니다. 파일을 나누어 가져오세요. 단일 장비의 중복 후보가 너무 많으면 장비 수정에서 변경하세요.'
const byteLimitError = '장비 JSON 파일은 8 MiB까지 지원합니다.'

function portableCheck(check:NamedDeviceService['check']):NamedDeviceService['check'] {
  return check.kind === 'http' ? {kind:'http',url:check.url} : {kind:'tcp',port:check.port}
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
    name:device.name, host:device.host, port:device.port,
    services:deviceServices(device).map(({name,check,alertsEnabled}) => ({name,check:portableCheck(check),alertsEnabled})),
    description:device.description, location:device.location, favorite:device.favorite, alertsEnabled:!!device.alertsEnabled,
    macros:device.macros.map(macro => ({name:macro.name, commands:macro.commands, requiresStartup:!!(macro.startup || macro.requiresStartup)})),
  }))
  const json = JSON.stringify({version:2, devices:portable}, null, 2) + '\n'
  if (Buffer.byteLength(json) > maxTransferBytes) throw new DeviceInputError(tr(byteLimitError))
  return json
}

function fields(input:unknown, keys:string[]) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || keys.length !== Object.keys(input).length ||
      !keys.every(key => Object.hasOwn(input, key))) throw new DeviceInputError(tr("필수 항목 또는 필드 형식이 올바르지 않습니다."))
  return input as Record<string,unknown>
}

function readCheck(input:unknown) {
  const kind = (input as {kind?:unknown} | null)?.kind
  return fields(input, kind === 'http' ? ['kind','url'] : kind === 'tcp' ? ['kind','port'] : ['kind'])
}

function readServices(item:Record<string,unknown>, version:1|2) {
  if (version === 1) {
    const check = readCheck(item.service)
    if (check.kind === 'none') return []
    return [{id:'',name:'제품 서비스',check,alertsEnabled:item.alertsEnabled}]
  }
  if (!Array.isArray(item.services)) throw new DeviceInputError(tr("제품 서비스 목록을 확인하세요."))
  return item.services.map(input => {
    const {name,check,alertsEnabled} = fields(input, ['name','check','alertsEnabled'])
    if (typeof alertsEnabled !== 'boolean') throw new DeviceInputError(tr("서비스 알림 설정을 확인하세요."))
    return {id:'',name,check:readCheck(check),alertsEnabled}
  })
}

function portableDevice(input:unknown, version:1|2):RailDevice {
  const item = fields(input, ['name','host','port',version === 1 ? 'service' : 'services',
    'description','location','favorite','alertsEnabled','macros'])
  if (typeof item.alertsEnabled !== 'boolean') throw new DeviceInputError(tr("장비 알림 설정을 확인하세요."))
  if (!Array.isArray(item.macros)) throw new DeviceInputError(tr("매크로 목록을 확인하세요."))
  const macros = item.macros.map(input => {
    const {name,commands,requiresStartup} = fields(input, ['name','commands','requiresStartup'])
    if (typeof requiresStartup !== 'boolean') throw new DeviceInputError(tr("시작 파일 필요 여부를 확인하세요."))
    return {id:'',name,commands,...(requiresStartup ? {requiresStartup} : {})}
  })
  return definition({...item,id:'',macros,services:readServices(item,version)},true)
}

interface ImportPlan {
  preview:DeviceImportPreview
  candidates:{device:RailDevice; existing:RailDevice[]}[]
}

// Bound the comparisons and the names returned to the renderer.
function checkPreviewSize(candidates:ImportPlan['candidates'], rows:number) {
  let remainingItems = maxPreviewItems - rows
  let remainingCharacters = maxComparisonCharacters
  function chargeMacros(macros:DeviceMacro[], repetitions:number) {
    remainingItems -= macros.length * repetitions
    if (remainingItems < 0) throw new DeviceInputError(tr(previewLimitError))
    for (const macro of macros) {
      remainingCharacters -= repetitions * (macro.name.length + macro.commands.length)
      if (remainingCharacters < 0) throw new DeviceInputError(tr(previewLimitError))
    }
  }
  function chargeServices(services:NamedDeviceService[], repetitions:number) {
    remainingItems -= services.length * repetitions
    if (remainingItems < 0) throw new DeviceInputError(tr(previewLimitError))
    for (const service of services) {
      remainingCharacters -= repetitions * service.name.length
      if (remainingCharacters < 0) throw new DeviceInputError(tr(previewLimitError))
    }
  }
  for (const {device,existing} of candidates) {
    chargeServices(deviceServices(device), 1 + existing.length)
    if (!existing.length) continue
    remainingItems -= existing.length
    chargeMacros(device.macros, existing.length)
    for (const local of existing) {
      chargeMacros(local.macros, 1)
      chargeServices(deviceServices(local), 1)
    }
  }
}

function checkSummary(device:RailDevice) {
  const services = deviceServices(device)
  return {
    serviceCount:services.length,
    sshAlertsEnabled:!!device.alertsEnabled,
    enabledServices:services.filter(service => service.alertsEnabled).map(service => service.name),
  }
}

function serviceAlertChanges(previous:string[], next:string[]) {
  const before = new Set(previous)
  const after = new Set(next)
  return [
    ...next.filter(name => !before.has(name)).map(name => ({name,alertsEnabled:true})),
    ...previous.filter(name => !after.has(name)).map(name => ({name,alertsEnabled:false})),
  ]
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
    if (Buffer.byteLength(json) > maxTransferBytes) throw new DeviceInputError(tr(byteLimitError))
    const document = fields(JSON.parse(json.replace(/^\uFEFF/,'')), ['version','devices'])
    const version = document.version
    if (version !== 1 && version !== 2) throw new DeviceInputError(tr("지원하지 않는 장비 JSON 버전입니다."))
    if (!Array.isArray(document.devices) || !document.devices.length) throw new DeviceInputError(tr("가져올 장비 목록을 확인하세요."))
    if (document.devices.length > maxPreviewItems) throw new DeviceInputError(tr(previewLimitError))
    const registered = byEndpoint(devices)
    document.devices.forEach((input, i) => {
      try {
        const device = portableDevice(input, version)
        const key = endpoint(device)
        const existing = registered.get(key) ?? []
        plan.candidates.push({device,existing})
      } catch (error) {
        preview.errors.push(tr("장비 {0} · ", i + 1) + (error instanceof DeviceInputError ? error.message : tr("장비 형식을 확인하세요.")))
      }
    })
    checkPreviewSize(plan.candidates,document.devices.length)
    preview.rows = plan.candidates.map(({device,existing}) => {
      const incoming = checkSummary(device)
      return {
        name:device.name, host:device.host, port:device.port, macroCount:device.macros.length,
        ...incoming,
        matches:existing.map(local => {
          const previous = checkSummary(local)
          return {id:local.id, name:local.name, removedMacros:disappearing(local,device), ...previous,
            serviceAlertChanges:serviceAlertChanges(previous.enabledServices,incoming.enabledServices)}
        }),
      }
    })
  } catch (error) {
    plan.candidates = []
    preview.errors = [error instanceof DeviceInputError ? error.message : tr("올바른 JSON 파일을 선택하세요.")]
  }
  return plan
}

export function selectImport(plan:ImportPlan, replacements:unknown, current:RailDevice[]):RailDevice[] {
  if (plan.preview.errors.length) throw new DeviceInputError(tr("파일 오류를 수정한 뒤 다시 가져오세요."))
  const registered = byEndpoint(current)
  if (!Array.isArray(replacements)) throw new DeviceInputError(tr("교체할 장비 목록을 확인하세요."))
  const selected = new Map<string,number>()
  for (const input of replacements) {
    const {row,deviceId} = fields(input,['row','deviceId'])
    if (typeof deviceId !== 'string' || selected.has(deviceId) || typeof row !== 'number' || !Number.isInteger(row)) {
      throw new DeviceInputError(tr("각 등록 장비에 적용할 항목을 하나씩 선택하세요."))
    }
    selected.set(deviceId,row)
  }
  const result:RailDevice[] = []
  for (const [row,{device,existing}] of plan.candidates.entries()) {
    const now = registered.get(endpoint(device)) ?? []
    if (!existing.length) {
      if (now.length) throw new DeviceInputError(tr("등록 장비가 변경되었습니다. 파일을 다시 선택하세요."))
      result.push(device)
    }
    for (const previous of existing) {
      if (selected.get(previous.id) !== row) continue
      selected.delete(previous.id)
      const match = now.find(item => item.id === previous.id)
      if (JSON.stringify(previous) !== JSON.stringify(match)) throw new DeviceInputError(tr("등록 장비가 변경되었습니다. 파일을 다시 선택하세요."))
      result.push({...device,id:previous.id})
    }
  }
  if (selected.size) throw new DeviceInputError(tr("갱신할 중복 장비를 다시 확인하세요."))
  return result
}
