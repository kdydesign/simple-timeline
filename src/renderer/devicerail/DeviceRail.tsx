import { tr } from '../../shared/locale'
import { BellOff, Pencil, Plus, RefreshCw, Star, Terminal, Trash2 } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { deviceServices } from '../../shared/device-rail'
import type { DeviceMacro, DeviceObservation, RailDevice } from '../../shared/device-rail'
import { Icon } from '../components/Icon'
import { DeviceConsole } from './DeviceConsole'
import { DeviceTransfer } from './DeviceTransfer'
import { DeviceDialog } from './DeviceDialog'
import { DeviceEditor, MacroEditor } from './DeviceEditors'
import { DeviceMacros, endpoint } from './DeviceMacros'
import { DeviceStatus, DeviceTime, ServiceSummary, serviceObservation, useObservationClock } from './DeviceStatus'
import { deviceError, type DeviceRailController } from './useDeviceRail'
import './devicerail.css'
import './device-services.css'

type ManageAction = 'edit' | 'delete'
type DeviceAction = { kind: 'create' } | { kind: ManageAction; deviceId: string }
type MacroAction = { kind: 'edit'; macro?: DeviceMacro } | { kind: 'delete'; macro: DeviceMacro }

function ServerIdentity({ device, rail, children }: {
  device: RailDevice; rail: DeviceRailController; children: ReactNode
}) {
  const label = device.favorite ? tr("{0} 즐겨찾기 해제", device.name) : tr("{0} 즐겨찾기 추가", device.name)
  const pending = rail.pendingFavorites.has(device.id)
  return <div className="device-identity">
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

function DeviceTools({ label, disabled, onAction }: { label: string; disabled: boolean; onAction: (kind: ManageAction) => void }) {
  return <div className="device-manage-actions" onClick={event => event.stopPropagation()}>
    <button type="button" className="device-icon-button" aria-label={tr("{0} 수정", label)} title={tr("{0} 수정", label)}
      disabled={disabled} onClick={() => onAction('edit')}>
      <Pencil size={15} aria-hidden="true"/>
    </button>
    <button type="button" className="device-icon-button" aria-label={tr("{0} 삭제", label)} title={tr("{0} 삭제", label)}
      disabled={disabled} onClick={() => onAction('delete')}>
      <Trash2 size={15} aria-hidden="true"/>
    </button>
  </div>
}

function Observation({ label, target, observation, now }: {
  label: string; target?: string; observation?: DeviceObservation; now: number
}) {
  const statusText = target && observation?.message.startsWith('HTTP ') ? observation.message : undefined
  const authority = target?.match(/^https?:\/\/[^/?#]+(?=[/?#])/i)?.[0]
  return <section className="device-observation" aria-label={tr("{0} 검사 결과", label)}>
    <h4>{label}</h4>
    <div className="device-observation-state">
      <DeviceStatus observation={observation} configured={!!target} statusText={statusText} now={now}/>
      {target && observation?.checking && <span className="device-checking">{tr("검사 중…")}</span>}
    </div>
    {target && <>
      <dl className="device-observation-facts">
        <div><dt>{tr("마지막 검사")}</dt><dd><DeviceTime at={observation?.checkedAt ?? null}/></dd></div>
        <div><dt>{tr("검사 대상")}</dt><dd className="device-mono">
          {authority ? <>{authority}<wbr/>{target.slice(authority.length)}</> : target}
        </dd></div>
        <div><dt>{tr("마지막 성공")}</dt><dd><DeviceTime at={observation?.lastSuccessAt ?? null}/></dd></div>
      </dl>
      {observation?.message && !statusText && <p className="device-observation-message">{observation.message}</p>}
    </>}
  </section>
}

function DeviceDetail({ device, rail, now, onOpenSsh, onManage }: {
  device: RailDevice; rail: DeviceRailController; now: number
  onOpenSsh?: (device: RailDevice) => void | Promise<void>; onManage: (kind: ManageAction) => void
}) {
  const [action, setAction] = useState<MacroAction | null>(null)
  const [error, setError] = useState('')
  const [openingSsh, setOpeningSsh] = useState(false)
  const addMacroButton = useRef<HTMLButtonElement>(null)
  const health = rail.snapshot.health[device.id]
  const sshTarget = endpoint(device.host, device.port)
  const services = deviceServices(device)
  async function openSsh() {
    if (openingSsh || !onOpenSsh) return
    setOpeningSsh(true)
    setError('')
    try { await onOpenSsh(device) }
    catch (cause) { setError(deviceError(cause)) }
    finally { setOpeningSsh(false) }
  }
  const close = () => setAction(null)
  return <section className="device-detail" aria-label={tr("장비 상세")}>
    <section className="workrail-surface device-info planrail-scroll" aria-label={tr("서버 정보")}>
      <header className="device-detail-head">
        <ServerIdentity device={device} rail={rail}><h3>{device.name}</h3></ServerIdentity>
        {onOpenSsh && <button type="button" className="workrail-control workrail-primary" disabled={openingSsh} onClick={() => void openSsh()}>
          <Terminal size={15} aria-hidden="true"/>{tr("SSH 열기")}</button>}
        <div className="device-detail-address">
          <p className="device-address">{sshTarget}</p>
          {device.location && <span className="device-sub">{device.location}</span>}
        </div>
        <DeviceTools label={tr("장비")} disabled={rail.pendingFavorites.has(device.id)} onAction={onManage}/>
      </header>
      {device.description && <p className="device-metadata" aria-label={tr("장비 설명")}>{device.description}</p>}
      {error && <p className="device-error" role="alert">{error}</p>}
      <div className="device-observations">
        <Observation label="SSH" target={sshTarget} now={now} observation={health?.ssh}/>
        <section className="device-service-results" aria-label={tr("제품 서비스 검사 결과")}>
          <header><h4>{tr("제품 서비스")}</h4><ServiceSummary device={device} health={health} now={now}/></header>
          {services.length > 0 && <table aria-label={tr("제품 서비스 검사")}>
            <thead><tr><th>{tr("서비스 이름")}</th><th>{tr("검사 대상")}</th><th>{tr("상태")}</th><th>{tr("알림")}</th><th>{tr("마지막 검사")}</th></tr></thead>
            <tbody>{services.map(({id, name, check, alertsEnabled}) => {
              const result = serviceObservation(health, id)
              const target = check.kind === 'tcp' ? endpoint(device.host, check.port) : check.url
              const alertLabel = name + tr(" 이상 알림 ") + (alertsEnabled ? tr("켜짐") : tr("꺼짐"))
              return <tr key={id}>
                <th scope="row">{name}</th>
                <td><small>{check.kind === 'tcp' ? 'TCP' : 'HTTP(S)'}</small><span className="device-mono">{target}</span></td>
                <td><DeviceStatus observation={result} statusText={result?.state === 'ok' ? tr("정상") : result?.state === 'failed' ? tr("장애") : tr("미확인")} now={now}/>
                  {result?.checking && <small>{tr("검사 중…")}</small>}
                  {result?.message && <small>{result.message}</small>}</td>
                <td><span role="img" title={alertLabel} aria-label={alertLabel} className={alertsEnabled ? 'device-alert-bell' : 'device-alert-off'}>
                  {alertsEnabled ? <Icon name="bell"/> : <BellOff size={14} aria-hidden="true"/>}</span></td>
                <td><DeviceTime at={result?.checkedAt ?? null}/>
                  {result?.lastSuccessAt != null && result.state !== 'ok' && <small>{tr("마지막 성공")} <DeviceTime at={result.lastSuccessAt}/></small>}</td>
              </tr>
            })}</tbody>
          </table>}
        </section>
      </div>
    </section>
    <div className="workrail-surface device-macro-surface">
      <DeviceMacros device={device} rail={rail} addButtonRef={addMacroButton} edit={macro => setAction({ kind: 'edit', macro })}
        remove={macro => setAction({ kind: 'delete', macro })}/>
    </div>
    {action?.kind === 'edit' && <MacroEditor device={device} macro={action.macro} save={rail.save} close={close}/>}
    {action?.kind === 'delete' && <DeviceDialog title={tr("매크로 삭제")} confirm={tr("삭제")} danger onClose={close}
      focusAfterSubmit={() => addMacroButton.current?.focus()}
      onSubmit={() => rail.save({...device, macros: device.macros.filter(item => item.id !== action.macro.id)})}>
      <p>{tr("‘{0}’의 ‘{1}’ 매크로를 삭제할까요?", device.name, action.macro.name)}</p>
    </DeviceDialog>}
  </section>
}

export function DeviceRail({ rail, onOpenSsh }: { rail: DeviceRailController; onOpenSsh?: (device: RailDevice) => void | Promise<void> }) {
  const [action, setAction] = useState<DeviceAction | null>(null)
  const selectedName = useRef<HTMLButtonElement>(null)
  const registerButton = useRef<HTMLButtonElement>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const now = useObservationClock()
  const devices = rail.snapshot.devices
  const selected = rail.selected
  const actionDevice = action && action.kind !== 'create' ? devices.find(device => device.id === action.deviceId) : undefined
  const close = () => setAction(null)
  const times = devices.flatMap(device => {
    const health = rail.snapshot.health[device.id]
    return [health?.ssh.checkedAt ?? 0, ...deviceServices(device).map(service => serviceObservation(health, service.id)?.checkedAt ?? 0)]
  })
  const lastCheck = times.reduce((latest, time) => Math.max(latest, time), 0)
  async function refresh() {
    setRefreshing(true)
    setError('')
    try { await rail.perform(api => api.refresh()) }
    catch (cause) { setError(deviceError(cause)) }
    finally { setRefreshing(false) }
  }
  return <main className="workrail-screen device-screen" aria-label="DeviceRail">
    <div className="device-workarea">
      <header className="device-toolbar"><h2>{tr("서버 목록")}</h2>
        <DeviceTransfer rail={rail} reportError={setError}/>
        <button type="button" className="workrail-control" disabled={(!devices.length && !rail.error) || refreshing}
          onClick={() => { if (rail.error && !rail.ready) void rail.reload(); else void refresh() }}>
          <RefreshCw size={14} aria-hidden="true"/>{refreshing ? tr("검사 중…") : tr("다시 검사")}</button>
        <button ref={registerButton} type="button" className="workrail-control workrail-primary" disabled={!rail.ready} onClick={() => setAction({ kind: 'create' })}>
          <Plus size={15} aria-hidden="true"/>{tr("장비 등록")}</button>
      </header>
      {(error || rail.error) && <p role="alert" className="device-error">{error || rail.error}</p>}
      {rail.favoriteError && <p role="alert" className="device-error">{rail.favoriteError}</p>}
      {rail.ready && devices.length > 0 ? <div className="device-panels">
        <div className="workrail-surface device-list">
          <div className="device-table-scroll planrail-scroll">
            <table className="device-table" aria-label={tr("등록 장비")}>
              <thead><tr><th scope="col">{tr("서버 이름")}</th><th scope="col">SSH</th><th scope="col">{tr("제품 서비스")}</th><th scope="col" aria-label={tr("행 도구")}/></tr></thead>
              <tbody>{devices.map(device => {
                const isSelected = selected?.id === device.id
                const health = rail.snapshot.health[device.id]
                return <tr key={device.id} data-selected={isSelected} onClick={() => rail.selectDevice(device.id)}>
                  <td><ServerIdentity device={device} rail={rail}>
                    <button ref={isSelected ? selectedName : undefined} type="button" className="device-name"
                      data-device-id={device.id} aria-pressed={isSelected}>{device.name}</button>
                  </ServerIdentity></td>
                  <td><DeviceStatus observation={health?.ssh} now={now}/></td>
                  <td><ServiceSummary device={device} health={health} now={now}/></td>
                  <td><DeviceTools label={device.name} disabled={rail.pendingFavorites.has(device.id)}
                    onAction={kind => setAction({ kind, deviceId: device.id })}/></td>
                </tr>
              })}</tbody>
            </table>
          </div>
          <footer className="device-table-footer"><span>{tr("등록 장비 {0}대 · 점검 필요 {1}대", devices.length, rail.needsAttention)}</span><span>{tr("마지막 검사")} <DeviceTime at={lastCheck || null}/></span></footer>
        </div>
        {selected && <DeviceDetail key={selected.id} device={selected} rail={rail} now={now} onOpenSsh={onOpenSsh}
          onManage={kind => setAction({ kind, deviceId: selected.id })}/>}
      </div> : (rail.ready || !rail.error) && <p className="workrail-surface device-empty">
        {rail.ready ? <>{tr("등록한 장비가 없습니다. 장비 등록에서 SSH 주소와 제품 서비스 검사 대상을 입력하세요.")}<span className="device-sub">{tr("점검 필요 {0}대", rail.needsAttention)}</span></> :
          rail.available ? tr("장비를 불러오는 중…") : tr("장비 도구를 사용할 수 없습니다.")}
      </p>}
    </div>
    <DeviceConsole rail={rail}/>
    {action?.kind === 'create' && <DeviceEditor save={rail.save} close={close}/>}
    {action?.kind === 'edit' && actionDevice && <DeviceEditor device={actionDevice} save={rail.save} close={close}/>}
    {action?.kind === 'delete' && actionDevice && <DeviceDialog title={tr("장비 삭제")} confirm={tr("삭제")} danger onClose={close}
      focusAfterSubmit={() => {
        const next = selectedName.current
        if (next && next.dataset.deviceId !== actionDevice.id) next.focus()
        else registerButton.current?.focus()
      }}
      onSubmit={() => rail.remove(actionDevice.id)}>
      <p>{tr("‘{0}’ 장비와 이 장비에 저장한 매크로를 삭제할까요?", actionDevice.name)}</p>
    </DeviceDialog>}
  </main>
}
