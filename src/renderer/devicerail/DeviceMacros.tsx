import { tr } from '../../shared/locale'
import { ChevronRight, KeyRound, Pencil, Play, Plus, Trash2, Unplug } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type FormEvent, type Ref } from 'react'
import type { DeviceMacro, DeviceMacroRun, RailDevice } from '../../shared/device-rail'
import { DeviceTime } from './DeviceStatus'
import { deviceError, type DeviceRailController } from './useDeviceRail'

export const phaseLabels: Record<DeviceMacroRun['phase'], string> = {
  get connecting() { return tr("연결 중") }, get 'host-key'() { return tr("호스트 키 확인") }, get login() { return tr("로그인 대기") }, get running() { return tr("실행 중") },
  get input() { return tr("입력 대기") }, get 'debug-password'() { return tr("디버그 비밀번호 대기") },
  get succeeded() { return tr("성공") }, get failed() { return tr("실패") }, get uncertain() { return tr("결과 확인 필요") }, get cancelled() { return tr("취소됨") },
}
function active(run: DeviceMacroRun) {
  return run.finishedAt === undefined
}
export function endpoint(host: string, port: number) { return (host.includes(':') ? '[' + host + ']' : host) + ':' + port }

function RunAuth({ rail, run }: { rail: DeviceRailController; run: DeviceMacroRun }) {
  const [username, setUsername] = useState(run.account ?? '')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const trust = run.phase === 'host-key'
  const fingerprint = run.fingerprint
  async function respond(event: FormEvent, cancel = false) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (cancel) await rail.perform(api => api.disconnect(run.deviceId))
      else if (trust && fingerprint) await rail.perform(api => api.trust(run.deviceId, run.id, fingerprint))
      else if (run.phase === 'login') await rail.perform(api => api.login(run.deviceId, run.id, username.trim(), password))
    } catch (cause) { setError(deviceError(cause)) }
    finally { setPassword(''); setBusy(false) }
  }
  return <form className="device-auth" onSubmit={respond} aria-label={trust ? tr("호스트 키 확인") : tr("매크로 로그인")}>
    <strong><KeyRound size={14} aria-hidden="true"/>{trust ? (run.previousFingerprint ? tr("호스트 키 변경") : tr("호스트 키 확인")) : tr("매크로 로그인")}</strong>
    <p>{run.deviceName} <span className="device-mono">{endpoint(run.host, run.port)}</span></p>
    {trust ? <>
      {run.previousFingerprint && <p>{tr("이전 지문")} <code>{run.previousFingerprint}</code></p>}
      <p>{tr("현재 지문")} <code>{run.fingerprint}</code></p>
      <p>{tr("장비 관리자가 제공한 지문과 일치하는지 확인하세요.")}</p>
    </> : <>
      <label>{tr("SSH 계정")}<input required maxLength={256} autoCapitalize="none" autoComplete="off" spellCheck={false} value={username} onChange={e => setUsername(e.target.value)}/></label>
      <label>{tr("비밀번호")}<input type="password" maxLength={4096} autoComplete="off" value={password} onChange={e => setPassword(e.target.value)}/></label>
    </>}
    {error && <p className="device-error" role="alert">{error}</p>}
    <div className="device-action-bar">
      <button type="button" className="workrail-control" disabled={busy} onClick={e => { void respond(e, true) }}>{tr("취소")}</button>
      <button type="submit" className="workrail-control workrail-primary" disabled={busy || (trust ? !run.fingerprint : !username.trim())}>
        {trust ? tr("지문 승인") : tr("로그인")}
      </button>
    </div>
  </form>
}

function ShellInput({ rail, run }: { rail: DeviceRailController; run: DeviceMacroRun }) {
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [manualSecret, setManualSecret] = useState(false)
  const secret = run.phase === 'debug-password' || manualSecret
  async function send(action: 'line' | 'ready' | 'password' | 'cancel') {
    if (busy || !run.inputToken) return
    const token = run.inputToken
    const input = action === 'line' || action === 'password' ? value : undefined
    setBusy(true)
    setError('')
    setValue('')
    try { await rail.perform(api => api.macroInput(run.deviceId, run.id, token, action, input)) }
    catch (cause) { setError(deviceError(cause)) }
    finally { setBusy(false) }
  }
  const label = secret ? tr("디버그 비밀번호") : tr("일반 명령 한 줄")
  return <form className="device-auth" aria-label={phaseLabels[run.phase]} onSubmit={event => {
    event.preventDefault()
    void send(secret ? 'password' : 'line')
  }}>
    <strong>{phaseLabels[run.phase]}</strong>
    {run.promptOutput && <pre className="device-code" aria-label={tr("마지막 장비 출력")}>{run.promptOutput}</pre>}
    {run.message && <p>{run.message}</p>}
    {secret && <p>{tr("시작 파일에 비밀번호가 있으면 해당 줄을 제거하고 다시 첨부하세요.")}</p>}
    <label>{label}<input key={String(secret)} type={secret ? 'password' : 'text'} autoComplete="off" autoCapitalize="none"
      spellCheck={false} maxLength={4096} value={value} onChange={event => setValue(event.target.value)}/></label>
    {error && <p className="device-error" role="alert">{error}</p>}
    <div className="device-action-bar">
      <button type="submit" className="workrail-control workrail-primary" disabled={busy || !value || !run.inputToken}>
        {secret ? tr("비밀번호 보내기") : tr("한 줄 보내기")}
      </button>
      {run.phase === 'input' && <button type="button" className="workrail-control" disabled={busy}
        onClick={() => { setValue(''); setManualSecret(!manualSecret) }}>
        {manualSecret ? tr("일반 명령 입력") : tr("비밀번호 입력")}
      </button>}
      {!secret && run.canConfirmReady && <button type="button" className="workrail-control" disabled={busy}
        onClick={() => void send('ready')}>{tr("셸 준비 확인")}</button>}
      <button type="button" className="workrail-control" disabled={busy} onClick={() => void send('cancel')}>{tr("취소")}</button>
    </div>
  </form>
}

function RunResult({ run, initiallyExpanded, follow, inspect }: {
  run: DeviceMacroRun; initiallyExpanded: boolean; follow: boolean; inspect: () => void
}) {
  const [expanded, setExpanded] = useState(initiallyExpanded)
  const stdout = useRef<HTMLPreElement>(null)
  const previous = useRef({running: initiallyExpanded, stdout: run.stdout})
  const running = active(run)
  useLayoutEffect(() => {
    const liveUpdate = running || previous.current.running || (initiallyExpanded && previous.current.stdout !== run.stdout)
    previous.current = {running, stdout: run.stdout}
    const output = stdout.current
    if (!liveUpdate || !expanded || !follow || !output) return
    output.scrollTop = output.scrollHeight
    // Keep authentication and interactive input controls reachable while they await a response.
    if (running && run.phase !== 'running' && run.phase !== 'connecting') return
    const panel = output.closest<HTMLElement>('.device-macros')
    if (!panel) return
    const panelBounds = panel.getBoundingClientRect()
    const outputBottom = output.getBoundingClientRect().bottom
    if (outputBottom > panelBounds.bottom || outputBottom < panelBounds.top) {
      panel.scrollTop += outputBottom - panelBounds.bottom + panel.clientTop
    }
  }, [expanded, follow, initiallyExpanded, running, run.phase, run.stdout])
  const phase = phaseLabels[run.phase]
  const code = run.exitCode != null ? tr("종료 코드 ") + run.exitCode : undefined
  const messageIncludesPhase = run.message === phase || run.message?.endsWith(' · ' + phase)
  const outcome = [messageIncludesPhase ? undefined : phase, code, run.message !== code ? run.message : undefined]
    .filter(Boolean).join(' · ')
  return <details className="device-macro-result" open={expanded}
    onFocusCapture={inspect} onPointerDown={inspect} onWheel={inspect}>
    <summary onClick={event => { event.preventDefault(); setExpanded(open => !open) }}>
      <ChevronRight size={14} aria-hidden="true"/>
      <span className="device-result-name" title={run.macroName}>{run.macroName}</span>
      <span className="sharing-badge device-result-badge" data-phase={run.phase}>{phase}</span>
      <DeviceTime at={run.finishedAt ?? run.startedAt}/>
    </summary>
    {expanded && <div className="device-result-body">
      <dl className="device-result-meta">
        <div className="device-result-target"><dt>{tr("대상")}</dt><dd>
          <strong>{run.deviceName}</strong>
          <span className="device-mono">{endpoint(run.host, run.port)}</span>
          {run.account && <span>{tr("계정")} {run.account}</span>}
        </dd></div>
        <div><dt>{tr("시작")}</dt><dd><DeviceTime at={run.startedAt}/></dd></div>
        {run.finishedAt != null && <div><dt>{tr("종료")}</dt><dd><DeviceTime at={run.finishedAt}/></dd></div>}
        <div className="device-result-outcome"><dt>{tr("실행 결과")}</dt><dd>{outcome}</dd></div>
      </dl>
      <h5>{tr("표준 출력")}</h5><pre ref={stdout} className="device-code" data-empty={!run.stdout}>{run.stdout || tr("출력 없음")}</pre>
      {run.truncated && <p>{tr("출력이 길어 일부만 표시합니다.")}</p>}
    </div>}
  </details>
}

function RunHistory({ runs }: { runs: DeviceMacroRun[] }) {
  const [previousResults] = useState(() => new Set(runs.filter(run => !active(run)).map(run => run.id)))
  const [pausedRunId, setPausedRunId] = useState<string>()
  const latest = runs[0]
  if (!latest) return null
  return <section className="device-run-history" aria-label={tr("매크로 실행 기록")}>
    <h4>{tr("결과")}</h4>
    {runs.map(run => <RunResult key={run.id} run={run} initiallyExpanded={!previousResults.has(run.id)}
      follow={run.id === latest.id && pausedRunId !== latest.id}
      inspect={() => setPausedRunId(run.id === latest.id ? undefined : latest.id)}/>)}
  </section>
}

export function DeviceMacros({ device, rail, addButtonRef, edit, remove }: {
  device: RailDevice; rail: DeviceRailController; addButtonRef?: Ref<HTMLButtonElement>
  edit: (macro?: DeviceMacro) => void; remove: (macro: DeviceMacro) => void
}) {
  const state = rail.snapshot.macroState[device.id]
  const runs = [...(state?.runs ?? [])].reverse()
  const pending = runs.find(active)
  const savingFavorite = rail.pendingFavorites.has(device.id)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  async function start(macro: DeviceMacro) {
    if (sending || pending) return
    setSending(true)
    setError('')
    try { await rail.perform(api => api.runMacro(device.id, macro.id)) }
    catch (cause) { setError(deviceError(cause)) }
    finally { setSending(false) }
  }
  async function disconnect() {
    setError('')
    try { await rail.perform(api => api.disconnect(device.id)) }
    catch (cause) { setError(deviceError(cause)) }
  }
  return <section className="workrail-surface device-macros planrail-scroll" aria-label={tr("장비 매크로")}>
    <header className="device-section-head"><h4>{tr("매크로")}</h4>
      <button ref={addButtonRef} className="workrail-link" type="button" disabled={savingFavorite} onClick={() => edit()}>
        <Plus size={13} aria-hidden="true"/>{tr("매크로 추가")}</button>
    </header>
    {(state?.account || pending?.phase === 'connecting') && <div className="device-session">
      <span>{state?.account ? state.account + tr(" · 연결됨") : tr("연결 중")}</span>
      <button type="button" className="workrail-link" onClick={() => void disconnect()}><Unplug size={12} aria-hidden="true"/>{tr("연결 해제")}</button>
    </div>}
    {device.macros.length ? <ul className="device-macro-list">{device.macros.map(macro =>
      <li key={macro.id} className="device-macro-row">
        <span className="device-macro-name">{macro.name}{macro.requiresStartup && <small className="device-sub">{tr("시작 파일 다시 선택")}</small>}</span>
        <button type="button" aria-label={tr("{0} 수정", macro.name)} title={tr("{0} 수정", macro.name)} className="device-icon-button"
          disabled={savingFavorite} onClick={() => edit(macro)}><Pencil size={14} aria-hidden="true"/></button>
        <button type="button" aria-label={tr("{0} 삭제", macro.name)} title={tr("{0} 삭제", macro.name)} className="device-icon-button"
          disabled={savingFavorite} onClick={() => remove(macro)}><Trash2 size={14} aria-hidden="true"/></button>
        <button type="button" className="workrail-control workrail-primary" aria-label={tr("{0} {1} 실행", device.name, macro.name)}
          aria-disabled={sending || pending?.macroId === macro.id || undefined}
          tabIndex={sending || pending?.macroId === macro.id ? -1 : undefined}
          disabled={Boolean(pending && pending.macroId !== macro.id) || macro.requiresStartup} onClick={() => void start(macro)}><Play size={12} aria-hidden="true"/>{tr("실행")}</button>
        {pending?.macroId === macro.id && (pending.phase === 'host-key' || pending.phase === 'login') &&
          <RunAuth key={pending.id + pending.phase} rail={rail} run={pending}/>}
        {pending?.macroId === macro.id && (pending.phase === 'input' || pending.phase === 'debug-password') &&
          <ShellInput key={pending.id + pending.phase + pending.inputToken} rail={rail} run={pending}/>}
      </li>)}</ul> : <p className="device-sub">{tr("저장한 매크로가 없습니다.")}</p>}
    {error && <p className="device-error" role="alert">{error}</p>}
    <RunHistory key={device.id} runs={runs}/>
  </section>
}
