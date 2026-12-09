import {useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent} from 'react'
import {Plus, Server, X} from 'lucide-react'
import {tr} from '../../shared/locale'
import type {FileRailProfile, FileRailProfileInput} from '../../shared/filerail'
import {TooltipProvider} from '../components/ui/tooltip'
import {errorMessage, LoginDialog} from './Dialogs'
import {FileWorkspace, type ServerTab} from './FileWorkspace'
import FileRailConflicts from './FileRailConflicts'
import {ServerDialog} from './ServerDialog'
import {DeleteServerDialog, SavedServerPane} from './SavedServerPane'
import './filerail.css'

type Dialog = 'add' | {edit:FileRailProfile} | {login:FileRailProfile} | {remove:FileRailProfile}
export default function FileRail({active = true, sharedConflicts = false}: {active?:boolean; sharedConflicts?:boolean}) {
  const api = window.fileRail
  const [footer, setFooter] = useState<HTMLElement | null>(null)
  const [transferTools, setTransferTools] = useState<HTMLDivElement | null>(null)
  const [profiles, setProfiles] = useState<FileRailProfile[]>()
  const [tabs, setTabs] = useState<ServerTab[]>([])
  const [selected, setSelected] = useState('')
  const [dialog, setDialog] = useState<Dialog>()
  const [showServers, setShowServers] = useState(true)
  const [error, setError] = useState('')
  const open = useRef(new Set<string>())
  const tabList = useRef<HTMLDivElement>(null)
  const followTab = useRef(false)
  const focusAfterMutation = useRef('')
  const current = tabs.find(tab => tab.id === selected) ?? tabs[0]
  const selectedTab = showServers || !current ? 'servers' : current.id
  useLayoutEffect(() => {
    if (!active || !followTab.current) return
    followTab.current = false
    const target = tabList.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (target) {
      target.focus({preventScroll:true})
      target.parentElement?.scrollIntoView?.({block:'nearest',inline:'nearest'})
    }
  }, [active, selectedTab, dialog, tabs.length])
  useLayoutEffect(() => {
    if (!active || dialog || !focusAfterMutation.current) return
    document.getElementById(focusAfterMutation.current)?.focus()
    focusAfterMutation.current = ''
  }, [active, dialog])
  useEffect(() => {
    if (!api) return
    let mounted = true
    void api.profiles().then(saved => {
      if (mounted) setProfiles(existing => [...saved,...(existing ?? []).filter(item => !saved.some(profile => profile.id === item.id))])
    }).catch(reason => {
      if (mounted) {setError(errorMessage(reason)); setProfiles(existing => existing ?? [])}
    })
    const offDisconnected = api.onDisconnected(id => setTabs(items => items.map(tab => tab.id === id
      ? {...tab,state:'disconnected',error:tr("SFTP 연결이 끊어졌습니다.")} : tab)))
    const ids = open.current
    return () => {
      mounted = false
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
    followTab.current = true
    setSelected(id)
    setShowServers(false)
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
    if (existing && existing.state !== 'disconnected') {
      followTab.current = true
      selectTab(existing.id)
    } else {
      setDialog({login:profile})
    }
  }
  function selectTab(id:string) {
    setShowServers(id === 'servers')
    if (id !== 'servers') setSelected(id)
  }
  function tabKey(event: KeyboardEvent<HTMLDivElement>) {
    const button = (event.target as HTMLElement).closest<HTMLElement>('[role="tab"]')
    if (!button) return
    const ids = ['servers', ...tabs.map(tab => tab.id)]
    const index = ids.indexOf(button.id.slice('fr-tab-'.length))
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? ids.length - 1
      : event.key === 'ArrowRight' ? (index + 1) % ids.length
      : event.key === 'ArrowLeft' ? (index + ids.length - 1) % ids.length : undefined
    if (next === undefined) return
    event.preventDefault()
    if (next !== index) {
      followTab.current = true
      selectTab(ids[next])
    }
  }
  async function save(input:FileRailProfileInput, password?:string) {
    if (typeof dialog === 'object' && 'edit' in dialog) {
      const profile = await api!.updateProfile(dialog.edit.id, input)
      setProfiles(items => items?.map(item => item.id === profile.id ? profile : item))
      // Only the label changes on an open session. Its endpoint stays bound until the next login.
      setTabs(items => items.map(tab => tab.profile.id === profile.id
        ? {...tab, profile:{...tab.profile, name:profile.name}} : tab))
      setDialog(undefined)
      return
    }
    const profile = await api!.saveProfile(input)
    setProfiles(items => [...(items ?? []), profile])
    if (password !== undefined) void connect(profile,password)
    else {
      focusAfterMutation.current = 'fr-connect-' + profile.id
      setShowServers(true)
      setDialog(undefined)
    }
  }
  async function remove(profile:FileRailProfile) {
    await api!.deleteProfile(profile.id)
    const list = profiles ?? []
    const index = list.findIndex(item => item.id === profile.id)
    const neighbor = list[index + 1] ?? list[index - 1]
    focusAfterMutation.current = neighbor ? 'fr-connect-' + neighbor.id : 'fr-empty-add'
    setProfiles(items => items?.filter(item => item.id !== profile.id))
    setDialog(undefined)
  }
  async function close(tab:ServerTab) {
    try {
      await api!.disconnect(tab.id)
      followTab.current = active && Boolean(tabList.current?.contains(document.activeElement))
      open.current.delete(tab.id)
      setTabs(items => items.filter(item => item.id !== tab.id))
      setSelected(current => current === tab.id ? '' : current)
    } catch (reason) {setError(errorMessage(reason))}
  }
  const serverPane = <SavedServerPane profiles={profiles} connect={choose} add={() => setDialog('add')}
    edit={profile => setDialog({edit:profile})} remove={profile => setDialog({remove:profile})}/>
  return <TooltipProvider><main className="filerail" aria-label="FileRail">
    <div className="fr-board">
      <header className="fr-strip">
        <div ref={tabList} className="fr-tabs" role="tablist" aria-label={tr("서버 탭")} onKeyDown={tabKey}>
          <div className="fr-tab" data-selected={selectedTab === 'servers'}>
            <button type="button" role="tab" id="fr-tab-servers" aria-controls="fr-panel-servers" aria-selected={selectedTab === 'servers'}
              tabIndex={selectedTab === 'servers' ? 0 : -1} onClick={() => selectTab('servers')}>
              <Server aria-hidden="true"/><span>{tr("서버 목록")}</span>
            </button>
          </div>
          <div className="fr-session-tabs">
            {tabs.map(tab => <div key={tab.id} className="fr-tab" data-selected={tab.id === selectedTab}>
              <button type="button" role="tab" id={'fr-tab-' + tab.id} aria-controls={'fr-panel-' + tab.id}
                aria-selected={tab.id === selectedTab} tabIndex={tab.id === selectedTab ? 0 : -1}
                onClick={() => selectTab(tab.id)}><i className="fr-dot" data-state={tab.state}/><span>{tab.profile.name}</span></button>
              <button type="button" className="fr-close" aria-label={tr("{0} 탭 닫기",tab.profile.name)} onClick={() => void close(tab)}><X/></button>
            </div>)}
          </div>
        </div>
        <div className="fr-transfer" ref={setTransferTools}/>
        <button type="button" className="fr-add-server" onClick={() => setDialog('add')}><Plus aria-hidden="true"/>{tr("서버 추가")}</button>
      </header>
      {tabs.length ? tabs.map(tab => {
        const visible = tab.id === current?.id
        const profile = profiles?.find(item => item.id === tab.profile.id)
        return <FileWorkspace transferTools={transferTools} footer={footer} key={tab.id} api={api} tab={tab} visible={visible} active={active}
          serverPane={visible ? serverPane : undefined} showServers={visible && showServers}
          connect={profile ? () => setDialog({login:profile}) : undefined}/>
      }) : <FileWorkspace transferTools={transferTools} footer={footer} api={api} visible active={active} serverPane={serverPane} showServers/>}
      {error && <div className="fr-global-error" role="alert">{error}
        <button type="button" aria-label={tr("닫기")} onClick={() => setError('')}><X/></button>
      </div>}
    </div>
    <footer className="filerail-footer" ref={setFooter}/>
    {active && (dialog === 'add' || (typeof dialog === 'object' && 'edit' in dialog)) &&
      <ServerDialog profile={dialog === 'add' ? undefined : dialog.edit} close={() => setDialog(undefined)} save={save}/>}
    {active && typeof dialog === 'object' && 'login' in dialog && <LoginDialog profile={dialog.login}
      close={() => setDialog(undefined)} connect={password => void connect(dialog.login,password)}/>}
    {active && typeof dialog === 'object' && 'remove' in dialog && <DeleteServerDialog profile={dialog.remove}
      close={() => setDialog(undefined)} remove={() => remove(dialog.remove)}/>}
    {!sharedConflicts && <FileRailConflicts active={active}/>}
  </main></TooltipProvider>
}
