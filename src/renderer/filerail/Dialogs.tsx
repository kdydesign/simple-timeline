import {useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode} from 'react'
import {FolderOpen, Server} from 'lucide-react'
import {serverLoginAddress} from './server-address'
import {tr} from '../../shared/locale'
import {hostError, portError} from '../../shared/termrail-endpoint'
import type {FileRailConflict, FileRailDecision, FileRailProfile, FileRailProfileInput} from '../../shared/filerail'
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
    const anchor = document.activeElement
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

export function ServerDialog({profile, close, save}: {
  profile?: FileRailProfile; close(): void; save(input: FileRailProfileInput, password?: string): Promise<void>
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const data = new FormData(event.currentTarget)
    const field = (name: string) => String(data.get(name) ?? '').trim()
    const connect = ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value === 'connect'
    const password = String(data.get('password') ?? '')
    const invalid = hostError(field('host')) || portError(field('port')) || (!field('name') || !field('username') ? tr("이름과 사용자 이름을 입력하세요.") : '') ||
      (connect && !password ? tr("이번 연결에 사용할 비밀번호를 입력하세요.") : '')
    if (invalid) {setError(invalid); return}
    setBusy(true)
    setError('')
    try {
      const input = {name:field('name'), host:field('host'), port:Number(field('port')), username:field('username'),
        ...(field('localStart') && {localStart:field('localStart')}), ...(field('remoteStart') && {remoteStart:field('remoteStart')})}
      await save(input, connect ? password : undefined)
    } catch (reason) {setError(errorMessage(reason)); setBusy(false)}
  }
  return <FileDialog title={profile ? tr("서버 수정") : tr("서버 추가")} close={close} busy={busy}>
    <form className="glass-popup-form" onSubmit={submit} autoComplete="off">
      <div className="glass-popup-body">
        <label>{tr("서버 이름")}<input name="name" defaultValue={profile?.name} required maxLength={60} placeholder={tr("예: QA 장비")}/></label>
        <div className="termrail-endpoint">
          <label>{tr("호스트")}<input name="host" defaultValue={profile?.host} required placeholder="qa.example.test" spellCheck={false}/></label>
          <label>{tr("포트")}<input name="port" type="number" min={1} max={65535} defaultValue={profile?.port ?? 22} required/></label>
        </div>
        <label>{tr("사용자 이름")}<input name="username" defaultValue={profile?.username} required spellCheck={false}/></label>
        {!profile && <>
          <label>{tr("비밀번호")}<input name="password" type="password" aria-describedby="fr-password-hint"/></label>
          <small id="fr-password-hint">{tr("사용자 이름은 저장합니다. 비밀번호는 접속할 때마다 입력합니다.")}</small>
        </>}
        <details open={Boolean(profile?.localStart || profile?.remoteStart)}><summary><span>{tr("시작 폴더 지정")}</span> <small>{tr("선택")}</small></summary>
          <label>{tr("내 컴퓨터")}<input name="localStart" defaultValue={profile?.localStart} placeholder={tr("기본값: 내 홈 폴더")} spellCheck={false}/></label>
          <label>{tr("서버")}<input name="remoteStart" defaultValue={profile?.remoteStart} placeholder={tr("기본값: SFTP 로그인 폴더")} spellCheck={false}/></label>
        </details>
        {error && <p role="alert">{error}</p>}
      </div>
      <footer className="glass-popup-footer">
        <button className="workrail-control" type="button" onClick={close} disabled={busy}>{tr("취소")}</button>
        <button className={profile ? "workrail-control workrail-primary" : "workrail-control"} type="submit" disabled={busy}>{tr("저장")}</button>
        {!profile && <button className="workrail-control workrail-primary" type="submit" value="connect" disabled={busy}>{tr("저장 후 연결")}</button>}
      </footer>
    </form>
  </FileDialog>
}

export function DialogTarget({id, server, label, path}: {id:string; server?:boolean; label:string; path:string}) {
  const Icon = server ? Server : FolderOpen
  return <p id={id} className="fr-dialog-target">
    <Icon aria-hidden="true"/><span>{label}</span>{' '}<code>{path}</code>
  </p>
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
  async function decide(decision: FileRailDecision) {
    if (busy) return
    setBusy(true)
    try {await resolve(decision)} catch (reason) {setError(errorMessage(reason)); setBusy(false)}
  }
  const skip = () => {void decide({action:'skip'})}
  return <FileDialog title={tr("같은 이름의 항목이 있습니다.")} close={skip} busy={busy}>
    <form className="glass-popup-form" onSubmit={event => {event.preventDefault(); void decide({action:'rename', name})}}>
      <div className="glass-popup-body">
        <div className="fr-conflict-path"><small>{tr("원본")}</small><code>{conflict.sourcePath}</code></div>
        <div className="fr-conflict-path"><small>{tr("대상")}</small><code>{conflict.destination}</code></div>
        {rename && <label>{tr("새 이름")}<input value={name} required autoFocus onChange={event => setName(event.target.value)}/></label>}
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
