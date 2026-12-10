import {Activity, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode} from 'react'
import {GripVertical, Pencil, Scaling, X} from 'lucide-react'
import {tr} from '../../shared/locale'
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from '../components/ui/select'
import {defaultLayout, layoutKey, limitHeight, limitWidth, readLayout, widgetOrder, widgetTitles,
  type HomeLayout, type WidgetId, type WidgetSize} from './homeLayout'

const defaultShares:Record<WidgetId, number> = {today:65, environment:35, sharing:20, node:20, post:25, device:35, file:40}
const primary = (id:WidgetId) => id === 'today' || id === 'environment'
const summary = (id:WidgetId) => !primary(id) && id !== 'file'
const step:Record<string, number> = {ArrowLeft:-1, ArrowRight:1, ArrowUp:-1, ArrowDown:1}

function fileRows(preceding: number) {
  return [...Array<string>(preceding).fill('max-content'), 'minmax(var(--home-status-height, 160px), 1fr)'].join(' ')
}

export function HomeGrid({date, widgets}: {date:ReactNode; widgets:Record<WidgetId, ReactNode>}) {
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

  function save(next:HomeLayout) {
    try {
      localStorage.setItem(layoutKey, JSON.stringify(next))
      setLayout(next)
      setSaveError(false)
    } catch { setSaveError(true) }
  }
  function move(id:WidgetId, target:WidgetId | undefined) {
    if (!target || id === target) return
    const order = layout.order.filter(other => other !== id)
    order.splice(layout.order.indexOf(target), 0, id)
    save({...layout, order})
  }
  const style = {
    '--summary-count':Math.max(1, summaryCount),
    '--wide-rows':fileRows(Number(topCount > 0) + Number(summaryCount > 0)),
    '--medium-rows':fileRows(Number(topCount > 0) + Math.ceil(summaryCount / 2)),
    '--small-rows':fileRows(topCount + Math.ceil(summaryCount / 2)),
    '--narrow-rows':fileRows(topCount + summaryCount),
  } as CSSProperties
  return <>
    <div className="workrail-page-heading home-grid-heading">
      {date}
      {!editing ? <button type="button" className="workrail-link home-edit-pencil" aria-label={tr('위젯 편집')}
        title={tr('위젯 편집')} onClick={() => setEditing(true)}><Pencil size={15}/></button> : <>
        <Select value="" disabled={!addable.length} onValueChange={id => save({...layout, hidden:layout.hidden.filter(other => other !== id)})}>
          <SelectTrigger className="select-trigger" data-compact aria-label={tr('위젯 추가')}><SelectValue placeholder={tr('위젯 추가')}/></SelectTrigger>
          <SelectContent className="select-popover" data-compact position="popper" sideOffset={3}>
            {addable.map(id => <SelectItem key={id} value={id}>{tr(widgetTitles[id])}</SelectItem>)}
          </SelectContent>
        </Select>
        <button type="button" className="workrail-control" onClick={() => save(defaultLayout())}>{tr('기본 배치 복원')}</button>
        <button type="button" className="workrail-control" onClick={() => setEditing(false)}>{tr('편집 완료')}</button>
      </>}
      {saveError && <span role="alert">{tr('위젯 배치를 저장하지 못했습니다.')}</span>}
    </div>
    <div ref={grid} className="workrail-home-grid" style={style} data-custom={custom || undefined} data-editing={editing || undefined}
      data-top-count={topCount} data-summary-count={summaryCount} data-file={hasFile || undefined} data-status={hasStatus || undefined}>
      {available.map(id => {
        const index = visible.indexOf(id)
        const size = preview?.id === id ? preview.size : layout.sizes[id]
        const title = tr(widgetTitles[id])
        return <Activity key={id} mode={index < 0 ? 'hidden' : 'visible'}><div className="home-tile" data-widget={id} data-kind={primary(id) ? 'primary' : summary(id) ? 'summary' : 'file'}
          data-width={size?.width !== undefined || undefined} data-height={size?.height !== undefined || undefined} data-drag-over={dragOver === id || undefined}
          style={{'--tile-width':(size?.width ?? defaultShares[id]) / 100, height:size?.height} as CSSProperties}
          onDragOverCapture={event => {
            if (!dragged.current || dragged.current === id) return
            event.preventDefault()
            event.stopPropagation()
            event.dataTransfer.dropEffect = 'move'
            setDragOver(id)
          }}
          onDropCapture={event => {
            if (!dragged.current) return
            event.preventDefault()
            event.stopPropagation()
            move(dragged.current, id)
            dragged.current = null
            setDragOver(null)
          }}>
          {widgets[id]}
          {editing && <>
            <div className="home-tile-controls">
              <button type="button" className="workrail-control" draggable aria-label={tr('{0} 이동', title)}
                title={tr('방향키로 위젯을 이동합니다.')} aria-description={tr('방향키로 위젯을 이동합니다.')}
                onDragStart={event => {
                  dragged.current = id
                  event.dataTransfer.setData('application/x-workrail-widget', id)
                  event.dataTransfer.effectAllowed = 'move'
                }} onDragEnd={() => {dragged.current = null; setDragOver(null)}}
                onKeyDown={event => {
                  if (!step[event.key]) return
                  event.preventDefault()
                  move(id, visible[index + step[event.key]])
                }}><GripVertical size={15}/></button>
              <button type="button" className="workrail-control" aria-label={tr('{0} 제거', title)} title={tr('{0} 제거', title)}
                onClick={() => save({...layout, hidden:[...layout.hidden, id]})}><X size={14}/></button>
            </div>
            <ResizeHandle title={title} size={size} defaultWidth={defaultShares[id]}
              onPreview={value => setPreview(value ? {id, size:value} : null)}
              onSave={value => save({...layout, sizes:{...layout.sizes, [id]:value}})}/>
          </>}
        </div></Activity>
      })}
    </div>
  </>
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
  return <button type="button" className="workrail-control home-resize" aria-label={tr('{0} 크기 조절', title)}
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
    }}><Scaling size={14}/></button>
}
