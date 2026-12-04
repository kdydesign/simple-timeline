import {contextBridge,ipcRenderer} from 'electron'
import {planTransferChannel,type PlanTransferApi} from '../shared/planrail-transfer'
const invoke = async (command:string,...args:unknown[])=>{
  try {return await ipcRenderer.invoke(planTransferChannel,command,...args)}
  catch {return {ok:false,error:{code:'IPC_UNAVAILABLE',message:'프로젝트 파일 작업 결과를 확인할 수 없습니다. 다시 조회해 주세요.'}}}
}
contextBridge.exposeInMainWorld('planTransfer',{
  pickImport:()=>invoke('pick'),
  exportProjects:ids=>invoke('export',ids),
  applyImport:(token,ids)=>invoke('apply',token,ids),
  cancelImport:token=>invoke('cancel',token),
} satisfies PlanTransferApi)
