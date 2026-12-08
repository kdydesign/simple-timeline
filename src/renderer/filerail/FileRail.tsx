import {useEffect, useRef, useState} from 'react'
import {ChevronDown, Plus, Server, X} from 'lucide-react'
import {tr} from '../../shared/locale'
import type {FileRailConflict, FileRailProfile, FileRailProfileInput} from '../../shared/filerail'
import {TooltipProvider} from '../components/ui/tooltip'
import {ConflictDialog, errorMessage, FileDialog, LoginDialog, ServerDialog} from './Dialogs'
import {FileWorkspace, type ServerTab} from './FileWorkspace'
import './filerail.css'

type Dialog = 'add' | 'choose' | {login:FileRailProfile}
export default function FileRail({active = true}: {active?:boolean}) {
  const api = window.fileRail
  const [profiles, setProfiles] = useState<FileRailProfile[]>([])
  const [tabs, setTabs] = useState<ServerTab[]>([])
  const [selected, setSelected] = useState('')
  const [dialog, setDialog] = useState<Dialog>()
  const [error, setError] = useState('')
  const [conflicts, setConflicts] = useState<FileRailConflict[]>([])
  const open = useRef(new Set<string>())
  useEffect(() => {
    if (!api) return
    let mounted = true
    void api.profiles().then(saved => {
      if (mounted) setProfiles(existing => [...saved,...existing.filter(item => !saved.some(profile => profile.id === item.id))])
    }).catch(reason => {if (mounted) setError(errorMessage(reason))})
    const offConflict = api.onConflict(conflict => setConflicts(items => [...items, conflict]))
    const offClosed = api.onConflictClosed(id => setConflicts(items => items.filter(item => item.id !== id)))
    const offDisconnected = api.onDisconnected(id => setTabs(items => items.map(tab => tab.id === id
      ? {...tab,state:'disconnected',error:tr("SFTP 연결이 끊어졌습니다.")} : tab)))
    const ids = open.current
    return () => {
      mounted = false
      offConflict()
      offClosed()
      offDisconnected()
      for (const id of ids) void api.disconnect(id).catch(() => {})
      ids.clear()
    }
  }, [api])
  if (!api) return <p className="fr-empty" role="alert">{tr("파일 탐색기를 열 수 없습니다.")}</p>

  async function connect(profile:FileRailProfile, password:string) {
    const existing = tabs.find(item => item.profile.id === profile.id)
    const id = existing?.id ?? crypto.randomUUID()
    open.current.add(id)
    const pending: ServerTab = {id, profile, state:'connecting'}
    setTabs(items => existing ? items.map(tab => tab.id === id ? pending : tab) : [...items,pending])
    setSelected(id)
    setDialog(undefined)
    try {
      await api!.connect(id,profile.id,password)
      setTabs(items => items.map(tab => tab.id === id && tab.state === 'connecting' ? {...tab,state:'connected'} : tab))
    } catch (reason) {
      setTabs(items => items.map(tab => tab.id === id ? {...tab,state:'disconnected',error:errorMessage(reason)} : tab))
    }
  }
  function choose(profile: FileRailProfile) {
    const existing = tabs.find(tab => tab.profile.id === profile.id)
    if (existing) setSelected(existing.id)
    setDialog(existing && existing.state !== 'disconnected' ? undefined : {login:profile})
  }
  async function save(input:FileRailProfileInput, password?:string) {
    const profile = await api!.saveProfile(input)
    setProfiles(items => [...items,profile])
    if (password !== undefined) void connect(profile,password)
    else setDialog('choose')
  }
  async function close(tab:ServerTab) {
    try {
      await api!.disconnect(tab.id)
      open.current.delete(tab.id)
      setTabs(items => items.filter(item => item.id !== tab.id))
      setSelected(current => current === tab.id ? '' : current)
    } catch (reason) {setError(errorMessage(reason))}
  }
  const current = tabs.find(tab => tab.id === selected) ?? tabs[0]
  const conflict = conflicts[0]
  return <TooltipProvider><main className="filerail" aria-label="FileRail">
    <div className="fr-board">
      <header className="fr-strip">
        <div className="fr-tabs" role="tablist" aria-label={tr("서버 탭")}>
          {tabs.map((tab,index) => <div key={tab.id} className="fr-tab" data-selected={tab.id === current?.id}>
            <button type="button" role="tab" id={'fr-tab-' + tab.id} aria-controls={'fr-panel-' + tab.id} aria-selected={tab.id === current?.id} tabIndex={tab.id === current?.id ? 0 : -1}
              onClick={() => setSelected(tab.id)} onKeyDown={event => {
                if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
                event.preventDefault()
                const next = (index + tabs.length + (event.key === 'ArrowRight' ? 1 : -1)) % tabs.length
                setSelected(tabs[next].id)
                event.currentTarget.closest('[role="tablist"]')?.querySelectorAll<HTMLElement>('[role="tab"]')[next].focus()
              }}><i className="fr-dot" data-state={tab.state}/>{tab.profile.name}</button>
            <button type="button" className="fr-close" aria-label={tr("{0} 탭 닫기",tab.profile.name)} onClick={() => void close(tab)}><X/></button>
          </div>)}
        </div>
        <button type="button" className="fr-picker" aria-label={tr("등록된 서버 선택")} onClick={() => setDialog('choose')}><ChevronDown/></button>
        <button type="button" className="fr-add" onClick={() => setDialog('add')}><Plus/>{tr("서버 추가")}</button>
      </header>
      {tabs.length ? tabs.map(tab => <FileWorkspace key={tab.id} api={api} tab={tab} visible={tab.id === current?.id} active={active}
        connect={() => setDialog({login:tab.profile})} choose={() => setDialog('choose')}/>)
        : <FileWorkspace key="local" api={api} visible active={active} connect={() => setDialog('choose')} choose={() => setDialog('choose')}/>}
      {error && <div className="fr-global-error" role="alert">{error}
        <button type="button" aria-label={tr("닫기")} onClick={() => setError('')}><X/></button>
      </div>}
    </div>
    {active && dialog === 'add' && <ServerDialog close={() => setDialog(undefined)} save={save}/>}
    {active && dialog === 'choose' && <FileDialog title={tr("서버 선택")} close={() => setDialog(undefined)}>
      <div className="glass-popup-body">
        {!profiles.length && <p>{tr("등록된 서버가 없습니다.")}</p>}
        {profiles.map(profile => <button type="button" className="fr-profile" key={profile.id} onClick={() => choose(profile)}>
          <Server/><span><b>{profile.name}</b><code>{profile.username}@{profile.host}:{profile.port}</code></span>
        </button>)}
      </div>
      <footer className="glass-popup-footer">
        <button type="button" className="workrail-control" onClick={() => setDialog(undefined)}>{tr("닫기")}</button>
        <button type="button" className="workrail-control workrail-primary" onClick={() => setDialog('add')}>{tr("서버 추가")}</button>
      </footer>
    </FileDialog>}
    {active && typeof dialog === 'object' && <LoginDialog description={dialog.login.name + ' · ' + dialog.login.username + '@' + dialog.login.host + ':' + dialog.login.port}
      close={() => setDialog(undefined)} connect={password => void connect(dialog.login,password)}/>}
    {active && conflict && <ConflictDialog key={conflict.id} conflict={conflict} resolve={async decision => {
      await api.resolveConflict(conflict.id,decision)
      setConflicts(items => items.filter(item => item.id !== conflict.id))
    }}/>}
  </main></TooltipProvider>
}
