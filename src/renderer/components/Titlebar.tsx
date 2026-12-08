import { tr } from '../../shared/locale'
import {UpdatePopover} from './UpdatePopover';
import {useUpdates} from '../state/useUpdates';
import {sharingDescription,showMemberSharingControls} from '../../shared/sharing-status'
import {useEffect,useState} from 'react';
import {IconButton} from './Icon';
import brandIcon from '../../../resources/icon.png';
import type {WindowCommand} from '../../shared/window-api';
export function Titlebar({sharing,onSettings,onHelp,onRuntimeVersion,installBlocked=false}:{
 onSettings?:()=>void;onHelp?:()=>void;onRuntimeVersion?:(version?:string)=>void;installBlocked?:boolean;sharing?:import("../../shared/sharing").SharingState|null
}) {
 const updates=useUpdates();
 const [maximized,setMaximized]=useState(false);
 const command=async(action:WindowCommand)=>{const result=await window.timelineWindow?.command(action);if(result?.ok){setMaximized(!!result.maximized);if(action==='state')onRuntimeVersion?.(result.runtimeVersion)}};
 useEffect(()=>{const sync=()=>void command('state');sync();window.addEventListener('resize',sync);window.addEventListener('focus',sync);return()=>{window.removeEventListener('resize',sync);window.removeEventListener('focus',sync)}},[]);
 return <div className="titlebar"><div className="brand"><span className="brand-mark"><img src={brandIcon} alt=""/></span><h1>WorkRail</h1>{(sharing?.role==='host'||sharing?.role==='member')&&<span className="role-badge" aria-label={tr("공유 역할: {0}", sharing.role==='host'?'호스트':'멤버')}>{sharing.role==='host'?tr("호스트"):tr("멤버")}</span>}{updates&&<UpdatePopover updates={updates} installBlocked={installBlocked}/>} {sharing&&showMemberSharingControls(sharing)&&<IconButton tooltip icon="connection" label={tr("공유 연결 상태: {0} · 마지막 정상 확인: {1}", sharingDescription(sharing), sharing.lastCheckedAt??'없음')} className={`sharing-status ${sharing.status==='connected'?'connected':'unavailable'}`}/>}</div><div className="window-controls"><IconButton tooltip icon="release" label={tr("릴리즈노트")} onClick={()=>void command('release-notes')}/><IconButton tooltip icon="help" label={tr("도움말")} aria-keyshortcuts="F1" onClick={onHelp??(()=>void command('help'))}/><span className="window-control-separator" aria-hidden="true"/><IconButton tooltip icon="settings" label={tr("설정")} disabled={!onSettings} onClick={onSettings}/><span className="window-control-separator" aria-hidden="true"/><IconButton icon="minimize" label={tr("최소화")} onClick={()=>void command('minimize')}/><IconButton icon={maximized?'restore':'maximize'} label={maximized?tr("이전 크기로 복원"):tr("최대화")} onClick={()=>void command('toggle-maximize')}/><IconButton icon="close" label={tr("창 닫기")} className="window-close" onClick={()=>void command('close')}/></div></div>
}
