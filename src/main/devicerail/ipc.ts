import {tr} from '../../shared/locale'
import {dialog, ipcMain, type BrowserWindow, type IpcMainInvokeEvent} from 'electron'
import {deviceRailChanged, deviceRailChannel} from '../../shared/device-rail'
import {isTrustedSender} from '../ipc-core'
import {DeviceMacroError} from './macros'
import {createDeviceService, type DeviceNotifications} from './service'
import {DeviceInputError} from './store'
import type {TermRailStartupFiles} from '../termrail/startup-files'
import {deviceTransferDialogs} from './transfer-dialogs'
import {confirmMacroRun} from './run-confirmation'

function isId(value:unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128 && !value.includes('\0')
}

export function registerDeviceRailIpc(window:BrowserWindow, rendererUrl:string, profile:string, blocked:()=>boolean, notifications?:DeviceNotifications, files?:TermRailStartupFiles) {
  const transfer = deviceTransferDialogs(window)
  const approvals = new Map<string, AbortController>()
  let displayed: AbortController | undefined
  let closing = false
  let changeTimer: ReturnType<typeof setTimeout> | undefined
  let service: ReturnType<typeof createDeviceService> | undefined

  function changed() {
    if (closing || changeTimer) return
    changeTimer = setTimeout(() => {
      changeTimer = undefined
      if (window.isDestroyed() || window.webContents.isDestroyed()) return
      const sender = window.webContents
      if (isTrustedSender({sender,senderFrame:sender.mainFrame},window,rendererUrl)) {
        try { sender.send(deviceRailChanged) } catch { /* Navigation can destroy the frame during delivery. */ }
      }
    }, 100)
  }
  // A damaged private device database must leave the other WorkRail tools usable.
  try { service = createDeviceService(profile, changed, notifications, files) } catch { /* Surface the storage error on request. */ }

  function checkOpen(event:IpcMainInvokeEvent, writing:boolean) {
    if (closing || !isTrustedSender(event,window,rendererUrl)) throw new DeviceInputError(tr("DeviceRail 접근이 허용되지 않았습니다."))
    if (writing && blocked()) throw new DeviceInputError(tr("앱 종료 또는 업데이트가 진행 중입니다."))
  }
  function active(event:IpcMainInvokeEvent) {
    return !closing && !blocked() && isTrustedSender(event,window,rendererUrl)
  }
  function preview(deviceId:string, macroId:string) {
    const snapshot = service!.snapshot()
    const device = snapshot.devices.find(item => item.id === deviceId)
    const macro = device?.macros.find(item => item.id === macroId)
    if (!device || !macro) throw new DeviceInputError(tr("장비 또는 매크로를 찾을 수 없습니다."))
    const runs = snapshot.macroState[deviceId]?.runs ?? []
    if (runs.some(run => run.finishedAt === undefined)) {
      throw new DeviceInputError(tr("이 장비에서 이미 매크로를 실행하고 있습니다."))
    }
    if (macro.requiresStartup) throw new DeviceInputError(tr("시작 파일을 다시 선택하세요."))
    const address = device.host.includes(':') ? `[${device.host}]:${device.port}` : `${device.host}:${device.port}`
    return {name:device.name, address, macro:macro.name, commands:macro.commands, startupId:macro.startup?.id, runIds:new Set(runs.map(run => run.id))}
  }

  async function runMacro(event:IpcMainInvokeEvent, deviceId:string, macroId:string) {
    if (displayed || approvals.has(deviceId)) throw new DeviceInputError(tr("다른 매크로의 실행 확인이 진행 중입니다."))
    const target = preview(deviceId,macroId)
    const prompt = new AbortController()
    approvals.set(deviceId,prompt)
    displayed = prompt
    try {
      const approved = await confirmMacroRun(window,rendererUrl,{
        targetName:target.name, targetAddress:target.address, macroName:target.macro,
      },prompt.signal)
      displayed = undefined
      if (!approved || prompt.signal.aborted) return
      checkOpen(event,true)
      const current = preview(deviceId,macroId)
      if (current.name !== target.name || current.address !== target.address || current.macro !== target.macro ||
          current.commands !== target.commands || current.startupId !== target.startupId ||
          [...current.runIds].some(id => !target.runIds.has(id))) throw new DeviceInputError(tr("장비 또는 매크로가 변경되었습니다. 다시 확인하세요."))
      if (!target.startupId) return service!.runMacro(deviceId,macroId)
      await service!.runMacro(deviceId,macroId,() => !prompt.signal.aborted && active(event))
    } finally {
      if (displayed === prompt) displayed = undefined
      approvals.delete(deviceId)
    }
  }

  ipcMain.handle(deviceRailChannel, async (event, method:unknown, ...args:unknown[]) => {
    try {
      checkOpen(event,method !== 'snapshot' && method !== 'consoleSince' && method !== 'finishStartup')
      if (!service) throw new DeviceInputError(tr("장비 저장소를 열 수 없습니다. 사용자 데이터 폴더를 확인하세요."))
      const [deviceId] = args
      switch (method) {
        case 'exportDevices':
          if (args.length === 1) return await transfer.export(service,args[0],() => checkOpen(event,true))
          break
        case 'previewDeviceImport':
          if (!args.length) return await transfer.preview(service,() => checkOpen(event,true))
          break
        case 'applyDeviceImport':
          if (args.length === 2 && isId(args[0])) return transfer.apply(service,args[0],args[1])
          break
        case 'cancelDeviceImport':
          if (args.length === 1 && isId(args[0])) return transfer.cancel(args[0])
          break
        case 'snapshot': if (!args.length) return service.snapshot(); break
        case 'save': if (args.length === 1) return service.save(args[0]); break
        case 'pickStartup': {
          const [,macroId,editorId] = args
          if (args.length === 3 && isId(deviceId) && isId(macroId) && isId(editorId)) {
            return await service.pickStartup(deviceId,macroId,editorId,async () => {
              const choice = await dialog.showOpenDialog(window,{title:tr('시작 파일 선택'),properties:['openFile']})
                .catch(() => {throw new DeviceInputError(tr("시작 파일 선택 창을 열 수 없습니다."))})
              return choice.canceled ? undefined : choice.filePaths[0]
            },() => active(event))
          }
          break
        }
        case 'finishStartup':
          if (args.length === 1 && isId(args[0])) return service.finishStartup(args[0])
          break
        case 'saveWithStartup':
          if (args.length === 3 && isId(args[1]) && isId(args[2])) {
            return await service.saveWithStartup(args[0],args[1],args[2],() => active(event))
          }
          break
        case 'setFavorite':
          if (args.length === 2 && isId(deviceId) && typeof args[1] === 'boolean') return service.setFavorite(deviceId, args[1])
          break
        case 'moveDevice':
          if (args.length === 2 && isId(deviceId) && isId(args[1])) return service.moveDevice(deviceId, args[1])
          break
        case 'refresh':
          if (!args.length) return await service.refresh()
          if (args.length === 1 && isId(deviceId)) return await service.refresh(deviceId)
          break
        case 'remove':
          if (args.length === 1 && isId(deviceId)) {
            service.remove(deviceId)
            approvals.get(deviceId)?.abort()
            return
          }
          break
        case 'disconnect':
          if (args.length === 1 && isId(deviceId)) {
            approvals.get(deviceId)?.abort()
            return service.disconnect(deviceId)
          }
          break
        case 'runMacro': {
          const macroId = args[1]
          if (args.length === 2 && isId(deviceId) && isId(macroId)) return await runMacro(event,deviceId,macroId)
          break
        }
        case 'clearConsole':
          if (!args.length) return service.clearConsole()
          break
        case 'consoleSince': {
          const [after] = args
          if (args.length === 1 && typeof after === 'number' && Number.isSafeInteger(after) && after >= 0)
            return service.consoleSince(after)
          break
        }
        case 'macroInput': {
          const [,runId,token,action,value] = args
          if (args.length < 4 || args.length > 5 || !isId(deviceId) || !isId(runId) || !isId(token)) break
          if ((action === 'cancel' || action === 'ready') && value === undefined)
            return service.macroInput(deviceId,runId,token,action)
          if ((action === 'line' || action === 'password') && typeof value === 'string' && value.length > 0 &&
              value.length <= 4096 && !/[\x00-\x1f\x7f]/u.test(value))
            return service.macroInput(deviceId,runId,token,action,value)
          break
        }
        case 'trust': {
          const [,runId,fingerprint] = args
          if (args.length === 3 && isId(deviceId) && isId(runId) && typeof fingerprint === 'string' &&
              /^SHA256:[A-Za-z0-9+/]{43}$/.test(fingerprint)) return service.trust(deviceId,runId,fingerprint)
          break
        }
        case 'login': {
          const [,runId,username,password] = args
          if (args.length === 4 && isId(deviceId) && isId(runId) && typeof username === 'string' &&
              username.length > 0 && username.length <= 256 && !/[\x00-\x1f\x7f]/u.test(username) &&
              typeof password === 'string' && password.length <= 4096) return service.login(deviceId,runId,username,password)
          break
        }
      }
      throw new DeviceInputError(tr("잘못된 DeviceRail 요청입니다."))
    } catch (error) {
      if (error instanceof DeviceInputError || error instanceof DeviceMacroError) throw Error(error.message)
      throw Error(tr("DeviceRail 작업을 완료할 수 없습니다."))
    }
  })

  function shutdown() {
    if (closing) return
    closing = true
    clearTimeout(changeTimer)
    for (const prompt of approvals.values()) prompt.abort()
    service?.close()
  }

  return {
    resetDocument: () => {
      for (const prompt of approvals.values()) prompt.abort()
      service?.clearStartupDrafts()
    },
    suspend: () => { if (!closing) service?.suspend() },
    resume: () => { if (!closing) service?.resume() },
    shutdown,
    dispose: () => { ipcMain.removeHandler(deviceRailChannel); shutdown() },
  }
}
