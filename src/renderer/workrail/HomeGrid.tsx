import {Activity, useCallback, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode} from 'react'
import {CalendarDays, Monitor, Pencil, ScanLine} from 'lucide-react'
import {HomeWidgetEditContext, type HomeWidgetEdit} from './HomeWidgetHeader'
import {tr} from '../../shared/locale'
import {ToolIcon} from './ToolIcon'
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from '../components/ui/select'
import {defaultLayout, layoutKey, limitHeight, limitWidth, readLayout, widgetOrder, widgetTitles,
  type HomeLayout, type WidgetId, type WidgetSize} from './homeLayout'

const defaultShares:Record<WidgetId, number> = {today:65, environment:35, sharing:20, node:20, post:25, device:35, capture:20, file:45}
const primary = (id:WidgetId) => id === 'today' || id === 'environment'
const summary = (id:WidgetId) => !primary(id) && id !== 'file' && id !== 'capture'
const step:Record<string, number> = {ArrowLeft:-1, ArrowRight:1, ArrowUp:-1, ArrowDown:1}

const widgetTools = {sharing:'planrail', node:'node', post:'postrail', device:'devicerail', file:'filerail'} as const
function WidgetOptionIcon({id}: {id:WidgetId}) {
  if (id === 'today') return <CalendarDays size={15} aria-hidden="true"/>
  if (id === 'environment') return <Monitor size={15} aria-hidden="true"/>
  if (id === 'capture') return <ScanLine size={15} aria-hidden="true"/>
  return <ToolIcon tool={widgetTools[id]} size={15}/>
}

function fileRows(preceding: number) {
  return [...Array<string>(preceding).fill('max-content'), 'minmax(var(--home-status-height, 160px), 1fr)'].join(' ')
}

export function HomeGrid({date, widgets, onFileEditChange}: {
  date:ReactNode; widgets:Record<WidgetId, ReactNode>; onFileEditChange?:(edit:HomeWidgetEdit | null) => void
}) {
  const [layout, setLayout] = useState(readLayout)
  const [editing, setEditing] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const [preview, setPreview] = useState<{id:WidgetId; size:WidgetSize} | null>(null)
  const [dragOver, setDragOver] = useState<WidgetId | null>(null)
  const dragged = useRef<WidgetId | null>(null)
  const grid = useRef<HTMLDivElement>(null)
  const available = layout.order.filter(id => widgets[id])
  const visible = available.filter(id => !layout.hidden.includes(id))
  const addable = layout.hidden.filter(id => widgets[id])
  const summaryCount = visible.filter(summary).length
  const topCount = visible.filter(primary).length
  const hasStatus = visible.includes('sharing')
  const hasCapture = visible.includes('capture')
  const hasFile = visible.includes('file')
  const custom = visible.some((id, index) => layout.sizes[id]?.width !== undefined ||
    (index > 0 && widgetOrder.indexOf(id) < widgetOrder.indexOf(visible[index-1]))) || preview?.size.width !== undefined
  useLayoutEffect(() => {
    const element = grid.current
    const status = element?.querySelector('.workrail-sharing-widget')
    if (!element || !status || !hasFile || !hasStatus) return
    const matchHeight = () => element.style.setProperty('--home-status-height', status.getBoundingClientRect().height + 'px')
    matchHeight()
    const observer = new ResizeObserver(matchHeight)
    observer.observe(status, {box:'border-box'})
    return () => {observer.disconnect(); element.style.removeProperty('--home-status-height')}
  }, [hasFile, hasStatus])

  const save = useCallback((next:HomeLayout) => {
    try {
      localStorage.setItem(layoutKey, JSON.stringify(next))
      setLayout(next)
      setSaveError(false)
    } catch { setSaveError(true) }
  }, [])
  const move = useCallback((id:WidgetId, target:WidgetId | undefined) => {
    if (!target || id === target) return
    const order = layout.order.filter(other => other !== id)
    order.splice(layout.order.indexOf(target), 0, id)
    save({...layout, order})
  }, [layout, save])
  const remove = useCallback((id:WidgetId) => save({...layout, hidden:[...layout.hidden, id]}), [layout, save])
  const startDrag = useCallback((id:WidgetId, data:DataTransfer) => {
    dragged.current = id
    data.setData('application/x-workrail-widget', id)
    data.effectAllowed = 'move'
  }, [])
  const endDrag = useCallback(() => {dragged.current = null; setDragOver(null)}, [])
  useLayoutEffect(() => {
    const element = grid.current
    if (!editing || !element) return
    // Capture on the DOM grid so FileRail's portal and file-drop handler share
    // the same widget drop targets as the other tiles.
    function handleDrag(event:DragEvent) {
      if (!dragged.current || !(event.target instanceof Element)) return
      const target = event.target.closest<HTMLElement>('.home-tile')?.dataset.widget as WidgetId | undefined
      if (!target || !event.dataTransfer) return
      event.preventDefault()
      event.stopPropagation()
      if (event.type === 'drop') {
        move(dragged.current, target)
        endDrag()
      } else {
        event.dataTransfer.dropEffect = 'move'
        setDragOver(target === dragged.current ? null : target)
      }
    }
    element.addEventListener('dragover', handleDrag, true)
    element.addEventListener('drop', handleDrag, true)
    return () => {
      element.removeEventListener('dragover', handleDrag, true)
      element.removeEventListener('drop', handleDrag, true)
    }
  }, [editing, move, endDrag])
  const style = {
    '--summary-count':Math.max(1, summaryCount),
    '--wide-rows':fileRows(Number(topCount > 0) + Number(summaryCount > 0)),
    '--medium-rows':fileRows(Number(topCount > 0) + Math.ceil(summaryCount / 2)),
    '--small-rows':fileRows(topCount + Math.ceil(summaryCount / 2)),
    '--narrow-rows':fileRows(topCount + summaryCount + Number(hasCapture)),
  } as CSSProperties
  return <>
    <div className="workrail-page-heading home-grid-heading">
      {date}
      {!editing ? <button type="button" className="workrail-link home-edit-pencil" aria-label={tr('위젯 편집')}
        title={tr('위젯 편집')} onClick={() => setEditing(true)}><Pencil size={15}/></button> : <>
        <Select value="" disabled={!addable.length} onValueChange={id => save({...layout, hidden:layout.hidden.filter(other => other !== id)})}>
          <SelectTrigger className="select-trigger" data-compact aria-label={tr('위젯 추가')}><SelectValue placeholder={tr('위젯 추가')}/></SelectTrigger>
          <SelectContent className="select-popover home-widget-picker" data-compact position="popper" align="start" sideOffset={3}>
            {addable.map(id => <SelectItem key={id} value={id} textValue={tr(widgetTitles[id])}>
              <span className="home-widget-option"><WidgetOptionIcon id={id}/><span>{tr(widgetTitles[id])}</span></span>
            </SelectItem>)}
          </SelectContent>
        </Select>
        <button type="button" className="workrail-control" onClick={() => save(defaultLayout())}>{tr('기본 배치 복원')}</button>
        <button type="button" className="workrail-control" onClick={() => setEditing(false)}>{tr('편집 완료')}</button>
      </>}
      {saveError && <span role="alert">{tr('위젯 배치를 저장하지 못했습니다.')}</span>}
    </div>
    <div ref={grid} className="workrail-home-grid" style={style} data-custom={custom || undefined} data-editing={editing || undefined}
      data-capture={hasCapture || undefined} data-top-count={topCount} data-summary-count={summaryCount} data-file={hasFile || undefined} data-status={hasStatus || undefined}>
      {available.map(id => {
        const index = visible.indexOf(id)
        const size = preview?.id === id ? preview.size : layout.sizes[id]
        const title = tr(widgetTitles[id])
        return <Activity key={id} mode={index < 0 ? 'hidden' : 'visible'}><div className="home-tile" data-widget={id} data-kind={primary(id) ? 'primary' : summary(id) ? 'summary' : id}
          data-width={size?.width !== undefined || undefined} data-height={size?.height !== undefined || undefined} data-drag-over={dragOver === id || undefined}
          style={{'--tile-width':(size?.width ?? defaultShares[id]) / 100, height:size?.height} as CSSProperties}>
          <TileEdit id={id} title={title} editing={editing} previous={visible[index - 1]} next={visible[index + 1]}
            move={move} remove={remove} startDrag={startDrag} endDrag={endDrag}
            onFileEditChange={id === 'file' ? onFileEditChange : undefined}>
            {widgets[id]}
          </TileEdit>
          {editing && <ResizeHandle title={title} size={size} defaultWidth={defaultShares[id]}
              onPreview={value => setPreview(value ? {id, size:value} : null)}
              onSave={value => save({...layout, sizes:{...layout.sizes, [id]:value}})}/>}
        </div></Activity>
      })}
    </div>
  </>
}

function TileEdit({id, title, editing, previous, next, move, remove, startDrag, endDrag, onFileEditChange, children}: {
  id:WidgetId; title:string; editing:boolean; previous?:WidgetId; next?:WidgetId; children:ReactNode
  move:(id:WidgetId, target?:WidgetId) => void; remove:(id:WidgetId) => void
  startDrag:(id:WidgetId, data:DataTransfer) => void; endDrag:() => void
  onFileEditChange?:(edit:HomeWidgetEdit | null) => void
}) {
  const edit = useMemo<HomeWidgetEdit | null>(() => editing ? {
    title, startDrag:event => startDrag(id, event.dataTransfer), endDrag,
    move:direction => move(id, direction < 0 ? previous : next), remove:() => remove(id),
  } : null, [editing, id, title, previous, next, move, remove, startDrag, endDrag])
  // FileRail's session owns its portal from outside the grid.
  useLayoutEffect(() => {
    if (!onFileEditChange) return
    onFileEditChange(edit)
    return () => onFileEditChange(null)
  }, [edit, onFileEditChange])
  return <HomeWidgetEditContext value={edit}>{children}</HomeWidgetEditContext>
}

function ResizeHandle({title, size, defaultWidth, onPreview, onSave}: {
  title:string; size?:WidgetSize; defaultWidth:number; onPreview:(value:WidgetSize | null) => void; onSave:(value:WidgetSize) => void
}) {
  const gesture = useRef<{x:number; y:number; width:number; height:number; gridWidth:number; original?:WidgetSize} | null>(null)
  function metrics(button:HTMLButtonElement) {
    const tile = button.parentElement!
    const gridWidth = tile.parentElement!.getBoundingClientRect().width
    const bounds = tile.getBoundingClientRect()
    return {width:gridWidth ? (bounds.width + 12) / (gridWidth + 12) * 100 : defaultWidth,
      height:bounds.height, gridWidth:gridWidth + 12}
  }
  function updated(x:number, y:number):WidgetSize {
    const start = gesture.current!
    const next = {...start.original}
    if (x !== start.x) next.width = limitWidth(start.width + (x - start.x) * 100 / start.gridWidth)
    if (y !== start.y) next.height = limitHeight(start.height + y - start.y)
    return next
  }
  return <button type="button" className="home-resize" aria-label={tr('{0} 크기 조절', title)}
    title={tr('방향키로 너비와 높이를 조절합니다.')} aria-description={tr('방향키로 너비와 높이를 조절합니다.')}
    onPointerDown={event => {
      if (event.button !== 0 || gesture.current) return
      event.currentTarget.setPointerCapture(event.pointerId)
      gesture.current = {x:event.clientX, y:event.clientY, ...metrics(event.currentTarget), original:size}
    }}
    onPointerMove={event => {if (gesture.current) onPreview(updated(event.clientX, event.clientY))}}
    onPointerUp={event => {
      if (!gesture.current) return
      onSave(updated(event.clientX, event.clientY))
      gesture.current = null
      onPreview(null)
    }}
    onLostPointerCapture={() => {gesture.current = null; onPreview(null)}}
    onKeyDown={event => {
      if (!step[event.key]) return
      event.preventDefault()
      const {width, height} = metrics(event.currentTarget)
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') onSave({...size, width:limitWidth(width + step[event.key] * 5)})
      else onSave({...size, height:limitHeight(height + step[event.key] * 24)})
    }}><svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3 13 13 3M8 13l5-5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/>
    </svg></button>
}
