import {useEffect, useRef, useState, type KeyboardEvent} from 'react'
import {Dialog} from 'radix-ui'
import {FolderOpen} from 'lucide-react'
import {normalizeCaptureShortcut, type AreaCaptureApi, type CaptureAction, type CaptureSettings, type CaptureSnapshot, type CaptureSettingsPatch, type ShortcutError} from '../../shared/area-capture'
import {captureProfiles} from '../../shared/capture-profiles'
import {tr} from '../../shared/locale'
import {Select} from '../components/Select'
import {IconButton} from '../components/Icon'

interface PreferencesProps {
  api:AreaCaptureApi
  state:CaptureSnapshot
  request:(operation:Promise<CaptureSnapshot | void>) => Promise<void>
  close:() => void
  error:string
}

export function captureEstimate({format,preset}:CaptureSettings) {
  // One minute of scrolling and moving the pointer on the 1440 × 960 Home screen.
  if (format === 'gif') return tr('약 {0} MB/분', preset === 'small' ? 12.8 : 13.9)
  const bytesPerMinute = captureProfiles.mp4[preset].videoBitsPerSecond * 60 / 8
  return tr('약 {0} MB/분', bytesPerMinute / 1_000_000)
}

const shortcutMessages:Record<ShortcutError,string> = {
  invalid:'보조 키와 문자, 숫자 또는 기능 키를 함께 누르세요.',
  duplicate:'두 캡처 동작에 같은 단축키를 사용할 수 없습니다.',
  unavailable:'이 단축키를 등록할 수 없습니다. 다른 조합을 선택하세요.',
}

function shortcutParts(event:KeyboardEvent<HTMLInputElement>) {
  return [event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift', event.metaKey && 'Super'].filter(Boolean) as string[]
}

function ShortcutField({action, value, issue, api, request, onChange}:Pick<PreferencesProps,'api'|'request'> & {
  action:CaptureAction; value:string; issue?:ShortcutError; onChange:(value:string) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const [invalid, setInvalid] = useState(false)
  const active = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const error = invalid ? 'invalid' : issue
  function start() {
    if (active.current) return
    active.current = true
    setInvalid(false)
    void request(api.editShortcuts(true))
  }
  function finish() {
    if (!active.current) return
    active.current = false
    setDraft(null)
    void request(api.editShortcuts(false))
  }
  useEffect(() => {
    function loseFocus() {
      if (active.current) input.current?.blur()
    }
    window.addEventListener('blur', loseFocus)
    return () => {
      window.removeEventListener('blur', loseFocus)
      if (active.current) void api.editShortcuts(false).catch(() => {})
    }
  }, [api])
  function keyDown(event:KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Tab') return
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Escape') { setInvalid(false); finish(); input.current?.blur(); return }
    if (event.repeat) return
    start()
    const parts = shortcutParts(event)
    if (['Control','Alt','Shift','Meta'].includes(event.key)) { setDraft(parts.join(' + ')); return }
    // Physical letter keys remain stable when the input method is Korean or Japanese.
    const key = /^(?:Key[A-Z]|Digit[0-9])$/.test(event.code) ? event.code.replace(/^(?:Key|Digit)/, '') : event.key
    const normalized = normalizeCaptureShortcut([...parts, key].join('+'))
    if (!normalized) {setInvalid(true); setDraft(null); return}
    setInvalid(false)
    onChange(normalized)
    finish()
    input.current?.blur()
  }
  const id = 'capture-shortcut-' + action
  return <div>
    <label className="capture-pref-row capture-control-row" htmlFor={id}><span>{action === 'record' ? tr('녹화 시작·종료') : tr('스크린샷')}</span>
      <input ref={input} id={id} type="text" className="capture-shortcut" readOnly
        value={draft ?? value.split('+').join(' + ')} aria-invalid={!!error}
        aria-describedby={error ? id+'-error' : 'capture-shortcut-help'}
        onFocus={start} onBlur={finish} onKeyDown={keyDown}
        onKeyUp={event => {if (active.current && ['Control','Alt','Shift','Meta'].includes(event.key)) {
          setDraft(shortcutParts(event).join(' + ') || null)
        }}}/>
    </label>
    {error && <p role="alert" id={id+'-error'}>{tr(shortcutMessages[error])}</p>}
  </div>
}

export function CapturePreferences({api,state,request,error,close}:PreferencesProps) {
  const [initial] = useState(state.settings)
  const [changes, setChanges] = useState<CaptureSettingsPatch>({})
  const [chosenFolder, setChosenFolder] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [formError, setFormError] = useState('')
  const [issues, setIssues] = useState(state.shortcutErrors)
  const settings = {...initial, ...changes, folder:chosenFolder ?? initial.folder}
  const busy = pending || state.phase !== 'idle'
  function change(patch:CaptureSettingsPatch) {
    setChanges(current => ({...current,...patch}))
    setFormError('')
    if (patch.recordShortcut) setIssues(current => ({...current,record:undefined}))
    if (patch.screenshotShortcut) setIssues(current => ({...current,screenshot:undefined}))
  }
  async function chooseFolder() {
    setPending(true)
    setFormError('')
    try {
      const path = await api.chooseFolder()
      if (path) setChosenFolder(path)
    } catch (reason) {setFormError(reason instanceof Error ? reason.message : String(reason))}
    finally {setPending(false)}
  }
  async function save() {
    if (busy) return
    setPending(true)
    setFormError('')
    try {
      const saved = await api.update(changes, chosenFolder !== null)
      const shortcutFailed = (changes.recordShortcut && saved.shortcutErrors.record) ||
        (changes.screenshotShortcut && saved.shortcutErrors.screenshot)
      if (shortcutFailed || Object.entries(changes).some(([key,value]) => saved.settings[key as keyof CaptureSettingsPatch] !== value) ||
          (chosenFolder !== null && saved.settings.folder !== chosenFolder)) {
        setIssues(saved.shortcutErrors)
        setFormError(tr('캡처 설정을 저장하지 못했습니다.'))
      } else close()
    } catch (reason) {setFormError(reason instanceof Error ? reason.message : String(reason))}
    finally {setPending(false)}
  }
  return <Dialog.Portal>
    <Dialog.Overlay className="workrail-dialog-overlay"/>
    <Dialog.Content data-slot="dialog-content" className="workrail-dialog glass-popup capture-preferences" aria-describedby={undefined}
      onPointerDownOutside={event => {if (pending) event.preventDefault()}}
      onEscapeKeyDown={event => {
        if (pending || document.activeElement?.matches('.capture-shortcut')) event.preventDefault()
      }}>
      <div className="glass-popup-heading">
        <Dialog.Title className="glass-popup-title">{tr('캡처 설정')}</Dialog.Title>
        <Dialog.Close asChild><IconButton label={tr('닫기')} disabled={pending} icon="close"/></Dialog.Close>
      </div>
      <div className="glass-popup-body">
        <fieldset disabled={busy}><legend>{tr('영역 녹화')}</legend>
          <div className="capture-pref-row"><span id="capture-format-label">{tr('기본 저장 형식')}</span>
            <div role="radiogroup" aria-labelledby="capture-format-label" className="capture-choices">
              {(['mp4','gif'] as const).map(format => <label key={format}><input type="radio" name="capture-format"
                checked={settings.format === format} onChange={() => change({format})}/>{format.toUpperCase()}</label>)}
            </div>
          </div>
          <div className="capture-pref-row"><span id="capture-preset-label">{tr('품질')}</span>
            <div role="radiogroup" aria-labelledby="capture-preset-label" className="capture-choices">
              {(['small','standard'] as const).map(preset => <label key={preset}><input type="radio" name="capture-preset"
                checked={settings.preset === preset} onChange={() => change({preset})}/>{preset === 'small' ? tr('작게') : tr('표준')}</label>)}
            </div>
          </div>
          <p>{captureEstimate(settings)} {settings.format === 'gif' ? tr('Home에서 스크롤하고 포인터를 움직인 시연 기준입니다.') : tr('목표 비트레이트를 기준으로 한 예상치입니다.')} {tr('실제 용량은 영역 크기와 화면 변화에 따라 달라집니다.')}</p>
          <label className="capture-pref-row"><span>{tr('마우스 커서 포함')}</span><input type="checkbox" checked={settings.cursor}
            onChange={event => change({cursor:event.target.checked})}/></label>
        </fieldset>
        <fieldset disabled={busy}><legend>{tr('저장')}</legend>
          <div className="capture-pref-row"><span>{tr('저장 폴더')}</span><output className="capture-folder" title={settings.folder}>{settings.folder}</output>
            <button type="button" className="workrail-control" onClick={() => void chooseFolder()}><FolderOpen size={15}/>{tr('폴더 선택')}</button></div>
          <div className="capture-pref-row capture-control-row"><label htmlFor="capture-png">{tr('스크린샷 처리')}</label>
            <Select id="capture-png" escapeClipping label={tr('스크린샷 처리')} value={settings.png} disabled={busy}
              options={[{value:'clipboard',label:tr('클립보드 복사')},{value:'file',label:tr('PNG 파일 저장')},{value:'both',label:tr('저장하고 복사')}]}
              onChange={png => change({png:png as CaptureSettings['png']})}/>
          </div>
        </fieldset>
        <fieldset disabled={busy}><legend>{tr('단축키')}</legend>
          <ShortcutField action="record" value={settings.recordShortcut} issue={issues.record} api={api} request={request}
            onChange={recordShortcut => change({recordShortcut})}/>
          <ShortcutField action="screenshot" value={settings.screenshotShortcut} issue={issues.screenshot} api={api} request={request}
            onChange={screenshotShortcut => change({screenshotShortcut})}/>
          <p id="capture-shortcut-help">{tr('입력란을 선택하고 키 조합을 누르세요. Esc로 취소합니다.')}</p>
        </fieldset>
        {(formError || error) && <p role="alert">{formError || error}</p>}
      </div>
      <footer className="glass-popup-footer">
        <Dialog.Close asChild><button type="button" className="workrail-control" disabled={pending}>{tr('취소')}</button></Dialog.Close>
        <button type="button" className="workrail-control workrail-primary" disabled={busy} onClick={() => void save()}>{tr('저장')}</button>
      </footer>
    </Dialog.Content>
  </Dialog.Portal>
}
