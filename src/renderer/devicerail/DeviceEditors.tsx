import { useEffect, useState } from 'react'
import { Star } from 'lucide-react'
import type { DeviceCheck, DeviceMacro, DeviceStartupSelection, RailDevice } from '../../shared/device-rail'
import { deviceServiceUrlError } from '../../shared/device-validation'
import { hostError, portError } from '../../shared/termrail-endpoint'
import { Icon } from '../components/Icon'
import {StartupModeField} from '../components/StartupModeField'
import { Select } from '../components/Select'
import { Switch } from '../components/ui/switch'
import { DeviceDialog } from './DeviceDialog'
import { endpoint } from './DeviceMacros'
import { deviceError } from './useDeviceRail'

const blank: RailDevice = { id:'', name:'', host:'', port:22, location:'', description:'', favorite:false, service:{kind:'none'}, macros:[] }
const serviceOptions = [
  { value: 'none', label: '미설정' },
  { value: 'http', label: 'HTTP(S) 상태 URL' },
  { value: 'tcp', label: 'TCP 포트' },
]

type DeviceField = 'name' | 'host' | 'sshPort' | 'url' | 'productPort'

export function DeviceEditor({ device = blank, save, close }: {
  device?: RailDevice; save: (device: RailDevice) => Promise<void>; close: () => void
}) {
  const [draft, setDraft] = useState<RailDevice>(() => ({ ...device, alertsEnabled: device.alertsEnabled ?? false }))
  const [sshPort, setSshPort] = useState(String(device.port))
  const [serviceKind, setServiceKind] = useState(device.service.kind)
  const [url, setUrl] = useState(device.service.kind === 'http' ? device.service.url : '')
  const [productPort, setProductPort] = useState(device.service.kind === 'tcp' ? String(device.service.port) : '')
  const [errors, setErrors] = useState<Partial<Record<DeviceField,string>>>({})
  const favoriteColor = draft.favorite ? 'var(--workrail-favorite)' : undefined
  function update(patch: Partial<RailDevice>) { setDraft(current => ({...current, ...patch})) }
  function fieldError(field: DeviceField) {
    switch (field) {
      case 'name': return draft.name.trim() ? '' : '장비 이름을 입력하세요.'
      case 'host': return hostError(draft.host.trim())
      case 'sshPort': return portError(sshPort)
      case 'productPort': return portError(productPort)
      case 'url': return deviceServiceUrlError(url)
    }
  }
  function validate(form: HTMLFormElement) {
    const fields: DeviceField[] = ['name', 'host', 'sshPort']
    if (serviceKind === 'http') fields.push('url')
    if (serviceKind === 'tcp') fields.push('productPort')
    const next = Object.fromEntries(fields.map(field => [field, fieldError(field)]))
    setErrors(next)
    const first = fields.find(field => next[field])
    if (first) form.querySelector<HTMLInputElement>('input[name="' + first + '"]')?.focus()
    return !first
  }
  function attrs(field: DeviceField, value: string, write: (value: string) => void) {
    return {name: field, id: 'device-field-' + field, value, required: true,
      'aria-invalid': errors[field] ? true : undefined,
      'aria-describedby': errors[field] ? 'device-error-' + field : undefined,
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
        write(event.target.value)
        setErrors(previous => ({...previous, [field]: ''}))
      },
      onBlur: () => { if (value.trim()) setErrors(previous => ({...previous, [field]: fieldError(field)})) },
    } as const
  }
  function error(field: DeviceField) {
    return errors[field] && <small className="device-field-error" id={'device-error-' + field} role="alert">{errors[field]}</small>
  }
  async function submit() {
    const service: DeviceCheck = serviceKind === 'http' ? {kind: 'http', url: url.trim()} :
      serviceKind === 'tcp' ? {kind: 'tcp', port: Number(productPort)} : {kind: 'none'}
    await save({...draft, name: draft.name.trim(), host: draft.host.trim(), port: Number(sshPort),
      location: device.location, macros: device.macros, service})
  }
  return <DeviceDialog title={device.id ? '장비 수정' : '장비 등록'} confirm="저장" keepOpenOnOutside={!device.id} validate={validate} onSubmit={submit} onClose={close}>
    <div><label>장비 이름<input maxLength={256} {...attrs('name', draft.name, name => update({name}))}/></label>{error('name')}</div>
    <div className="device-input-pair">
      <div><label>SSH 주소<input autoCapitalize="none" spellCheck={false} maxLength={253} {...attrs('host', draft.host, host => update({host}))}/></label>{error('host')}</div>
      <div><label>SSH 포트<input inputMode="numeric" {...attrs('sshPort', sshPort, setSshPort)}/></label>{error('sshPort')}</div>
    </div>
    <label>설명<textarea rows={2} maxLength={16384} value={draft.description} onChange={e => update({description:e.target.value})}/></label>
    <div className="device-service-field">
      <label htmlFor="device-service-kind">제품 서비스 검사</label>
      <Select id="device-service-kind" label="제품 서비스 검사" value={serviceKind} options={serviceOptions}
        onChange={kind => setServiceKind(kind as DeviceCheck['kind'])}/>
    </div>
    {serviceKind === 'http' && <div className="device-service-field"><label>상태 URL<input type="url" autoCapitalize="none" spellCheck={false} maxLength={8192} {...attrs('url', url, setUrl)} aria-describedby={errors.url ? 'device-error-url' : 'device-service-hint'}/></label>{error('url')}
      <small id="device-service-hint">HTTP 상태 코드 200~299를 정상으로 표시합니다.</small></div>}
    {serviceKind === 'tcp' && <div className="device-service-field"><label>제품 포트<input inputMode="numeric" {...attrs('productPort', productPort, setProductPort)} aria-describedby={errors.productPort ? 'device-error-productPort' : 'device-service-hint'}/></label>{error('productPort')}
      <small id="device-service-hint">이 포트에 TCP로 연결할 수 있는지 확인합니다.</small></div>}
    <section className="reminder-fields" aria-labelledby="device-alerts-heading">
      <h3 id="device-alerts-heading">알림</h3>
      <div className="reminder-options">
        <label htmlFor="device-alerts-enabled"><Icon name="bell"/>
          <Switch className="reminder-switch" id="device-alerts-enabled" checked={draft.alertsEnabled}
            onCheckedChange={alertsEnabled => update({ alertsEnabled })}/>장비 이상 알림
        </label>
      </div>
    </section>
    <div className="reminder-options">
      <label htmlFor="device-favorite"><Star className="icon" aria-hidden="true" color={favoriteColor} fill={favoriteColor ?? 'none'}/>
        <Switch className="reminder-switch" id="device-favorite" checked={draft.favorite}
          onCheckedChange={favorite => update({ favorite })}/>즐겨찾기
      </label>
    </div>
  </DeviceDialog>
}

type MacroAttachment =
  | {kind:'none'|'missing'}
  | {kind:'saved'; ref:NonNullable<DeviceMacro['startup']>}
  | {kind:'selected'; name:string}

export function MacroEditor({ device, macro, save, close }: {
  device: RailDevice; macro?: DeviceMacro; save: (device: RailDevice, selection?:DeviceStartupSelection) => Promise<void>; close: () => void
}) {
  const [name, setName] = useState(macro?.name ?? '')
  const [commands, setCommands] = useState(macro?.commands ?? '')
  const [macroId] = useState(() => macro?.id ?? crypto.randomUUID())
  const [editorId] = useState(() => crypto.randomUUID())
  const [attachment,setAttachment] = useState<MacroAttachment>(() => macro?.startup
    ? {kind:'saved',ref:macro.startup} : {kind:macro?.requiresStartup ? 'missing' : 'none'})
  const fileName = attachment.kind === 'saved' ? attachment.ref.name :
    attachment.kind === 'selected' ? attachment.name : undefined
  const [fileLines,setFileLines] = useState(macro?.startupMode === 'lines')
  const [picking,setPicking] = useState(false)
  const [pickError,setPickError] = useState('')
  useEffect(() => () => { void window.deviceRail?.finishStartup(editorId).catch(() => {}) },[editorId])

  async function pick() {
    if (picking || !window.deviceRail) return
    setPicking(true)
    setPickError('')
    try {
      const selected = await window.deviceRail.pickStartup(device.id,macroId,editorId)
      if (selected) {
        setAttachment({kind:'selected',name:selected})
        setFileLines(true)
      }
    } catch (error) {setPickError(deviceError(error))}
    finally {setPicking(false)}
  }
  async function remove() {
    try {
      if (attachment.kind === 'selected') await window.deviceRail?.finishStartup(editorId)
      setAttachment({kind:'none'})
      setPickError('')
    } catch (error) {setPickError(deviceError(error))}
  }
  async function submit() {
    if (picking) throw new Error('파일 선택을 마친 뒤 저장하세요.')
    const next: DeviceMacro = {id:macroId, name:name.trim(), commands}
    if (fileName && fileLines) next.startupMode = 'lines'
    if (attachment.kind === 'saved') next.startup = attachment.ref
    if (attachment.kind === 'missing' || attachment.kind === 'selected') next.requiresStartup = true
    const macros = macro ? device.macros.map(item => item.id === macro.id ? next : item) : [...device.macros, next]
    if (attachment.kind === 'selected') await save({...device,macros},{macroId,editorId})
    else await save({...device,macros})
  }
  return <DeviceDialog title={macro ? '매크로 수정' : '매크로 추가'} confirm="저장" showCloseButton onSubmit={submit} onClose={close}>
    <section className="device-macro-target" aria-labelledby="device-macro-target-heading">
      <h3 id="device-macro-target-heading">대상 서버</h3>
      <div><strong>{device.name}</strong><span className="device-address device-mono">{endpoint(device.host, device.port)}</span></div>
    </section>
    <label>매크로 이름<input autoFocus required maxLength={256} value={name} onChange={e => setName(e.target.value)}/></label>
    <section className="device-service-field" aria-labelledby="device-startup-heading">
      <h3 id="device-startup-heading">시작 파일</h3>
      <div className="device-startup-controls">
        <button type="button" className="workrail-control" disabled={picking} onClick={() => void pick()}>
          {fileName ? '파일 교체' : attachment.kind === 'missing' ? '시작 파일 다시 선택' : '파일 선택'}
        </button>
        {fileName && <span>{fileName}</span>}
        {(attachment.kind !== 'none') && <button type="button" className="workrail-control" disabled={picking} onClick={() => void remove()}>첨부 제거</button>}
      </div>
      {fileName && <StartupModeField lines={fileLines} change={setFileLines} disabled={picking}/>}
      <small>UTF-8 파일의 첫 줄은 <code># workrail-user: 아이디</code>, 둘째 줄은 <code># workrail-password: 비밀번호</code>입니다.
        디버그 비밀번호는 파일에서 지우고 실행 중 비밀번호 입력란에 입력하세요.</small>
      {pickError && <p role="alert" className="device-error">{pickError}</p>}
    </section>
    <label>셸 명령<textarea className="device-code-field" rows={7} spellCheck={false} autoCapitalize="none" required={attachment.kind === 'none'} maxLength={65536}
      value={commands} onChange={e => setCommands(e.target.value)}/></label>
  </DeviceDialog>
}
