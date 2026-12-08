import {tr} from '../../shared/locale'
import {localeNames, type LocalePreference} from '../../shared/locale-preference'
import {useLocale, applyLocale} from '../state/locale'
import type {MenuPreferences} from '../workrail/menuPreferences'
import {MenuSettings} from './MenuSettings'
import {Button} from './ui/button'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {DEFAULT_HOLIDAYS} from '../../shared/holidays'
import {useUpdates} from '../state/useUpdates'
import {HolidaySettings} from './HolidaySettings'
import {SettingsDialog,type SettingsProps} from './SettingsDialog'
import {UpdateDistribution} from './UpdateDistribution'

export function CommonSettings({state,api,busy,error,run,onClose,onHelp,onGuard,menu,onApplyMenu}:SettingsProps & {menu:MenuPreferences;onApplyMenu:(menu:MenuPreferences)=>void}) {
 const updates=useUpdates()
 const panel=useRef<HTMLDivElement>(null)
 const [tab,setTab]=useState<'updates'|'holidays'|'language'|'menu'>('updates')
 const language = useLocale()
 const [draft, setDraft] = useState<LocalePreference | null>(null)
 const [writing, setWriting] = useState(false)
 const [languageError, setLanguageError] = useState(false)
 const languageDirty = draft !== null && draft !== language.preference
 async function saveLanguage() {
   if (!window.workrailLocale || !draft || writing) return
   setWriting(true)
   setLanguageError(false)
   try {
     applyLocale(await window.workrailLocale.save(draft))
     setDraft(null)
   } catch { setLanguageError(true) }
   finally { setWriting(false) }
 }
 const [commonDirty,setCommonDirty]=useState(false),[personalDirty,setPersonalDirty]=useState(false)
 const [menuDirty,setMenuDirty]=useState(false)
 const [publisherDirty,setPublisherDirty]=useState(false)
 useLayoutEffect(()=>{onGuard(commonDirty||personalDirty||publisherDirty||languageDirty||menuDirty)},[commonDirty,personalDirty,publisherDirty,languageDirty,menuDirty,onGuard])
 useEffect(()=>()=>onGuard(false),[onGuard])
 const disabled=busy||updates.busy||!!updates.state?.editingBlocked||!!updates.state?.host?.importing
 const holidayBusy=disabled||!!state.roleTransition
 return <SettingsDialog title={tr('공통 설정')} description={tr('WorkRail의 업데이트 배포, 휴일, 표시 언어와 메뉴를 관리합니다.')} panel={panel}
  tab={tab} onTab={setTab} onHelp={onHelp} onClose={onClose} closeDisabled={busy||writing} tabs={[
   {id:'updates',label:tr('업데이트 배포'),content:window.timelineUpdates
    ?<UpdateDistribution updates={updates} disabled={disabled} sharing={state} onDirty={setPublisherDirty}/>
    :<p role="status">{tr('업데이트 기능을 사용할 수 없습니다.')}</p>},
   {id:'holidays',label:tr('휴일 관리'),content:<>
    {error&&<p role="alert">{error.message}</p>}
    {state.holidays&&state.role==='host'&&<HolidaySettings state={state.holidays} host busy={holidayBusy} onDirty={setCommonDirty} onSave={calendar=>run(()=>api.saveHolidays({calendar}))}/>}
    <HolidaySettings source="personal" state={{calendar:state.personalHolidays??DEFAULT_HOLIDAYS,status:'local',lastReceivedAt:null,message:''}} host busy={holidayBusy} onDirty={setPersonalDirty} onSave={calendar=>run(()=>api.savePersonalHolidays({calendar}))}/>
    {state.holidays&&state.role==='member'&&<HolidaySettings state={state.holidays} host={false} busy={holidayBusy} onDirty={()=>{}} onSave={async()=>({ok:false,error:{code:'FORBIDDEN',message:tr("조회 전용입니다.")}})}/>}
   </>},
   {id:'language',label:tr('언어'),content:<section className="settings-language">
    <label htmlFor="workrail-display-language">{tr('표시 언어')}</label>
    <p>{tr('이 기기의 WorkRail에서 사용할 언어를 선택하세요.')}</p>
    <select id="workrail-display-language" value={draft??language.preference} disabled={disabled||writing||!window.workrailLocale}
     onChange={event=>{setDraft(event.target.value as LocalePreference);setLanguageError(false)}}>
     <option value="system">{tr('시스템 설정 따르기')}</option>
     {Object.entries(localeNames).map(([id,name])=><option key={id} lang={id} value={id}>{name}</option>)}
    </select>
    <Button id="workrail-apply-language" disabled={disabled||writing||!languageDirty} onClick={()=>void saveLanguage()}>{tr('적용')}</Button>
    {languageError&&<p role="alert">{tr('언어 설정을 저장하지 못했습니다. 다시 시도해 주세요.')}</p>}
   </section>},
   {id:'menu',label:tr('메뉴'),content:<MenuSettings menu={menu} disabled={disabled} onApply={onApplyMenu} onDirty={setMenuDirty}/>},
  ]}/>
}
