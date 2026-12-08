import { tr } from '../../shared/locale'
import { ToolIcon } from './ToolIcon'
import { toolNames, type MenuPreferences, type WorkRailTool } from './menuPreferences'
import type { Ref } from 'react'

export function ToolDock({ current, menu, blocked, onSelect, activeButton }: {
  current: WorkRailTool
  menu: MenuPreferences
  blocked: boolean
  onSelect: (tool: WorkRailTool) => void
  activeButton: Ref<HTMLButtonElement>
}) {
  return (
    <nav className="workrail-dock" aria-label={tr("WorkRail 도구")} aria-hidden={blocked || undefined} inert={blocked}>
      {menu.order.filter(tool => !menu.hidden.includes(tool)).map(id => (
        <button key={id} type="button" className="workrail-control"
          ref={current === id ? activeButton : undefined}
          aria-current={current === id ? 'page' : undefined}
          aria-keyshortcuts={current === id ? 'F6' : undefined}
          disabled={blocked} onClick={() => onSelect(id)}>
          <ToolIcon tool={id} size={20} />
          {toolNames[id]}
        </button>
      ))}
    </nav>
  )
}
