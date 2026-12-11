import { tr } from '../../shared/locale'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Star } from 'lucide-react'
import { deviceServices, type NamedDeviceService, type DeviceMacro, type DeviceStartupSelection, type RailDevice } from '../../shared/device-rail'
import { deviceServiceUrlError } from '../../shared/device-validation'
import { hostError, portError } from '../../shared/termrail-endpoint'
import { Icon, IconButton } from '../components/Icon'
import { StartupFileField } from '../components/StartupFileField'
import { Select } from '../components/Select'
import { Switch } from '../components/ui/switch'
import { DeviceDialog } from './DeviceDialog'
import { endpoint } from './DeviceMacros'
import { deviceError } from './useDeviceRail'
import './device-editor.css'

const blank: RailDevice = { id:'', name:'', host:'', port:22, location:'', description:'', favorite:false, service:{kind:'none'}, macros:[] }

export function copyDeviceDraft(source: RailDevice): RailDevice {
  const suffix = tr(" 복사본")
  return {
    id: '', name: source.name.slice(0, 256 - suffix.length) + suffix, favorite: false,
    host: source.host, port: source.port, location: source.location, description: source.description,
    alertsEnabled: !!source.alertsEnabled, service: {kind: 'none'},
    services: deviceServices(source).map(({name, check, alertsEnabled}) => ({
      id: crypto.randomUUID(), name, check: {...check}, alertsEnabled,
    })),
    macros: source.macros.map(({name, commands, startup, requiresStartup}) => ({
      id: crypto.randomUUID(), name, commands, ...(startup || requiresStartup ? {requiresStartup: true} : {}),
    })),
  }
}

const serviceOptions = [
  { value: 'http', get label() { return tr("HTTP(S) 상태 URL") } },
  { value: 'tcp', get label() { return tr("TCP 포트") } },
]

type ServiceDraft = {id: string; name: string; kind: 'http' | 'tcp'; url: string; port: string; alertsEnabled: boolean}

export function DeviceEditor({ device = blank, save, close }: {
  device?: RailDevice; save: (device: RailDevice) => Promise<void>; close: () => void
}) {
  const [draft, setDraft] = useState<RailDevice>(() => ({ ...device, alertsEnabled: device.alertsEnabled ?? false }))
  const [sshPort, setSshPort] = useState(String(device.port))
  const [rows, setRows] = useState<ServiceDraft[]>(() => deviceServices(device).map(({id, name, check, alertsEnabled}) => ({
    id, name, kind: check.kind, url: check.kind === 'http' ? check.url : '',
    port: check.kind === 'tcp' ? String(check.port) : '', alertsEnabled,
  })))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const addButton = useRef<HTMLButtonElement>(null)
  const focusRow = useRef<string | null>(null)
  useLayoutEffect(() => {
    const id = focusRow.current
    if (!id) return
    focusRow.current = null
    const input = addButton.current?.form?.elements.namedItem(id + '-name')
    if (input instanceof HTMLInputElement) {
      input.focus()
      input.closest('.device-service-row')?.scrollIntoView?.({block: 'nearest'})
    }
  }, [rows])

  function addService() {
    const id = crypto.randomUUID()
    focusRow.current = id
    setRows(current => [...current, {id, name: '', kind: 'tcp', port: '', url: '', alertsEnabled: false}])
  }
  function removeService(index: number) {
    focusRow.current = (rows[index + 1] ?? rows[index - 1])?.id ?? null
    if (!focusRow.current) addButton.current?.focus()
    setRows(current => current.filter(row => row.id !== rows[index].id))
  }
  function updateRow(id: string, patch: Partial<ServiceDraft>) {
    setRows(current => current.map(row => row.id === id ? {...row, ...patch} : row))
  }
  const favoriteColor = draft.favorite ? 'var(--workrail-favorite)' : undefined
  function update(patch: Partial<RailDevice>) { setDraft(current => ({...current, ...patch})) }
  function fieldErrors() {
    const next: Record<string, string> = {
      name: draft.name.trim() ? '' : tr("장비 이름을 입력하세요."),
      host: hostError(draft.host.trim()), sshPort: portError(sshPort),
    }
    const names = new Set<string>()
    for (const row of rows) {
      const name = row.name.trim()
      next[row.id + '-name'] = !name ? tr("서비스 이름을 입력하세요.") : names.has(name) ? tr("같은 이름의 서비스가 있습니다.") : ''
      names.add(name)
      next[row.id + '-target'] = row.kind === 'tcp' ? portError(row.port) : deviceServiceUrlError(row.url)
    }
    return next
  }
  function validate(form: HTMLFormElement) {
    const next = fieldErrors()
    setErrors(next)
    const first = Object.keys(next).find(key => next[key])
    if (first) (form.elements.namedItem(first) as HTMLInputElement)?.focus()
    return !first
  }
  function attrs(field: string, value: string, write: (value: string) => void) {
    return {name: field, id: 'device-field-' + field, value, required: true,
      'aria-invalid': errors[field] ? true : undefined,
      'aria-describedby': errors[field] ? 'device-error-' + field : undefined,
      onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
        write(event.target.value)
        setErrors(previous => ({...previous, [field]: ''}))
      },
      onBlur: () => { if (value.trim()) setErrors(previous => ({...previous, [field]: fieldErrors()[field]})) },
    } as const
  }
  function error(field: string) {
    return errors[field] && <small className="device-field-error" id={'device-error-' + field} role="alert">{errors[field]}</small>
  }
  async function submit() {
    const services = rows.map<NamedDeviceService>(row => ({
      id: row.id, name: row.name.trim(), alertsEnabled: row.alertsEnabled,
      check: row.kind === 'http' ? {kind: 'http', url: row.url.trim()} : {kind: 'tcp', port: Number(row.port)},
    }))
    await save({...draft, name: draft.name.trim(), host: draft.host.trim(), port: Number(sshPort),
      location: device.location, macros: device.macros, service: {kind:'none'}, services})
  }
  return <DeviceDialog title={device.id ? tr("장비 수정") : tr("장비 등록")} confirm={tr("저장")} showCloseButton className="device-named-editor" keepOpenOnOutside={!device.id} validate={validate} onSubmit={submit} onClose={close}>
    <div className="device-editor-identity">
      <div><label>{tr("장비 이름")}<input autoFocus maxLength={256} {...attrs('name', draft.name, name => update({name}))}/></label>{error('name')}</div>
      <div><label>{tr("SSH 주소")}<input autoCapitalize="none" spellCheck={false} maxLength={253} {...attrs('host', draft.host, host => update({host}))}/></label>{error('host')}</div>
      <div><label>{tr("SSH 포트")}<input inputMode="numeric" {...attrs('sshPort', sshPort, setSshPort)}/></label>{error('sshPort')}</div>
    </div>
    <div className="device-editor-switches reminder-options">
      <label htmlFor="device-alerts-enabled"><Icon name="bell"/>
        <Switch className="reminder-switch" id="device-alerts-enabled" checked={draft.alertsEnabled}
          onCheckedChange={alertsEnabled => update({ alertsEnabled })}/>{tr("SSH 이상 알림")}</label>
      <label htmlFor="device-favorite"><Star className="icon" aria-hidden="true" color={favoriteColor} fill={favoriteColor ?? 'none'}/>
        <Switch className="reminder-switch" id="device-favorite" checked={draft.favorite}
          onCheckedChange={favorite => update({ favorite })}/>{tr("즐겨찾기")}</label>
    </div>
    <label>{tr("설명")}<textarea rows={2} maxLength={16384} value={draft.description} onChange={e => update({description:e.target.value})}/></label>
    <section className="device-service-editor" aria-label={tr("제품 서비스")}>
      <div className="device-service-heading">
        <h3>{tr("제품 서비스")} <small>{tr("{0}개", rows.length)}</small></h3>
        <button type="button" ref={addButton} className="workrail-control" onClick={addService}><Icon name="plus"/>{tr("서비스 추가")}</button>
      </div>
      {rows.length === 0 ? <small className="workrail-muted">{tr("등록한 서비스가 없습니다.")}</small> : <>
        <div className="device-service-grid planrail-scroll">
          <div className="device-service-headings" aria-hidden="true">
            <span>{tr("서비스 이름")}</span><span>{tr("검사 방식")}</span><span>{tr("제품 포트 / 상태 URL")}</span><span>{tr("이상 알림")}</span><span>{tr("제거")}</span>
          </div>
          {rows.map((row, index) => <div key={row.id} className="device-service-row" role="group" aria-label={tr("서비스 ") + (index + 1)}>
            <div><input aria-label={tr("서비스 이름")} placeholder={tr("서비스 이름")} maxLength={256}
              {...attrs(row.id + '-name', row.name, name => updateRow(row.id, {name}))}/>
              {error(row.id + '-name')}</div>
            <Select id={row.id + '-kind'} label={tr("검사 방식")} value={row.kind} options={serviceOptions} escapeClipping
              onChange={kind => {
                updateRow(row.id, {kind: kind as ServiceDraft['kind']})
                setErrors(previous => ({...previous, [row.id + '-target']: ''}))
              }}/>
            <div className="device-service-target">
              {row.kind === 'http' ? <input type="url" aria-label={tr("상태 URL")} placeholder="https://" autoCapitalize="none" spellCheck={false} maxLength={8192}
                {...attrs(row.id + '-target', row.url, url => updateRow(row.id, {url}))}/> :
                <input aria-label={tr("제품 포트")} placeholder={tr("포트")} inputMode="numeric"
                  {...attrs(row.id + '-target', row.port, port => updateRow(row.id, {port}))}/>}
              {error(row.id + '-target')}
            </div>
            <div className="device-service-alert reminder-options">
              <Switch className="reminder-switch" aria-label={tr("이 서비스 이상 알림")} checked={row.alertsEnabled}
                onCheckedChange={alertsEnabled => updateRow(row.id, {alertsEnabled})}/>
            </div>
            <IconButton icon="trash" className="device-service-remove" label={(row.name.trim() || tr("서비스 ") + (index + 1)) + tr(" 제거")}
              onClick={() => removeService(index)}/>
          </div>)}
        </div>
        {draft.host && rows.some(row => row.kind === 'tcp') && <small className="workrail-muted">{tr("TCP 검사 호스트")} <span className="device-mono">{draft.host}</span></small>}
      </>}
    </section>
  </DeviceDialog>
}

type MacroAttachment =
  | {kind:'none'|'missing'}
  | {kind:'saved'; ref:NonNullable<DeviceMacro['startup']>}
  | {kind:'selected'; name:string}

export function MacroEditor({ device, macro, save, close }: {
  device: RailDevice; macro?: DeviceMacro; save: (device: RailDevice, selection?:DeviceStartupSelection) => Promise<void>; close: () => void
}) {
  const [original] = useState(() => ({
    name: macro?.name ?? '',
    commands: macro?.commands ?? '',
    attachment: (macro?.startup ? {kind:'saved', ref:macro.startup}
      : {kind:macro?.requiresStartup ? 'missing' : 'none'}) satisfies MacroAttachment,
  }))
  const [name, setName] = useState(original.name)
  const [commands, setCommands] = useState(original.commands)
  const [macroId] = useState(() => macro?.id ?? crypto.randomUUID())
  const [editorId] = useState(() => crypto.randomUUID())
  const [attachment,setAttachment] = useState<MacroAttachment>(original.attachment)
  const dirty = name !== original.name || commands !== original.commands || attachment.kind !== original.attachment.kind
  const fileName = attachment.kind === 'saved' ? attachment.ref.name :
    attachment.kind === 'selected' ? attachment.name : undefined
  const [changingFile,setChangingFile] = useState(false)
  const fileOperation = useRef(false)
  const [pickError,setPickError] = useState('')
  useEffect(() => () => { void window.deviceRail?.finishStartup(editorId).catch(() => {}) },[editorId])

  async function changeAttachment(action: 'pick' | 'remove') {
    const api = window.deviceRail
    if (fileOperation.current || !api) return
    fileOperation.current = true
    setChangingFile(true)
    setPickError('')
    try {
      if (action === 'pick') {
        const selected = await api.pickStartup(device.id,macroId,editorId)
        if (selected) setAttachment({kind:'selected', name:selected})
      } else {
        if (attachment.kind === 'selected') await api.finishStartup(editorId)
        setAttachment({kind:'none'})
      }
    } catch (error) {
      setPickError(deviceError(error))
    } finally {
      fileOperation.current = false
      setChangingFile(false)
    }
  }
  async function submit() {
    if (fileOperation.current) throw new Error(tr("파일 선택을 마친 뒤 저장하세요."))
    const next: DeviceMacro = {id:macroId, name:name.trim(), commands}
    if (attachment.kind === 'saved') next.startup = attachment.ref
    if (attachment.kind === 'missing' || attachment.kind === 'selected') next.requiresStartup = true
    const macros = macro ? device.macros.map(item => item.id === macro.id ? next : item) : [...device.macros, next]
    if (attachment.kind === 'selected') await save({...device,macros},{macroId,editorId})
    else await save({...device,macros})
  }
  return <DeviceDialog title={macro ? tr("매크로 수정") : tr("매크로 추가")} confirm={tr("저장")} showCloseButton keepOpenOnOutside
    className="device-macro-editor" discardMessage={dirty ? tr("저장하지 않은 매크로 변경사항이 있습니다.") : undefined} disabled={changingFile} onSubmit={submit} onClose={close}>
    <section className="device-macro-target" aria-labelledby="device-macro-target-heading">
      <h3 id="device-macro-target-heading">{tr("대상 서버")}</h3>
      <div><strong>{device.name}</strong><span className="device-address device-mono">{endpoint(device.host, device.port)}</span></div>
    </section>
    <label>{tr("매크로 이름")}<input autoFocus required maxLength={256} value={name} onChange={e => setName(e.target.value)}/></label>
    <StartupFileField fileName={fileName} missing={attachment.kind === 'missing'} disabled={changingFile} onPick={() => void changeAttachment('pick')} onRemove={() => void changeAttachment('remove')}/>
    {pickError && <p role="alert" className="device-error">{pickError}</p>}
    <div className="device-service-field">
      <label>{tr("셸 명령")}<textarea className="device-code-field" rows={3} spellCheck={false} autoCapitalize="none" required={attachment.kind === 'none'} maxLength={65536}
        aria-describedby="device-commands-hint" value={commands} onChange={e => setCommands(e.target.value)}/></label>
      <small id="device-commands-hint">{tr("시작 파일이 있으면 이어서 같은 셸에서 실행합니다.")}</small>
    </div>
  </DeviceDialog>
}
