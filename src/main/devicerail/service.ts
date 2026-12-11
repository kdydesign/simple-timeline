import {tr} from '../../shared/locale'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import type {ReminderSender} from '../reminders/engine'
import type {DeviceMacroInputAction, DeviceProbeAxis, DeviceSnapshot, DeviceSnapshotEntry, RailDevice} from '../../shared/device-rail'
import {serviceForAxis} from './probe-target'
import {DeviceMacros} from './macros'
import {DeviceMonitor, type ProbeResult} from './monitor'
import {definition, DeviceInputError, DeviceStore} from './store'
import {checkStartupOwnership, DeviceStartupAttachments, startupIds} from './startup-attachments'
import type {TermRailStartupFiles} from '../termrail/startup-files'

const refreshIntervalMs = 30_000

export interface DeviceNotifications {
  muted: () => boolean
  send: ReminderSender
  open: () => void
}

export function createDeviceService(profile: string, onChange: ()=>void, notifications?: DeviceNotifications, files?:TermRailStartupFiles) {
  const store = new DeviceStore(profile)
  let devices: Map<string, RailDevice>
  try {
    devices = new Map(store.read().map(device => [device.id, device]))
  } catch (error) {
    store.close()
    throw error
  }

  const drafts = new DeviceStartupAttachments(files)
  // Retry any interrupted file cleanup after successfully reading the authoritative database.
  try { files?.discardUnreferenced(startupIds(devices.values())) }
  catch { console.warn('사용하지 않는 장비 시작 파일을 정리하지 못했습니다.') }
  let closed = false
  let changePending = false
  function changed() {
    if (closed || changePending) return
    changePending = true
    queueMicrotask(() => {
      changePending = false
      if (!closed) onChange()
    })
  }
  const macros = new DeviceMacros(join(profile, 'termrail-known-hosts.json'), changed)
  function completed(device: RailDevice, results: Partial<Record<DeviceProbeAxis, ProbeResult>>) {
    if (!notifications) return
    const claimId = randomUUID()
    const release = () => {
      if (closed) return
      try { store.releaseAlertClaim(device.id, claimId) }
      catch { console.warn('DeviceRail 알림 발송 실패를 저장하지 못했습니다.') }
    }
    let canNotify = false
    try { canNotify = !closed && !notifications.muted() }
    catch { /* A missing mute preference must not enable OS notifications. */ }
    try {
      const claimed = store.recordObservations(device.id, results, canNotify, claimId)
      if (!claimed.length) return
      const body = claimed.map(axis => (axis === 'ssh' ? 'SSH' : serviceForAxis(device, axis)!.name) + ' · ' + results[axis]!.detail).join('\n')
      const message = {title:device.name + ' · ' + tr('장비 이상'), body}
      // An indeterminate delivery remains claimed: Windows may already have shown it.
      void notifications.send(message, notifications.open, release).then(outcome => {
        if (outcome === 'failed') release()
      }).catch(() => console.warn('DeviceRail 알림 전송 결과를 확인하지 못했습니다.'))
    } catch { console.warn('DeviceRail 알림 처리에 실패했습니다.') }
  }
  const monitor = new DeviceMonitor(changed, undefined, completed)
  for (const device of devices.values()) monitor.set(device)

  function startTimer() {
    return setInterval(() => {void monitor.refresh()}, refreshIntervalMs)
  }
  let timer = startTimer()

  function ensureOpen() {
    if (closed) throw new DeviceInputError(tr("장비 감시가 종료되었습니다."))
  }

  function registered(id: string) {
    ensureOpen()
    const device = devices.get(id)
    if (!device) throw new DeviceInputError(tr("등록된 장비를 찾을 수 없습니다."))
    return device
  }

  function entry(device: RailDevice): DeviceSnapshotEntry {
    return {device, health:monitor.health(device.id), macroState:macros.state(device.id)}
  }

  function cleanupUnusedAttachments(previous?:RailDevice) {
    if (!previous || !files) return
    const retained = startupIds(devices.values())
    for (const macro of previous.macros) {
      if (macro.startup && !retained.has(macro.startup.id)) {
        try { files.discard(macro.startup.id) }
        catch { console.warn('사용하지 않는 장비 시작 파일을 정리하지 못했습니다.') }
      }
    }
  }

  function commit(input:RailDevice) {
    const device = store.save(input)
    const previous = devices.get(device.id)
    devices.set(device.id,device)
    if (previous && (previous.host !== device.host || previous.port !== device.port)) {
      macros.remove(device.id)
    } else if (previous) {
      const updated = new Map(device.macros.map(macro => [macro.id, macro]))
      for (const macro of previous.macros) {
        const next = updated.get(macro.id)
        if (!next || next.commands !== macro.commands || next.startup?.id !== macro.startup?.id ||
            next.requiresStartup !== macro.requiresStartup) macros.forgetMacro(device.id,macro.id)
      }
    }
    cleanupUnusedAttachments(previous)
    monitor.set(device)
    changed()
    return entry(device)
  }

  return {
    snapshot(): DeviceSnapshot {
      ensureOpen()
      const saved = Array.from(devices.values())
      return {
        consoleVersion:macros.console.version,
        devices:saved,
        health:Object.fromEntries(saved.map(({id}) => [id, monitor.health(id)])),
        macroState:Object.fromEntries(saved.map(({id}) => [id, macros.state(id)])),
      }
    },
    save(value: unknown): DeviceSnapshotEntry {
      ensureOpen()
      const device = definition(value,true)
      checkStartupOwnership(device,devices.get(device.id))
      return commit(device)
    },
    pickStartup(deviceId:string, macroId:string, editorId:string, choose:()=>Promise<string|undefined>, current:()=>boolean) {
      const device = registered(deviceId)
      return drafts.pick(deviceId,macroId,editorId,choose,() => !closed && devices.get(deviceId) === device && current())
    },
    async saveWithStartup(value:unknown, macroId:string, editorId:string, current:()=>boolean) {
      const device = definition(value,true)
      const previous = registered(device.id)
      checkStartupOwnership(device,previous)
      const macro = device.macros.find(item => item.id === macroId)
      if (!macro) throw new DeviceInputError(tr("등록할 매크로를 확인하세요."))
      return drafts.bind(device,macroId,editorId,() => !closed && devices.get(device.id) === previous && current(), ref => {
        delete macro.requiresStartup
        macro.startup = ref
        return commit(device)
      })
    },
    finishStartup(editorId:string) { drafts.finish(editorId) },
    clearStartupDrafts() { drafts.clear() },
    importDevices(values: RailDevice[]) {
      ensureOpen()
      if (values.some(device => device.id && macros.state(device.id).runs.some(run => run.finishedAt === undefined))) {
        throw new DeviceInputError(tr("실행 중인 장비의 매크로가 끝난 뒤 다시 가져오세요."))
      }
      const saved = store.saveBatch(values)
      for (const device of saved) {
        const previous = devices.get(device.id)
        devices.set(device.id, device)
        if (previous) {
          macros.remove(device.id)
          cleanupUnusedAttachments(previous)
        }
        monitor.set(device)
      }
      changed()
    },
    setFavorite(id: string, favorite: boolean): DeviceSnapshotEntry {
      const device = {...registered(id), favorite}
      store.setFavorite(id, favorite)
      devices.set(id, device)
      monitor.set(device)
      changed()
      return entry(device)
    },
    moveDevice(id: string, targetId: string) {
      ensureOpen()
      const order = store.moveDevice(id, targetId)
      devices = new Map(order.map(key => [key, registered(key)]))
      changed()
    },
    remove(id: string) {
      const previous = registered(id)
      store.remove(id)
      devices.delete(id)
      cleanupUnusedAttachments(previous)
      monitor.remove(id)
      macros.remove(id)
      changed()
    },
    refresh(id?: string) {
      ensureOpen()
      if (id !== undefined) registered(id)
      return monitor.refresh(id)
    },
    suspend() {
      if (closed) return
      clearInterval(timer)
      monitor.suspend()
    },
    resume() {
      if (closed) return
      clearInterval(timer)
      timer = startTimer()
      void monitor.resume()
    },
    runMacro(id: string, macroId: string, current = () => true) {
      const device = registered(id)
      const macro = device.macros.find(item => item.id === macroId)
      if (!macro) throw new DeviceInputError(tr("등록된 매크로를 찾을 수 없습니다."))
      if (macro.requiresStartup) throw new DeviceInputError(tr("시작 파일을 다시 선택하세요."))
      if (!macro.startup) return macros.start(device, macro)
      if (!files) throw new DeviceInputError(tr("시작 파일을 열 수 없습니다."))
      return files.resolve(macro.startup.id,device).catch(() => {
        throw new DeviceInputError(tr("이 장비의 시작 파일을 열 수 없습니다. 파일을 다시 선택하세요."))
      }).then(startup => {
        if (closed || devices.get(id) !== device || !current()) throw new DeviceInputError(tr("장비가 변경되었거나 실행이 취소되었습니다."))
        macros.start(device,macro,startup)
      })
    },
    trust(id: string, runId: string, fingerprint: string) {
      registered(id)
      macros.trust(id, runId, fingerprint)
    },
    login(id: string, runId: string, username: string, password: string) {
      registered(id)
      macros.login(id, runId, username, password)
    },
    clearConsole() {
      ensureOpen()
      macros.console.clear()
      changed()
    },
    consoleSince(after:number) {
      ensureOpen()
      return macros.console.since(after)
    },
    macroInput(id:string, runId:string, token:string, action:DeviceMacroInputAction, value?:string) {
      registered(id)
      macros.macroInput(id,runId,token,action,value)
    },
    disconnect(id: string) {
      registered(id)
      macros.disconnect(id)
    },
    close() {
      if (closed) return
      closed = true
      drafts.clear()
      clearInterval(timer)
      monitor.close()
      macros.dispose()
      store.close()
      devices.clear()
    },
  }
}
export type DeviceService = ReturnType<typeof createDeviceService>
