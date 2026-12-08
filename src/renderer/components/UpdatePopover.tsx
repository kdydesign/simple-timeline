import { tr } from '../../shared/locale'
import {useEffect,useRef,useState} from 'react'
import {Popover} from './Popover'
import {IconButton} from './Icon'
import {Button} from './ui/button'
import type {UpdatesView} from '../state/useUpdates'
import {updateRole,type UpdateErrorCode} from '../../shared/updates'
export const updateErrors:Record<UpdateErrorCode,string>={
 get 'invalid-bundle'() { return tr("업데이트 ZIP 검사에 실패했습니다. 올바른 CI 배포 파일을 선택해 주세요.") },
 get 'host-mismatch'() { return tr("배포 PC에 설치된 버전·소스와 같은 배포 파일이 필요합니다.") },get storage() { return tr("업데이트 파일을 저장하거나 정리하지 못했습니다. 디스크 공간과 파일 접근을 확인해 주세요.") },get network() { return tr("배포 PC 연결이 끊겼습니다. 연결 후 다시 시도해 주세요.") },get integrity() { return tr("파일 검증에 실패했습니다. 다시 다운로드해 주세요.") },get withdrawn() { return tr("현재 패키지 배포가 중지되었습니다.") },get replaced() { return tr("배포 파일이 변경되었습니다. UPDATE를 다시 눌러 주세요.") },get 'trust-changed'() { return tr("배포 PC 또는 연결 승인이 변경되어 업데이트를 취소했습니다.") },get unsupported() { return tr("이 PC에서는 업데이트 설치를 사용할 수 없습니다.") },get shutdown() { return tr("업데이트를 위한 앱 종료를 완료하지 못했습니다.") },get install() { return tr("설치를 완료하지 못했습니다. 현재 버전을 계속 사용하며 다시 시도할 수 있습니다.") }}
export const updateBytes=(bytes:number)=>`${(bytes/1024/1024).toFixed(1)} MB`
export function UpdatePopover({updates,installBlocked=false}:{updates:UpdatesView;installBlocked?:boolean}){
 const [open,setOpen]=useState(false),anchor=useRef<HTMLSpanElement>(null),s=updates.state
 const acknowledged=useRef<string|null>(null)
 useEffect(()=>{
  const token=s?.openRequest;if(!token||acknowledged.current===token)return
  const show=()=>{if(document.querySelector('[aria-modal="true"]'))return;acknowledged.current=token;setOpen(true);void updates.acknowledgeOpen(token).catch(()=>{});observer.disconnect()}
  const observer=new MutationObserver(show);observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['aria-modal']});show();return()=>observer.disconnect()
 },[s?.openRequest])
 const available=s&&updateRole(s)==='receiver'&&!!s.version&&s.phase!=='idle'
 if(!s||(!open&&!s.openRequest&&!available))return s?.notificationError?<span role="alert" className="update-notification-error">{tr("업데이트 알림 기록을 확인하지 못했습니다.")}</span>:null
 const disabled=!s.connected&&!s.canInstall&&!['downloading','verifying','installing'].includes(s.phase)
 const percent=s.totalBytes?Math.min(100,Math.round(s.receivedBytes/s.totalBytes*100)):0
 const close=(restore:boolean)=>{setOpen(false);if(restore)anchor.current?.querySelector('button')?.focus()}
 return <span className="update-anchor update-ui" ref={anchor}>
  {s.notificationError&&<span role="alert" className="update-notification-error">{tr("업데이트 알림 기록을 확인하지 못했습니다.")}</span>}
  {available&&<button type="button" className="update-trigger" disabled={disabled} aria-expanded={open} aria-controls="update-progress" title={disabled?tr("배포 PC 연결 후 다운로드할 수 있습니다."):undefined} onClick={()=>{setOpen(true);if(s.canDownload&&!updates.busy)void updates.run('download')}}>UPDATE</button>}
  {open&&<Popover anchor={anchor} onClose={close} label={tr("앱 업데이트")} id="update-progress" className="update-popover" width={320}>
   <div className="update-heading"><h2>WorkRail {s.version}</h2><IconButton icon="close" label={tr("업데이트 진행 닫기")} onClick={()=>close(true)}/></div>
   <p role="status">{!available?(s.connected?tr("현재 사용할 수 있는 새 업데이트가 없습니다."):tr("배포 PC 연결 후 업데이트를 다시 확인해 주세요.")):s.phase==='downloading'?tr("업데이트 다운로드 중"):s.phase==='verifying'?tr("다운로드 파일 검증 중"):s.phase==='installing'?tr("설치 후 재시작 중"):s.phase==='waiting'?tr("설치 준비 완료"):s.phase==='error'?tr("업데이트를 완료하지 못했습니다."):tr("새 버전을 사용할 수 있습니다.")}</p>
   {['downloading','verifying'].includes(s.phase)&&<><progress max={100} value={percent} aria-label={tr("업데이트 다운로드")} aria-valuenow={percent}/><p>{updateBytes(s.receivedBytes)} / {updateBytes(s.totalBytes)} · {percent}%</p></>}
   {s.requiresExplicitInstall&&<p>{tr("‘설치 후 재시작’을 누르면 미저장 입력을 폐기하고 설치합니다.")}</p>}
   {!s.connected&&s.canInstall&&<p>{tr("검증한 파일로 오프라인 설치할 수 있습니다.")}</p>}
   {(updates.error||s.error)&&<p role="alert">{updates.error??updateErrors[s.error!]}</p>}
   <div className="update-actions">{s.canDownload&&<Button disabled={updates.busy} onClick={()=>void updates.run('download')}>{tr("업데이트 다운로드")}</Button>}{s.canCancel&&<Button onClick={()=>void updates.run('cancel')}>{s.phase==='waiting'?tr("업데이트 취소"):tr("다운로드 취소")}</Button>}{s.canRetry&&<Button disabled={updates.busy} onClick={()=>void updates.run('retry')}>{tr("다시 시도")}</Button>}{s.canInstall&&<Button className="primary" disabled={updates.busy||s.editingBlocked||installBlocked} onClick={()=>void updates.run('install')}>{tr("설치 후 재시작")}</Button>}</div>
   {s.phase==='downloading'&&<p className="help">{tr("창을 닫아도 다운로드는 계속됩니다.")}</p>}
  </Popover>}
 </span>
}
