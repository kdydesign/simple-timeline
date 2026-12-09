import {useEffect, useLayoutEffect, useRef, useState} from 'react'
import {DropdownMenu} from 'radix-ui'
import {Pencil, Plus, Server, X} from 'lucide-react'
import {serverLoginAddress} from './server-address'
import {tr} from '../../shared/locale'
import type {FileRailProfile, FileRailProfileInput} from '../../shared/filerail'
import {TooltipProvider} from '../components/ui/tooltip'
import {errorMessage, LoginDialog, ServerDialog} from './Dialogs'
import {FileWorkspace, type ServerTab} from './FileWorkspace'
import FileRailConflicts from './FileRailConflicts'
import {SavedServerPane} from './SavedServerPane'
import './filerail.css'

type Dialog = 'add' | {edit:FileRailProfile} | {login:FileRailProfile}
export default function FileRail({active = true, sharedConflicts = false}: {active?:boolean; sharedConflicts?:boolean}) {
  const api = window.fileRail
  const [footer, setFooter] = useState<HTMLElement | null>(null)
  const [transferTools, setTransferTools] = useState<HTMLDivElement | null>(null)
  const [profiles, setProfiles] = useState<FileRailProfile[]>()
  const [tabs, setTabs] = useState<ServerTab[]>([])
  const [selected, setSelected] = useState('')
  const [dialog, setDialog] = useState<Dialog>()
  const [menuOpen, setMenuOpen] = useState(false)
  const [error, setError] = useState('')
  const open = useRef(new Set<string>())
  const picker = useRef<HTMLButtonElement>(null)
  const tabList = useRef<HTMLDivElement>(null)
  const followTab = useRef(false)
  const savedRow = useRef<string | null>(null)
  const menuAction = useRef(false)
  const current = tabs.find(tab => tab.id === selected) ?? tabs[0]
  useLayoutEffect(() => {
    if (!active || !followTab.current) return
    followTab.current = false
    const target = tabList.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (target) {
      target.focus({preventScroll:true})
      target.parentElement?.scrollIntoView?.({block:'nearest',inline:'nearest'})
    } else picker.current?.focus()
  }, [active, current?.id, dialog, tabs.length])
  useLayoutEffect(() => {
    if (!active || dialog || !savedRow.current) return
    document.getElementById('fr-connect-' + savedRow.current)?.focus()
    savedRow.current = null
  }, [active, dialog])
  useEffect(() => {if (!active) setMenuOpen(false)}, [active])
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
      setSelected(existing.id)
      const target = document.getElementById('fr-tab-' + existing.id)
      target?.focus({preventScroll:true})
      target?.parentElement?.scrollIntoView?.({block:'nearest',inline:'nearest'})
    } else {
      setDialog({login:profile})
    }
  }
  function selectMenu(action: () => void) {
    menuAction.current = true
    picker.current?.focus()
    action()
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
      if (!tabs.length) savedRow.current = profile.id
      setDialog(undefined)
      setMenuOpen(tabs.length > 0)
    }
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
  return <TooltipProvider><main className="filerail" aria-label="FileRail">
    <div className="fr-board">
      <header className="fr-strip">
        <div ref={tabList} className="fr-tabs" role="tablist" aria-label={tr("서버 탭")}>
          {tabs.map((tab,index) => <div key={tab.id} className="fr-tab" data-selected={tab.id === current?.id}>
            <button type="button" role="tab" id={'fr-tab-' + tab.id} aria-controls={'fr-panel-' + tab.id} aria-selected={tab.id === current?.id} tabIndex={tab.id === current?.id ? 0 : -1}
              onClick={() => setSelected(tab.id)} onKeyDown={event => {
                const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
                  : event.key === 'ArrowRight' ? (index + 1) % tabs.length
                  : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length : undefined
                if (next === undefined) return
                event.preventDefault()
                followTab.current = true
                setSelected(tabs[next].id)
              }}><i className="fr-dot" data-state={tab.state}/><span>{tab.profile.name}</span></button>
            <button type="button" className="fr-close" aria-label={tr("{0} 탭 닫기",tab.profile.name)} onClick={() => void close(tab)}><X/></button>
          </div>)}
        </div>
        <div className="fr-transfer" ref={setTransferTools}/>
        <DropdownMenu.Root modal={false} open={active && menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenu.Trigger asChild>
            <button ref={picker} type="button" className="fr-picker" disabled={!profiles?.length}><Server aria-hidden="true"/>{tr("서버 선택")}</button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content aria-label={tr("서버 선택")} className="fr-server-menu" align="end" sideOffset={3} collisionPadding={5}
              onCloseAutoFocus={event => {
                if (menuAction.current) event.preventDefault()
                menuAction.current = false
              }}>
              {profiles?.map(profile => <div key={profile.id} className="fr-server-row">
                <DropdownMenu.Item onSelect={() => selectMenu(() => choose(profile))}>
                  <span><b>{profile.name}</b><code>{serverLoginAddress(profile)}</code></span>
                </DropdownMenu.Item>
                <DropdownMenu.Item aria-label={tr("{0} 편집",profile.name)} onSelect={() => selectMenu(() => setDialog({edit:profile}))}>
                  <Pencil aria-hidden="true"/>{tr("편집")}
                </DropdownMenu.Item>
              </div>)}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
        <button type="button" className="fr-add-server" onClick={() => setDialog('add')}><Plus aria-hidden="true"/>{tr("서버 추가")}</button>
      </header>
      {tabs.length ? tabs.map(tab => <FileWorkspace transferTools={transferTools} footer={footer} key={tab.id} api={api} tab={tab} visible={tab.id === current?.id} active={active}
        connect={() => setDialog({login:profiles?.find(item => item.id === tab.profile.id) ?? tab.profile})}/>)
        : <FileWorkspace transferTools={transferTools} footer={footer} key="local" api={api} visible active={active} serverPane={<SavedServerPane profiles={profiles} connect={choose} add={() => setDialog('add')}/>}/>}
      {error && <div className="fr-global-error" role="alert">{error}
        <button type="button" aria-label={tr("닫기")} onClick={() => setError('')}><X/></button>
      </div>}
    </div>
    <footer className="filerail-footer" ref={setFooter}/>
    {active && (dialog === 'add' || (typeof dialog === 'object' && 'edit' in dialog)) &&
      <ServerDialog profile={dialog === 'add' ? undefined : dialog.edit} close={() => setDialog(undefined)} save={save}/>}
    {active && typeof dialog === 'object' && 'login' in dialog && <LoginDialog profile={dialog.login}
      close={() => setDialog(undefined)} connect={password => void connect(dialog.login,password)}/>}
    {!sharedConflicts && <FileRailConflicts active={active}/>}
  </main></TooltipProvider>
}
