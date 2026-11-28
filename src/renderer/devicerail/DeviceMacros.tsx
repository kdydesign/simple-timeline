import { ChevronRight, KeyRound, Pencil, Play, Plus, Trash2, Unplug } from 'lucide-react'
import { useLayoutEffect, useState, type FormEvent, type Ref } from 'react'
import type { DeviceMacro, DeviceMacroRun, RailDevice } from '../../shared/device-rail'
import { DeviceTime } from './DeviceStatus'
import { deviceError, type DeviceRailController } from './useDeviceRail'

const phaseLabels: Record<DeviceMacroRun['phase'], string> = {
  connecting: '연결 중', 'host-key': '호스트 키 확인', login: '로그인 대기', running: '실행 중',
  succeeded: '성공', failed: '실패', uncertain: '결과 확인 필요', cancelled: '취소됨',
}
function active(run: DeviceMacroRun) {
  return run.phase === 'connecting' || run.phase === 'host-key' || run.phase === 'login' || run.phase === 'running'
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
  return <form className="device-auth" onSubmit={respond} aria-label={trust ? '호스트 키 확인' : '매크로 로그인'}>
    <strong><KeyRound size={14} aria-hidden="true"/>{trust ? (run.previousFingerprint ? '호스트 키 변경' : '호스트 키 확인') : '매크로 로그인'}</strong>
    <p>{run.deviceName} <span className="device-mono">{endpoint(run.host, run.port)}</span></p>
    {trust ? <>
      {run.previousFingerprint && <p>이전 지문 <code>{run.previousFingerprint}</code></p>}
      <p>현재 지문 <code>{run.fingerprint}</code></p>
      <p>장비 관리자가 제공한 지문과 일치하는지 확인하세요.</p>
    </> : <>
      <label>SSH 계정<input required maxLength={256} autoCapitalize="none" autoComplete="off" spellCheck={false} value={username} onChange={e => setUsername(e.target.value)}/></label>
      <label>비밀번호<input type="password" maxLength={4096} autoComplete="off" value={password} onChange={e => setPassword(e.target.value)}/></label>
    </>}
    {error && <p className="device-error" role="alert">{error}</p>}
    <div className="device-action-bar">
      <button type="button" className="workrail-control" disabled={busy} onClick={e => { void respond(e, true) }}>취소</button>
      <button type="submit" className="workrail-control workrail-primary" disabled={busy || (trust ? !run.fingerprint : !username.trim())}>
        {trust ? '지문 승인' : '로그인'}
      </button>
    </div>
  </form>
}

function RunResult({ run, latestRevision, openByDefault }: { run: DeviceMacroRun; latestRevision: string; openByDefault: boolean }) {
  const [expanded, setExpanded] = useState(openByDefault)
  useLayoutEffect(() => setExpanded(openByDefault), [latestRevision, openByDefault])
  const phase = phaseLabels[run.phase]
  const code = run.exitCode != null ? '종료 코드 ' + run.exitCode : undefined
  const messageIncludesPhase = run.message === phase || run.message?.endsWith(' · ' + phase)
  const outcome = [messageIncludesPhase ? undefined : phase, code, run.message !== code ? run.message : undefined]
    .filter(Boolean).join(' · ')
  return <details className="device-macro-result" open={expanded}>
    <summary onClick={event => { event.preventDefault(); setExpanded(open => !open) }}>
      <ChevronRight size={14} aria-hidden="true"/>
      <span className="device-result-name" title={run.macroName}>{run.macroName}</span>
      <span className="sharing-badge device-result-badge" data-phase={run.phase}>{phase}</span>
      <DeviceTime at={run.finishedAt ?? run.startedAt}/>
    </summary>
    {expanded && <div className="device-result-body">
      <dl className="device-result-meta">
        <div className="device-result-target"><dt>대상</dt><dd>
          <strong>{run.deviceName}</strong>
          <span className="device-mono">{endpoint(run.host, run.port)}</span>
          {run.account && <span>계정 {run.account}</span>}
        </dd></div>
        <div><dt>시작</dt><dd><DeviceTime at={run.startedAt}/></dd></div>
        {run.finishedAt != null && <div><dt>종료</dt><dd><DeviceTime at={run.finishedAt}/></dd></div>}
        <div className="device-result-outcome"><dt>실행 결과</dt><dd>{outcome}</dd></div>
      </dl>
      <h5>표준 출력</h5><pre className="device-code" data-empty={!run.stdout}>{run.stdout || '출력 없음'}</pre>
      <h5>표준 오류</h5><pre className="device-code" data-empty={!run.stderr}>{run.stderr || '출력 없음'}</pre>
      {run.truncated && <p>출력이 길어 일부만 표시합니다.</p>}
    </div>}
  </details>
}

export function DeviceMacros({ device, rail, addButtonRef, edit, remove }: {
  device: RailDevice; rail: DeviceRailController; addButtonRef?: Ref<HTMLButtonElement>
  edit: (macro?: DeviceMacro) => void; remove: (macro: DeviceMacro) => void
}) {
  const state = rail.snapshot.macroState[device.id]
  const runs = [...(state?.runs ?? [])].reverse()
  const latest = runs[0]
  const latestRevision = latest && latest.id + (active(latest) ? ':pending' : ':complete')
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
  return <section aria-label="장비 매크로">
    <header className="device-section-head"><h4>매크로</h4>
      <button ref={addButtonRef} className="workrail-link" type="button" disabled={savingFavorite} onClick={() => edit()}>
        <Plus size={13} aria-hidden="true"/>매크로 추가
      </button>
    </header>
    {(state?.account || pending?.phase === 'connecting') && <div className="device-session">
      <span>{state?.account ? state.account + ' · 연결됨' : '연결 중'}</span>
      <button type="button" className="workrail-link" onClick={() => void disconnect()}><Unplug size={12} aria-hidden="true"/>연결 해제</button>
    </div>}
    {device.macros.length ? <ul className="device-macro-list">{device.macros.map(macro =>
      <li key={macro.id} className="device-macro-row">
        <span className="device-macro-name">{macro.name}</span>
        <button type="button" aria-label={macro.name + ' 수정'} title={macro.name + ' 수정'} className="device-icon-button"
          disabled={savingFavorite} onClick={() => edit(macro)}><Pencil size={14} aria-hidden="true"/></button>
        <button type="button" aria-label={macro.name + ' 삭제'} title={macro.name + ' 삭제'} className="device-icon-button"
          disabled={savingFavorite} onClick={() => remove(macro)}><Trash2 size={14} aria-hidden="true"/></button>
        <button type="button" className="workrail-control workrail-primary" aria-label={device.name + ' ' + macro.name + ' 실행'}
          disabled={!!pending || sending} onClick={() => void start(macro)}><Play size={12} aria-hidden="true"/>실행</button>
      </li>)}</ul> : <p className="device-sub">저장한 매크로가 없습니다.</p>}
    {error && <p className="device-error" role="alert">{error}</p>}
    {pending && (pending.phase === 'host-key' || pending.phase === 'login') && <RunAuth key={pending.id + pending.phase} rail={rail} run={pending}/>}
    {latestRevision && <section key={device.id} className="device-run-history" aria-label="매크로 실행 기록">
      {runs.map((run, index) => <RunResult key={run.id} run={run} latestRevision={latestRevision} openByDefault={index === 0}/>)}
    </section>}
  </section>
}
