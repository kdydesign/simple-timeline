import {useEffect, useId, useLayoutEffect, useMemo, useRef, useState} from 'react'
import type {PrEnv, PrLibrary} from '../../shared/postrail'
import {Icon} from '../components/Icon'
import {PostRailPopup} from './PostRailPopup'
import {Switch} from '../components/ui/switch'
import {EnvironmentRows} from './EnvironmentRows'
import {EnvironmentLogin} from './EnvironmentLogin'
import {checkDraft, draftChanged, environmentDraft, type EnvironmentDraft} from './environment-draft'
import type {PostRailController} from './usePostRail'
import './environment-dialog.css'

type EnvironmentAccess = Pick<PostRailController, 'library' | 'reloadLibrary' | 'mutate'> & {logout:(id:string)=>Promise<void|boolean>} &
  Partial<Pick<PostRailController,'run'|'error'>>
type EnvironmentTab = 'variables' | 'login'
type DialogProps = {
  postrail:EnvironmentAccess
  anchor:HTMLElement
  onClose:()=>void
  initialTab?:EnvironmentTab
}

export function EnvironmentManagerButton({postrail,open,onOpenChange}: {
  postrail:EnvironmentAccess
  open?:boolean
  onOpenChange?:(open:boolean)=>void
}) {
  const [anchor,setAnchor] = useState<HTMLButtonElement|null>(null)
  const [internalOpen,setInternalOpen] = useState(false)
  const [tab,setTab] = useState<EnvironmentTab>('login')
  function toggle(next:boolean) {
    setInternalOpen(next)
    setTab(next ? 'variables' : 'login')
    onOpenChange?.(next)
  }
  return <>
    <button ref={setAnchor} type="button" aria-haspopup="dialog" className="pr-env-manager" onClick={()=>toggle(true)}>
      <Icon name="settings"/>환경 관리</button>
    {(open ?? internalOpen) && anchor && <EnvironmentDialog postrail={postrail} anchor={anchor}
      initialTab={tab} onClose={()=>toggle(false)}/>}
  </>
}

export function EnvironmentDialog(props:DialogProps) {
  const [opening] = useState(()=>({library:props.postrail.library,reload:props.postrail.reloadLibrary}))
  const [loaded,setLoaded] = useState<{library:PrLibrary, message:string}|null>(()=>
    opening.library.environments.some(env=>env.passwordMigrationPending) ? null : {library:opening.library,message:''})
  const read = useRef<Promise<PrLibrary>|null>(null)
  useEffect(()=>{
    if (loaded) return
    let open=true
    read.current ??= opening.reload()
    const finish=(library:PrLibrary,message:string)=>{if (open) setLoaded({library,message})}
    void read.current.then(library=>finish(library,''),()=>finish(opening.library,'환경을 다시 읽지 못해 마지막으로 읽은 내용을 표시합니다.'))
    return ()=>{open=false}
  },[opening,loaded])
  if (!loaded) return <PostRailPopup wide anchor={props.anchor} title="환경 관리" onClose={props.onClose}>
    <p className="pr-env-loading" role="status">환경 목록을 다시 읽는 중입니다.</p>
  </PostRailPopup>
  return <EnvironmentEditor {...props} library={loaded.library} loadError={loaded.message}/>
}

function EnvironmentEditor({postrail,anchor,onClose,initialTab='variables',library,loadError}:
  DialogProps & {library:PrLibrary,loadError:string}) {
  const [originals] = useState(()=>library.environments.map(env=>environmentDraft(env)))
  const [drafts,setDrafts] = useState(()=>originals.length ? originals : [environmentDraft()])
  const [initialBlank] = useState(()=>originals.length ? null : drafts[0])
  const [editing,setEditing] = useState(library.environmentId || drafts[0]?.key)
  const [tab,setTab] = useState(initialTab)
  const [busy,setBusy] = useState(false)
  const [failed,setFailed] = useState(loadError)
  const [checked,setChecked] = useState(false)
  const [advanced,setAdvanced] = useState(false)
  const [confirmation,setConfirmation] = useState<'delete'|'discard'|'token'|null>(null)
  const tlsId = useId()
  const nameInput = useRef<HTMLInputElement>(null)
  const focusName = useRef(false)
  const draft = drafts.find(item=>item.key===editing)
  const result = useMemo(()=>draft && checkDraft(draft),[draft])
  const original = (item:EnvironmentDraft)=>originals.find(env=>env.key===item.key)
  const changed = drafts.filter(item=>draftChanged(item,original(item)))
  const deleted = originals.filter(item=>!drafts.some(env=>env.key===item.key))
  const pending = [...changed.filter(item=>item.key!==initialBlank?.key || draftChanged(item,initialBlank)),...deleted]
  const hasToken = !!draft?.environment.id && !!postrail.run?.authenticatedEnvironmentIds.includes(draft.environment.id)
  useLayoutEffect(()=>{
    if (focusName.current) nameInput.current?.focus()
    focusName.current = false
  },[editing])

  function update(patch:Partial<EnvironmentDraft>) {
    setFailed('')
    setDrafts(items=>items.map(item=>item.key===editing ? {...item,...patch} : item))
  }
  function updateEnv<K extends keyof PrEnv>(key:K,value:PrEnv[K]) {
    if (draft) update({environment:{...draft.environment,[key]:value}})
  }
  function close() {
    if (confirmation) setConfirmation(null)
    else if (pending.length) setConfirmation('discard')
    else onClose()
  }
  function add() {
    if (draft && draft.key === initialBlank?.key && !draftChanged(draft,initialBlank)) {
      nameInput.current?.focus()
      return
    }
    const item = environmentDraft()
    setDrafts([...drafts,item])
    focusName.current = true
    setEditing(item.key)
    setTab('variables')
    setFailed('')
  }
  async function save() {
    if (busy) return
    setChecked(true)
    const saves = []
    for (const item of changed) {
      const result = checkDraft(item)
      if (Object.keys(result.errors).length || Object.keys(result.rowErrors).length) {
        setEditing(item.key)
        if (Object.keys(result.rowErrors).length) setTab('variables')
        else if (!result.errors.name) {
          setTab('login')
          if (result.errors.tokenHeader || result.errors.tokenPrefix) setAdvanced(true)
        }
        return
      }
      saves.push(result.save)
    }
    if (!saves.length && !deleted.length) {onClose(); return}
    setBusy(true)
    try {
      const result = await postrail.mutate({type:'env.batch',saves,deletedIds:deleted.map(item=>item.key)})
      if (result) onClose()
      else setFailed('환경을 저장하지 못했습니다. 입력값을 확인하고 다시 시도하세요.')
    } catch {setFailed('환경을 저장하지 못했습니다. 다시 시도하세요.')}
    finally {setBusy(false)}
  }
  const label = (item:EnvironmentDraft)=>item.environment.name.trim() || '새 환경'
  if (confirmation) {
    const title = confirmation==='discard' ? '변경 사항 폐기' : confirmation==='delete' ? '환경 삭제' : '저장된 토큰 비우기'
    async function confirm() {
      if (confirmation==='discard') {onClose(); return}
      if (!draft) return
      if (confirmation==='delete') {
        const remaining = drafts.filter(item=>item.key!==draft.key)
        setDrafts(remaining)
        setEditing(remaining[Math.min(drafts.indexOf(draft), remaining.length-1)]?.key)
      } else if (hasToken) {
        setBusy(true)
        try {
          if (await postrail.logout(draft.environment.id) === false) {
            setFailed('토큰을 비우지 못했습니다. 다시 시도하세요.')
            setConfirmation(null)
            return
          }
        } catch {
          setFailed('토큰을 비우지 못했습니다. 다시 시도하세요.')
          setConfirmation(null)
          return
        } finally {setBusy(false)}
      }
      setFailed('')
      setConfirmation(null)
    }
    return <PostRailPopup key="confirm" anchor={anchor} title={title} onClose={close} busy={busy}>
      <p>{confirmation==='discard' ? pending.map(label).join(', ')+' 환경의 변경 사항을 폐기할까요?' :
        confirmation==='delete' && draft ? '‘'+label(draft)+'’ 환경을 삭제할까요? 저장하면 적용됩니다.' :
        '‘'+(draft && label(draft))+'’ 환경의 토큰을 즉시 비울까요? 이 환경의 인증 반복은 현재 회차 후 중지하며, 다음 인증 요청에서 다시 로그인합니다.'}</p>
      <div className="editor-actions"><button type="button" data-initial-focus disabled={busy} onClick={close}>
        {confirmation==='discard' ? '계속 편집' : '취소'}</button>
        <button type="button" className="danger" disabled={busy} onClick={()=>void confirm()}>
          {confirmation==='discard' ? '폐기' : confirmation==='delete' ? '삭제' : '비우기'}</button></div>
    </PostRailPopup>
  }
  const feedback = checked ? result : undefined
  return <PostRailPopup key="editor" wide anchor={anchor} title="환경 관리" onClose={close} busy={busy}>
    <form noValidate onSubmit={e=>{e.preventDefault(); void save()}}>
      <fieldset disabled={busy} className="pr-environment-grid">
        <div className="pr-environment-list" aria-label="환경 목록">
          <button type="button" className="pr-new-environment" onClick={add}><Icon name="plus"/>환경 추가</button>
          {drafts.map(item=><button type="button" key={item.key} aria-pressed={editing===item.key}
            onClick={()=>{setEditing(item.key);setFailed('')}}>{label(item)}</button>)}
        </div>
        <div className="pr-environment-fields">{draft && result ? <>
          <div className="pr-environment-toolbar">
            <label className="pr-field">환경 이름<input ref={nameInput} data-initial-focus value={draft.environment.name}
              aria-invalid={!!feedback?.errors.name} onChange={e=>updateEnv('name',e.target.value)}/></label>
            <div className="pr-environment-tabs">
              <button type="button" aria-pressed={tab==='variables'} onClick={()=>setTab('variables')}>변수</button>
              <button type="button" aria-pressed={tab==='login'} onClick={()=>setTab('login')}>로그인 설정</button>
            </div>
          </div>
          {feedback?.errors.name && <p role="alert">{feedback.errors.name}</p>}
          <div key={editing+':'+tab} className="pr-environment-scroll" role="region"
            aria-label={tab==='login'?'로그인 설정 본문':'환경 변수 설정 본문'} tabIndex={0}>
            {tab==='login' && <EnvironmentLogin key={editing} draft={draft} variables={result.save.environment.variables}
              errors={feedback?.errors} loginErrors={result.loginErrors} update={update} updateEnv={updateEnv}
              advanced={advanced} setAdvanced={setAdvanced} hasToken={hasToken} clearToken={()=>setConfirmation('token')}/>}
            <div className="pr-env-tls">
              <label htmlFor={tlsId}><Switch id={tlsId} checked={!!draft.environment.skipCertificateVerification}
                aria-describedby={tlsId+'-note'} onCheckedChange={skip=>updateEnv('skipCertificateVerification',skip)}/>
                SSL 인증서 검증 건너뛰기</label>
              <small id={tlsId+'-note'} className="pr-env-note">켜면 이 환경에서 HTTPS 서버의 신원을 확인하지 않습니다.</small>
            </div>
            {draft.environment.passwordMigrationPending && <p role="status" className="pr-migration-state">
              기존 비밀번호 이관 대기 중입니다. 보호된 원본은 이 PC에 보관되어 있습니다.</p>}
            {tab==='variables' && <>
              <p className="pr-env-note">변수 값은 이 PC에 평문으로 저장됩니다.</p>
              <EnvironmentRows key={editing} label="변수" rows={draft.rows} errors={feedback?.rowErrors} onChange={rows=>update({rows})}/>
            </>}
          </div>
        </> : <p>환경 없음</p>}</div>
      </fieldset>
      {failed && <p role="alert" className="pr-environment-error">{postrail.error || failed}</p>}
      <div className="editor-actions">
        {draft && <button className="danger pr-leading" disabled={busy} type="button" onClick={()=>setConfirmation('delete')}>환경 삭제</button>}
        <button type="button" disabled={busy} onClick={close}>닫기</button>
        <button type="submit" className="primary" disabled={busy}>저장</button>
      </div>
    </form>
  </PostRailPopup>
}
