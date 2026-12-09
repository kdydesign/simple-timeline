import {useState} from 'react'
import {Link2, Pencil, Plus, Server, Trash2} from 'lucide-react'
import {serverAddress, serverLoginAddress} from './server-address'
import {tr} from '../../shared/locale'
import type {FileRailProfile} from '../../shared/filerail'
import {Tooltip, TooltipContent, TooltipTrigger} from '../components/ui/tooltip'
import {DialogTarget, errorMessage, FileDialog} from './Dialogs'

export function DeleteServerDialog({profile, remove, close}: {
  profile: FileRailProfile; remove(): Promise<void>; close(): void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function confirm() {
    if (busy) return
    setBusy(true)
    setError('')
    try {await remove()} catch (reason) {setError(errorMessage(reason)); setBusy(false)}
  }
  return <FileDialog title={tr("서버 삭제")} close={close} busy={busy}>
    <div className="glass-popup-body">
      <DialogTarget id="fr-delete-target" server label={profile.name} path={serverLoginAddress(profile)}/>
      <p>{tr("저장한 서버를 목록에서 삭제할까요? 열린 연결과 전송은 계속됩니다.")}</p>
      {error && <p role="alert">{error}</p>}
    </div>
    <footer className="glass-popup-footer">
      <button type="button" className="workrail-control" onClick={close} disabled={busy}>{tr("취소")}</button>
      <button type="button" className="workrail-control danger" aria-describedby="fr-delete-target" onClick={() => void confirm()} disabled={busy}>{tr("삭제")}</button>
    </footer>
  </FileDialog>
}

export function SavedServerPane({profiles, connect, edit, remove, add}: {
  profiles?: FileRailProfile[]; connect(profile: FileRailProfile): void
  edit(profile: FileRailProfile): void; remove(profile: FileRailProfile): void; add(): void
}) {
  return <section className="fr-pane fr-saved-servers" aria-label={tr("서버")} aria-busy={!profiles}>
    <header className="fr-path">
      <strong><Server aria-hidden="true"/>{tr("서버 목록")}</strong>
      <small>SFTP</small>
    </header>
    {profiles && (profiles.length ? <ul aria-label={tr("등록된 서버 선택")}>
      {profiles.map(profile => {
        const address = serverAddress(profile)
        const editLabel = tr("{0} 수정",profile.name)
        const deleteLabel = tr("{0} 삭제",profile.name)
        return <li key={profile.id}>
          <span className="fr-server-icon"><Server aria-hidden="true"/></span>
          <div className="fr-server-details" id={'fr-saved-' + profile.id}>
            <strong title={profile.name}>{profile.name}</strong>
            <code title={serverLoginAddress(profile)}>{address}</code>
          </div>
          <div className="fr-server-actions">
            <button type="button" id={'fr-connect-' + profile.id} className="workrail-control" aria-describedby={'fr-saved-' + profile.id}
              onClick={() => connect(profile)}><Link2 aria-hidden="true"/>{tr("연결")}</button>
            <Tooltip><TooltipTrigger asChild>
              <button type="button" className="workrail-control" aria-label={editLabel} onClick={() => edit(profile)}>
                <Pencil aria-hidden="true"/>
              </button>
            </TooltipTrigger><TooltipContent className="app-tooltip">{editLabel}</TooltipContent></Tooltip>
            <Tooltip><TooltipTrigger asChild>
              <button type="button" className="workrail-control" aria-label={deleteLabel} onClick={() => remove(profile)}>
                <Trash2 aria-hidden="true"/>
              </button>
            </TooltipTrigger><TooltipContent className="app-tooltip">{deleteLabel}</TooltipContent></Tooltip>
          </div>
        </li>
      })}
    </ul> : <div className="fr-offline">
      <Server aria-hidden="true"/>
      <strong>{tr("등록된 서버가 없습니다.")}</strong>
      <button type="button" id="fr-empty-add" className="workrail-control workrail-primary" onClick={add}><Plus aria-hidden="true"/>{tr("서버 추가")}</button>
    </div>)}
  </section>
}
