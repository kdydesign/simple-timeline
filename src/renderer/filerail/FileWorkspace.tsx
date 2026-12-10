import {useId, useMemo, useRef, useState, type CSSProperties, type FormEvent} from 'react'
import {createPortal} from 'react-dom'
import {Download, Server, Upload} from 'lucide-react'
import type {FileRailApi, FileRailEntry, FileRailLocation, FileRailProfile} from '../../shared/filerail'
import {getLocale, tr} from '../../shared/locale'
import {renameAction} from '../../shared/locales/filerail-dialogs'
import {DialogTarget, errorMessage, FileDialog} from './Dialogs'
import {FileDropDialog, useFileDrop, type FileDrop} from './FileDrop'
import {FileTransferProgress, useFileTransferProgress} from './FileTransferProgress'
import {ExplorerPane, fileSize, type Operation} from './ExplorerPane'
import {useExplorer, type Explorer} from './useExplorer'
import {deleteEntries, type FileDeletion} from './deleteEntries'
import {serverLoginAddress} from './server-address'

export type ServerTab = {id:string; profile:FileRailProfile; state:'connecting'|'connected'|'disconnected'; error?:string}
type Edit = FileDeletion | {kind:Exclude<Operation,'delete'>; location:FileRailLocation; entries:FileRailEntry[]}

export function NameDialog({edit, busy, close, apply}: {edit: Edit; busy: boolean; close(): void; apply(name:string): Promise<void>}) {
  const {kind, location, entries} = edit
  const targetId = useId()
  const [name, setName] = useState(kind === 'rename' ? entries[0].name : '')
  const [error, setError] = useState('')
  const server = location.side === 'remote'
  const progress = kind === 'delete' ? edit.progress : undefined
  const remaining = progress ? entries.slice(progress.completed) : entries
  const serverProgress = server ? progress : undefined
  const current = busy && serverProgress && serverProgress.error === undefined ? remaining[0] : undefined
  const currentLabel = current && tr("삭제 중 · {0}", current.name)
  const errorText = progress?.error ?? error
  const device = server ? tr("원격 서버") : tr("내 컴퓨터")
  const deletion = server ? tr("서버에서 영구 삭제") : tr("휴지통으로 이동")
  const {title, label, action} = {
    directory: {title:tr("새 폴더"), label:tr("폴더 이름"), action:tr("폴더 만들기")},
    file: {title:tr("새 파일"), label:tr("파일 이름"), action:tr("파일 만들기")},
    rename: {title:renameAction[getLocale()], label:tr("새 이름"), action:tr("변경")},
    delete: {title:deletion, label:'', action:deletion},
  }[kind]
  async function submit(event: FormEvent) {
    event.preventDefault()
    try {await apply(name)} catch (reason) {setError(errorMessage(reason))}
  }
  return <FileDialog title={title} close={close} busy={busy}>
    <form className="glass-popup-form" onSubmit={submit}>
      <div className="glass-popup-body">
        {serverProgress && <div className="fr-delete-progress" role="status" aria-atomic="true">
          <span>{tr("삭제 완료 {0}/{1}개", serverProgress.completed, entries.length)}</span>
          {currentLabel && <><span>{currentLabel}</span><progress aria-label={currentLabel}/></>}
        </div>}
        {kind === 'delete' && !serverProgress && <p>{server ? tr("다음 항목을 서버에서 영구 삭제할까요?") : tr("다음 항목을 휴지통으로 이동할까요?")}</p>}
        {kind === 'rename' || kind === 'delete'
          ? <DialogTarget id={targetId} server={server} label={kind === 'rename' ? tr("원본 · {0}", device) : device} entries={remaining}/>
          : <DialogTarget id={targetId} server={server} label={server ? tr("원격 폴더") : tr("로컬 폴더")} path={location.path}/>}
        {kind !== 'delete' && <label>{label}<input value={name} aria-describedby={targetId} onChange={event => setName(event.target.value)} required/></label>}
        {errorText && <p role="alert">{errorText}</p>}
      </div>
      <footer className="glass-popup-footer">
        <button type="button" className="workrail-control" disabled={busy} onClick={close}>{tr("취소")}</button>
        <button className="workrail-control workrail-primary" aria-describedby={kind === 'delete' ? targetId : undefined} disabled={busy || (kind !== 'delete' && !name)}>
          {serverProgress?.error !== undefined ? tr("다시 시도") : action}
        </button>
      </footer>
    </form>
  </FileDialog>
}
const localSide = {side:'local'} as const

export function FileWorkspace({api, tab, visible, active, connect, serverPane, showServers = false, transferTools, footer}: {
  api: FileRailApi; footer?: HTMLElement | null; transferTools: HTMLDivElement | null; visible:boolean; active:boolean
  tab?: ServerTab; connect?(): void; serverPane?: React.ReactNode; showServers?: boolean
}) {
  const workspaceId = tab?.id ?? 'local'
  const progress = useFileTransferProgress(api, workspaceId)
  const [ratio, setRatio] = useState(50)
  const [focused, setFocused] = useState<'local'|'remote'>('local')
  const [edit, setEdit] = useState<Edit>()
  const [busy, setBusy] = useState(false)
  const working = useRef(false)
  const [notice, setNotice] = useState('')
  const remoteSide = useMemo(() => ({side:'remote', tabId:tab?.id ?? ''}) as const, [tab?.id])
  const local = useExplorer(api, localSide, true, tab?.profile)
  const remote = useExplorer(api, remoteSide, tab?.state === 'connected', tab?.profile)
  const remoteFocused = !showServers && focused === 'remote'
  const source = remoteFocused ? remote : local
  const target = remoteFocused ? local : remote
  const connected = tab?.state === 'connected'
  const canDrag = active && visible && !showServers && connected && !busy && !edit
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
    working.current = true
    setBusy(true)
    try {
      if (kind === 'delete') {
        if (await deleteEntries(api, edit, setEdit, refresh)) setEdit(undefined)
        return
      }
      if (kind === 'rename') await api.rename(location, entries[0].name, name)
      else await api.create(location, name, kind)
      setEdit(undefined)
      await refresh()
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
      if (origin && destination) await api.transfer(origin,names,destination,workspaceId)
      else if (origin) await api.copy(origin,names)
      else if (destination) await api.paste(destination,workspaceId)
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
    placeholder={placeholder} active={active && visible && (!showServers || explorer.side.side === 'local')} busy={busy} edit={kind => startEdit(kind,explorer)} copy={() => void transfer(explorer)}
    paste={() => void transfer(undefined,explorer)} focus={() => setFocused(explorer.side.side)}/>
  const selection = source.listing?.entries.filter(entry => source.selected.includes(entry.name)) ?? []
  const files = selection.filter(entry => entry.kind === 'file')
  const selectedSize = files.length ? files.reduce<number | null>((sum, entry) =>
    sum === null || entry.size === null ? null : sum + entry.size, 0) : null
  const TransferIcon = remoteFocused ? Download : Upload
  return <div className="fr-session" {...drop.events} hidden={!visible}>
    {visible && transferTools && createPortal(
      <button type="button" className="fr-primary" disabled={showServers || busy || source.loading || target.loading || !selection.length || !source.listing || !target.listing || !connected}
        onClick={() => void transfer(source,target)}><TransferIcon/>{remoteFocused ? tr("다운로드") : tr("업로드")}</button>, transferTools)}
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
      {tab && <div className="fr-right-panel" role="tabpanel" id={'fr-panel-' + tab.id} aria-labelledby={'fr-tab-' + tab.id} hidden={showServers}>
        {pane(remote,tab.profile.name,connected ? undefined : <div className="fr-offline">
          <Server aria-hidden="true"/>
          <strong>{tab.profile.name}</strong>
          <code>{serverLoginAddress(tab.profile)}</code>
          {tab.error && <p role="alert">{tab.error}</p>}
          {tab.state === 'connecting' ? <span role="status">{tr("연결 중")}</span>
            : connect ? <button type="button" className="workrail-control" onClick={connect}>{tr("다시 연결")}</button>
            : <span>{tr("서버가 목록에서 삭제되었습니다.")}</span>}
        </div>)}
      </div>}
      {serverPane && <div className="fr-right-panel" role="tabpanel" id="fr-panel-servers" aria-labelledby="fr-tab-servers" hidden={!showServers}>
        {showServers && serverPane}
      </div>}
    </div>
    {visible && footer && createPortal(<div className="planrail-status fr-status">
      <i aria-hidden="true" className="fr-dot" data-state={tab?.state}/><span className="fr-connection" title={[status,tab?.profile.name].filter(Boolean).join(' · ')}>{status}{tab ? ' · ' + tab.profile.name : ''}</span>
      {progress ? <FileTransferProgress progress={progress}/> : <span role="status" className="fr-notice">{busy ? tr("작업 중…") : notice}</span>}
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
