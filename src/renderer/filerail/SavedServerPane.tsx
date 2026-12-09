import {Link2, Plus, Server} from 'lucide-react'
import {serverAddress} from './server-address'
import {tr} from '../../shared/locale'
import type {FileRailProfile} from '../../shared/filerail'

export function SavedServerPane({profiles, connect, add}: {
  profiles?: FileRailProfile[]; connect(profile: FileRailProfile): void; add(): void
}) {
  return <section className="fr-pane fr-saved-servers" aria-label={tr("서버")} aria-busy={!profiles}>
    <header className="fr-path">
      <strong><Server aria-hidden="true"/>{tr("서버")}</strong>
      <small>SFTP</small>
    </header>
    {profiles && (profiles.length ? <ul aria-label={tr("등록된 서버 선택")}>
      {profiles.map(profile => {
        const address = serverAddress(profile)
        return <li key={profile.id}>
          <span className="fr-server-icon"><Server aria-hidden="true"/></span>
          <div className="fr-server-details" id={'fr-saved-' + profile.id}>
            <strong title={profile.name}>{profile.name}</strong>
            <code title={address}>{address}</code>
          </div>
          <button type="button" id={'fr-connect-' + profile.id} className="workrail-control" aria-describedby={'fr-saved-' + profile.id}
            onClick={() => connect(profile)}><Link2 aria-hidden="true"/>{tr("연결")}</button>
        </li>
      })}
    </ul> : <div className="fr-offline">
      <Server aria-hidden="true"/>
      <strong>{tr("등록된 서버가 없습니다.")}</strong>
      <button type="button" className="workrail-control workrail-primary" onClick={add}><Plus aria-hidden="true"/>{tr("서버 추가")}</button>
    </div>)}
  </section>
}
