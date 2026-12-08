import {tr} from '../../shared/locale'
import {useRef, type ReactNode, type RefObject} from 'react'
import type {SharingApi, SharingState} from '../../shared/sharing'
import type {ApiError, Result} from '../../shared/types'
import {restoreFocus} from '../state/restoreFocus'
import {IconButton} from './Icon'
import {AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription} from './ui/alert-dialog'
import {Button} from './ui/button'

export interface SettingsProps {
 state: SharingState
 api: SharingApi
 busy: boolean
 error: ApiError | null
 run: <T>(operation:()=>Promise<Result<T>>)=>Promise<Result<T>>
 onClose: ()=>void
 onHelp?: ()=>void
 onGuard: (dirty:boolean)=>void
}

export function SettingsDialog<T extends string>({title,description,panel,tabs,tab,onTab,onHelp,onClose,onEscape,closeDisabled}:{
 title:string; description:string; panel:RefObject<HTMLDivElement|null>
 tabs:{id:T;label:string;content:ReactNode}[]; tab:T; onTab:(id:T)=>void
 onHelp?:()=>void; onClose:()=>void; onEscape?:()=>void; closeDisabled:boolean
}) {
 const returnTarget=useRef(document.activeElement as HTMLElement|null)
 return <AlertDialog open><AlertDialogContent ref={panel} role="dialog" className="sharing-settings sharing-settings-host"
  onOpenAutoFocus={event=>{
   event.preventDefault()
   restoreFocus(panel.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')??panel.current)
  }}
  onEscapeKeyDown={event=>{
   if(event.defaultPrevented)return
   event.preventDefault()
   event.stopImmediatePropagation()
   if(onEscape)onEscape()
   else if(!closeDisabled)onClose()
  }}
  onCloseAutoFocus={event=>{
   event.preventDefault()
   const original=returnTarget.current
   const usable=(el:HTMLElement)=>el.isConnected&&!el.closest('[inert],[hidden]')&&!el.matches(':disabled')
   const fallback=()=>[...document.querySelectorAll<HTMLElement>('#editor-name,[data-editor-close],[data-focus="project-add"]')].find(usable)
   restoreFocus(original&&original.tabIndex>=0&&usable(original)?original:fallback())
  }}>
  <div className="editor-title"><AlertDialogTitle>{title}</AlertDialogTitle><div className="settings-title-controls">
   {onHelp&&<IconButton icon="help" tooltip label={tr('설정 도움말')} aria-keyshortcuts="F1" onClick={onHelp}/>}
   <IconButton icon="close" disabled={closeDisabled} label={tr('설정 닫기')} onClick={onClose}/>
  </div></div>
  <AlertDialogDescription className="sharing-settings-description">{description}</AlertDialogDescription>
  <div className="settings-tabs" role="tablist" aria-label={title}>
   {tabs.map(({id,label},index)=><Button key={id} id={`settings-tab-${id}`} role="tab" aria-controls={`settings-panel-${id}`}
    aria-selected={tab===id} tabIndex={tab===id?0:-1} onClick={()=>onTab(id)}
    onKeyDown={event=>{
     let next:number
     switch(event.key){
      case 'ArrowLeft': next=(index-1+tabs.length)%tabs.length; break
      case 'ArrowRight': next=(index+1)%tabs.length; break
      case 'Home': next=0; break
      case 'End': next=tabs.length-1; break
      default: return
     }
     event.preventDefault()
     onTab(tabs[next].id)
     const nextTab=document.getElementById(`settings-tab-${tabs[next].id}`)
     restoreFocus(nextTab)
     nextTab?.scrollIntoView({block:'nearest',inline:'nearest'})
    }}>{label}</Button>)}
  </div>
  <div className="sharing-settings-scroll">
   {tabs.map(({id,content})=><div key={id} id={`settings-panel-${id}`} role="tabpanel" aria-labelledby={`settings-tab-${id}`} hidden={tab!==id}>{content}</div>)}
  </div>
 </AlertDialogContent></AlertDialog>
}
