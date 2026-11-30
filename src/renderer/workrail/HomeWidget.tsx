import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { ToolIcon } from './ToolIcon'

const widgets = {
  planrail: {title: 'PlanRail 상태', menu: 'PlanRail'},
  node: {title: 'Node 작업', menu: 'NodeRail'},
  postrail: {title: 'PostRail 즐겨찾기', menu: 'PostRail'},
  devicerail: {title: 'DeviceRail 즐겨찾기', menu: 'DeviceRail'},
} as const
type WidgetTool = keyof typeof widgets

export function HomeWidgetHeading({ tool, id, children }: { tool: WidgetTool; id: string; children?: ReactNode }) {
  return <header className="workrail-widget-heading">
    <h3 id={id}><ToolIcon tool={tool} size={17}/>{widgets[tool].title}</h3>
    {children}
  </header>
}

export function HomeWidgetFooter({ tool, onOpen, children }: { tool: WidgetTool; onOpen: () => void; children?: ReactNode }) {
  return <div className="workrail-widget-meta">
    {children && <span>{children}</span>}
    <button type="button" className="workrail-link workrail-widget-open" onClick={onOpen}>
      {widgets[tool].menu} 열기<ChevronRight size={12} aria-hidden="true"/>
    </button>
  </div>
}
