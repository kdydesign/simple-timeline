import {tr} from '../../shared/locale'
import type {RailDevice} from '../../shared/device-rail'
import type {TermRailStartupRef} from '../../shared/termrail-ssh'
import type {StagedStartupFile, TermRailStartupFiles} from '../termrail/startup-files'
import {DeviceInputError} from './store'

interface Draft {deviceId:string; macroId:string; busy:boolean; file?:StagedStartupFile}

function unavailable() {return new DeviceInputError(tr("시작 파일을 다시 선택하세요."))}

export class DeviceStartupAttachments {
  private readonly drafts = new Map<string,Draft>()
  constructor(private readonly files?:TermRailStartupFiles) {}

  async pick(deviceId:string, macroId:string, editorId:string, choose:()=>Promise<string|undefined>, current:()=>boolean) {
    const files = this.files
    const draft = this.drafts.get(editorId) ?? {deviceId,macroId,busy:false}
    if (!files || draft.busy || draft.deviceId !== deviceId || draft.macroId !== macroId) throw unavailable()
    draft.busy = true
    this.drafts.set(editorId,draft)
    const active = () => this.drafts.get(editorId) === draft && current()
    try {
      const source = await choose()
      if (!active()) throw unavailable()
      if (!source) return null
      const file = await files.stage(source)
      if (!active()) {file.encrypted.fill(0); throw unavailable()}
      draft.file?.encrypted.fill(0)
      draft.file = file
      return file.name
    } catch (error) {throw new DeviceInputError(error instanceof Error ? error.message : tr("시작 파일을 선택할 수 없습니다."))}
    finally {
      draft.busy = false
      if (!draft.file && this.drafts.get(editorId) === draft) this.finish(editorId)
    }
  }

  async bind<T>(device:RailDevice, macroId:string, editorId:string, current:()=>boolean, commit:(ref:TermRailStartupRef)=>T) {
    const draft = this.drafts.get(editorId)
    const files = this.files
    if (!draft?.file || !files || draft.busy || draft.deviceId !== device.id || draft.macroId !== macroId) throw unavailable()
    draft.busy = true
    const active = () => this.drafts.get(editorId) === draft && current()
    try {
      const ref = await files.bind(draft.file,device,active).catch(() => {throw unavailable()})
      try {
        if (!active()) throw unavailable()
        const result = commit(ref)
        this.finish(editorId)
        return result
      } catch (error) {
        files.discard(ref.id)
        throw error
      }
    } finally {draft.busy = false}
  }

  finish(editorId:string) {
    this.drafts.get(editorId)?.file?.encrypted.fill(0)
    this.drafts.delete(editorId)
  }

  clear() {
    for (const editorId of this.drafts.keys()) this.finish(editorId)
  }
}

export function checkStartupOwnership(device:RailDevice, previous:RailDevice|undefined) {
  const oldMacros = new Map(previous?.macros.map(macro => [macro.id,macro]))
  for (const macro of device.macros) {
    if (!macro.startup) continue
    const original = oldMacros.get(macro.id)?.startup
    if (!original || macro.startup.id !== original.id || macro.startup.name !== original.name) throw unavailable()
    if (previous?.host !== device.host || previous.port !== device.port) {
      delete macro.startup
      macro.requiresStartup = true
    }
  }
}

export function startupIds(devices:Iterable<RailDevice>) {
  const result = new Set<string>()
  for (const device of devices) {
    for (const macro of device.macros) if (macro.startup) result.add(macro.startup.id)
  }
  return result
}
