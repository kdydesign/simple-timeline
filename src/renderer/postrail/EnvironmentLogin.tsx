import {postRailDiagnostic} from '../../shared/postrail-display'
import { tr } from '../../shared/locale'
import {useId} from 'react'
import {Switch} from '../components/ui/switch'
import {resolvePostRailTokenOrigin, type LoginErrors} from '../../shared/postrail-environment'
import {type EnvironmentDraft} from './environment-draft'
import {LoginObjectEditor} from './LoginObjectEditor'
import type {LoginObjectField, RowErrors} from './login-object-draft'
import {EnvironmentVariables,TemplateField} from './TemplateField'

type TextField='loginUrl'|'apiOrigin'|'tokenPath'|'tokenHeader'|'tokenPrefix'

export function EnvironmentLogin({draft,variables,errors,loginErrors,update,updateEnv,advanced,setAdvanced,hasToken,clearToken}:{
  draft:EnvironmentDraft
  variables:Record<string,string>
  errors?:LoginErrors
  loginErrors:Record<LoginObjectField,RowErrors>
  update:(patch:Partial<EnvironmentDraft>)=>void
  updateEnv:<K extends TextField|'defaultUseAuth'>(key:K,value:EnvironmentDraft['environment'][K])=>void
  advanced:boolean
  setAdvanced:(open:boolean)=>void
  hasToken:boolean
  clearToken:()=>void
}) {
  const defaultId=useId()
  const originId=useId()
  function field(key:TextField,label:string,placeholder?:string) {
    const value=draft.environment[key]
    const error=errors?.[key]
    const attributes={'aria-label':label,'aria-invalid':!!error,'aria-describedby':error ? 'err-'+key : undefined,placeholder}
    return <div className="pr-env-field"><label className="pr-field">{label}
      {key==='loginUrl' || key==='apiOrigin'
        ? <TemplateField completeUrl {...attributes} value={value} onValueChange={text=>updateEnv(key,text)}/>
        : <input {...attributes} value={value} spellCheck={false} onChange={event=>updateEnv(key,event.target.value)}/>}</label>
      {error && <small role="alert" id={'err-'+key}>{postRailDiagnostic(error)}</small>}</div>
  }
  return <EnvironmentVariables.Provider value={variables}><div className="pr-environment-login">
    <section className="pr-env-default">
      <label htmlFor={defaultId} className="pr-login-switch"><Switch id={defaultId} checked={draft.environment.defaultUseAuth!==false}
        aria-describedby={defaultId+'-note'} onCheckedChange={checked=>updateEnv('defaultUseAuth',checked)}/>{tr("환경 로그인 사용")}</label>
      <small className="pr-env-note" id={defaultId+'-note'}>{tr("‘환경 설정 따르기’를 선택한 요청에 적용합니다.")}</small>
    </section>
    <section>
      <h3>{tr("로그인 요청")} <small>POST</small></h3>
      {field('loginUrl',tr("로그인 URL"),'${BASE_URL}/login')}
      {(['loginBody','loginHeaders'] as const).map(key=><LoginObjectEditor key={key} field={key} draft={draft[key]}
        error={errors?.[key]} rowErrors={loginErrors[key]} onChange={value=>update({[key]:value})}/>)}
    </section>
    <section>
      <h3>{tr("발급 토큰 사용")}</h3>
      <label htmlFor={originId} className="pr-login-switch"><Switch id={originId} checked={draft.explicitOrigin}
        onCheckedChange={explicitOrigin=>update({explicitOrigin})}/>{tr("다른 API 서버 사용")}</label>
      <div className="pr-env-pair">
        {draft.explicitOrigin ? field('apiOrigin',tr("토큰을 보낼 서버"),'${API_URL}') :
          <label className="pr-field">{tr("토큰을 보낼 서버")}<output aria-label={tr("토큰을 보낼 서버")} className="pr-origin">
            {resolvePostRailTokenOrigin({...draft.environment,apiOrigin:'',variables}) || tr("로그인 URL에서 자동 설정")}</output></label>}
        {field('tokenPath',tr("토큰 JSON 경로"),'data.token')}
      </div>
      <details className="pr-env-details" open={advanced} onToggle={e=>setAdvanced(e.currentTarget.open)}>
        <summary>{tr("고급 헤더 설정")}</summary>
        <div className="pr-env-pair">{field('tokenHeader',tr("토큰 헤더"))}{field('tokenPrefix',tr("토큰 접두어"))}</div>
      </details>
      <div className="pr-env-session"><span>{hasToken ? tr("사용 가능한 토큰") : tr("저장된 토큰 없음")}</span>
        {hasToken && <button type="button" className="pr-setting-action" onClick={clearToken}>{tr("저장된 토큰 비우기")}</button>}</div>
    </section>
  </div></EnvironmentVariables.Provider>
}
