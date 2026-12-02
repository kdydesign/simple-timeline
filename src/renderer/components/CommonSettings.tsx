import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {DEFAULT_HOLIDAYS} from '../../shared/holidays'
import {useUpdates} from '../state/useUpdates'
import {HolidaySettings} from './HolidaySettings'
import {SettingsDialog,type SettingsProps} from './SettingsDialog'
import {UpdateDistribution} from './UpdateDistribution'

export function CommonSettings({state,api,busy,error,run,onClose,onHelp,onGuard}:SettingsProps) {
 const updates=useUpdates()
 const panel=useRef<HTMLDivElement>(null)
 const [tab,setTab]=useState<'updates'|'holidays'>('updates')
 const [commonDirty,setCommonDirty]=useState(false),[personalDirty,setPersonalDirty]=useState(false)
 const [publisherDirty,setPublisherDirty]=useState(false)
 useLayoutEffect(()=>{onGuard(commonDirty||personalDirty||publisherDirty)},[commonDirty,personalDirty,publisherDirty,onGuard])
 useEffect(()=>()=>onGuard(false),[onGuard])
 const disabled=busy||updates.busy||!!updates.state?.editingBlocked||!!updates.state?.host?.importing
 const holidayBusy=disabled||!!state.roleTransition
 return <SettingsDialog title="공통 설정" description="WorkRail의 업데이트 배포와 휴일을 관리합니다." panel={panel}
  tab={tab} onTab={setTab} onHelp={onHelp} onClose={onClose} closeDisabled={busy} tabs={[
   {id:'updates',label:'업데이트 배포',content:window.timelineUpdates
    ?<UpdateDistribution updates={updates} disabled={disabled} sharing={state} onDirty={setPublisherDirty}/>
    :<p role="status">업데이트 기능을 사용할 수 없습니다.</p>},
   {id:'holidays',label:'휴일 관리',content:<>
    {error&&<p role="alert">{error.message}</p>}
    {state.holidays&&state.role==='host'&&<HolidaySettings state={state.holidays} host busy={holidayBusy} onDirty={setCommonDirty} onSave={calendar=>run(()=>api.saveHolidays({calendar}))}/>}
    <HolidaySettings source="personal" state={{calendar:state.personalHolidays??DEFAULT_HOLIDAYS,status:'local',lastReceivedAt:null,message:''}} host busy={holidayBusy} onDirty={setPersonalDirty} onSave={calendar=>run(()=>api.savePersonalHolidays({calendar}))}/>
    {state.holidays&&state.role==='member'&&<HolidaySettings state={state.holidays} host={false} busy={holidayBusy} onDirty={()=>{}} onSave={async()=>({ok:false,error:{code:'FORBIDDEN',message:'조회 전용입니다.'}})}/>}
   </>},
  ]}/>
}
