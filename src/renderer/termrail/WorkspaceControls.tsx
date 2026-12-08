import { tr } from '../../shared/locale'
import {useLayoutEffect, useRef, useState, type FormEvent} from 'react'
import {hostError, portError} from '../../shared/termrail-endpoint'
import { IconButton } from '../components/Icon'
import { StartupFileField } from '../components/StartupFileField'
import type {Profile} from './layout'
import {useStartupFile} from './useStartupFile'
import './workspace-dialog.css'

export type Editor =
  | {kind: 'add' | 'connect'; anchor: HTMLElement}
  | {kind: 'edit' | 'delete'; profile: Profile; anchor: HTMLElement}
  | {kind: 'layout'; name: string; anchor: HTMLElement}

type Field = 'name' | 'host' | 'port'

export function WorkspaceDialog({editor, profiles, temporaryProfiles = [], close, saveProfile, saveLayout, removeProfile, report}: {
  editor: Editor; profiles: Profile[]; temporaryProfiles?: Profile[]; close: () => void
  saveProfile: (profile: Profile, connect: boolean) => void; saveLayout: (name: string, registrations: Profile[]) => void
  removeProfile: (profile: Profile) => void; report?: (message: string) => void
}) {
  const source = 'profile' in editor ? editor.profile : undefined
  const layout = editor.kind === 'layout'
  const server = !layout && editor.kind !== 'delete'
  const [name, setName] = useState(layout ? editor.name : source?.name ?? '')
  const [host, setHost] = useState(source?.host ?? '')
  const [port, setPort] = useState(String(source?.port ?? 22))
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({})
  const [error, setError] = useState('')
  const [registrationNames, setRegistrationNames] = useState<Record<string,string>>({})
  const ref = useRef<HTMLDialogElement>(null)
  const heading = layout ? tr("레이아웃 저장") : editor.kind === 'edit' ? tr("서버 수정")
    : editor.kind === 'delete' ? tr("서버 삭제") : editor.kind === 'connect' ? tr("새 터미널") : tr("서버 추가")
  const endpoint = {host: host.trim(), port: Number(port)}
  const startup = useStartupFile(source, endpoint, report ?? setError)
  const registrationName = (profile: Profile) => registrationNames[profile.id] ?? profile.name.slice(0, 60)

  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    const firstInput = dialog.querySelector('input')
    if (firstInput) {
      firstInput.focus()
      firstInput.select()
    } else dialog.querySelector<HTMLButtonElement>('.glass-popup-footer button')?.focus()
    return () => dialog.close()
  }, [])

  function dismiss() {ref.current?.close(); close(); editor.anchor.focus()}
  function fieldError(field: Field) {
    if (field === 'host') return hostError(endpoint.host)
    if (field === 'port') return portError(port)
    const trimmed = name.trim()
    if (!trimmed) return tr("이름을 입력하세요.")
    return server && profiles.some(p => p.id !== source?.id && p.name === trimmed) ? tr("이미 사용 중인 서버 이름입니다.") : ''
  }
  function validate(fields: Field[]) {
    const next = Object.fromEntries(fields.map(field => [field, fieldError(field)]))
    setErrors(old => ({...old, ...next}))
    const first = fields.find(field => next[field])
    if (first) ref.current?.querySelector<HTMLInputElement>('input[name="' + first + '"]')?.focus()
    return !first
  }
  function input(field: Field, label: string, value: string, update: (value: string) => void, maxLength?: number) {
    const id = 'termrail-field-' + field
    return <div className="termrail-field">
      <label htmlFor={id}>{label}</label>
      <input id={id} name={field} required disabled={startup.busy} value={value} maxLength={maxLength}
        autoFocus={field === 'name'} inputMode={field === 'port' ? 'numeric' : undefined}
        aria-invalid={errors[field] ? true : undefined} aria-describedby={errors[field] ? id + '-error' : undefined}
        onChange={e => {update(e.target.value); setErrors(old => ({...old, [field]: ''}))}}
        onBlur={() => {if (!server || value.trim()) setErrors(old => ({...old, [field]: fieldError(field)}))}}/>
      {errors[field] && <span id={id + '-error'} role="alert">{errors[field]}</span>}
    </div>
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (startup.busy) return
    setError('')
    try {
      if (editor.kind === 'delete') removeProfile(editor.profile)
      else if (layout) {
        if (!validate(['name'])) return
        const names = new Set(profiles.map(p => p.name))
        const registrations = temporaryProfiles.map(profile => {
          const name = registrationName(profile).trim()
          if (!name) throw Error('‘' + profile.name + tr("’ 서버의 등록 이름을 입력하세요."))
          if (names.has(name)) throw Error('‘' + name + tr("’ 이름을 이미 사용 중입니다. 다른 서버 이름을 입력하세요."))
          names.add(name)
          return {...profile, name}
        })
        saveLayout(name.trim(), registrations)
      } else {
        if (!validate(['name', 'host', 'port'])) return
        await startup.save(file => {
          saveProfile({id: source?.id ?? crypto.randomUUID(), name: name.trim(), ...endpoint,
            ...(file ? {startup: file} : {})}, editor.kind === 'connect')
        }, dismiss)
        return
      }
      dismiss()
    } catch (cause) {setError(cause instanceof Error ? cause.message : tr("저장할 수 없습니다."))}
  }
  return <dialog ref={ref} aria-label={heading} className="glass-popup termrail-dialog termrail-workspace-dialog"
    data-standard-dialog={editor.kind === 'add' || editor.kind === 'edit' || layout || undefined}
    onCancel={e => {e.preventDefault(); dismiss()}}>
    <div className="glass-popup-heading">
      <h2 className="glass-popup-title">{heading}</h2>
      <IconButton icon="close" label={tr("{0} 닫기", heading)} onClick={dismiss}/>
    </div>
    <form className="glass-popup-form" noValidate onSubmit={submit}>
      <div className="glass-popup-body">
        {editor.kind === 'delete' ? <p>{tr("‘{0}’ 서버를 삭제할까요? 이 서버를 사용하는 저장된 레이아웃은 열 수 없게 됩니다.", editor.profile.name)}</p>
          : input('name', layout ? tr("레이아웃 이름") : tr("서버 이름"), name, setName, layout ? 40 : 60)}
        {layout && <p className="termrail-layout-description">{tr("모든 작업 탭, 분할 비율, 별도 창 배치를 함께 저장합니다.")}</p>}
        {layout && temporaryProfiles.length > 0 && <fieldset className="termrail-registrations">
          <legend>{tr("레이아웃에 포함할 임시 서버 등록")}</legend>
          {temporaryProfiles.map(profile => <div className="termrail-field" key={profile.id}>
            <label htmlFor={'register-' + profile.id}>{tr("{0} 등록 이름", profile.name)}</label>
            <small>{profile.host} {tr("· 포트")} {profile.port}</small>
            <input id={'register-' + profile.id} required maxLength={60} value={registrationName(profile)}
              onChange={e => setRegistrationNames({...registrationNames, [profile.id]:e.target.value})}/>
          </div>)}
        </fieldset>}
        {server && <>
          <div className="termrail-endpoint">
            {input('host', tr("호스트"), host, setHost)}
            {input('port', tr("포트"), port, setPort)}
          </div>
          <StartupFileField fileName={startup.name} disabled={startup.busy}
            onPick={startup.pick} onRemove={startup.remove}/>
          {startup.endpointChanged && <p role="status">{tr("주소나 포트가 바뀌었습니다. 시작 파일을 사용하려면 다시 가져오세요.")}</p>}
          {startup.pickError && <p role="alert">{startup.pickError}</p>}
        </>}
        {error && <p role="alert">{error}</p>}
      </div>
      <div className="glass-popup-footer"><button className="workrail-control" type="button" onClick={dismiss}>{tr("취소")}</button>
        <button className="workrail-control workrail-primary" type="submit" disabled={startup.busy}>{editor.kind === 'connect' ? tr("저장하고 연결") : editor.kind === 'delete' ? tr("삭제")
          : layout && temporaryProfiles.length ? tr("서버 등록 및 레이아웃 저장") : tr("저장")}</button></div>
    </form>
  </dialog>
}
