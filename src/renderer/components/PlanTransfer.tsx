import { tr } from '../../shared/locale'
import {useMemo,useRef,useState} from 'react'
import {Dialog} from 'radix-ui'
import {Upload,Download} from 'lucide-react'
import type {TimelineSnapshot,Result} from '../../shared/types'
import type {PlanImportPreview} from '../../shared/planrail-transfer'
import './plan-transfer.css'

interface Props {
  snapshot:TimelineSnapshot|null
  disabled:boolean
  apply:(token:string,ids:string[])=>Promise<Result<number>>
  notice:(message:string)=>void
  report:(message:string)=>void
}
export function PlanTransfer({snapshot,disabled,apply,notice,report}:Props) {
  const api=window.planTransfer
  const [preview,setPreview]=useState<PlanImportPreview|null>(null)
  const [exporting,setExporting]=useState(false)
  const [selected,setSelected]=useState<string[]>([])
  const [busy,setBusy]=useState(false)
  const lock=useRef(false)
  const trigger=useRef<HTMLElement|null>(null)
  const [error,setError]=useState('')
  const eligible=useMemo(()=>snapshot?.projects.filter(project=>project.sharing!=='member')??[],[snapshot])
  if (!api) return null
  const checked = new Set(selected)
  const counts=new Map<string,number>()
  if (exporting) for (const schedule of snapshot?.schedules??[])
    counts.set(schedule.projectId,(counts.get(schedule.projectId)??0)+1)
  const rows=preview?.rows??(exporting?eligible:[]).map(project=>({id:project.id,name:project.name,schedules:counts.get(project.id)??0,status:'export' as const}))
  async function pick(){
    if (!api || lock.current) return
    trigger.current=document.activeElement as HTMLElement
    lock.current=true
    setBusy(true)
    setError('')
    try {
      const result=await api.pickImport()
      if (!result.ok) {report(result.error.message);return}
      setPreview(result.data)
      setSelected(result.data?.rows.filter(row=>row.status==='new').map(row=>row.id)??[])
    } finally {lock.current=false;setBusy(false)}
  }
  function close(){
    if (preview) void api?.cancelImport(preview.token)
    setPreview(null)
    setExporting(false)
    setError('')
  }
  async function submit(){
    if (!api || lock.current || !selected.length) return
    lock.current=true
    setBusy(true)
    setError('')
    try {
      if (preview) {
        const result=await apply(preview.token,selected)
        if (!result.ok) {setError(result.error.message);return}
        notice(tr("프로젝트 {0}개를 가져왔습니다.", result.data))
      } else {
        const result=await api.exportProjects(selected)
        if (!result.ok) {setError(result.error.message);return}
        if (!result.data) return
        notice(tr("프로젝트 {0}개를 내보냈습니다.", selected.length))
      }
      close()
    } finally {lock.current=false;setBusy(false)}
  }
  const title=preview?tr("프로젝트 JSON 가져오기"):tr("프로젝트 JSON 내보내기")
  return <><div className="plan-transfer-tools">
    <button type="button" className="workrail-control" aria-label={tr("JSON 가져오기")} disabled={disabled||busy} onClick={()=>void pick()}><Upload size={14}/><span>{tr("JSON 가져오기")}</span></button>
    <button type="button" className="workrail-control" aria-label={tr("JSON 내보내기")} disabled={disabled||busy||!eligible.length}
      onClick={e=>{trigger.current=e.currentTarget;setSelected([]);setError('');setExporting(true)}}><Download size={14}/><span>{tr("JSON 내보내기")}</span></button>
  </div>
  <Dialog.Root open={!!preview||exporting} onOpenChange={open=>{if(!open && !lock.current)close()}}>
    <Dialog.Portal><Dialog.Overlay className="workrail-dialog-overlay"/><Dialog.Content className="workrail-dialog glass-popup plan-transfer-dialog"
      onCloseAutoFocus={event=>{event.preventDefault();trigger.current?.focus()}}>
      <div className="glass-popup-heading"><Dialog.Title className="glass-popup-title">{title}</Dialog.Title></div>
      <div className="glass-popup-body planrail-scroll">
        <Dialog.Description>{preview?tr("가져올 프로젝트를 선택하세요. 기존 프로젝트는 선택한 경우에만 갱신합니다."):tr("내보낼 프로젝트를 선택하세요. 프로젝트와 소속 일정, 일정 알림 설정이 포함됩니다.")}</Dialog.Description>
        {rows.map(row=><label className="plan-transfer-row" key={row.id}>
          <input type="checkbox" checked={checked.has(row.id)} disabled={busy||row.status==='unavailable'}
            onChange={e=>setSelected(e.target.checked?[...selected,row.id]:selected.filter(id=>id!==row.id))}/>
          <span>{row.name}</span><small>{tr("일정 {0}개", row.schedules)}{preview&&' · '+(row.status==='existing'?(checked.has(row.id)?tr("갱신"):tr("건너뛰기")):row.status==='unavailable'?tr("편집 권한 없음"):tr("신규"))}</small>
        </label>)}
        {error&&<p role="alert">{error}</p>}
      </div>
      <div className="glass-popup-footer"><small>{tr("{0}개 선택", selected.length)}</small>
        <button className="workrail-control" type="button" disabled={busy} onClick={close}>{tr("닫기")}</button>
        <button className="workrail-control workrail-primary" type="button" disabled={busy||disabled||!selected.length} onClick={()=>void submit()}>{busy?tr("처리 중…"):preview?tr("가져오기"):tr("내보내기")}</button>
      </div>
    </Dialog.Content></Dialog.Portal>
  </Dialog.Root></>
}
