import { Copy, GripVertical, Pencil, Star, Trash2 } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { RailDevice } from '../../shared/device-rail'
import { tr } from '../../shared/locale'
import { Icon } from '../components/Icon'
import { DeviceStatus, ServiceSummary } from './DeviceStatus'
import { deviceError, type DeviceRailController } from './useDeviceRail'

export type ManageAction = 'edit' | 'delete'

export function ServerIdentity({ device, rail, grip, children }: {
  device: RailDevice; rail: DeviceRailController; grip?: ReactNode; children: ReactNode
}) {
  const label = device.favorite ? tr("{0} 즐겨찾기 해제", device.name) : tr("{0} 즐겨찾기 추가", device.name)
  const pending = rail.pendingFavorites.has(device.id)
  return <div className="device-identity">
    {grip}
    <button type="button" className="device-icon-button workrail-favorite" title={label}
      aria-label={label} aria-pressed={device.favorite} aria-disabled={pending}
      onClick={event => {
        event.stopPropagation()
        if (!pending) void rail.toggleFavorite(device)
      }}>
      <Star size={18} fill={device.favorite ? 'currentColor' : 'none'} aria-hidden="true"/>
    </button>
    {children}
    {device.alertsEnabled && <span className="device-alert-bell" role="img" title={tr("SSH 이상 알림 켜짐")} aria-label={tr("SSH 이상 알림 켜짐")}>
      <Icon name="bell"/>
    </span>}
  </div>
}

export function DeviceTools({ label, disabled, onAction, onCopy }: {
  label: string; disabled: boolean; onAction: (kind: ManageAction) => void; onCopy?: () => void
}) {
  return <div className="device-manage-actions" onClick={event => event.stopPropagation()}>
    <button type="button" className="device-icon-button" aria-label={tr("{0} 수정", label)} title={tr("{0} 수정", label)}
      disabled={disabled} onClick={() => onAction('edit')}>
      <Pencil size={15} aria-hidden="true"/>
    </button>
    {onCopy && <button type="button" className="device-icon-button" aria-label={tr("{0} 복사", label)} title={tr("{0} 복사", label)}
      disabled={disabled} onClick={onCopy}>
      <Copy size={15} aria-hidden="true"/>
    </button>}
    <button type="button" className="device-icon-button" aria-label={tr("{0} 삭제", label)} title={tr("{0} 삭제", label)}
      disabled={disabled} onClick={() => onAction('delete')}>
      <Trash2 size={15} aria-hidden="true"/>
    </button>
  </div>
}

export function DeviceTable({ rail, now, selectedName, onManage, onCopy, reportError }: {
  rail: DeviceRailController; now: number; selectedName: RefObject<HTMLButtonElement | null>
  onManage: (kind: ManageAction, id: string) => void; onCopy: (device: RailDevice) => void
  reportError: (error: string) => void
}) {
  const devices = rail.snapshot.devices
  const [dragging, setDragging] = useState<string | null>(null)
  const [target, setTarget] = useState<string | null>(null)
  const [moving, setMoving] = useState(false)
  const [notice, setNotice] = useState('')
  const pending = useRef(false)
  const keyboardGrip = useRef<HTMLButtonElement | null>(null)
  const draggingIndex = devices.findIndex(device => device.id === dragging)
  const canMove = devices.length > 1 && !moving

  useLayoutEffect(() => {
    if (!moving && keyboardGrip.current) {
      if (document.activeElement === document.body) keyboardGrip.current.focus()
      keyboardGrip.current = null
    }
  }, [moving])

  function stopDrag() { setDragging(null); setTarget(null) }
  async function move(id: string, targetId: string, grip?: HTMLButtonElement) {
    if (id === targetId || pending.current) return
    pending.current = true
    keyboardGrip.current = grip ?? null
    setMoving(true)
    setNotice('')
    reportError('')
    try {
      const saved = await rail.perform(api => api.moveDevice(id, targetId))
      const position = saved?.devices.findIndex(device => device.id === id) ?? -1
      if (saved && position >= 0) setNotice(tr("{0} 장비를 {1}번째로 옮겼습니다.", saved.devices[position].name, position + 1))
    } catch (cause) {
      reportError(deviceError(cause))
    } finally {
      pending.current = false
      setMoving(false)
    }
  }

  return <div className="device-table-scroll planrail-scroll" onDragLeave={event => {
    if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setTarget(null)
  }}>
    <span className="sr-only" id="device-order-help">{tr("드래그하거나 위쪽·아래쪽 화살표 키로 순서를 변경하세요.")}</span>
    <table className="device-table" aria-label={tr("등록 장비")}>
      <thead><tr><th scope="col">{tr("서버 이름")}</th><th scope="col">SSH</th><th scope="col">{tr("제품 서비스")}</th><th scope="col" aria-label={tr("행 도구")}/></tr></thead>
      <tbody>{devices.map((device, index) => {
        const isSelected = rail.selected?.id === device.id
        const health = rail.snapshot.health[device.id]
        const dropSide = draggingIndex < index ? 'after' : 'before'
        const showDrop = target === device.id && draggingIndex >= 0 && draggingIndex !== index
        return <tr key={device.id} data-selected={isSelected} data-drop={showDrop ? dropSide : undefined}
          onClick={() => rail.selectDevice(device.id)}
          onDragOver={event => {
            if (draggingIndex === -1) return
            event.preventDefault()
            event.dataTransfer.dropEffect = 'move'
            setTarget(device.id)
          }}
          onDrop={event => {
            if (!dragging) return
            event.preventDefault()
            void move(dragging, device.id)
            stopDrag()
          }}>
          <td><ServerIdentity device={device} rail={rail} grip={
            <button type="button" className="device-icon-button device-grip"
              aria-label={tr("{0} 순서 변경", device.name)} aria-describedby="device-order-help"
              aria-keyshortcuts="ArrowUp ArrowDown" title={tr("드래그하거나 위쪽·아래쪽 화살표 키로 순서를 변경하세요.")}
              aria-disabled={!canMove} draggable={canMove}
              onClick={event => event.stopPropagation()}
              onDragStart={event => {
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('application/x-workrail-device', device.id)
                setDragging(device.id)
              }} onDragEnd={stopDrag}
              onKeyDown={event => {
                if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
                event.preventDefault()
                const neighbor = devices[index + (event.key === 'ArrowUp' ? -1 : 1)]
                if (neighbor) void move(device.id, neighbor.id, event.currentTarget)
              }}>
              <GripVertical size={16} aria-hidden="true"/>
            </button>
          }>
            <button ref={isSelected ? selectedName : undefined} type="button" className="device-name"
              data-device-id={device.id} aria-pressed={isSelected}>{device.name}</button>
          </ServerIdentity></td>
          <td><DeviceStatus observation={health?.ssh} now={now}/></td>
          <td><ServiceSummary device={device} health={health} now={now}/></td>
          <td><DeviceTools label={device.name} disabled={rail.pendingFavorites.has(device.id)}
            onCopy={() => onCopy(device)} onAction={kind => onManage(kind, device.id)}/></td>
        </tr>
      })}</tbody>
    </table>
    <span className="sr-only" role="status">{notice}</span>
  </div>
}
