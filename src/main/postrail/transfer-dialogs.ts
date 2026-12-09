import {tr} from '../../shared/locale'
import {randomUUID} from 'node:crypto'
import {rename, unlink, writeFile} from 'node:fs/promises'
import {dialog, type BrowserWindow} from 'electron'
import {postRailBusy, type PrRunState} from '../../shared/postrail-run'
import {readBounded} from '../bounded-file'
import {PostRailStoreError, type PostRailStore} from './store'
import {encodeLibrary, maxTransferBytes, previewLibrary, selectLibrary} from './transfer'

const filters = [{name:'PostRail JSON',extensions:['json']}]

export function postRailTransferDialogs(window:BrowserWindow) {
  let pending:ReturnType<typeof previewLibrary>|undefined
  let picking = false
  return {
    async export(store:PostRailStore, check:()=>void, options:unknown) {
      const picked = await dialog.showSaveDialog(window,{title:tr('PostRail JSON 내보내기'),defaultPath:'postrail.json',filters})
      check()
      if (picked.canceled || !picked.filePath) return
      const json = encodeLibrary(store.readTransfer(), options)
      const temp = picked.filePath+'.'+randomUUID()+'.tmp'
      try {
        await writeFile(temp,json,{flag:'wx',mode:0o600})
        check()
        await rename(temp,picked.filePath)
      } finally {await unlink(temp).catch(()=>{})}
    },
    async preview(store:PostRailStore, check:()=>void) {
      if (picking) throw new PostRailStoreError('파일 선택 창이 열려 있습니다.')
      picking = true
      pending = undefined
      try {
        const picked = await dialog.showOpenDialog(window,{title:tr('PostRail JSON 가져오기'),properties:['openFile'],filters})
        check()
        if (picked.canceled || !picked.filePaths[0]) return null
        const bytes = await readBounded(picked.filePaths[0],maxTransferBytes).catch(()=>{
          throw new PostRailStoreError('8 MiB 이하의 읽을 수 있는 PostRail JSON 파일을 선택하세요.')
        })
        check()
        let json:string
        try {json = new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
        catch {throw new PostRailStoreError('UTF-8 형식의 PostRail JSON 파일을 선택하세요.')}
        pending = previewLibrary(json,store.readTransfer())
        return pending.preview
      } finally {picking = false}
    },
    apply(store:PostRailStore, token:unknown, updates:unknown, run:PrRunState|undefined) {
      const plan = pending
      if (!plan || plan.preview.token!==token) throw new PostRailStoreError('가져올 파일을 다시 선택하세요.')
      const changes = store.importLibrary(current=>{
        const selected = selectLibrary(plan,updates,current)
        if (run && postRailBusy(run.phase) && (selected.requests.some(item=>item.id===run.requestId) ||
            selected.environments.some(item=>item.id===run.environmentId))) {
          throw new PostRailStoreError('전송 중인 요청과 환경은 실행이 끝난 뒤 갱신하세요.')
        }
        return selected
      })
      pending = undefined
      return changes
    },
    cancel(token:unknown) {
      if (pending?.preview.token===token) pending = undefined
    },
  }
}
