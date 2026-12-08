import {createPortal} from 'react-dom'
import {useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent, type ReactNode} from 'react'
import {Archive, ArrowUp, ClipboardPaste, Copy, FileCode, FilePlus, FileText, Folder, FolderPlus, HardDrive, Home, Laptop, Link, Pencil, RefreshCw, Server, Trash2, type LucideIcon} from 'lucide-react'
import {formatLocaleDate, getLocale, tr} from '../../shared/locale'
import type {FileRailEntry} from '../../shared/filerail'
import {Tooltip, TooltipContent, TooltipTrigger} from '../components/ui/tooltip'
import {CommandMenu, type CommandMenuState} from '../components/CommandMenu'
import type {Explorer} from './useExplorer'
import {AddressBar} from './AddressBar'
import {OverflowNameTooltip} from './OverflowNameTooltip'
import {TreeListSplit} from './TreeListSplit'
import {FolderTree} from './FolderTree'

export type Operation = 'file' | 'directory' | 'rename' | 'delete'
export function FileTool({icon: Icon, label, run, disabled = false}: {icon: LucideIcon; label: string; run(): void; disabled?: boolean}) {
  return <Tooltip><TooltipTrigger asChild><button type="button" className="fr-tool" aria-label={label} disabled={disabled} onClick={run}>
    <Icon aria-hidden="true"/>
  </button></TooltipTrigger><TooltipContent side="bottom" className="app-tooltip">{label}</TooltipContent></Tooltip>
}

export function fileSize(bytes: number | null) {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return '—'
  const unit = Math.min(4, Math.floor(Math.log(Math.max(1, bytes)) / Math.log(1024)))
  return (bytes / 1024 ** unit).toLocaleString(getLocale(), {maximumFractionDigits:1}) + ' ' + ['B','KB','MB','GB','TB'][unit]
}
function modifiedDate(value: number | null) {
  if (value === null || !Number.isFinite(new Date(value).getTime())) return '—'
  return formatLocaleDate(value,{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'})
}
function fileIcon(entry: FileRailEntry) {
  if (entry.kind === 'directory') return Folder
  if (entry.kind === 'symlink') return Link
  if (/\.(zip|tgz|gz|7z|tar|xz)$/i.test(entry.name)) return Archive
  if (/\.(json|py|ts|js|sql|sh|xml|html|css)$/i.test(entry.name)) return FileCode
  return FileText
}

export function ExplorerPane({explorer, title, placeholder, edit, copy, paste, busy, focus, active, startDrag, compact = false}: {
  compact?: boolean; explorer: Explorer; title: string; placeholder?: ReactNode; edit(kind: Operation): void
  startDrag?: (event: DragEvent, name: string) => void
  copy(): void; paste(): void; busy: boolean; focus(): void; active: boolean
}) {
  const {side, listing, selected, select, load, loading} = explorer
  const [menu, setMenu] = useState<Pick<CommandMenuState,'anchor'|'x'|'y'>>()
  const anchor = useRef('')
  const listbox = useRef<HTMLDivElement>(null)
  const entries = listing?.entries ?? []
  const disabled = !listing || busy || loading
  function selectEntry(name: string, event: MouseEvent | KeyboardEvent) {
    if (event.shiftKey && entries.some(entry => entry.name === anchor.current)) {
      const start = entries.findIndex(entry => entry.name === anchor.current)
      const end = entries.findIndex(entry => entry.name === name)
      select(entries.slice(Math.min(start,end), Math.max(start,end) + 1).map(entry => entry.name))
    } else {
      select(event.ctrlKey || event.metaKey
        ? selected.includes(name) ? selected.filter(item => item !== name) : [...selected, name]
        : [name])
      anchor.current = name
    }
  }
  function keyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (disabled) return
    const key = event.key.toLowerCase()
    const command = event.ctrlKey || event.metaKey
    if (!compact && command && key === 'v') paste()
    else if (!compact && command && key === 'c' && selected.length) copy()
    else if (command && key === 'a') select(entries.map(entry => entry.name))
    else if (key === 'delete' && selected.length) edit('delete')
    else if (!compact && key === 'f2' && selected.length === 1) edit('rename')
    else if (key === 'enter' && selected.length === 1) {
      const folder = entries.find(entry => entry.name === selected[0] && entry.kind === 'directory')
      if (folder) void load(folder.path)
    } else if ((key === 'arrowup' || key === 'arrowdown') && entries.length) {
      const target = (event.target as HTMLElement).closest<HTMLElement>('[role="option"]')
      const index = entries.findIndex(entry => entry.name === target?.dataset.name)
      const next = Math.max(0, Math.min(entries.length - 1, index + (key === 'arrowdown' ? 1 : -1)))
      selectEntry(entries[next].name, event)
      listbox.current?.querySelectorAll<HTMLElement>('[role="option"]')[next]?.focus()
    } else return
    event.preventDefault()
    event.stopPropagation()
  }
  return <section className="fr-pane" data-fr-side={side.side} aria-label={title} onFocus={focus} onPointerDown={focus}>
    {!compact && <header className="fr-path">
      <strong>{side.side === 'local' ? <Laptop/> : <Server/>}<span>{title}</span></strong>
      {!placeholder && <AddressBar explorer={explorer} busy={busy}/>}
      <div className="fr-tools">
        <FileTool icon={Home} label={tr("홈 폴더")} disabled={!!placeholder || loading || busy} run={() => void load({home:true})}/>
        <FileTool icon={HardDrive} label={tr("루트 폴더")} disabled={disabled} run={() => void load(listing!.root)}/>
        <FileTool icon={ArrowUp} label={tr("상위 폴더")} disabled={disabled || listing?.parent === listing?.path} run={() => void load(listing!.parent)}/>
        <FileTool icon={RefreshCw} label={tr("새로고침")} disabled={!!placeholder || loading || busy} run={() => void load(listing?.path)}/>
        <FileTool icon={FolderPlus} label={tr("새 폴더")} disabled={disabled} run={() => edit('directory')}/>
        <FileTool icon={FilePlus} label={tr("새 파일")} disabled={disabled} run={() => edit('file')}/>
      </div>
    </header>}
    {placeholder ?? <>
      <TreeListSplit tree={<FolderTree explorer={explorer} busy={busy}/>}>
        <div className="fr-list" onKeyDown={keyboard} onContextMenu={event => {
          event.preventDefault()
          if (disabled || compact) return
          const entry = (event.target as HTMLElement).closest<HTMLElement>('[role="option"]')
          if (!entry) select([])
          else if (!selected.includes(entry.dataset.name!)) select([entry.dataset.name!])
          const anchor = entry ?? listbox.current!
          anchor.focus()
          const bounds = anchor.getBoundingClientRect()
          setMenu({anchor, x:event.clientX || bounds.left, y:event.clientY || bounds.top})
        }}>
          <div className="fr-file fr-head"><span>{tr("이름")} ↑</span><span>{tr("크기")}</span><span>{tr("수정 일시")}</span></div>
          <div className="fr-entries" data-fr-drop-path={listing?.path} ref={listbox} role="listbox" tabIndex={0} aria-label={tr("파일 목록")} aria-multiselectable="true" aria-busy={loading}>
            {entries.map(entry => {
              const Icon = fileIcon(entry)
              const modified = modifiedDate(entry.modifiedAt)
              return <OverflowNameTooltip key={entry.name} name={entry.name}><div role="option" data-name={entry.name} data-kind={entry.kind} aria-selected={selected.includes(entry.name)}
                data-fr-drop-path={entry.kind === 'directory' ? entry.path : undefined}
                draggable={!!startDrag && !disabled} onDragStart={event => startDrag?.(event, entry.name)}
                tabIndex={-1} className="fr-file" onClick={event => {event.currentTarget.focus(); selectEntry(entry.name,event)}}
                onDoubleClick={() => {if (!busy && entry.kind === 'directory') void load(entry.path)}}>
                <span className="fr-name"><Icon/><span className="fr-label">{entry.name}</span></span>
                <span>{entry.kind === 'directory' ? '—' : fileSize(entry.size)}</span>
                <Tooltip><TooltipTrigger asChild><span className="fr-modified">{modified}</span></TooltipTrigger>
                  <TooltipContent className="app-tooltip" side="bottom" collisionPadding={8}>{modified}</TooltipContent></Tooltip>
              </div></OverflowNameTooltip>
            })}
            {!entries.length && !loading && listing && <p className="fr-empty">{tr("빈 폴더입니다.")}</p>}
          </div>
        </div>
      </TreeListSplit>
      {!compact && <div className="fr-actions" aria-label={tr("파일 작업")}>
        <FileTool icon={Copy} label={tr("복사")} disabled={disabled || !selected.length} run={copy}/>
        <FileTool icon={ClipboardPaste} label={tr("붙여넣기")} disabled={disabled} run={paste}/>
        <FileTool icon={Pencil} label={tr("이름 변경")} disabled={disabled || selected.length !== 1} run={() => edit('rename')}/>
        <FileTool icon={Trash2} label={tr("삭제")} disabled={disabled || !selected.length} run={() => edit('delete')}/>
        <small>{listing ? tr("{0}개 항목", entries.length) : ''}</small>
      </div>}
      {!compact && active && menu && createPortal(<CommandMenu dismiss={() => setMenu(undefined)} menu={{...menu, items:[
        ...(selected.length ? [[tr("복사"), copy] as [string,() => void]] : []),
        [tr("붙여넣기"), paste],
        ...(selected.length === 1 ? [[tr("이름 변경"), () => edit('rename')] as [string,() => void]] : []),
        ...(selected.length ? [[tr("삭제"), () => edit('delete')] as [string,() => void]] : []),
      ]}}/>, document.body)}
      {explorer.error && <p role="alert" className="fr-error">{explorer.error}</p>}
    </>}
  </section>
}
