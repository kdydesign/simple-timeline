import { tr } from '../../shared/locale'
import { Terminal } from 'lucide-react'
import { useRef, useState, type KeyboardEvent } from 'react'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../components/ui/tooltip'
import { deviceServices, type DeviceHealth, type RailDevice } from '../../shared/device-rail'
import { HomeWidgetFooter, HomeWidgetHeading } from '../workrail/HomeWidget'
import { DeviceStatus, ServiceSummary, serviceObservation, serviceState, useObservationClock } from './DeviceStatus'
import type { DeviceRailController } from './useDeviceRail'
import './devicerail.css'

const serviceLabels = { get ok() { return tr("정상") }, get failed() { return tr("비정상") }, get unknown() { return tr("미확인") }, get stale() { return tr("오래됨") } }

function FavoriteServiceSummary({device, health, now}: {device: RailDevice; health?: DeviceHealth; now: number}) {
  const services = deviceServices(device)
  const summary = <ServiceSummary device={device} health={health} now={now}/>
  const [open, setOpen] = useState(false)
  const tip = useRef<HTMLDivElement>(null)
  if (!services.length) return summary

  function scrollChecks(event: KeyboardEvent<HTMLButtonElement>) {
    const panel = tip.current
    if (!panel || panel.scrollHeight <= panel.clientHeight) return
    const offsets: Record<string, number> = {
      ArrowDown: 32, ArrowUp: -32, PageDown: panel.clientHeight, PageUp: -panel.clientHeight,
      Home: -panel.scrollHeight, End: panel.scrollHeight,
    }
    if (Object.hasOwn(offsets, event.key)) {
      event.preventDefault()
      panel.scrollTop += offsets[event.key]
    }
  }
  return <Tooltip open={open} onOpenChange={setOpen}>
    <TooltipTrigger asChild><button type="button" className="device-service-trigger"
      onKeyDown={scrollChecks} onClick={event => { event.preventDefault(); setOpen(true) }}>
      {summary}
    </button></TooltipTrigger>
    <TooltipContent ref={tip} className="device-service-tip planrail-scroll" side="bottom" align="start"
      sideOffset={5} collisionPadding={8}>
      <strong>{device.name} {tr("· 제품 서비스")}</strong>
      <ul>{services.map(service => {
        const result = serviceObservation(health, service.id)
        const state = serviceState(result, now)
        const check = service.check
        const target = check.kind === 'tcp' ? 'TCP ' + check.port : 'HTTP(S) ' + check.url
        return <li key={service.id}>
          <span>{service.name}<small>{target}</small></span>
          <span data-tone={state === 'failed' ? 'bad' : state}>{serviceLabels[state]}
            {result?.message && (check.kind === 'http' || state === 'failed') && <small>{result.message}</small>}
          </span>
        </li>
      })}</ul>
    </TooltipContent>
  </Tooltip>
}

export function DeviceWidget({ rail, onOpen, onOpenSsh }: {
  rail: DeviceRailController; onOpen: () => void; onOpenSsh?: (device: RailDevice) => void
}) {
  const favorites = rail.snapshot.devices.filter(item => item.favorite)
  const now = useObservationClock()
  return <section className="workrail-surface workrail-widget device-widget" aria-labelledby="device-home-heading">
    <HomeWidgetHeading tool="devicerail" id="device-home-heading"/>
    {rail.ready && favorites.length > 0 &&
      <TooltipProvider><ul className="device-favorites-list" aria-labelledby="device-home-heading">{favorites.slice(0, 5).map(device => {
        const health = rail.snapshot.health[device.id]
        return <li key={device.id}>
          <button type="button" className="device-widget-name" onClick={() => { rail.selectDevice(device.id); onOpen() }}>{device.name}</button>
          <DeviceStatus observation={health?.ssh} prefix="SSH" now={now}/>
          <FavoriteServiceSummary device={device} health={health} now={now}/>
          {onOpenSsh && <button type="button" className="workrail-control device-widget-ssh" aria-label={tr("{0} SSH 열기", device.name)}
            onClick={() => onOpenSsh(device)}><Terminal size={15} aria-hidden="true"/>{tr("SSH 열기")}</button>}
        </li>
      })}</ul></TooltipProvider>}
    {rail.error && <p role="alert" className="device-error">{rail.error}</p>}
    {rail.favoriteError && <p role="alert" className="device-error">{rail.favoriteError}</p>}
    {rail.ready && !favorites.length && <p className="workrail-muted">{tr("DeviceRail에서 서버 이름 왼쪽의 별을 누르면 여기에 SSH와 제품 서비스 상태가 표시됩니다.")}</p>}
    {rail.ready && <p className="device-widget-total">{tr("전체 장비 중 점검 필요 {0}대", rail.needsAttention)}</p>}
    {!rail.ready && !rail.error && <p className="workrail-muted">{rail.available ? tr("장비를 불러오는 중…") : tr("장비 도구를 사용할 수 없습니다.")}</p>}
    <HomeWidgetFooter tool="devicerail" onOpen={onOpen}>{rail.ready && tr("즐겨찾기 {0}대", favorites.length)}</HomeWidgetFooter>
  </section>
}
