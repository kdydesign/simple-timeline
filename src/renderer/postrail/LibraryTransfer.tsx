import {useEffect, useRef, useState} from 'react'
import type {PrLibrary} from '../../shared/postrail'
import type {PrImportPreview, PrImportRow} from '../../shared/postrail-transfer'
import {DeviceDialog} from '../devicerail/DeviceDialog'
import '../devicerail/devicerail.css'

const labels = {group:'그룹', environment:'환경', request:'요청'} as const

function Counters({row}:{row:PrImportRow}) {
  if (!row.localNext || !row.fileNext) return null
  const local = new Map(row.localNext.map(v=>[v.name,v.next]))
  const file = new Map(row.fileNext.map(v=>[v.name,v.next]))
  return <table className="pr-transfer-counters"><caption>반복 키의 다음 번호</caption>
    <thead><tr><th>반복 키</th><th>현재 PC</th><th>파일</th></tr></thead>
    <tbody>{Array.from(new Set([...local.keys(),...file.keys()]),name=>
      <tr key={name}><th scope="row">{name}</th><td>{local.get(name) ?? '—'}</td><td>{file.get(name) ?? '—'}</td></tr>)}</tbody>
  </table>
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
      if (mounted.current) setError(cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : 'JSON 파일을 열 수 없습니다.')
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
      <button type="button" className="pr-setting-action" disabled={!api || picking} onClick={()=>void pick()}>JSON 가져오기</button>
      <button type="button" className="pr-setting-action" disabled={!api || !count || picking} onClick={()=>{setError('');setExporting(true)}}>JSON 내보내기</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {exporting && api && <DeviceDialog title="PostRail JSON 내보내기" confirm="내보내기"
      onClose={()=>setExporting(false)} onSubmit={()=>api.exportLibrary()}>
      <p>저장된 그룹 {library.groups.length}개, 요청 {library.requests.length}개, 환경 {library.environments.length}개를 내보냅니다.</p>
      <p>파일을 받은 사람이 비밀번호, API 키, 직접 입력한 인증 헤더와 환경 변수의 실제 값을 읽을 수 있습니다.</p>
      <p>첨부파일의 이름과 경로가 포함됩니다.</p>
    </DeviceDialog>}
    {preview && api && <DeviceDialog title="PostRail JSON 가져오기" confirm="가져오기" onClose={closeImport}
      disabled={!!preview.errors.length || !(selected.size || additions)} onSubmit={async ()=>{
        await api.applyImport(preview.token,Array.from(selected,i=>({kind:preview.rows[i].kind,id:preview.rows[i].id})))
        pending.current = null
      }}>
      <p>추가 {additions}개 · 중복 {preview.rows.length-additions}개 · 갱신 {selected.size}개</p>
      {!!preview.errors.length && <div role="alert" className="device-error">{preview.errors.join(' ')}</div>}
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
        }}/>{row.name} 갱신{!selected.has(i) && ' · 건너뛰기'}</label> : <p>새 항목으로 추가</p>}
        <Counters row={row}/>
        {row.paths?.map((path,i)=><p key={i}>첨부 경로 · {path}</p>)}
      </section>)}</div>
    </DeviceDialog>}
  </>
}
