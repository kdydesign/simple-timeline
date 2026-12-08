import {useMemo, useRef, useState, type CSSProperties, type FormEvent} from 'react'
import {createPortal} from 'react-dom'
import {Download, Server, Upload} from 'lucide-react'
import type {FileRailApi, FileRailEntry, FileRailLocation, FileRailProfile} from '../../shared/filerail'
import {tr} from '../../shared/locale'
import {errorMessage, FileDialog} from './Dialogs'
import {FileDropDialog, useFileDrop, type FileDrop} from './FileDrop'
import {ExplorerPane, fileSize, type Operation} from './ExplorerPane'
import {useExplorer, type Explorer} from './useExplorer'

export type ServerTab = {id:string; profile:FileRailProfile; state:'connecting'|'connected'|'disconnected'; error?:string}
type Edit = {kind:Operation; location:FileRailLocation; entries:FileRailEntry[]}

export function NameDialog({edit, busy, close, apply}: {edit: Edit; busy: boolean; close(): void; apply(name:string): Promise<void>}) {
  const {kind, location, entries} = edit
  const [name, setName] = useState(kind === 'rename' ? entries[0].name : '')
  const [error, setError] = useState('')
  const title = kind === 'directory' ? tr("새 폴더") : kind === 'file' ? tr("새 파일") : kind === 'rename' ? tr("이름 변경")
    : location.side === 'local' ? tr("휴지통으로 이동") : tr("서버에서 영구 삭제")
  async function submit(event: FormEvent) {
    event.preventDefault()
    try {await apply(name)} catch (reason) {setError(errorMessage(reason))}
  }
  return <FileDialog title={title} close={close} busy={busy}>
    <form className="glass-popup-form" onSubmit={submit}>
      <div className="glass-popup-body">
        {kind === 'delete' ? <>
          <p>{location.side === 'local' ? tr("다음 항목을 휴지통으로 이동할까요?") : tr("다음 항목을 서버에서 영구 삭제할까요?")}</p>
          <ul>{entries.map(entry => <li key={entry.path}><code>{entry.path}</code></li>)}</ul>
        </> : <>
          <code>{kind === 'rename' ? entries[0].path : location.path}</code>
          <label>{tr("이름")}<input value={name} onChange={event => setName(event.target.value)} required/></label>
        </>}
        {error && <p role="alert">{error}</p>}
      </div>
      <footer className="glass-popup-footer">
        <button type="button" className="workrail-control" disabled={busy} onClick={close}>{tr("취소")}</button>
        <button className="workrail-control workrail-primary" disabled={busy || (kind !== 'delete' && !name)}>
          {kind === 'delete' ? title : kind === 'rename' ? tr("저장") : tr("만들기")}
        </button>
      </footer>
    </form>
  </FileDialog>
}
const localSide = {side:'local'} as const

export function FileWorkspace({api, tab, visible, active, connect, choose, footer}: {
  api: FileRailApi; footer?: HTMLElement | null; tab?: ServerTab; visible:boolean; active:boolean; connect(): void; choose(): void
}) {
  const [ratio, setRatio] = useState(50)
  const [focused, setFocused] = useState<'local'|'remote'>('local')
  const [edit, setEdit] = useState<Edit>()
  const [busy, setBusy] = useState(false)
  const working = useRef(false)
  const [notice, setNotice] = useState('')
  const remoteSide = useMemo(() => ({side:'remote', tabId:tab?.id ?? ''}) as const, [tab?.id])
  const local = useExplorer(api, localSide, true, tab?.profile)
  const remote = useExplorer(api, remoteSide, tab?.state === 'connected', tab?.profile)
  const source = focused === 'remote' ? remote : local
  const target = focused === 'remote' ? local : remote
  const connected = tab?.state === 'connected'
  const canDrag = active && visible && connected && !busy && !edit
  const drop = useFileDrop(local, remote, canDrag)
  const status = connected ? tr("SFTP 연결됨") : tab?.state === 'connecting' ? tr("연결 중") : tr("연결 안 됨")
  const resize = (value:number) => setRatio(Math.max(10,Math.min(90, Math.round(value))))
  function location(explorer: Explorer): FileRailLocation {
    return {...explorer.side,path:explorer.listing!.path}
  }
  function startEdit(kind: Operation, explorer: Explorer) {
    if (!explorer.listing || working.current) return
    setEdit({kind, location:location(explorer), entries:explorer.listing.entries.filter(entry => explorer.selected.includes(entry.name))})
  }
  async function apply(name: string) {
    if (!edit || working.current) return
    const {kind, location, entries} = edit
    const explorer = location.side === 'local' ? local : remote
    const refresh = explorer.afterWrite()
    let removed = 0
    working.current = true
    setBusy(true)
    try {
      if (kind === 'delete') {
        for (const entry of entries) {
          await api.remove(location,entry.name,true)
          removed++
        }
      } else if (kind === 'rename') await api.rename(location, entries[0].name, name)
      else await api.create(location, name, kind)
      setEdit(undefined)
      await refresh()
    } catch (reason) {
      if (removed) {
        setEdit({...edit, entries:entries.slice(removed)})
        await refresh()
      }
      throw reason
    } finally {working.current = false; setBusy(false)}
  }
  async function transfer(from?: Explorer, to?: Explorer, confirmed?: FileDrop) {
    const origin = confirmed?.source ?? (from?.listing && location(from))
    const names = confirmed?.entries.map(entry => entry.name) ?? from?.selected ?? []
    const destination = confirmed?.destination ?? (to?.listing && location(to))
    if (working.current || (!confirmed && (from?.loading || to?.loading)) || (from && (!origin || !names.length)) || (to && !destination)) return
    working.current = true
    setBusy(true)
    setNotice('')
    const refresh = to?.afterWrite(destination?.path)
    try {
      if (origin && destination) await api.transfer(origin,names,destination)
      else if (origin) await api.copy(origin,names)
      else if (destination) await api.paste(destination)
      setNotice(to ? tr("붙여넣기를 마쳤습니다.") : tr("{0}개 항목을 복사했습니다.", names.length))
    } catch (reason) {setNotice(errorMessage(reason))}
    finally {
      await refresh?.()
      working.current = false
      setBusy(false)
    }
  }
  const pane = (explorer: Explorer, label: string, placeholder?: React.ReactNode) => <ExplorerPane explorer={explorer} title={label}
    startDrag={canDrag ? (event, name) => drop.start(event,explorer,name) : undefined}
    placeholder={placeholder} active={active && visible} busy={busy} edit={kind => startEdit(kind,explorer)} copy={() => void transfer(explorer)}
    paste={() => void transfer(undefined,explorer)} focus={() => setFocused(explorer.side.side)}/>
  const selection = source.listing?.entries.filter(entry => source.selected.includes(entry.name)) ?? []
  const files = selection.filter(entry => entry.kind === 'file')
  const selectedSize = files.length ? files.reduce<number | null>((sum, entry) =>
    sum === null || entry.size === null ? null : sum + entry.size, 0) : null
  const TransferIcon = focused === 'local' ? Upload : Download
  return <div className="fr-session" {...drop.events} role={tab ? 'tabpanel' : undefined} id={tab ? 'fr-panel-' + tab.id : undefined} hidden={!visible} aria-labelledby={tab ? 'fr-tab-' + tab.id : undefined}>
    <div className="fr-transfer">
      <button type="button" className="fr-primary" disabled={busy || source.loading || target.loading || !selection.length || !source.listing || !target.listing || !connected}
        onClick={() => void transfer(source,target)}><TransferIcon/>{focused === 'local' ? tr("업로드") : tr("다운로드")}</button>
    </div>
    <div className="fr-panes" style={{'--fr-ratio':ratio + '%'} as CSSProperties}>
      {pane(local,tr("내 컴퓨터"))}
      <div className="pane-divider fr-grip" role="separator" aria-label={tr("로컬과 서버 영역 크기")} aria-orientation="vertical"
        aria-valuemin={10} aria-valuemax={90} aria-valuenow={ratio} tabIndex={0}
        onDoubleClick={() => setRatio(50)} onPointerDown={event => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={event => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
          const bounds = event.currentTarget.parentElement!.getBoundingClientRect()
          if (bounds.width > 0) resize((event.clientX - bounds.left) * 100 / bounds.width)
        }}
        onKeyDown={event => {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault()
            resize(ratio + (event.key === 'ArrowRight' ? 5 : -5))
          }
        }}/>
      {pane(remote,tab?.profile.name ?? tr("서버"),connected ? undefined : <div className="fr-offline">
        <Server aria-hidden="true"/>
        <strong>{tab ? tab.profile.name : tr("서버 선택")}</strong>
        {tab && <code>{tab.profile.username}@{tab.profile.host}:{tab.profile.port}</code>}
        {tab?.error && <p role="alert">{tab.error}</p>}
        {tab?.state === 'connecting' ? <span role="status">{tr("연결 중")}</span>
          : <button type="button" className="workrail-control" onClick={tab ? connect : choose}>{tab ? tr("다시 연결") : tr("서버 선택")}</button>}
      </div>)}
    </div>
    {visible && footer && createPortal(<div className="planrail-status fr-status">
      <i aria-hidden="true" className="fr-dot" data-state={tab?.state}/><span className="fr-connection" title={[status,tab?.profile.name].filter(Boolean).join(' · ')}>{status}{tab ? ' · ' + tab.profile.name : ''}</span>
      <span role="status" className="fr-notice">{busy ? tr("작업 중…") : notice}</span>
      {!!selection.length && <span>{tr("{0}개 선택",selection.length)} · {fileSize(selectedSize)}</span>}
    </div>,footer)}
    {drop.pending && canDrag && <FileDropDialog drop={drop.pending} server={tab!.profile.name} close={drop.cancel} confirm={() => {
      const confirmed = drop.pending!
      drop.cancel()
      const upload = confirmed.source.side === 'local'
      void transfer(upload ? local : remote, upload ? remote : local, confirmed)
    }}/>}
    {edit && active && visible && <NameDialog edit={edit} busy={busy} close={() => setEdit(undefined)} apply={apply}/>}
  </div>
}
