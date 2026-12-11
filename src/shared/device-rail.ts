import type {DeviceTransferApi} from './device-transfer'
import type {TermRailStartupRef} from './termrail-ssh'

// DeviceRail persists only explicitly registered equipment and its named macros.
export type DeviceCheck = {kind:'none'} | {kind:'tcp'; port:number} | {kind:'http'; url:string}
export interface NamedDeviceService {
  id:string
  name:string
  check:Exclude<DeviceCheck, {kind:'none'}>
  alertsEnabled:boolean
}
export type DeviceProbeAxis = 'ssh' | `service:${string}`
export interface DeviceMacro {
  id:string; name:string; commands:string
  startup?:TermRailStartupRef
  requiresStartup?:boolean
}
export interface DeviceStartupSelection {macroId:string; editorId:string}
export interface RailDevice {
  id:string; name:string; host:string; port:number; location:string; description:string
  favorite:boolean; alertsEnabled?:boolean; service:DeviceCheck; services?:NamedDeviceService[]; macros:DeviceMacro[]
}
// Profiles from 1.7 contain at most one service and one shared notification setting.
export function deviceServices(device:RailDevice):NamedDeviceService[] {
  if (device.services) return device.services
  return device.service.kind === 'none' ? [] : [
    {id:'legacy', name:'제품 서비스', check:device.service, alertsEnabled:!!device.alertsEnabled},
  ]
}

export interface DeviceObservation {
  state:'unknown'|'ok'|'failed'|'unconfigured'
  checking:boolean; checkedAt:number|null; lastSuccessAt:number|null; message:string
}
export interface DeviceHealth {ssh:DeviceObservation; service:DeviceObservation; services?:Record<string,DeviceObservation>}
export interface DeviceMacroRun {
  id:string; deviceId:string; macroId:string; deviceName:string; host:string; port:number; macroName:string
  startedAt:number; finishedAt?:number; phase:'connecting'|'host-key'|'login'|'running'|'input'|'debug-password'|'succeeded'|'failed'|'uncertain'|'cancelled'
  fingerprint?:string; previousFingerprint?:string; account?:string; message?:string; exitCode?:number
  inputToken?:string; canConfirmReady?:boolean; promptOutput?:string
  stdout:string; stderr:string; truncated:boolean
}
export interface DeviceMacroState {
  account?:string
  /** Last run of each macro in execution order, oldest first. */
  runs:DeviceMacroRun[]
}
export interface DeviceConsoleEntry {
  id:number; at:number; runId:string; deviceName:string; macroName:string; phase:DeviceMacroRun['phase']; text:string; error:boolean
}
export interface DeviceConsolePage { firstId:number; entries:DeviceConsoleEntry[] }
export type DeviceMacroInputAction = 'line'|'ready'|'password'|'cancel'
export interface DeviceSnapshot {
  consoleVersion?:number
  devices:RailDevice[]; health:Record<string,DeviceHealth>; macroState:Record<string,DeviceMacroState>
}
export interface DeviceSnapshotEntry { device:RailDevice; health:DeviceHealth; macroState:DeviceMacroState }
export interface DeviceRailApi extends DeviceTransferApi {
  snapshot():Promise<DeviceSnapshot>
  pickStartup(deviceId:string, macroId:string, editorId:string):Promise<string|null>
  finishStartup(editorId:string):Promise<void>
  save(device:RailDevice, selection?:DeviceStartupSelection):Promise<DeviceSnapshotEntry>
  setFavorite(deviceId:string, favorite:boolean):Promise<DeviceSnapshotEntry>
  moveDevice(deviceId:string, targetId:string):Promise<void>
  remove(deviceId:string):Promise<void>
  refresh(deviceId?:string):Promise<void>
  runMacro(deviceId:string,macroId:string):Promise<void>
  trust(deviceId:string,runId:string,fingerprint:string):Promise<void>
  login(deviceId:string,runId:string,username:string,password:string):Promise<void>
  clearConsole():Promise<void>
  consoleSince(after:number):Promise<DeviceConsolePage>
  macroInput(deviceId:string,runId:string,token:string,action:DeviceMacroInputAction,value?:string):Promise<void>
  disconnect(deviceId:string):Promise<void>
  onChange(listener:()=>void):()=>void
}

export const deviceRailChannel = 'devicerail:command'
export const deviceRailChanged = 'devicerail:changed'
