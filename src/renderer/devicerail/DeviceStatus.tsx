import { useEffect, useState } from 'react'
import { deviceServices, type DeviceObservation, type DeviceHealth, type RailDevice } from '../../shared/device-rail'

const staleAfterMs = 90_000
const stateLabels = { unknown: '미확인', ok: '가능', failed: '불가', unconfigured: '미설정' } as const
const clock = new Intl.DateTimeFormat('ko-KR', { hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' })
const dateClock = new Intl.DateTimeFormat('ko-KR', { month: 'numeric', day: 'numeric', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' })

export function DeviceTime({ at }: { at: number | null }) {
  if (at === null) return <>없음</>
  const date = new Date(at)
  const text = date.toDateString() === new Date().toDateString() ? clock.format(date) : dateClock.format(date)
  return <time dateTime={date.toISOString()} title={date.toLocaleString('ko-KR')}>{text}</time>
}

export function useObservationClock() {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const update = () => setNow(Date.now())
    const timer = window.setInterval(update, 15_000)
    document.addEventListener('visibilitychange', update)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', update) }
  }, [])
  return now
}

export function DeviceStatus({ observation, configured = true, prefix = '', statusText, now }: {
  observation?: DeviceObservation
  configured?: boolean
  prefix?: string
  statusText?: string
  now: number
}) {
  const state = configured ? observation?.state ?? 'unknown' : 'unconfigured'
  const stale = state !== 'unconfigured' && observation?.checkedAt != null && now - observation.checkedAt >= staleAfterMs
  const label = (prefix && prefix + ' ') + (statusText ?? stateLabels[state])
  return <span className="device-status-group">
    <span className="device-status" data-tone={state === 'failed' ? 'bad' : state}>{label}</span>
    {stale && <span className="device-stale">오래됨</span>}
  </span>
}

export function serviceObservation(health: DeviceHealth | undefined, id: string) {
  return health?.services ? health.services[id] : id === 'legacy' ? health?.service : undefined
}

export function ServiceSummary({device, health, now}: {device: RailDevice; health?: DeviceHealth; now: number}) {
  const services = deviceServices(device)
  const counts = { failed: 0, unknown: 0, stale: 0, ok: 0 }
  for (const service of services) {
    const result = serviceObservation(health, service.id)
    if (result?.state === 'failed') counts.failed++
    else if (!result || result.state !== 'ok' || result.checkedAt === null) counts.unknown++
    else if (now - result.checkedAt >= staleAfterMs) counts.stale++
    else counts.ok++
  }
  const total = services.length
  const [label, count] = counts.failed ? ['장애', counts.failed] : counts.unknown ? ['미확인', counts.unknown] :
    counts.stale ? ['오래됨', counts.stale] : ['정상', total]
  return <span className="device-status" data-tone={counts.failed ? 'bad' : total && counts.ok === total ? 'ok' : 'unknown'}>
    {total ? label + ' ' + count + ' / ' + total : '서비스 미등록'}
  </span>
}
