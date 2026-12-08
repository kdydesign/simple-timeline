import {useEffect, useRef, useState, type DragEvent} from 'react'
import type {FileRailEntry, FileRailLocation} from '../../shared/filerail'
import {tr} from '../../shared/locale'
import {FileDialog} from './Dialogs'
import type {Explorer} from './useExplorer'
import './file-drop.css'

const dragType = 'application/x-workrail-filerail'
type DragSource = {source:FileRailLocation; entries:FileRailEntry[]}
export type FileDrop = DragSource & {destination:FileRailLocation}

export function useFileDrop(local: Explorer, remote: Explorer, enabled: boolean) {
  const dragged = useRef<(DragSource & {token:string}) | undefined>(undefined)
  const highlighted = useRef<HTMLElement | undefined>(undefined)
  const [pending, setPending] = useState<FileDrop>()

  function highlight(node?: HTMLElement) {
    if (highlighted.current === node) return
    highlighted.current?.removeAttribute('data-fr-drop-active')
    node?.setAttribute('data-fr-drop-active', '')
    highlighted.current = node
  }
  function end() {
    dragged.current = undefined
    highlight()
  }
  useEffect(() => {
    if (!enabled) {
      end()
      setPending(undefined)
    }
  }, [enabled])

  function start(event: DragEvent, explorer: Explorer, name: string) {
    end()
    if (!enabled || !explorer.listing || explorer.loading) {
      event.preventDefault()
      return
    }
    const names = explorer.selected.includes(name) ? [...explorer.selected] : [name]
    if (!explorer.selected.includes(name)) explorer.select(names)
    const selected = new Set(names)
    const entries = explorer.listing.entries.filter(entry => selected.has(entry.name))
    const token = crypto.randomUUID()
    dragged.current = {token, entries, source:{...explorer.side,path:explorer.listing.path}}
    event.dataTransfer.effectAllowed = 'copy'
    event.dataTransfer.setData(dragType, token)
  }

  function target(event: DragEvent) {
    if (!enabled || !dragged.current || !event.dataTransfer.types.includes(dragType)) return
    const node = (event.target as Element).closest<HTMLElement>('[data-fr-drop-path], [role="option"]')
    const path = node?.dataset.frDropPath
    if (!node || !path) return
    const pane = node.closest<HTMLElement>('[data-fr-side]')?.dataset.frSide
    const explorer = pane === 'local' ? local : pane === 'remote' ? remote : undefined
    if (!explorer?.listing || explorer.loading || explorer.side.side === dragged.current.source.side) return
    return {node, destination:{...explorer.side,path}}
  }

  return {
    pending, cancel:() => setPending(undefined), start,
    events:{
      onDragEnd:end,
      onDragLeave(event: DragEvent) {
        if (!(event.relatedTarget instanceof Node) || !highlighted.current?.contains(event.relatedTarget)) highlight()
      },
      onDragOver(event: DragEvent) {
        const over = target(event)
        highlight(over?.node)
        if (over) {
          event.preventDefault()
          event.dataTransfer.dropEffect = 'copy'
        }
      },
      onDrop(event: DragEvent) {
        const over = target(event)
        const from = dragged.current
        end()
        if (!over || !from || event.dataTransfer.getData(dragType) !== from.token) return
        event.preventDefault()
        setPending({source:from.source, entries:from.entries, destination:over.destination})
      }
    }
  }
}

export function FileDropDialog({drop, server, close, confirm}: {
  drop:FileDrop; server:string; close():void; confirm():void
}) {
  const upload = drop.source.side === 'local'
  const computer = tr("내 컴퓨터")
  return <FileDialog title={upload ? tr("업로드 확인") : tr("다운로드 확인")} close={close}>
    <div className="glass-popup-body">
      <p>{tr("{0}개 항목", drop.entries.length)}</p>
      <div className="fr-conflict-path"><small>{tr("보낼 항목 · {0}", upload ? computer : server)}</small>
        <ul className="fr-drop-paths">{drop.entries.map(entry => <li key={entry.path}><code>{entry.path}</code></li>)}</ul>
      </div>
      <div className="fr-conflict-path"><small>{tr("받는 폴더 · {0}", upload ? server : computer)}</small><code>{drop.destination.path}</code></div>
    </div>
    <footer className="glass-popup-footer">
      <button type="button" className="workrail-control" onClick={close}>{tr("취소")}</button>
      <button type="button" className="workrail-control workrail-primary" onClick={confirm}>{upload ? tr("업로드") : tr("다운로드")}</button>
    </footer>
  </FileDialog>
}
