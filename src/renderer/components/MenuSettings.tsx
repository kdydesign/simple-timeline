import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { tr } from '../../shared/locale'
import { defaultMenu, toolNames, type MenuPreferences, type WorkRailTool } from '../workrail/menuPreferences'
import { ToolIcon } from '../workrail/ToolIcon'
import { Button } from './ui/button'
import { Switch } from './ui/switch'
import './menu-settings.css'

const descriptions: Record<WorkRailTool, string> = {
  home: '대시보드', planrail: '일정 관리', node: 'Node 버전 관리', termrail: 'SSH 터미널',
  postrail: 'API 테스트', devicerail: '장비 상태', filerail: 'SFTP 파일 전송',
}

export function MenuSettings({menu, disabled, onApply, onDirty}: {
  menu: MenuPreferences; disabled: boolean; onApply: (menu: MenuPreferences) => void; onDirty: (dirty: boolean) => void
}) {
  const [draft, setDraft] = useState(menu)
  const [message, setMessage] = useState('')
  const [failed, setFailed] = useState(false)
  const [dragging, setDragging] = useState<WorkRailTool | null>(null)
  const [target, setTarget] = useState<WorkRailTool | null>(null)
  const keyboardTarget = useRef<{tool: WorkRailTool; direction: number} | null>(null)
  const rows = useRef<HTMLOListElement>(null)
  const dirty = menu.order.some((tool, index) => tool !== draft.order[index]
    || draft.hidden.includes(tool) !== menu.hidden.includes(tool))
  useLayoutEffect(() => { onDirty(dirty) }, [dirty, onDirty])
  useLayoutEffect(() => {
    const move = keyboardTarget.current
    if (!move) return
    keyboardTarget.current = null
    const row = rows.current?.querySelector(`[data-tool="${move.tool}"]`)
    const focus = row?.querySelector<HTMLButtonElement>(`[data-direction="${move.direction}"]:enabled`)
      ?? row?.querySelector<HTMLButtonElement>('[data-direction]:enabled')
    focus?.focus()
  }, [draft.order])

  function edit(next: MenuPreferences) {
    setDraft(next)
    setMessage('')
    setFailed(false)
  }
  function move(tool: WorkRailTool, index: number) {
    if (disabled || tool === 'home' || index < 1 || index >= draft.order.length) return
    const order = draft.order.filter(id => id !== tool)
    order.splice(index, 0, tool)
    edit({...draft, order})
    setMessage(tr('{0} 메뉴를 {1}번째로 옮겼습니다.', toolNames[tool], index + 1))
  }
  function stopDrag() { setDragging(null); setTarget(null) }
  function apply() {
    try {
      onApply(draft)
      setFailed(false)
      setMessage(tr('메뉴 설정을 적용했습니다.'))
    } catch {
      setFailed(true)
      setMessage(tr('메뉴 설정을 저장하지 못했습니다. 다시 시도해 주세요.'))
    }
  }
  return <section className="menu-settings">
    <p>{tr('위에 놓은 메뉴가 왼쪽에 표시됩니다.')}</p>
    <ol ref={rows}>
      {draft.order.map((tool, index) => {
        const name = toolNames[tool]
        return <li key={tool} data-tool={tool} data-drop={target === tool || undefined}
          onDragOver={event => {
            if (dragging && !disabled && tool !== 'home') { event.preventDefault(); setTarget(tool) }
          }}
          onDrop={event => { if (dragging) { event.preventDefault(); move(dragging, index); stopDrag() } }}>
          {tool === 'home' ? <span/> : <span className="menu-grip" aria-hidden="true" draggable={!disabled}
            onDragStart={event => {
              event.dataTransfer.effectAllowed = 'move'
              event.dataTransfer.setData('text/plain', name)
              setDragging(tool)
            }} onDragEnd={stopDrag}><GripVertical size={16}/></span>}
          <ToolIcon tool={tool} size={17}/>
          <div className="menu-description"><strong>{name}</strong><small>{tr(descriptions[tool])}</small></div>
          {tool === 'home' ? <span className="menu-fixed">{tr('항상 표시')}</span> : <div className="menu-actions">
            {[-1, 1].map(direction => <button type="button" key={direction} data-direction={direction}
              disabled={disabled || index + direction < 1 || index + direction >= draft.order.length}
              aria-label={direction < 0 ? tr('{0} 위로', name) : tr('{0} 아래로', name)}
              onClick={() => { keyboardTarget.current = {tool, direction}; move(tool, index + direction) }}>
              {direction < 0 ? <ArrowUp size={15}/> : <ArrowDown size={15}/>}
            </button>)}
            <Switch aria-label={tr('{0} 표시', name)} checked={!draft.hidden.includes(tool)} disabled={disabled}
              onCheckedChange={show => edit({...draft, hidden: show ? draft.hidden.filter(id => id !== tool) : [...draft.hidden, tool]})}/>
          </div>}
        </li>
      })}
    </ol>
    <div className="menu-controls">
      <Button disabled={disabled} onClick={() => edit({...draft, hidden: []})}>{tr('모두 표시')}</Button>
      <Button disabled={disabled} onClick={() => edit({...draft, order: defaultMenu().order})}>{tr('기본 순서')}</Button>
      <Button disabled={disabled || !dirty} onClick={apply}>{tr('적용')}</Button>
    </div>
    <div role={failed ? 'alert' : 'status'}>{message}</div>
  </section>
}
