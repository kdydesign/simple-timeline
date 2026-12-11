import type {DeviceImportPreview, DeviceImportReplacement} from '../../src/shared/device-transfer'
import { render } from '@testing-library/react'
import { afterEach, vi } from 'vitest'
import type { DeviceConsolePage, DeviceObservation, DeviceRailApi, DeviceSnapshot, RailDevice } from '../../src/shared/device-rail'
import { DeviceRail } from '../../src/renderer/devicerail/DeviceRail'
import { DeviceWidget } from '../../src/renderer/devicerail/DeviceWidget'
import { useDeviceRail } from '../../src/renderer/devicerail/useDeviceRail'

export const device: RailDevice = {
  id: 'qa', name: '검증 API', host: 'qa.example', port: 22, favorite: true, location: '검증실',
  description: '배포 검증', service: { kind: 'http', url: 'https://qa.example/status' },
  macros: [{ id: 'info', name: '작업 경로', commands: 'pwd' }],
}
export function observation(state: DeviceObservation['state'], time: number | null = Date.now()): DeviceObservation {
  return { state, checking: false, checkedAt: time, lastSuccessAt: state === 'ok' ? time : null, message: '' }
}
export function snapshot(): DeviceSnapshot {
  return {
    devices: [device, { ...device, id: 'second', name: '대기 장비', favorite: false, service: { kind: 'none' }, macros: [] }],
    health: { qa: { ssh: observation('ok', Date.now() - 10 * 60_000), service: { ...observation('failed'), message: 'HTTP 503', checking: true } } },
    macroState: {},
  }
}
export function deviceBridge(value = snapshot()) {
  let listener = () => {}
  function entry(committed: RailDevice) {
    const health = value.health[committed.id] ?? {
      ssh:observation('unknown', null), service:observation(committed.service.kind === 'none' ? 'unconfigured' : 'unknown', null),
    }
    return structuredClone({device:committed, health, macroState:value.macroState[committed.id] ?? {runs:[]}})
  }
  const api = {
    exportDevices: vi.fn(async (_ids:string[]) => {}),
    previewDeviceImport: vi.fn(async ():Promise<DeviceImportPreview|null> => null),
    applyDeviceImport: vi.fn(async (_token:string,_replacements:DeviceImportReplacement[]) => {}),
    cancelDeviceImport: vi.fn(async (_token:string) => {}),
    snapshot: vi.fn(async () => structuredClone(value)),
    onChange: vi.fn((fn: () => void) => { listener = fn; return () => {} }),
    pickStartup: vi.fn(async (_deviceId:string,_macroId:string,_editorId:string):Promise<string|null> => null),
    finishStartup: vi.fn(async () => {}),
    save: vi.fn(async (next: RailDevice) => {
      const committed = next.id ? next : {...next, id:crypto.randomUUID()}
      value.devices = next.id ? value.devices.map(item => item.id === next.id ? committed : item) : [...value.devices, committed]
      return entry(committed)
    }),
    moveDevice: vi.fn(async (id: string, targetId: string) => {
      const from = value.devices.findIndex(device => device.id === id)
      const to = value.devices.findIndex(device => device.id === targetId)
      if (from < 0 || to < 0) throw new Error('등록된 장비를 찾을 수 없습니다.')
      const [moved] = value.devices.splice(from, 1)
      value.devices.splice(to, 0, moved)
    }),
    setFavorite: vi.fn(async (id: string, favorite: boolean) => {
      const current = value.devices.find(device => device.id === id)
      if (!current) throw new Error('등록된 장비를 찾을 수 없습니다.')
      const committed = {...current, favorite}
      value.devices = value.devices.map(device => device.id === id ? committed : device)
      return entry(committed)
    }),
    remove: vi.fn(async (id: string) => {
      value.devices = value.devices.filter(d => d.id !== id)
      delete value.health[id]
      delete value.macroState[id]
    }),
    refresh: vi.fn(async () => {}), runMacro: vi.fn(async () => {}),
    macroInput: vi.fn<DeviceRailApi['macroInput']>(async () => {}),
    clearConsole: vi.fn(async () => {}),
    consoleSince: vi.fn(async (_after:number):Promise<DeviceConsolePage> => ({firstId:1, entries:[]})),
    trust: vi.fn(async () => {}), login: vi.fn(async () => {}), disconnect: vi.fn(async () => {}),
  } satisfies DeviceRailApi
  window.deviceRail = api
  return {api, changed: () => listener()}
}

export function setup(value = snapshot()) {
  const bridge = deviceBridge(value)
  const open = vi.fn()
  const ssh = vi.fn()
  function Harness() {
    const rail = useDeviceRail()
    return <><DeviceWidget rail={rail} onOpen={open} onOpenSsh={ssh}/><DeviceRail rail={rail} onOpenSsh={ssh}/></>
  }
  render(<Harness/>)
  return { ...bridge, open, ssh }
}
afterEach(() => { delete window.deviceRail })
