import {postRailDiagnostic} from '../../shared/postrail-display'
import { tr } from '../../shared/locale'
import {useEffect, useRef, useState} from 'react'
import type {PrLibrary} from '../../shared/postrail'
import type {PrExportOptions, PrExportVariable, PrImportPreview, PrImportRow} from '../../shared/postrail-transfer'
import {DeviceDialog} from '../devicerail/DeviceDialog'
import '../devicerail/devicerail.css'

const labels = {get group() { return tr("그룹") }, get environment() { return tr("환경") }, get request() { return tr("요청") }} as const

function Counters({row}:{row:PrImportRow}) {
  if (!row.localNext || !row.fileNext) return null
  const local = new Map(row.localNext.map(v=>[v.name,v.next]))
  const file = new Map(row.fileNext.map(v=>[v.name,v.next]))
  return <table className="pr-transfer-counters"><caption>{tr("반복 키의 다음 번호")}</caption>
    <thead><tr><th>{tr("반복 키")}</th><th>{tr("현재 PC")}</th><th>{tr("파일")}</th></tr></thead>
    <tbody>{Array.from(new Set([...local.keys(),...file.keys()]),name=>
      <tr key={name}><th scope="row">{name}</th><td>{local.get(name) ?? '—'}</td><td>{file.get(name) ?? '—'}</td></tr>)}</tbody>
  </table>
}

function ExportDialog({library,onClose}:{library:PrLibrary;onClose:()=>void}) {
  const [mode,setMode] = useState<PrExportOptions['mode']>('team')
  const [included,setIncluded] = useState<PrExportVariable[]>([])
  const withVariables = library.environments.filter(env=>Object.keys(env.variables).length)
  return <DeviceDialog title={tr("PostRail JSON 내보내기")} confirm={tr("내보내기")} onClose={onClose}
    onSubmit={()=>window.postRail!.exportLibrary(mode==='backup' ? {mode} : {mode,includeVariables:included})}>
    <p>{tr("저장된 그룹")} {library.groups.length}{tr("개, 요청")} {library.requests.length}{tr("개, 환경")} {library.environments.length}{tr("개를 내보냅니다.")}</p>
    <div className="reminder-options">
      <label><input type="radio" name="export-mode" checked={mode==='team'} onChange={()=>setMode('team')}/>{tr("팀 공유용")}</label>
      <label><input type="radio" name="export-mode" checked={mode==='backup'} onChange={()=>setMode('backup')}/>{tr("전체 백업")}</label>
    </div>
    {mode==='backup' ? <>
      <p>{tr("파일을 받은 사람이 비밀번호, API 키, 직접 입력한 인증 헤더와 환경 변수의 실제 값을 읽을 수 있습니다.")}</p>
      <p>{tr("첨부파일의 이름과 경로가 포함됩니다.")}</p>
    </> : <>
      <p>{tr("선택한 변수 값만 포함합니다. 첨부 경로와 직접 입력한 로그인 정보는 제외됩니다. 공유 전에 요청 URL, 헤더와 본문을 확인하세요.")}</p>
      {!!withVariables.length && <div className="device-transfer-list">
        <strong>{tr("값을 포함할 환경 변수")}</strong>
        {withVariables.map(env=><fieldset key={env.id}><legend>{env.name}</legend>
          {Object.keys(env.variables).map(name=>{
            const matches = (item:PrExportVariable)=>item.environmentId===env.id && item.name===name
            return <label key={name}><input type="checkbox" checked={included.some(matches)} onChange={event=>{
              const checked = event.currentTarget.checked
              setIncluded(previous=>checked ? [...previous,{environmentId:env.id,name}] : previous.filter(item=>!matches(item)))
            }}/>{name}</label>
          })}
        </fieldset>)}
      </div>}
    </>}
  </DeviceDialog>
}

export function LibraryTransfer({library}:{library:PrLibrary}) {
  const api = window.postRail
  const [exporting,setExporting] = useState(false)
  const [preview,setPreview] = useState<PrImportPreview|null>(null)
  const [selected,setSelected] = useState(new Set<number>())
  const [picking,setPicking] = useState(false)
  const [error,setError] = useState('')
  const mounted = useRef(false)
  const pending = useRef<string|null>(null)
  useEffect(()=>{
    mounted.current = true
    return ()=>{
      mounted.current = false
      if (pending.current && api) void api.cancelImport(pending.current).catch(()=>{})
    }
  },[api])

  async function pick() {
    if (picking || !api) return
    setPicking(true)
    setError('')
    setSelected(new Set())
    try {
      const next = await api.previewImport()
      if (!mounted.current) {
        if (next) await api.cancelImport(next.token)
        return
      }
      pending.current = next?.token ?? null
      setPreview(next)
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : tr("JSON 파일을 열 수 없습니다."))
    } finally {if (mounted.current) setPicking(false)}
  }
  function closeImport() {
    if (pending.current && api) void api.cancelImport(pending.current).catch(()=>{})
    pending.current = null
    setPreview(null)
  }
  const count = library.groups.length+library.requests.length+library.environments.length
  const additions = preview?.rows.filter(row=>!row.existing).length ?? 0
  return <>
    <div className="pr-transfer-buttons">
      <button type="button" className="pr-setting-action" disabled={!api || picking} onClick={()=>void pick()}>{tr("JSON 가져오기")}</button>
      <button type="button" className="pr-setting-action" disabled={!api || !count || picking} onClick={()=>{setError('');setExporting(true)}}>{tr("JSON 내보내기")}</button>
    </div>
    {error && <p role="alert">{postRailDiagnostic(error)}</p>}
    {exporting && api && <ExportDialog library={library} onClose={()=>setExporting(false)}/>}
    {preview && api && <DeviceDialog title={tr("PostRail JSON 가져오기")} confirm={tr("가져오기")} onClose={closeImport}
      disabled={!!preview.errors.length || !(selected.size || additions)} onSubmit={async ()=>{
        await api.applyImport(preview.token,Array.from(selected,i=>({kind:preview.rows[i].kind,id:preview.rows[i].id})))
        pending.current = null
      }}>
      <p>{tr("추가")} {additions}{tr("개 · 중복")} {preview.rows.length-additions}{tr("개 · 갱신")} {selected.size}{tr("개")}</p>
      {!!preview.errors.length && <div role="alert" className="device-error">{preview.errors.map(value=>postRailDiagnostic(value)).join(' ')}</div>}
      <div className="device-transfer-list">{preview.rows.map((row,i)=><section key={row.kind+'-'+row.id}>
        <strong>{labels[row.kind]} · {row.name}</strong>
        {row.existing ? <label><input type="checkbox" checked={selected.has(i)} onChange={event=>{
          const checked = event.currentTarget.checked
          setSelected(previous=>{
            const next = new Set(previous)
            if (checked) next.add(i)
            else next.delete(i)
            return next
          })
        }}/>{row.name} {tr("갱신")}{!selected.has(i) && tr(" · 건너뛰기")}</label> : <p>{tr("새 항목으로 추가")}</p>}
        {!!row.omittedVariables?.length && <p>{tr("빈 값으로 가져올 환경 변수")} · {row.omittedVariables.join(', ')}</p>}
        <Counters row={row}/>
        {row.paths?.map((path,i)=><p key={i}>{tr("첨부 경로 ·")} {path}</p>)}
      </section>)}</div>
    </DeviceDialog>}
  </>
}
