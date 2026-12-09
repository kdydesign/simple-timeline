import {useId, useState, type FormEvent, type InputHTMLAttributes} from 'react'
import type {FileRailProfile, FileRailProfileInput} from '../../shared/filerail'
import {fileRailPathError} from '../../shared/filerail-path'
import {tr} from '../../shared/locale'
import {hostError, portError} from '../../shared/termrail-endpoint'
import {errorMessage, FileDialog} from './Dialogs'

const fields = ['name', 'host', 'port', 'username', 'password', 'localStart', 'remoteStart'] as const
type Field = typeof fields[number]

function fieldError(field: Field, raw: string, connect: boolean): string {
  const value = raw.trim()
  switch (field) {
    case 'name':
    case 'username':
      if (!value) return field === 'name' ? tr("이름을 입력하세요.") : tr("사용자 이름을 입력하세요.")
      if (/[\x00-\x1f\x7f]/u.test(raw)) return tr("제어 문자를 제외하고 입력하세요.")
      if (field === 'username' && value.length > 256) return tr("사용자 이름은 256자 이내로 입력하세요.")
      return ''
    case 'host': return hostError(value)
    case 'port': return portError(value)
    case 'password': return connect && !raw ? tr("이번 연결에 사용할 비밀번호를 입력하세요.") : ''
    case 'localStart': {
      const windows = /^Win/i.test(navigator.platform)
      return value ? fileRailPathError(windows ? raw.trimStart() : value, windows) : ''
    }
    case 'remoteStart': return value ? fileRailPathError(value, false) : ''
  }
}

export function ServerDialog({profile, close, save}: {
  profile?: FileRailProfile; close(): void; save(input: FileRailProfileInput, password?: string): Promise<void>
}) {
  const prefix = useId()
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const data = new FormData(form)
    const value = (field: Field) => String(data.get(field) ?? '')
    const connect = ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value === 'connect'
    const next = Object.fromEntries(fields.map(field => [field, fieldError(field, value(field), connect)]))
    setErrors(next)
    setError('')
    const first = fields.find(field => next[field])
    if (first) {
      const input = form.elements.namedItem(first) as HTMLInputElement
      const group = input.closest('details')
      if (group) group.open = true
      input.focus()
      return
    }
    const localStart = value('localStart').trim()
    const remoteStart = value('remoteStart').trim()
    setBusy(true)
    try {
      await save({name:value('name').trim(), host:value('host').trim(), port:Number(value('port')), username:value('username').trim(),
        ...(localStart && {localStart}), ...(remoteStart && {remoteStart})}, connect ? value('password') : undefined)
    } catch (reason) {setError(errorMessage(reason)); setBusy(false)}
  }

  function input(field: Field, label: string, props: InputHTMLAttributes<HTMLInputElement>, hint?: string) {
    const id = `${prefix}-${field}`
    const description = [hint && id + '-hint', errors[field] && id + '-error'].filter(Boolean).join(' ')
    return <div className="termrail-field">
      <label htmlFor={id}>{label}</label>
      <input {...props} name={field} id={id} disabled={busy} aria-invalid={errors[field] ? true : undefined}
        aria-describedby={description || undefined} onChange={event => {
          if (errors[field]) {
            const message = fieldError(field, event.currentTarget.value, field === 'password')
            setErrors(old => ({...old, [field]:message}))
          }
        }}/>
      {hint && <small id={id + '-hint'}>{hint}</small>}
      {errors[field] && <span role="alert" id={id + '-error'}>{errors[field]}</span>}
    </div>
  }
  const paths = <>
    {input('localStart', profile ? tr("내 컴퓨터 시작 폴더") : tr("내 컴퓨터"), {defaultValue:profile?.localStart, placeholder:tr("기본값: 내 홈 폴더"), spellCheck:false})}
    {input('remoteStart', profile ? tr("서버 시작 폴더") : tr("서버"), {defaultValue:profile?.remoteStart, placeholder:tr("기본값: SFTP 로그인 폴더"), spellCheck:false})}
  </>
  return <FileDialog title={profile ? tr("서버 수정") : tr("서버 추가")} close={close} busy={busy}>
    <form className="glass-popup-form" onSubmit={submit} autoComplete="off" noValidate>
      <div className="glass-popup-body">
        {input('name', tr("서버 이름"), {defaultValue:profile?.name, required:true, maxLength:60, placeholder:tr("예: QA 장비")})}
        <div className="termrail-endpoint">
          {input('host', tr("호스트"), {defaultValue:profile?.host, required:true, placeholder:'qa.example.test', spellCheck:false})}
          {input('port', tr("포트"), {type:'number', min:1, max:65535, defaultValue:profile?.port ?? 22, required:true})}
        </div>
        {input('username', tr("사용자 이름"), {defaultValue:profile?.username, required:true, spellCheck:false, maxLength:256})}
        {!profile && input('password', tr("비밀번호"), {type:'password'}, tr("사용자 이름은 저장합니다. 비밀번호는 접속할 때마다 입력합니다."))}
        {profile ? paths : <details><summary><span>{tr("시작 폴더 지정")}</span> <small>{tr("선택")}</small></summary>{paths}</details>}
        {error && <p role="alert">{error}</p>}
      </div>
      <footer className="glass-popup-footer">
        <button className="workrail-control" type="button" onClick={close} disabled={busy}>{tr("취소")}</button>
        <button className={profile ? 'workrail-control workrail-primary' : 'workrail-control'} type="submit" disabled={busy}>{tr("저장")}</button>
        {!profile && <button className="workrail-control workrail-primary" type="submit" value="connect" disabled={busy}>{tr("저장 후 연결")}</button>}
      </footer>
    </form>
  </FileDialog>
}
