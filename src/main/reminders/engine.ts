import {tr,formatBusinessDate} from '../../shared/locale'
import type {Project, Schedule} from '../../shared/types'
import {dueReminders,localClock} from '../../domain/reminder'
import {toOrdinal} from '../../domain/date'
import type {ReminderStore} from '../db/reminders'
export interface ReminderMessage {title:string;body:string}
export type ReminderSender=(message:ReminderMessage,onClick:()=>void,onFailure?:()=>void)=>Promise<'submitted'|'failed'|'unknown'>
interface Options {
  generation?: () => number
  muted?: () => boolean
  store: ReminderStore
  snapshot: () => { projects: Pick<Project, 'id' | 'name'>[]; schedules: Schedule[] }
  clock?: () => Date
  send: ReminderSender
  onClick: (id: string) => void
  onChange: () => void
  beforeSchedule?: (id: string) => Promise<boolean>
}
export function createReminderEngine(o:Options) {
 const clock=o.clock??(()=>new Date())
 let running:Promise<void>|undefined,pending=false,stopped=false,storageError=false
 const retryKeys=new Set<string>()
 const eligible=(key:string)=>{const state=o.store.state(key);return state===undefined||(state==='failed'&&retryKeys.has(key))}
 const changed=()=>{try{o.onChange()}catch{/* UI unavailability cannot cause an OS resend. */}}
 try{o.store.recover()}catch{storageError=true}
 const issues=()=>{
  try{return {...o.store.issues(),storageError}}
  catch{return {failed:0,unknown:0,storageError:true}}
 }
 async function drain(){
  while(pending&&!stopped){
   pending=false
   try{
    o.store.recover()
    const snapshot=o.snapshot(),projects=new Map(snapshot.projects.map(p=>[p.id,p]))
    for(const candidate of snapshot.schedules){
     if(stopped)break
     // A commit/resume during OS delivery invalidates the remaining snapshot.
     if(pending)break
     let schedule=candidate,project=projects.get(schedule.projectId)
     if(!project||!dueReminders(schedule,clock()).some(item=>eligible(item.key)))continue
     if(o.beforeSchedule){
      let allowed=false
      try{allowed=await o.beforeSchedule(schedule.id)}catch{/* No claim before authorization succeeds. */}
      if(stopped)break
      if(pending)break
      if(!allowed)continue
      const current=o.snapshot()
      const latest=current.schedules.find(s=>s.id===schedule.id)
      if(!latest)continue
      schedule=latest;project=current.projects.find(p=>p.id===schedule.projectId)
     }
     const now=clock(),due=dueReminders(schedule,now)
     if(!due.length||!project)continue
     if(o.muted?.()){o.store.suppress(due);continue}
     const generation=o.generation?.()
     const claimed=o.store.claim(due.filter(item=>eligible(item.key)),true)
     for(const item of claimed)retryKeys.delete(item.key)
     if(!claimed.length)continue
     const days=toOrdinal(claimed[0].targetDate)-toOrdinal(localClock(now).date)
     const kinds=claimed.map(c=>c.kind==='start'?tr('시작'):tr('종료')).join('·')
     const when=days===0?tr('오늘'):days===1?tr('1일 후'):tr('{0}일 후',days)
     const message={title:`${project.name} / ${schedule.name}`,body:tr('{0} {1} · {2}',when,kinds,formatBusinessDate(claimed[0].targetDate))}
     let state:'submitted'|'failed'|'unknown'='unknown'
     try{state=await o.send(message,()=>{if(!stopped)o.onClick(schedule.id)},()=>{
      if(stopped)return
      try{if(o.muted?.()||generation!==o.generation?.())return;o.store.finish(claimed.map(c=>c.key),'failed')}catch{storageError=true}
      changed()
     })}catch{/* An unexpected transport throw cannot prove non-delivery. */}
     if(stopped)break // Preserve the claim for recovery; never touch a closed DB.
     if(generation===o.generation?.()&&!o.muted?.())o.store.finish(claimed.map(c=>c.key),state)
    }
    storageError=false
   }catch{storageError=true;pending=false;retryKeys.clear()}
   changed()
  }
 }
 return {
  issues,
  evaluate(retry=false):Promise<void>{
   if(stopped)return Promise.resolve()
   if(retry){
    try{for(const schedule of o.snapshot().schedules)for(const item of dueReminders(schedule,clock()))if(o.store.state(item.key)==='failed')retryKeys.add(item.key)}
    catch{storageError=true;changed();return Promise.resolve()}
   }
   pending=true
   if(!running){running=drain().finally(()=>{retryKeys.clear();running=undefined})}
   return running
  },
  dispose(){stopped=true;pending=false;return running??Promise.resolve()},
 }
}
