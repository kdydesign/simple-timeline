import { tr } from '../../shared/locale'
import {useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent} from 'react'
import {createPortal} from 'react-dom'
import {Plus, Save, Trash2} from 'lucide-react'
import {libraryKey, readLibrary, type Library, type Profile, type Tab} from './layout'
import {profileDragType, tabDragType, TerminalTree} from './TerminalTree'
import {CommandMenu, type CommandMenuState} from '../components/CommandMenu'
import {WorkspaceDialog, type Editor} from './WorkspaceControls'
import {WorkTabDialog, type WorkTabAction} from './WorkTabDialog'
import {LibrarySplit} from './LibrarySplit'
import {useWorkspace} from './useWorkspace'
import type {TermRailEndpoint} from '../../shared/termrail-ssh'
import './termrail.css'

function load() {
  try {return {library: readLibrary(localStorage.getItem(libraryKey)), error: ''}}
  catch {return {library: {profiles: [], layouts: []} as Library, error: tr("저장된 서버와 레이아웃을 읽을 수 없습니다.")}}
}

type DeviceTarget = {requestId: string; name: string; host: string; port: number}

function sameEndpoint(left: TermRailEndpoint, right: TermRailEndpoint) {
  if (left.port !== right.port) return false
  // A scoped IPv6 address includes a local interface name, which can be case-sensitive.
  return left.host.includes('%') ? left.host === right.host : left.host.toLowerCase() === right.host.toLowerCase()
}

export function TermRail({active, deviceTarget, onDeviceOpened}: {
  active: boolean; deviceTarget?: DeviceTarget | null; onDeviceOpened?: () => void
}) {
  const [initial] = useState(load)
  const [library, setLibrary] = useState(initial.library)
  const [notice, report] = useState(initial.error)
  const [menu, setMenu] = useState<CommandMenuState | null>(null)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [tabAction, setTabAction] = useState<WorkTabAction | null>(null)
  const draggedTab = useRef<string | null>(null)
  const saveLayoutButton = useRef<HTMLButtonElement>(null)
  const focusTabList = useRef(false)
  const addTab = useRef<HTMLButtonElement>(null)
  const lastDeviceRequest = useRef<string | null>(null)
  const desk = useWorkspace(library.profiles, report)
  const {tabs, selected, windows} = desk.workspace
  const current = tabs.find(t => t.id === selected)
  useEffect(() => {
    if (initial.error) return
    const savedIds = initial.library.profiles.flatMap(profile => profile.startup ? [profile.startup.id] : [])
    void window.termRailSsh?.recoverStartup(savedIds).catch(() => report(tr("이전 편집 창의 시작 파일을 정리할 수 없습니다.")))
  }, [initial])
  useEffect(() => {if (!active) {
    setMenu(open => open?.anchor.ownerDocument === document ? null : open)
    setEditor(null)
    setTabAction(open => open?.anchor.ownerDocument === document ? null : open)
  }}, [active])
  useEffect(() => {
    if (!active || !deviceTarget || lastDeviceRequest.current === deviceTarget.requestId) return
    lastDeviceRequest.current = deviceTarget.requestId
    onDeviceOpened?.()
    if (initial.error) {report(initial.error); return}
    const {name, host, port} = deviceTarget
    const matches = (profile: Profile) => sameEndpoint(profile, deviceTarget)
    const choices = library.profiles.filter(matches)
    const anchor = addTab.current!
    setMenu(null)
    setEditor(null)
    setTabAction(null)
    if (choices.length > 1) {
      const rect = anchor.getBoundingClientRect()
      setMenu({anchor, label: name + tr("에 연결할 서버 선택"), x:rect.left, y:rect.bottom,
        items:choices.map(profile => [profile.name, () => desk.connect(profile)])})
    } else if (choices.length) desk.connect(choices[0])
    else {
      const pending = desk.temporaryProfiles().find(profile => matches(profile) && profile.name === name)
      desk.connect(pending ?? {id:crypto.randomUUID(), name, host, port}, true)
    }
  }, [active, deviceTarget, onDeviceOpened, initial.error, library.profiles, desk])
  useLayoutEffect(() => {
    if (!focusTabList.current) return
    focusTabList.current = false
    const target = selected ? document.getElementById('tab-' + selected) : addTab.current
    target?.focus()
  }, [tabs, selected])
  function closeTabs(ids: string[], anchor: HTMLElement) {
    const main = anchor.ownerDocument === document
    const local = main ? tabs : windows.filter(w => w.mount.ownerDocument === anchor.ownerDocument).map(w => w.tab)
    if (main) focusTabList.current = true
    for (const tab of local) if (ids.includes(tab.id)) desk.closeTab(tab.id)
  }
  function requestClose(targets: Tab[], anchor: HTMLElement) {
    const ids = targets.map(tab => tab.id)
    const count = targets.reduce((sum, tab) => sum + desk.liveCount(tab), 0)
    if (count) setTabAction({kind:'close', ids, count, anchor})
    else closeTabs(ids, anchor)
  }
  function persist(next: Library) {
    if (initial.error) throw Error(initial.error)
    try {localStorage.setItem(libraryKey, JSON.stringify(next))}
    catch {throw Error(tr("서버와 레이아웃을 저장할 수 없습니다."))}
    setLibrary(next)
    const retained = new Set(next.profiles.map(profile => profile.startup?.id))
    for (const profile of library.profiles) {
      if (profile.startup && !retained.has(profile.startup.id))
        void window.termRailSsh?.discardStartup(profile.startup.id).catch(() => report(tr("기존 시작 파일을 삭제할 수 없습니다.")))
    }
  }
  function saveProfile(profile: Profile, connect: boolean) {
    const existing = library.profiles.some(p => p.id === profile.id)
    persist({...library, profiles: existing ? library.profiles.map(p => p.id === profile.id ? profile : p) : [...library.profiles, profile]})
    if (!existing && !library.profiles.some(p => sameEndpoint(p, profile))) {
      const matches = desk.temporaryProfiles().filter(p => sameEndpoint(p, profile))
      desk.bindProfiles(new Map(matches.map(p => [p.id, profile])))
    }
    if (connect) desk.connect(profile)
  }
  function saveLayout(name: string, registrations: Profile[]) {
    const profiles = [...library.profiles, ...registrations]
    const saved = {name, layout: desk.snapshot(profiles)}
    const exists = library.layouts.some(l => l.name === name)
    persist({profiles, layouts: exists ? library.layouts.map(l => l.name === name ? saved : l) : [...library.layouts, saved]})
    desk.bindProfiles(new Map(registrations.map(p => [p.id, p])))
  }
  function requestLayout(saved: Library['layouts'][number], anchor: HTMLElement) {
    if (tabs.length || windows.length) setTabAction({kind:'openLayout', saved, anchor})
    else {report(''); desk.replace(saved.layout)}
  }
  function popup(event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>, items: CommandMenuState['items']) {
    event.preventDefault()
    const anchor = event.currentTarget
    const rect = anchor.getBoundingClientRect()
    const pointer = event.type === 'contextmenu' && 'clientX' in event && (event.clientX || event.clientY)
    setMenu({anchor, x: pointer ? event.clientX : rect.left, y: pointer ? event.clientY : rect.bottom, items})
  }
  function context(items: (anchor: HTMLElement) => CommandMenuState['items']) {
    return {
      onContextMenu: (event: MouseEvent<HTMLElement>) => popup(event, items(event.currentTarget)),
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))
          popup(event, items(event.currentTarget))
      },
    }
  }
  function stage(tab: Tab | undefined, visible: boolean) {
    return <TerminalTree node={tab?.tree ?? null} stage={{profiles: library.profiles, active: visible, focused: tab?.focused ?? null,
      errors: desk.errors, onEnded: desk.sessionEnded,
      onFocus: session => tab && desk.focus(tab.id, session),
      onClose: (path, session) => tab && desk.closePane(tab.id, path, session),
      onResize: (path, ratio) => tab && desk.resize(tab.id, path, ratio),
      acceptsTab: () => !!tab && !!draggedTab.current && draggedTab.current !== tab.id,
      onTabDrop: (path, source, session, side) => {
        if (tab && draggedTab.current === source) desk.moveTab(source, tab.id, path, session, side)
        draggedTab.current = null
      },
      onDrop: (path, profileId, side) => desk.drop(tab?.id ?? null, path, profileId, side)}}/>
  }
  function workTab(tab: Tab, index: number, local: Tab[], floating = false) {
    const title = desk.title(tab)
    const commands = context(anchor => {
      const items: CommandMenuState['items'] = floating ? [] : [
        [tr("별도 창으로 열기"), () => desk.detach(tab.id)],
        [tr("작업 이름 변경…"), () => setTabAction({kind:'rename', id:tab.id, name:tab.workName, anchor})],
        [tr("전체 작업 배치 저장…"), () => setEditor({kind:'layout', name:title, anchor})],
      ]
      return [...items, [tr("작업 탭 닫기"), () => requestClose([tab], anchor)], [tr("전체 닫기"), () => requestClose(local, anchor)]]
    })
    const chosen = floating || tab.id === selected
    return <div role="presentation" className="termrail-work-tab" key={tab.id} data-selected={chosen}>
      <button type="button" role="tab" aria-selected={chosen} aria-controls={'stage-' + tab.id}
        draggable onDragStart={event => {
          draggedTab.current = tab.id
          event.dataTransfer.setData(tabDragType, tab.id)
          event.dataTransfer.effectAllowed = 'move'
        }} onDragEnd={() => {draggedTab.current = null}}
        onDragOver={event => {
          if (!floating && draggedTab.current && draggedTab.current !== tab.id && event.dataTransfer.types.includes(tabDragType))
            desk.selected(tab.id)
        }}
        id={'tab-' + tab.id} tabIndex={chosen ? 0 : -1}
        onClick={() => {if (!floating) desk.selected(tab.id)}} {...commands} onKeyDown={event => {
          if (!floating && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
            event.preventDefault()
            const next = local[(index + (event.key === 'ArrowRight' ? 1 : local.length - 1)) % local.length]
            if (next.id !== selected) {focusTabList.current = true; desk.selected(next.id)}
          } else commands.onKeyDown(event)
        }}>{title}</button>
      <button type="button" className="termrail-close-tab" aria-label={tr("{0} 작업 탭 닫기", title)}
        onClick={event => requestClose([tab], event.currentTarget)}>×</button>
    </div>
  }
  function tabOverlays(doc: Document) {
    return <>
      {menu?.anchor.ownerDocument === doc && menu.anchor.isConnected && <CommandMenu menu={menu} dismiss={() => setMenu(null)}/>}
      {tabAction?.anchor.ownerDocument === doc && tabAction.anchor.isConnected &&
        <WorkTabDialog action={tabAction} counts={{tabs:tabs.length, windows:windows.length,
          sessions:[...tabs, ...windows.map(entry => entry.tab)].reduce((count, tab) => count + desk.liveCount(tab), 0)}}
          dismiss={() => setTabAction(null)} apply={name => {
          setTabAction(null)
          if (tabAction.kind === 'close') closeTabs(tabAction.ids, tabAction.anchor)
          else if (tabAction.kind === 'rename') {desk.rename(tabAction.id, name); tabAction.anchor.focus()}
          else if (tabAction.kind === 'openLayout') {report(''); desk.replace(tabAction.saved.layout); tabAction.anchor.focus()}
          else {
            try {
              persist({...library, layouts:library.layouts.filter(saved => saved.name !== tabAction.saved.name)})
              saveLayoutButton.current?.focus()
            } catch (error) {report(error instanceof Error ? error.message : tr("저장할 수 없습니다.")); tabAction.anchor.focus()}
          }
        }}/>}
    </>
  }
  return <>
    <section aria-label="TermRail" inert={!active} className="termrail">
      <LibrarySplit servers={<>
        <div className="termrail-side-head">{tr("서버")}<button type="button" aria-label={tr("서버 추가")} onClick={e => setEditor({kind: 'add', anchor: e.currentTarget})}><Plus size={13} aria-hidden="true"/><span>{tr("추가")}</span></button></div>
        <div className="termrail-servers">{library.profiles.map(profile => {
          const commands = context(anchor => [
            [tr("서버 수정…"), () => setEditor({kind: 'edit', profile, anchor})],
            [tr("서버 삭제…"), () => setEditor({kind: 'delete', profile, anchor})],
          ])
          return <button key={profile.id} type="button" title={profile.name} draggable {...commands}
            onDoubleClick={() => desk.connect(profile)} onKeyDown={e => {
              if (e.key === 'Enter') {e.preventDefault(); desk.connect(profile)}
              else commands.onKeyDown(e)
            }} onDragStart={e => {
              e.dataTransfer.setData(profileDragType, profile.id)
              e.dataTransfer.effectAllowed = 'copy'
            }}>{profile.name}</button>
        })}</div>
      </>} layouts={<>
        <div className="termrail-side-head termrail-layout-title">{tr("레이아웃")}<button ref={saveLayoutButton} aria-label={tr("레이아웃 저장")} type="button"
          onClick={e => setEditor({kind: 'layout', name: current ? desk.title(current) : '', anchor: e.currentTarget})}><Save size={13} aria-hidden="true"/><span>{tr("저장")}</span></button></div>
        <div className="termrail-layouts">{library.layouts.map(saved => {
          const remove = (anchor: HTMLElement) => setTabAction({kind:'deleteLayout', saved, anchor})
          const commands = context(anchor => [[tr("레이아웃 삭제…"), () => remove(anchor)]])
          return <div className="termrail-layout-row" key={saved.name}>
            <button type="button" title={saved.name} {...commands} onDoubleClick={e => requestLayout(saved, e.currentTarget)}
              onKeyDown={e => {
                if (e.key === 'Enter') {e.preventDefault(); if (!e.repeat) requestLayout(saved, e.currentTarget)}
                else commands.onKeyDown(e)
              }}>{saved.name}</button>
            <button type="button" className="termrail-delete-layout" aria-label={tr("‘{0}’ 레이아웃 삭제", saved.name)}
              title={tr("레이아웃 삭제")} onClick={e => remove(e.currentTarget)}><Trash2 size={12} aria-hidden="true"/></button>
          </div>
        })}</div>
      </>}/>
      <div className="termrail-work">
        <div className="termrail-tabs">
          <div role="tablist" aria-label={tr("작업 탭")}>{tabs.map((tab, index) => workTab(tab, index, tabs))}</div>
          <button type="button" ref={addTab} className="termrail-add-tab" aria-label={tr("서버 선택")} aria-haspopup="menu" onClick={e => {
            const anchor = e.currentTarget
            popup(e, [[tr("새 터미널…"), () => setEditor({kind: 'connect', anchor})],
              ...library.profiles.map((p): [string, () => void] => [p.name, () => desk.connect(p)])])
          }}>＋</button>
        </div>
        {!current && <div className="termrail-stage">{stage(undefined, active)}</div>}
        {tabs.map(tab => <div role="tabpanel" id={'stage-' + tab.id} aria-labelledby={'tab-' + tab.id} key={tab.id}
          className="termrail-stage" hidden={tab !== current}>{stage(tab, active && tab === current)}</div>)}
      </div>
      {notice && <div role="alert" className="termrail-notice">{notice}<button type="button" aria-label={tr("안내 닫기")} onClick={() => report('')}>×</button></div>}
      {active && tabOverlays(document)}
      {editor && active && <WorkspaceDialog report={report} editor={editor} profiles={library.profiles} close={() => setEditor(null)}
        saveProfile={saveProfile} saveLayout={saveLayout} temporaryProfiles={editor.kind === 'layout' ? desk.temporaryProfiles() : undefined}
        removeProfile={profile => persist({...library, profiles: library.profiles.filter(p => p.id !== profile.id)})}/>}
    </section>
    {windows.map(entry => createPortal(<>
      <div className="termrail-tabs"><div role="tablist" aria-label={tr("작업 탭")}>{workTab(entry.tab, 0, [entry.tab], true)}</div></div>
      <div role="tabpanel" className="termrail-stage" id={'stage-' + entry.tab.id} aria-labelledby={'tab-' + entry.tab.id}>
        {stage(entry.tab, true)}
      </div>
      {tabOverlays(entry.mount.ownerDocument)}
    </>, entry.mount, entry.tab.id))}
  </>
}
