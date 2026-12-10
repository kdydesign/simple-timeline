import { tr } from '../../shared/locale'
import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { HomeWidgetHeader } from './HomeWidgetHeader'
import { ToolIcon } from './ToolIcon'

const widgets = {
  filerail: {get title() { return tr("FileRail 서버") }, menu: "FileRail"},
  planrail: {get title() { return tr("PlanRail 상태") }, menu: 'PlanRail'},
  node: {get title() { return tr("Node 작업") }, menu: 'NodeRail'},
  postrail: {get title() { return tr("PostRail 즐겨찾기") }, menu: 'PostRail'},
  devicerail: {get title() { return tr("DeviceRail 즐겨찾기") }, menu: 'DeviceRail'},
} as const
type WidgetTool = keyof typeof widgets

export function HomeWidgetHeading({ tool, id, children }: { tool: WidgetTool; id: string; children?: ReactNode }) {
  return <HomeWidgetHeader className="workrail-widget-heading" heading={<h3 id={id}><ToolIcon tool={tool} size={17}/>{widgets[tool].title}</h3>}>
    {children}
  </HomeWidgetHeader>
}

export function HomeWidgetFooter({ tool, onOpen, children }: { tool: WidgetTool; onOpen: () => void; children?: ReactNode }) {
  return <div className="workrail-widget-meta">
    {children && <span>{children}</span>}
    <button type="button" className="workrail-link workrail-widget-open" onClick={onOpen}>
      {tr("{0} 열기", widgets[tool].menu)}<ChevronRight size={12} aria-hidden="true"/>
    </button>
  </div>
}
