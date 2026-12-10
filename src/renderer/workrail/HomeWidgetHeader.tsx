import {createContext, useContext, type DragEvent, type ReactNode} from 'react'
import {GripVertical, X} from 'lucide-react'
import {tr} from '../../shared/locale'

export interface HomeWidgetEdit {
  title:string
  startDrag:(event:DragEvent) => void
  endDrag:() => void
  move:(direction:number) => void
  remove:() => void
}

export const HomeWidgetEditContext = createContext<HomeWidgetEdit | null>(null)

export function HomeWidgetHeader({className, heading, children}: {className:string; heading:ReactNode; children?:ReactNode}) {
  const edit = useContext(HomeWidgetEditContext)
  return <header className={className} data-widget-edit={edit ? true : undefined}>
    {edit ? <div className="home-widget-drag-title" draggable onDragStart={edit.startDrag} onDragEnd={edit.endDrag}>
      <button type="button" className="home-widget-edit-icon" aria-label={tr('{0} 이동', edit.title)}
        title={tr('방향키로 위젯을 이동합니다.')} aria-description={tr('방향키로 위젯을 이동합니다.')}
        onKeyDown={event => {
          if (!['ArrowLeft','ArrowUp','ArrowRight','ArrowDown'].includes(event.key)) return
          event.preventDefault()
          edit.move(event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1)
        }}><GripVertical size={15} aria-hidden="true"/></button>
      {heading}
    </div> : heading}
    {children}
    {edit && <button type="button" className="home-widget-edit-icon" aria-label={tr('{0} 제거', edit.title)}
      title={tr('{0} 제거', edit.title)} onClick={edit.remove}><X size={14} aria-hidden="true"/></button>}
  </header>
}
