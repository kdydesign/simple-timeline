import {tr} from '../shared/locale'
import {randomUUID} from 'node:crypto'
import {rename,unlink,writeFile} from 'node:fs/promises'
import {dialog,ipcMain,type BrowserWindow} from 'electron'
import {planTransferChannel} from '../shared/planrail-transfer'
import {DomainValidationError} from '../domain/error'
import {readBounded} from './bounded-file'
import type {StorageState} from './db/lifecycle'
import {applyPlanFile,encodePlanFile,parsePlanFile,planFileLimit,previewPlanFile} from './db/plan-transfer'
import {failure,toPublicError} from './errors'
import {appMutationBarrier,isTrustedSender} from './ipc-core'

export function registerPlanTransfer(window:BrowserWindow,url:string,storage:()=>StorageState,changed:()=>Promise<void>) {
  const filters = [{name:'PlanRail JSON',extensions:['json']}]
  let pending:ReturnType<typeof previewPlanFile> | undefined
  let picking = false
  ipcMain.handle(planTransferChannel,async (event,command,...args:unknown[])=>{
    try {
      function ready() {
        if (!isTrustedSender(event,window,url) || appMutationBarrier.blocked()) throw failure('FORBIDDEN')
        const state = storage()
        if (state.state!=='ready') throw failure(state.error.code)
        return state
      }
      const result = await appMutationBarrier.run(async ()=>{
        const {db,repository} = ready()
        if (command==='cancel' && args.length===1) {
          if (pending?.preview.token===args[0]) pending=undefined
          return null
        }
        if (command==='apply' && args.length===2) {
          if (!pending || pending.preview.token!==args[0]) throw new DomainValidationError('file',tr("파일을 다시 선택하세요."))
          const count = applyPlanFile(db,repository,pending,args[1])
          pending=undefined
          await changed()
          return count
        }
        if (picking) throw new DomainValidationError('file',tr("열린 파일 선택 창을 확인하세요."))
        picking=true
        try {
          if (command==='pick' && !args.length) {
            pending=undefined
            const file = await dialog.showOpenDialog(window,{title:tr('프로젝트 JSON 가져오기'),properties:['openFile'],filters})
            if (file.canceled || !file.filePaths.length) return null
            const bytes = await readBounded(file.filePaths[0],planFileLimit).catch(()=>{
              throw new DomainValidationError('file',tr("읽을 수 있는 8 MiB 이하의 프로젝트 JSON 파일을 선택하세요."))
            })
            let json:string
            try { json=new TextDecoder('utf-8',{fatal:true}).decode(bytes) }
            catch { throw new DomainValidationError('file',tr("UTF-8 형식의 JSON 파일을 선택하세요.")) }
            ready()
            pending=previewPlanFile(db,repository,parsePlanFile(json))
            return pending.preview
          }
          if (command==='export' && args.length===1) {
            const file = await dialog.showSaveDialog(window,{title:tr('프로젝트 JSON 내보내기'),defaultPath:'planrail-projects.json',filters})
            if (file.canceled || !file.filePath) return false
            ready()
            const json=encodePlanFile(db,repository,args[0])
            const temp=file.filePath+'.'+randomUUID()+'.tmp'
            try {
              await writeFile(temp,json,{flag:'wx',mode:0o600})
              ready()
              await rename(temp,file.filePath)
            } finally { await unlink(temp).catch(()=>{}) }
            return true
          }
          throw failure('FORBIDDEN')
        } finally { picking=false }
      })
      return {ok:true,data:result}
    } catch(error) {return {ok:false,error:toPublicError(error)}}
  })
  return ()=>{pending=undefined;ipcMain.removeHandler(planTransferChannel)}
}
