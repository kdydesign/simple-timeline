import {resolvePostRailTokenOrigin, type LoginErrors} from '../../shared/postrail-environment'
import {type EnvironmentDraft} from './environment-draft'
import {LoginObjectEditor} from './LoginObjectEditor'
import type {LoginObjectField, RowErrors} from './login-object-draft'
import {TemplateField} from './TemplateField'

type TextField='loginUrl'|'apiOrigin'|'tokenPath'|'tokenHeader'|'tokenPrefix'

export function EnvironmentLogin({draft,variables,errors,loginErrors,update,updateEnv,advanced,setAdvanced,hasToken,clearToken}:{
  draft:EnvironmentDraft
  variables:Record<string,string>
  errors?:LoginErrors
  loginErrors:Record<LoginObjectField,RowErrors>
  update:(patch:Partial<EnvironmentDraft>)=>void
  updateEnv:(key:TextField,value:string)=>void
  advanced:boolean
  setAdvanced:(open:boolean)=>void
  hasToken:boolean
  clearToken:()=>void
}) {
  function field(key:TextField,label:string,placeholder?:string) {
    const value=draft.environment[key]
    const error=errors?.[key]
    const attributes={'aria-label':label,'aria-invalid':!!error,'aria-describedby':error ? 'err-'+key : undefined,placeholder}
    return <div className="pr-env-field"><label className="pr-field">{label}
      {key==='loginUrl' || key==='apiOrigin'
        ? <TemplateField {...attributes} value={value} onValueChange={text=>updateEnv(key,text)}/>
        : <input {...attributes} value={value} spellCheck={false} onChange={event=>updateEnv(key,event.target.value)}/>}</label>
      {error && <small role="alert" id={'err-'+key}>{error}</small>}</div>
  }
  return <div className="pr-environment-login">
    <h3>로그인 요청 <small>POST</small></h3>
    {field('loginUrl','로그인 URL','${BASE_URL}/login')}
    {(['loginBody','loginHeaders'] as const).map(key=><LoginObjectEditor key={key} field={key} draft={draft[key]}
      error={errors?.[key]} rowErrors={loginErrors[key]} onChange={value=>update({[key]:value})}/>)}
    <h3>발급 토큰 사용</h3>
    <label className="pr-check"><input type="checkbox" checked={draft.explicitOrigin}
      onChange={event=>update({explicitOrigin:event.target.checked})}/>다른 API 서버 사용</label>
    <div className="pr-env-pair">
      {draft.explicitOrigin ? field('apiOrigin','토큰을 보낼 서버','${API_URL}') :
        <label className="pr-field">토큰을 보낼 서버<output aria-label="토큰을 보낼 서버" className="pr-origin">
          {resolvePostRailTokenOrigin({...draft.environment,apiOrigin:'',variables}) || '로그인 URL에서 자동 설정'}</output></label>}
      {field('tokenPath','토큰 JSON 경로','data.token')}
    </div>
    <details className="pr-env-details" open={advanced} onToggle={e=>setAdvanced(e.currentTarget.open)}>
      <summary>고급 헤더 설정</summary>
      <div className="pr-env-pair">{field('tokenHeader','토큰 헤더')}{field('tokenPrefix','토큰 접두어')}</div>
    </details>
    <div className="pr-env-session"><span>{hasToken ? '사용 가능한 토큰' : '저장된 토큰 없음'}</span>
      {hasToken && <button type="button" className="pr-setting-action" onClick={clearToken}>저장된 토큰 비우기</button>}</div>
  </div>
}
