import { tr } from '../../shared/locale'
import {SettingsDialog,type SettingsProps} from './SettingsDialog'
import {DormantSharingView} from './DormantSharingView'
import {useUpdates} from '../state/useUpdates'
import {SharingDeviceForm} from './SharingDeviceForm'
import {sharingDescription} from '../../shared/sharing-status'
import {useEffect,useLayoutEffect,useState,useRef} from 'react'
import type {ApprovedDevice} from '../../shared/sharing'
import type {ApiError,Project,Result} from '../../shared/types'
import {Button} from './ui/button'
import {Input} from './ui/input'
import {Switch} from './ui/switch'
import {Select} from './Select'
import {ConfirmDialog} from './ConfirmDialog'
import {restoreFocus} from '../state/restoreFocus'
type Ask=(title:string,message:string,label:string,run:()=>void)=>void
export function SharingSettings({state,api,busy,error,projects,run,onClose,onHelp,onGuard,request,externalDirty=false}:SettingsProps & {
 externalDirty?:boolean; request?:{token:string;approval:boolean}|null; projects:Project[]
}) {
 const updates=useUpdates()
 const [switching,setSwitching]=useState(false),[roleChoices,setRoleChoices]=useState(false),[roleNotice,setRoleNotice]=useState(''),[dormant,setDormant]=useState(false)
 const roleRequest=useRef(false),dormantButton=useRef<HTMLButtonElement>(null)
 const previousSharingRole=state.role==='personal'?state.roleHistory:state.role
 const transition=state.roleTransition
 const transitionRunning=!!transition&&transition.phase!=='failed'
 const actionBusy=busy||switching||!!transition||updates.busy||!!updates.state?.host?.importing||!!updates.state?.editingBlocked
 const [confirmation,setConfirmation]=useState<{title:string;message:string;label:string;run:()=>void}|null>(null)
 const [tab,setTab]=useState<'sharing'|'participants'>(request?.approval&&state.role==='host'?'participants':'sharing')
 const approvalAnchor=useRef<HTMLHeadingElement>(null)
 const routedRequest=useRef<string|null>(null)
 const focusedApproval=useRef<string|null>(null)
 useEffect(()=>{
  if(!request||confirmation||transition||routedRequest.current===request.token)return
  routedRequest.current=request.token
  setTab(request.approval&&state.role==='host'?'participants':'sharing')
 },[request,confirmation,transition,state.role])
 useEffect(()=>{if(state.role!=='host'||transition)setTab('sharing')},[state.role,transition?.target,transition?.phase])
 useEffect(()=>{
  if(confirmation||!request?.approval||tab!=='participants'||request.token===focusedApproval.current)return
  const frame=requestAnimationFrame(()=>{
   const heading=approvalAnchor.current
   if(!heading)return
   focusedApproval.current=request.token
   restoreFocus(heading)
   heading.scrollIntoView?.({block:'nearest'})
  })
  return ()=>cancelAnimationFrame(frame)
 },[confirmation,request,tab])
 const [deviceError,setDeviceError]=useState<ApiError|null>(null)
 const saveDevice=async(input:{id?:string;name:string;ip:string})=>{const result=await run(()=>api.saveDevice(input));setDeviceError(!result.ok&&result.error.code==='VALIDATION_ERROR'&&['name','ip','address'].includes(result.error.field??'')?result.error:null);return result}
 const [address,setAddress]=useState(state.address??''),[port,setPort]=useState(String(state.port)),[choice,setChoice]=useState<'host'|'member'>(state.role==='host'||state.roleHistory==='host'?'host':'member'),[savedAddress,setSavedAddress]=useState({address:state.address??'',port:String(state.port)}),[dirtyDevices,setDirtyDevices]=useState<Record<string,boolean>>({});
 const previousRole=useRef(state.role)
 useEffect(()=>{if(previousRole.current===state.role)return;previousRole.current=state.role;setAddress(state.address??'');setPort(String(state.port));setSavedAddress({address:state.address??'',port:String(state.port)});setRoleChoices(false);setDirtyDevices({});setDormant(false)},[state.role,state.address,state.port])
 const panel=useRef<HTMLDivElement>(null),confirmationCaller=useRef<HTMLElement|null>(null),returnFromConfirmation=useRef(false);
 const focusSetting=()=>{
  const root=panel.current;if(!root?.isConnected)return;
  const caller=confirmationCaller.current;
  const target=caller?.isConnected&&root.contains(caller)&&!caller.matches(':disabled')?caller:root.querySelector<HTMLElement>('.settings-tabs button[aria-selected="true"]');
  restoreFocus(target);
 };
 useEffect(()=>{
  if(confirmation||busy||switching||!returnFromConfirmation.current)return;
  returnFromConfirmation.current=false;
  const frame=requestAnimationFrame(focusSetting);return()=>cancelAnimationFrame(frame);
 },[confirmation,busy,switching]);
 const dismissConfirmation=()=>{returnFromConfirmation.current=true;setConfirmation(null)};
 const addressDirty=address!==savedAddress.address||port!==savedAddress.port
 const dirty=addressDirty||Object.values(dirtyDevices).some(Boolean);
 useLayoutEffect(()=>{onGuard(dirty)},[dirty,onGuard]);
 useEffect(()=>()=>onGuard(false),[onGuard]);
 const ask:Ask=(title,message,label,action)=>{confirmationCaller.current=document.activeElement as HTMLElement|null;setConfirmation({title,message,label,run:()=>{dismissConfirmation();action()}})};
 const blockedReason=dirty||externalDirty?tr("미저장 변경이 있습니다. 먼저 변경 내용을 저장하거나 취소한 뒤 역할을 변경하세요."):actionBusy?tr("진행 중인 저장·업데이트·역할 전환이 끝난 뒤 다시 시도하세요."):state.cleanupPending?tr("연결 정보 정리를 먼저 완료한 뒤 역할을 변경하세요."):''
 const currentBlock=useRef(blockedReason);currentBlock.current=blockedReason
 const changeRole=async(role:'host'|'member',retry=false)=>{
  if(roleRequest.current)return
  if(!retry&&currentBlock.current){setRoleNotice(currentBlock.current);return}
  if(retry&&(busy||updates.busy||updates.state?.editingBlocked||dirty||externalDirty)){setRoleNotice(tr("진행 중인 작업과 미저장 변경을 먼저 완료하세요."));return}
  roleRequest.current=true;setSwitching(true);setRoleNotice('')
  try{const result=await run(()=>api.switchRole({role,confirmed:true}));if(result.ok){setRoleChoices(false);setRoleNotice(tr("{0}로 전환했습니다. {1}", role==='host'?'호스트':'멤버', role==='host'?'일정 공유는 중지 상태입니다.':'호스트 연결은 별도로 시작하세요.'))}else setRoleNotice(result.error.message)}catch{setRoleNotice(tr("역할 전환 결과를 확인하지 못했습니다. 현재 상태를 확인한 뒤 다시 시도하세요."))}finally{roleRequest.current=false;setSwitching(false)}
 }
 const confirmRole=(role:'host'|'member')=>{
  if(currentBlock.current){setRoleNotice(currentBlock.current);return}
  ask(tr("{0}로 전환할까요?", role==='host'?'호스트':'멤버'),role==='member'?tr("일정 공유를 중지합니다. 호스트 원본·참여자·승인은 보관하며 중지된 공유 자료에서 조회만 가능합니다. 개인 자료는 유지됩니다. 멤버 연결과 지문 확인은 별도로 진행하세요."):tr("멤버 연결을 해제하고 수신 자료·공유 알림·접속 자격을 정리합니다. 다음 멤버 연결 시 재승인이 필요합니다. 개인 자료와 보관한 호스트 원본은 유지되며 일정 공유는 자동 시작하지 않습니다."),tr("전환 확인"),()=>void changeRole(role))
 }
 const close=()=>{if(!busy&&!switching&&!transitionRunning)onClose()};
 const affected=(id:string)=>state.projects.filter(p=>p.participants.some(v=>v.deviceId===id)).map(p=>projects.find(v=>v.id===p.id)?.name??p.id).join(', ')||tr("없음");
 const saveAddress=async()=>{const result=await run(()=>state.role==='host'||(state.role==='personal'&&choice==='host')?api.configureHost({address,port:Number(port)}):api.connect({address,port:Number(port)}));if(result.ok)setSavedAddress({address,port})};
 return <><SettingsDialog title={tr("PlanRail 공유 설정")} description={tr("같은 사내망에서 프로젝트를 공유합니다. 개인 일정은 이 PC에 보관합니다.")}
  panel={panel} tab={tab} onTab={setTab} onHelp={onHelp} onClose={close} closeDisabled={busy||switching||transitionRunning}
  onEscape={()=>{if(confirmation)dismissConfirmation();else close()}}
  tabs={[{id:'sharing' as const,label:tr("일정 공유"),content:<>
 {dormant?<DormantSharingView api={api} onBack={()=>{setDormant(false);requestAnimationFrame(()=>restoreFocus(dormantButton.current))}}/>:<>
 <div className="sharing-role-summary"><p role="status">{state.role==='host'?tr("호스트"):state.role==='member'||state.pendingPair?tr("멤버"):tr("개인 전용")} · {sharingDescription(state)}</p>
 {previousSharingRole&&!transition&&<Button type="button" disabled={actionBusy} aria-expanded={roleChoices} onClick={()=>{if(blockedReason){setRoleNotice(blockedReason);return}setRoleNotice('');setRoleChoices(v=>!v)}}>{tr("역할 변경")}</Button>}</div>
 {roleChoices&&!transition&&<div className="sharing-role" aria-label={tr("변경할 역할")}>{(['host','member'] as const).map(role=><Button key={role} type="button" disabled={actionBusy||previousSharingRole===role} onClick={()=>confirmRole(role)}>{role==='host'?tr("호스트"):tr("멤버")}{tr("로 전환")}</Button>)}</div>}
 {roleNotice&&<p role="status">{roleNotice}</p>}
 {actionBusy&&!switching&&!transition&&<p className="help" role="status">{tr("진행 중인 저장·업데이트가 끝난 뒤 역할을 변경할 수 있습니다.")}</p>}
 {switching&&<p role="status">{tr("역할을 전환하고 있습니다. 공유 연결과 자료 정리가 끝날 때까지 기다려 주세요.")}</p>}
 {transition&&<section className="sharing-transition" aria-label={tr("역할 전환 상태")}><p role={transition.phase==='failed'?'alert':'status'}>{transition.phase==='failed'?tr("역할 전환이 완료되지 않았습니다. 공유와 연결은 중지 상태입니다. 파일 접근과 저장소 상태를 확인한 뒤 전환을 다시 시도하세요."):transition.phase==='stopping'?tr("공유와 연결을 중지하고 있습니다."):tr("이전 역할의 연결 정보와 알림을 정리하고 있습니다.")}</p>{transition.phase==='failed'&&<Button disabled={busy||switching||updates.busy} onClick={()=>void changeRole(transition.target,true)}>{tr("전환 다시 시도")}</Button>}</section>}
 {state.role==='member'&&state.dormantAvailable&&!transition&&<Button ref={dormantButton} type="button" disabled={actionBusy} onClick={()=>setDormant(true)}>{tr("중지된 공유 자료 조회")}</Button>}
 {state.deviceVersionError&&<p role="alert">{tr("멤버 버전 기록을 저장하지 못했습니다. 저장소를 확인해 주세요.")}</p>}
 {state.pairingNotificationError&&<p role="alert">{tr("연결 승인 요청 알림을 전달하지 못했습니다. 승인 대기 목록과 저장소를 확인하세요.")}</p>}
 {error&&error!==deviceError&&<p role="alert">{error.message}</p>}{state.cleanupPending&&!transition&&<p role="alert">{tr("연결 정보 삭제가 끝나지 않았습니다. 파일 접근을 확인하고 연결 해제를 다시 시도해 주세요.")}</p>}
 <p className="help">{tr("이 PC의 IP:")} {state.availableAddresses.join(', ')||tr("사용 가능한 IPv4 주소 없음")}</p>
 {!state.cleanupPending&&!transition&&<fieldset disabled={actionBusy}>
 {state.role==='personal'&&<div className="sharing-role"><Button type="button" disabled={state.roleHistory==='member'} aria-pressed={choice==='host'} onClick={()=>setChoice('host')}>{tr("호스트로 공유")}</Button><Button type="button" disabled={state.roleHistory==='host'} aria-pressed={choice==='member'} onClick={()=>setChoice('member')}>{tr("멤버로 연결")}</Button></div>}
 <form onSubmit={e=>{e.preventDefault();void saveAddress()}}>
 <label htmlFor="sharing-address">{state.role==='host'||(state.role==='personal'&&choice==='host')?tr("공유할 LAN IP"):tr("호스트 IP")}</label>
 {state.role==='host'||(state.role==='personal'&&choice==='host')?<Select id="sharing-address" label={tr("공유할 LAN IP")} value={address} onChange={setAddress} options={[...state.availableAddresses].sort((a,b)=>Number(a.startsWith('127.'))-Number(b.startsWith('127.'))).map(ip=>({value:ip,label:ip.startsWith('127.')?tr("{0} · 이 PC에서만 사용", ip):ip}))}/>:<Input id="sharing-address" value={address} onChange={e=>setAddress(e.target.value)} placeholder="192.168.0.10"/>}
 <label htmlFor="sharing-port">{tr("포트")}</label><Input id="sharing-port" value={port} type="number" min={1} max={65535} onChange={e=>setPort(e.target.value)}/>
 <div className="sharing-address-actions"><Button type="submit">{state.role==='host'||(state.role==='personal'&&choice==='host')?tr("호스트 주소 저장"):tr("연결")}</Button>
 {state.role==='host'&&<Button type="button" disabled={!state.hostingEnabled&&addressDirty} onClick={()=>void run(()=>api.setHosting({enabled:!state.hostingEnabled}))}>{state.hostingEnabled?tr("공유 중지"):tr("공유 시작")}</Button>}</div>
 {state.role==='host'&&addressDirty&&!state.hostingEnabled&&<p className="help sharing-address-hint">{tr("먼저 호스트 주소를 저장한 뒤 공유를 시작하세요.")}</p>}
 </form>
 </fieldset>}
 {state.pendingPair&&<section><h3>{tr("호스트 확인")}</h3><p>{tr("호스트 화면의 전체 지문과 일치하는지 확인하세요.")}</p><code className="sharing-fingerprint">{state.pendingPair.fingerprint}</code><p>{tr("만료:")} {state.pendingPair.expiresAt}</p><Button type="button" disabled={actionBusy} onClick={()=>void run(()=>api.confirmHost({pairId:state.pendingPair!.pairId,confirmed:true}))}>{tr("전체 지문 일치 확인")}</Button></section>}
 {state.role==='member'&&<section>
 <div className="reminder-options"><label htmlFor="sharing-change-notifications"><Switch className="reminder-switch" id="sharing-change-notifications" checked={state.changeNotifications?.enabled??true} disabled={actionBusy} onCheckedChange={enabled=>void run(()=>api.setChangeNotifications({enabled}))}/>{tr("공유 변경 알림")}</label></div>
 <p className="help">{tr("공유받은 프로젝트와 일정의 변경을 Windows 알림으로 받습니다.")}</p>
 {state.changeNotifications?.baselining&&<p role="status">{tr("다음 동기화부터 새 변경 알림을 받습니다.")}</p>}
 {state.changeNotifications?.supported===false&&<p role="status">{tr("변경 알림을 사용하려면 호스트와 멤버를 업데이트하세요.")}</p>}
 </section>}
 {!transition&&(state.role==='member'||state.cleanupPending)&&<Button type="button" className="danger" disabled={actionBusy} onClick={()=>ask(tr("연결을 해제할까요?"),tr("공유 캐시와 이 PC의 공유 알림·접속 정보를 삭제합니다. 개인 일정은 유지합니다."),tr("연결 해제"),()=>void run(()=>api.disconnect({confirmed:true})))}>{state.cleanupPending?tr("연결 해제 다시 시도"):tr("연결 해제")}</Button>}
 </>}
 </>},...(state.role==='host'&&!transition?[{id:'participants' as const,label:tr("참여자 · 승인"),content:<>
 {error&&error!==deviceError&&<p role="alert">{error.message}</p>}
 <section><h3>{tr("참여자 이름 · IP")} <span className="sharing-badge">{tr("연결")} {state.connectedMembers??0}{tr("대")}</span></h3><p className="help">{tr("공유 프로젝트의 참여자에 연결할 PC를 등록하세요.")}</p>
 {state.devices.map(device=><SharingDeviceForm devices={state.devices} key={device.id} device={device} presence={state.memberPresence?.[device.id]} version={state.deviceVersions?.[device.id]} disabled={actionBusy} onDirty={value=>setDirtyDevices(v=>v[device.id]===value?v:{...v,[device.id]:value})} onSave={(name,ip)=>new Promise<Result<ApprovedDevice>>(resolve=>{const save=()=>void saveDevice({id:device.id,name,ip}).then(resolve);if(ip!==device.ip)ask(tr("참여자 IP를 수정할까요?"),tr("영향받는 공유 프로젝트: {0}. 기존 PC는 새 IP로 승인된 요청만 허용됩니다.", affected(device.id)),tr("IP 수정"),save);else save()})} onDelete={()=>ask(tr("참여자를 삭제할까요?"),tr("{0} ({1})의 등록과 모든 공유 권한을 제거합니다. 영향받는 공유 프로젝트: {2}. 프로젝트와 일정은 유지됩니다. 다시 연결하려면 재등록·승인이 필요합니다.", device.name, device.ip, affected(device.id)),tr("참여자 삭제"),()=>void run(()=>api.deleteDevice({id:device.id})))} onRevoke={()=>ask(tr("이 PC의 승인을 취소할까요?"),tr("영향받는 공유 프로젝트: {0}. 이 PC는 더 이상 공유 자료를 받을 수 없습니다.", affected(device.id)),tr("승인 취소"),()=>void run(()=>api.revokeDevice({id:device.id})))}/>)}
 <SharingDeviceForm devices={state.devices} disabled={actionBusy} onDirty={value=>setDirtyDevices(v=>v.new===value?v:{...v,new:value})} onSave={(name,ip)=>saveDevice({name,ip})}/>
 </section><section><h3 ref={approvalAnchor} tabIndex={-1}>{tr("연결 승인")}</h3>{!state.pendingPairs.length&&<p className="help">{tr("승인 대기 중인 PC가 없습니다.")}</p>}{state.pendingPairs.map(pair=><div key={pair.pairId}><p>{pair.name} · {pair.ip}</p><code className="sharing-fingerprint">{pair.fingerprint}</code><p>{tr("만료:")} {pair.expiresAt}</p><Button type="button" disabled={actionBusy} onClick={()=>ask(tr("전체 지문을 확인했나요?"),tr("멤버 화면의 전체 지문이 일치할 때만 승인하세요."),tr("일치 확인 후 승인"),()=>void run(()=>api.approve({pairId:pair.pairId,confirmed:true})))}>{tr("지문 확인 · 연결 승인")}</Button></div>)}</section>
 </>}]:[])]}/>
 {confirmation&&<ConfirmDialog title={confirmation.title} message={confirmation.message} confirmLabel={confirmation.label} onConfirm={confirmation.run} onCancel={dismissConfirmation}/>}</>
}
