import { Terminal } from 'lucide-react'
import type { RailDevice } from '../../shared/device-rail'
import { HomeWidgetFooter, HomeWidgetHeading } from '../workrail/HomeWidget'
import { DeviceStatus, useObservationClock } from './DeviceStatus'
import type { DeviceRailController } from './useDeviceRail'
import './devicerail.css'

export function DeviceWidget({ rail, onOpen, onOpenSsh }: {
  rail: DeviceRailController; onOpen: () => void; onOpenSsh: (device: RailDevice) => void
}) {
  const favorites = rail.snapshot.devices.filter(item => item.favorite)
  const now = useObservationClock()
  return <section className="workrail-surface workrail-widget device-widget" aria-labelledby="device-home-heading">
    <HomeWidgetHeading tool="devicerail" id="device-home-heading"/>
    {rail.ready && favorites.length > 0 &&
      <ul className="device-favorites-list" aria-labelledby="device-home-heading">{favorites.slice(0, 5).map(device => {
        const health = rail.snapshot.health[device.id]
        return <li key={device.id}>
          <button type="button" className="device-widget-name" onClick={() => { rail.selectDevice(device.id); onOpen() }}>{device.name}</button>
          <span className="device-widget-states">
            <DeviceStatus observation={health?.ssh} prefix="SSH" now={now}/>
            <DeviceStatus observation={health?.service} configured={device.service.kind !== 'none'} prefix="서비스" now={now}/>
          </span>
          <button type="button" className="workrail-control device-widget-ssh" aria-label={device.name + ' SSH 열기'}
            onClick={() => onOpenSsh(device)}><Terminal size={13} aria-hidden="true"/>SSH 열기</button>
        </li>
      })}</ul>}
    {rail.error && <p role="alert" className="device-error">{rail.error}</p>}
    {rail.favoriteError && <p role="alert" className="device-error">{rail.favoriteError}</p>}
    {rail.ready && !favorites.length && <p className="workrail-muted">DeviceRail에서 서버 이름 왼쪽의 별을 누르면 여기에 SSH와 제품 서비스 상태가 표시됩니다.</p>}
    {rail.ready && <p className="device-widget-total">전체 장비 중 점검 필요 {rail.needsAttention}대</p>}
    {!rail.ready && !rail.error && <p className="workrail-muted">{rail.available ? '장비를 불러오는 중…' : '장비 도구를 사용할 수 없습니다.'}</p>}
    <HomeWidgetFooter tool="devicerail" onOpen={onOpen}>{rail.ready && '즐겨찾기 ' + favorites.length + '대'}</HomeWidgetFooter>
  </section>
}
