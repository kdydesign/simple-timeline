import {useCallback, useEffect, useRef, useState} from 'react'
import {Camera, FolderOpen, ScanLine, Settings2, Square} from 'lucide-react'
import {Dialog} from 'radix-ui'
import {tr} from '../../shared/locale'
import type {CaptureAction, CaptureSnapshot} from '../../shared/area-capture'
import {HomeWidgetHeader} from './HomeWidgetHeader'
import {CapturePreferences, captureEstimate} from './CapturePreferences'
import './area-capture.css'

function Elapsed({start}: {start:number}) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.floor((now - start) / 1000))
  return <time>{String(Math.floor(seconds / 60)).padStart(2,'0')}:{String(seconds % 60).padStart(2,'0')}</time>
}

function CaptureStatus({state}: {state:CaptureSnapshot}) {
  const {result, phase} = state
  if (phase !== 'idle') {
    const label = {saving:tr('저장 중…'), selecting:tr('영역 선택 중…'), preparing:tr('녹화 준비 중'), recording:tr('녹화 중')}[phase]
    return <div className="capture-result"><span role="status">{label}</span>{phase === 'recording' && state.startedAt !== null &&
      <> · <Elapsed start={state.startedAt}/></>}</div>
  }
  if (!result) return null
  return <div className="capture-result" role={result.status === 'saved' ? 'status' : 'alert'}>
    {result.file && <div>{tr('저장 완료 · {0}', result.file)}</div>}
    {result.copied && <div>{tr('클립보드에 복사했습니다.')}</div>}
    {result.error && <div>{tr('캡처 오류 · {0}', result.error)}</div>}
  </div>
}

function RecordIcon() {
  return <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M8 3.5H5.5a2 2 0 0 0-2 2V8m12.5-4.5h2.5a2 2 0 0 1 2 2V8m0 8v2.5a2 2 0 0 1-2 2H16m-8 0H5.5a2 2 0 0 1-2-2V16"
      stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/>
    <circle cx="12" cy="12" r="4.3" fill="#ff686e"/>
  </svg>
}

export function AreaCaptureWidget() {
  const api = window.workrailAreaCapture
  const [state, setState] = useState<CaptureSnapshot | null>(null)
  const [error, setError] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const revision = useRef(0)
  const request = useCallback(async (operation:Promise<CaptureSnapshot | void>) => {
    const requestRevision = ++revision.current
    setError('')
    try {
      const value = await operation
      if (value && revision.current === requestRevision) setState(value)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : String(reason))
    }
  }, [])
  useEffect(() => {
    if (!api) return
    const unsubscribe = api.onChange(value => {revision.current++; setState(value)})
    void request(api.read())
    return () => {unsubscribe(); revision.current++}
  }, [api, request])
  const recording = state?.phase === 'recording'
  const idle = state?.phase === 'idle'
  function prepareSelector(action: CaptureAction) {
    if (idle && api) void api.prepare(action).catch(() => {})
  }
  const controls = state?.settings
  return <section className="workrail-surface capture-widget" aria-labelledby="capture-widget-title">
    <Dialog.Root open={settingsOpen} onOpenChange={setSettingsOpen}>
      <HomeWidgetHeader className="workrail-widget-heading" heading={
        <h3 id="capture-widget-title"><ScanLine size={17} aria-hidden="true"/>{tr('영역 캡처')}</h3>}>
        <div className="capture-tools">
          <button type="button" className="workrail-link" disabled={!state} aria-label={tr('저장 폴더 열기')}
            title={tr('저장 폴더 열기')} onClick={() => api && void request(api.openFolder())}><FolderOpen size={16}/></button>
          <Dialog.Trigger asChild><button type="button" className="workrail-link" disabled={!idle}
            aria-label={tr('캡처 설정')} title={tr('캡처 설정')}><Settings2 size={16}/></button></Dialog.Trigger>
        </div>
      </HomeWidgetHeader>
      {api && state && settingsOpen && <CapturePreferences api={api} state={state} request={request} error={error} close={() => setSettingsOpen(false)}/>}
    </Dialog.Root>
    {controls && <div className="capture-meta"><b>{controls.format.toUpperCase()}</b>
      <span>{controls.preset === 'small' ? tr('작게') : tr('표준')}</span><span>{captureEstimate(controls)}</span></div>}
    {state && <CaptureStatus state={state}/>}
    {error && !settingsOpen && <div className="capture-result" role="alert">{error}</div>}
    <div className="capture-actions">
      <button type="button" disabled={!idle && !recording} className="capture-record" title={controls?.recordShortcut}
        onPointerEnter={() => prepareSelector('record')} onFocus={() => prepareSelector('record')}
        onClick={() => api && void request(api.dispatch('record'))}>
        {recording ? <Square aria-hidden="true" fill="currentColor"/> : <RecordIcon/>}
        <span>{recording ? tr('녹화 종료') : tr('영역 녹화')}</span>
      </button>
      <button type="button" disabled={!idle} className="capture-shot" title={controls?.screenshotShortcut}
        onPointerEnter={() => prepareSelector('screenshot')} onFocus={() => prepareSelector('screenshot')}
        onClick={() => api && void request(api.dispatch('screenshot'))}>
        <Camera aria-hidden="true"/><span>{tr('스크린샷')}</span>
      </button>
    </div>
  </section>
}
