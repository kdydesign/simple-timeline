import {Unplug} from 'lucide-react'
import {useEffect, useEffectEvent, useMemo, useRef, useState, type DragEvent, type KeyboardEvent} from 'react'
import {createPortal} from 'react-dom'
import type {FileRailApi, FileRailProfile} from '../../shared/filerail'
import {tr} from '../../shared/locale'
import {Select} from '../components/Select'
import {HomeWidgetHeading} from '../workrail/HomeWidget'
import {errorMessage, LoginDialog} from './Dialogs'
import {ExplorerPane} from './ExplorerPane'
import {NameDialog, type ServerTab} from './FileWorkspace'
import {FileTransferProgress, useFileTransferProgress} from './FileTransferProgress'
import {deleteEntries, type FileDeletion} from './deleteEntries'
import {useExplorer} from './useExplorer'
import './filerail.css'
import './home-file.css'

export default function HomeFileRail({host}: {host: HTMLDivElement | null}) {
  const api = window.fileRail
  return api ? <Widget api={api} host={host}/> : null
}

// Keep the session and transfer alive when switching tools or hiding the menu.
function Widget({api, host}: {api:FileRailApi; host: HTMLDivElement | null}) {
  const [tab, setTab] = useState<ServerTab>()
  const [profiles, setProfiles] = useState<FileRailProfile[]>([])
  const [login, setLogin] = useState<FileRailProfile>()
  const [deletion, setDeletion] = useState<FileDeletion>()
  const [message, setMessage] = useState('')
  const [working, setWorking] = useState(false)
  const [over, setOver] = useState(false)
  const [disconnecting, setDisconnecting] = useState(false)
  const pendingDisconnect = useRef('')
  const busy = useRef(false)
  const session = useRef('')
  const progress = useFileTransferProgress(api, tab?.id)
  const side = useMemo(() => ({side:'remote', tabId:tab?.id ?? ''}) as const, [tab?.id])
  const remote = useExplorer(api, side, tab?.state === 'connected', tab?.profile)
  const refreshWhenShown = useEffectEvent(() => {
    if (tab?.state === 'connected' && remote.listing && !busy.current && !pendingDisconnect.current && !remote.loading) {
      void remote.load(remote.listing.path)
    }
  })
  useEffect(() => {
    if (!host) {
      setProfiles([])
      setLogin(undefined)
      setDeletion(current => current?.progress ? current : undefined)
      setOver(false)
      return
    }
    refreshWhenShown()
    let current = true
    void api.profiles().then(items => {if (current) setProfiles(items)})
      .catch(reason => {if (current) setMessage(errorMessage(reason))})
    return () => {current = false}
  }, [api, host])
  useEffect(() => {
    const off = api.onDisconnected(id => setTab(current => current?.id === id
      ? {...current, state:'disconnected', error:tr('SFTP 연결이 끊어졌습니다.')} : current))
    return () => {
      off()
      if (session.current) void api.disconnect(session.current).catch(() => {})
      session.current = ''
    }
  }, [api])

  async function connect(profile:FileRailProfile, password:string) {
    if (busy.current || pendingDisconnect.current) return
    const previous = session.current
    const id = crypto.randomUUID()
    session.current = id
    setTab({id, profile, state:'connecting'})
    setLogin(undefined)
    setMessage('')
    try {
      if (previous) {
        try {await api.disconnect(previous)}
        catch (reason) {
          if (session.current === id) {
            session.current = previous
            setTab(tab)
            setMessage(errorMessage(reason))
          }
          return
        }
      }
      if (session.current !== id) return
      await api.connect(id, profile.id, password)
      setTab(current => current?.id === id && current.state === 'connecting' ? {...current, state:'connected'} : current)
    } catch (reason) {
      setTab(current => current?.id === id ? {...current, state:'disconnected', error:errorMessage(reason)} : current)
    }
  }
  async function closeSession(id:string) {
    try {
      await api.disconnect(id)
      if (session.current === id) {
        session.current = ''
        setTab(undefined)
        setDeletion(undefined)
      }
    } catch (reason) {
      if (session.current === id) setMessage(errorMessage(reason))
    } finally {
      pendingDisconnect.current = ''
      setDisconnecting(false)
    }
  }
  function requestDisconnect() {
    const id = session.current
    if (!id || pendingDisconnect.current) return
    pendingDisconnect.current = id
    setDisconnecting(true)
    setOver(false)
    setMessage('')
    if (!busy.current) void closeSession(id)
  }

  const ready = !!remote.listing && !remote.loading && !login && !deletion && !disconnecting && tab?.state === 'connected'
  async function finishWrite(refresh:() => Promise<void>) {
    busy.current = false
    setWorking(false)
    if (pendingDisconnect.current) await closeSession(pendingDisconnect.current)
    else await refresh()
  }
  async function upload(files?:File[]) {
    if (!ready || !remote.listing || busy.current || pendingDisconnect.current || files?.length === 0) return
    const destination = {...side, path:remote.listing.path}
    const refresh = remote.afterWrite()
    busy.current = true
    setWorking(true)
    setMessage('')
    try {
      if (files) await api.dropFiles(destination, files, tab.id)
      else await api.paste(destination, tab.id)
    } catch (reason) {setMessage(errorMessage(reason))}
    finally {await finishWrite(refresh)}
  }
  function pasteShortcut(event:KeyboardEvent<HTMLElement>) {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'v') return
    const target = event.target
    if (!(target instanceof HTMLElement) || target.closest('dialog, input, textarea, select, [contenteditable]') ||
      !target.closest('.fr-tree, .fr-entries')) return
    event.preventDefault()
    event.stopPropagation()
    void upload()
  }
  function startDelete() {
    if (!ready || !remote.listing || busy.current || pendingDisconnect.current) return
    const entries = remote.listing.entries.filter(entry => remote.selected.includes(entry.name))
    if (entries.length) setDeletion({kind:'delete', location:{...side,path:remote.listing.path},entries})
  }
  async function remove() {
    if (!deletion || busy.current || remote.loading || pendingDisconnect.current) return
    const refresh = remote.afterWrite()
    busy.current = true
    setWorking(true)
    if (await deleteEntries(api, deletion, setDeletion, () => finishWrite(refresh))) setDeletion(undefined)
  }
  function dragOver(event:DragEvent) {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = ready && !working ? 'copy' : 'none'
    setOver(ready && !working)
  }

  const savedProfile = profiles.find(profile => profile.id === tab?.profile.id)
  const currentProfile = savedProfile ?? (tab?.state !== 'disconnected' ? tab?.profile : undefined)
  if (!host) return null
  const selectedProfile = login ?? currentProfile
  const options = [
    {value:'no-server', label:profiles.length ? tr('서버 선택') : tr('등록된 서버가 없습니다.'), disabled:true},
    ...(currentProfile && !savedProfile ? [{value:`server:${currentProfile.id}`, label:currentProfile.name, disabled:true}] : []),
    ...profiles.map(profile => ({value:`server:${profile.id}`, label:profile.name})),
  ]
  return createPortal(<section className="workrail-surface workrail-widget workrail-file-widget" aria-labelledby="workrail-file-heading"
    data-drop-active={over || undefined} onDragOver={dragOver} onKeyDown={pasteShortcut}
    onDragLeave={event => {if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setOver(false)}}
    onDrop={event => {
      event.preventDefault()
      event.stopPropagation()
      setOver(false)
      void upload(Array.from(event.dataTransfer.files))
    }}>
    <HomeWidgetHeading tool="filerail" id="workrail-file-heading">
      <div className="fr-home-connection">
        <div className="fr-home-server-picker">
          {/* The native select retains the original intrinsic size for this font, locale and set of servers. */}
          <select disabled aria-hidden="true" tabIndex={-1}>
            {options.map(option => <option key={option.value}>{option.label}</option>)}
          </select>
          <Select compact escapeClipping label={tr('등록된 서버 선택')} options={options} value={selectedProfile ? `server:${selectedProfile.id}` : 'no-server'}
            disabled={working || disconnecting || tab?.state === 'connecting' || !profiles.length}
            onChange={id => setLogin(profiles.find(profile => `server:${profile.id}` === id))}/>
        </div>
        {tab?.state === 'connected' && <button type="button" className="workrail-link" disabled={disconnecting}
          onClick={requestDisconnect}><Unplug size={12} aria-hidden="true"/>{tr('연결 해제')}</button>}
      </div>
    </HomeWidgetHeading>
    {!tab && <p className="workrail-muted">{profiles.length ? tr('서버를 선택하면 폴더와 파일을 표시합니다.') : tr('FileRail에서 ‘서버 추가’를 선택하세요.')}</p>}
    {tab?.state === 'connecting' && <p className="workrail-muted" role="status">{tr('연결 중')}</p>}
    {tab?.state === 'disconnected' && <div className="fr-home-recovery"><p role="alert">{tab.error}</p>
      {savedProfile && <button type="button" className="workrail-control" disabled={working || disconnecting} onClick={() => setLogin(savedProfile)}>{tr('다시 연결')}</button>}</div>}
    {tab?.state === 'connected' && <><ExplorerPane explorer={remote} compact active title={tab.profile.name} busy={working || disconnecting}
      edit={startDelete} copy={() => {}} paste={() => void upload()} focus={() => {}}/>
      {remote.error && !remote.listing && <button type="button" className="workrail-control" onClick={() => void remote.load({home:true})}>{tr('홈 폴더')}</button>}</>}
    {progress && <FileTransferProgress progress={progress} compact/>}
    {working && disconnecting && <p className="workrail-muted" role="status">{tr('작업이 끝나면 연결을 해제합니다.')}</p>}
    {working && !disconnecting && !progress && <p className="workrail-muted" role="status">{tr('작업 중…')}</p>}
    {message && <p className="fr-error" role="alert">{message}</p>}
    {login && <LoginDialog profile={login}
      close={() => setLogin(undefined)} connect={password => void connect(login, password)}/>}
    {deletion && <NameDialog edit={deletion} busy={working || remote.loading} close={() => setDeletion(undefined)} apply={remove}/>}
  </section>, host)
}
