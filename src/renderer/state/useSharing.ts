import { tr } from '../../shared/locale'
import {useCallback,useEffect,useRef,useState} from 'react'
import type {SharingApi,SharingState} from '../../shared/sharing'
import type {ApiError,Result} from '../../shared/types'
import {sharingDescription} from '../../shared/sharing-status'
export function useSharing(reconcile:()=>Promise<boolean>,ready:boolean,api:SharingApi|undefined=window.timelineSharing,allowSharingNavigation=true) {
 const [state,setState]=useState<SharingState|null>(null),[error,setError]=useState<ApiError|null>(null)
 // A later poll/other command cannot establish the outcome of a lost write reply.
 // Keep installation blocked for this session; relaunch reads persisted state anew.
 const [writeOutcomeUnknown,setWriteOutcomeUnknown]=useState(false)
 const [settingsRequest,setSettingsRequest]=useState<{token:string;approval:boolean}|null>(null)
 const [settingsRoute,setSettingsRoute]=useState<'common'|'sharing'|'sharing-over-common'|null>(null)
 const [busy,setBusy]=useState(false)
 const revision=useRef<number|null>(null),pending=useRef(false),alive=useRef(true),locked=useRef(false),manual=useRef(false)
 const eventVersion=useRef(0),latest=useRef<SharingState|null>(null),read=useRef(reconcile);read.current=reconcile
 const errorSource=useRef<'command'|'sync'|null>(null),errorVersion=useRef(0)
 const accept=useCallback((next:SharingState)=>{
  if(!alive.current||(revision.current!==null&&next.snapshotRevision<revision.current))return
  eventVersion.current++;latest.current=next;setState(next)
  if(revision.current!==next.snapshotRevision||(next.status==='connected'&&errorSource.current==='sync')){revision.current=next.snapshotRevision;pending.current=true}
 },[])
 useEffect(()=>{
  alive.current=true;if(!api)return
  const version=eventVersion.current,off=api.onChange(accept)
  void api.getState().then(result=>{
   if(!alive.current||version!==eventVersion.current)return
   if(result.ok)accept(result.data);else setError(result.error)
  }).catch(()=>{if(alive.current)setError({code:'IPC_UNAVAILABLE',message:tr("공유 설정을 읽지 못했습니다.")})})
  return()=>{alive.current=false;off()}
 },[api,accept])
 useEffect(()=>{
  if(!ready||manual.current||!pending.current)return
  pending.current=false
  const expectedRevision=revision.current,version=errorVersion.current
  void reconcile().then(ok=>{
   if(!ok)pending.current=true
   else if(!manual.current&&version===errorVersion.current&&errorSource.current==='sync'&&latest.current?.status==='connected'&&latest.current.snapshotRevision===expectedRevision){errorSource.current=null;setError(null)}
  })
 },[state,ready,reconcile,busy])
 const handledRequest=useRef<string|null>(null)
 useEffect(()=>{
  const token=state?.settingsRequestToken
  if(!token||!api||handledRequest.current===token)return
  handledRequest.current=token
  if(allowSharingNavigation){
   setSettingsRequest({token,approval:state?.approvalRequestToken===token})
   setSettingsRoute(current=>current==='common'||current==='sharing-over-common'?'sharing-over-common':'sharing')
  }
  void api.acknowledgeSettings({token}).catch(()=>{})
 },[state?.settingsRequestToken,state?.approvalRequestToken,allowSharingNavigation,api])
 async function run<T>(operation:()=>Promise<Result<T>>,receiveState=true,source:'command'|'sync'='command'):Promise<Result<T>> {
  if(locked.current)return{ok:false,error:{code:'DB_BUSY',message:tr("공유 작업을 마칠 때까지 기다려 주세요.")}}
  locked.current=true;setBusy(true);errorVersion.current++;errorSource.current=null;setError(null)
  try{
   const result=await operation()
   if(!result.ok){if(source==='command'&&result.error.code==='IPC_UNAVAILABLE')setWriteOutcomeUnknown(true);errorSource.current=source;setError(result.error)}
   else if(receiveState&&result.data&&typeof result.data==='object'&&'snapshotRevision' in result.data)accept(result.data as unknown as SharingState)
   return result
  }catch{
   const error:ApiError={code:'IPC_UNAVAILABLE',message:tr("공유 작업 결과를 확인하지 못했습니다.")};if(source==='command')setWriteOutcomeUnknown(true);errorSource.current=source;setError(error);return{ok:false,error}
  }finally{locked.current=false;if(alive.current)setBusy(false)}
 }
 async function sync(){
  if(!api||locked.current)return false
  manual.current=true
  try{
   const result=await run(async():Promise<Result<SharingState>>=>{
    const version=eventVersion.current,result=await api.sync()
    if(!result.ok)return result
    if(result.data.holidays?.status==='error')return{ok:false,error:{code:'STORAGE_IO',message:result.data.holidays.message}}
    if(result.data.status!=='connected')return{ok:false,error:{code:'STORAGE_IO',message:sharingDescription(result.data)}}
    if(version!==eventVersion.current&&latest.current?.status!=='connected')return{ok:false,error:{code:'STORAGE_IO',message:latest.current?sharingDescription(latest.current):tr("공유 연결을 확인하지 못했습니다.")}}
    accept(result.data)
    // A newer revision during the local read must be applied before success.
    for(let attempt=0;attempt<3;attempt++){
     const before=revision.current
     if(!await read.current())break
     if(latest.current?.status!=='connected')return{ok:false,error:{code:'STORAGE_IO',message:latest.current?sharingDescription(latest.current):tr("공유 연결을 확인하지 못했습니다.")}}
     if(before===revision.current){pending.current=false;return{ok:true,data:latest.current}}
    }
    return{ok:false,error:{code:'STORAGE_IO',message:tr("수신한 자료를 화면에 반영하지 못했습니다. 다시 동기화해 주세요.")}}
   },false,'sync')
   return result.ok&&latest.current?.status==='connected'
  }finally{manual.current=false}
 }
 const openSettings=(route:'common'|'sharing'='common')=>{setSettingsRequest(null);setSettingsRoute(route)}
 const closeSettings=()=>setSettingsRoute(current=>current==='sharing-over-common'?'common':null)
 return{state,api,error,busy,writeOutcomeUnknown,settingsOpen:settingsRoute!==null,settingsRoute,settingsRequest,openSettings,closeSettings,run,sync}
}
