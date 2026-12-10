import {useId, useLayoutEffect, useRef, useState, type ReactNode} from 'react'
import {FolderOpen, Server} from 'lucide-react'
import {serverLoginAddress} from './server-address'
import {tr} from '../../shared/locale'
import type {FileRailConflict, FileRailDecision, FileRailEntry, FileRailProfile, FileRailServerIdentity} from '../../shared/filerail'
import {IconButton} from '../components/Icon'
import '../termrail/termrail.css'
import '../termrail/workspace-dialog.css'
import './dialog-context.css'

export function errorMessage(reason: unknown) {
  return reason instanceof Error ? reason.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : String(reason)
}

export function FileDialog({title, close, children, busy = false}: {
  title: string; close(): void; children: ReactNode; busy?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const focused = document.activeElement
    const selectOwner = focused?.closest<HTMLElement>('[data-select-owner]')?.dataset.selectOwner
    const anchor = selectOwner ? document.getElementById(selectOwner) : focused
    const dialog = ref.current!
    dialog.showModal()
    const focus = dialog.querySelector<HTMLElement>('[data-focus], input, select') ?? dialog.querySelector<HTMLElement>('.glass-popup-footer button')
    focus?.focus()
    if (focus instanceof HTMLInputElement && focus.type === 'text') focus.select()
    return () => {
      dialog.close()
      if (anchor instanceof HTMLElement && anchor.isConnected) anchor.focus()
    }
  }, [])
  return <dialog ref={ref} aria-label={title} data-standard-dialog
    className="glass-popup termrail-dialog termrail-workspace-dialog filerail-dialog"
    onCancel={event => {event.preventDefault(); if (!busy) close()}}>
    <div className="glass-popup-heading">
      <h2 className="glass-popup-title">{title}</h2>
      <IconButton label={tr("닫기")} icon="close" onClick={close} disabled={busy}/>
    </div>
    {children}
  </dialog>
}

type DialogTargetProps = {id?:string; server?:boolean; endpoint?:FileRailServerIdentity; label:string} &
  ({path:string; entries?:never} | {path?:never; entries:FileRailEntry[]})

export function DialogTarget({id, server, endpoint, label, path, entries}: DialogTargetProps) {
  const Icon = server ? Server : FolderOpen
  return <div id={id} className="fr-dialog-target">
    <div className="fr-target-heading"><Icon aria-hidden="true"/>{label}</div>
    {endpoint && <div className="fr-target-server"><strong>{endpoint.name}</strong>{' '}<bdi>{serverLoginAddress(endpoint)}</bdi></div>}
    {entries ? <ul className="fr-target-entries">{entries.map(entry => <li key={entry.path}>
      <strong>{entry.name}</strong>{' '}<code>{entry.path}</code>
    </li>)}</ul> : <code>{path}</code>}
  </div>
}

export function LoginDialog({profile, close, connect}: {
  profile: FileRailProfile; close(): void; connect(password: string): void
}) {
  const targetId = useId()
  return <FileDialog title={tr("서버 연결")} close={close}>
    <form className="glass-popup-form" autoComplete="off" onSubmit={event => {
      event.preventDefault()
      connect(String(new FormData(event.currentTarget).get('password')))
    }}>
      <div className="glass-popup-body">
        <DialogTarget id={targetId} server label={profile.name} path={serverLoginAddress(profile)}/>
        <label>{tr("비밀번호")}<input type="password" name="password" aria-describedby={targetId} required/></label>
      </div>
      <footer className="glass-popup-footer">
        <button type="button" className="workrail-control" onClick={close}>{tr("취소")}</button>
        <button className="workrail-control workrail-primary">{tr("연결")}</button>
      </footer>
    </form>
  </FileDialog>
}

export function ConflictDialog({conflict, resolve}: {
  conflict: FileRailConflict; resolve(decision: FileRailDecision): Promise<void>
}) {
  const [rename, setRename] = useState(false)
  const [name, setName] = useState(conflict.name)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const sourceRemote = conflict.sourceSide === 'remote'
  const destinationRemote = conflict.destinationSide === 'remote'
  const title = sourceRemote === destinationRemote ? tr("복사 중 이름 충돌")
    : destinationRemote ? tr("업로드 중 이름 충돌") : tr("다운로드 중 이름 충돌")
  const contextId = useId()
  async function decide(decision: FileRailDecision) {
    if (busy) return
    setBusy(true)
    try {await resolve(decision)} catch (reason) {setError(errorMessage(reason)); setBusy(false)}
  }
  const skip = () => {void decide({action:'skip'})}
  return <FileDialog title={title} close={skip} busy={busy}>
    <form className="glass-popup-form" onSubmit={event => {
      event.preventDefault()
      if (rename && name && name !== conflict.name) void decide({action:'rename', name})
    }}>
      <div className="glass-popup-body">
        <strong className="fr-conflict-name">{conflict.name}</strong>
        <div className="fr-transfer-context" id={contextId}>
          <DialogTarget server={sourceRemote} endpoint={conflict.sourceServer} label={tr("원본 · {0}", sourceRemote ? tr("원격 서버") : tr("내 컴퓨터"))} path={conflict.sourcePath}/>
          <DialogTarget server={destinationRemote} endpoint={conflict.destinationServer} label={tr("대상 · {0}", destinationRemote ? tr("원격 서버") : tr("내 컴퓨터"))} path={conflict.destination}/>
        </div>
        {rename && <label>{tr("새 이름")}<input value={name} required autoFocus aria-describedby={contextId} onChange={event => setName(event.target.value)}/></label>}
        {error && <p role="alert">{error}</p>}
      </div>
      <footer className="glass-popup-footer">
        <button type="button" className="workrail-control" onClick={skip} disabled={busy}>{tr("건너뛰기")}</button>
        {conflict.canOverwrite && !rename && <button type="button" className="workrail-control" disabled={busy} onClick={() => void decide({action:'overwrite'})}>{tr("덮어쓰기")}</button>}
        {rename ? <button className="workrail-control workrail-primary" disabled={busy || !name || name === conflict.name}>{tr("복사")}</button>
          : <button type="button" className="workrail-control" disabled={busy} onClick={() => setRename(true)}>{tr("다른 이름으로 복사")}</button>}
      </footer>
    </form>
  </FileDialog>
}
