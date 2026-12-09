import type {PrEnv, PrEnvSave} from '../../shared/postrail'
import {environmentLoginErrors, type LoginErrors} from '../../shared/postrail-environment'
import {headerValues, loginObjectDraft, loginRowErrors, type RowErrors} from './login-object-draft'

const blank: PrEnv = {id:'',name:'',variables:{},apiOrigin:'',loginUrl:'',loginHeaders:{},loginBody:'',
  tokenPath:'data.token',tokenHeader:'Authorization',tokenPrefix:'Bearer ',skipCertificateVerification:false,defaultUseAuth:true}

export function environmentDraft(environment = blank) {
  return {
    key:environment.id || crypto.randomUUID(), environment, explicitOrigin:!!environment.apiOrigin,
    loginBody:loginObjectDraft(environment.loginBody,'loginBody'),
    loginHeaders:loginObjectDraft(JSON.stringify(environment.loginHeaders,null,2),'loginHeaders'),
    rows:Object.entries(environment.variables).map(([name,value],id)=>({id,name,value})),
  }
}
export type EnvironmentDraft = ReturnType<typeof environmentDraft>

function draftContent(draft:EnvironmentDraft) {
  return JSON.stringify({...draft.environment,defaultUseAuth:draft.environment.defaultUseAuth!==false,
    skipCertificateVerification:!!draft.environment.skipCertificateVerification,
    explicitOrigin:draft.explicitOrigin,apiOrigin:draft.explicitOrigin ? draft.environment.apiOrigin : '',
    loginBody:draft.loginBody.text,loginHeaders:draft.loginHeaders.text,variables:draft.rows.map(row=>[row.name,row.value])})
}

export function draftChanged(draft:EnvironmentDraft, original?:EnvironmentDraft) {
  return draft!==original && (!original || draftContent(draft)!==draftContent(original))
}

function passwordValue(variables:Record<string,string>):string|null {
  return Object.hasOwn(variables,'password') ? variables.password : null
}

export function checkDraft(draft:EnvironmentDraft) {
  const rowErrors:RowErrors={}
  const names=new Set<string>()
  const variables=Object.fromEntries(draft.rows.map(row=>{
    const name=row.name.trim()
    let error=''
    if (!name) error='변수 이름을 입력하세요.'
    else if (name==='index') error='예약된 변수 이름입니다.'
    else if (names.has(name)) error='같은 이름의 변수가 있습니다.'
    if (error) rowErrors[row.id]={field:'name',message:error}
    names.add(name)
    return [name,row.value]
  }))
  const env:PrEnv={...draft.environment,name:draft.environment.name.trim(),variables,loginUrl:draft.environment.loginUrl.trim(),
    apiOrigin:draft.explicitOrigin ? draft.environment.apiOrigin.trim() : '',
    loginBody:draft.loginBody.text,loginHeaders:headerValues(draft.loginHeaders)}
  const save:PrEnvSave={environment:env}
  if (env.passwordMigrationPending) {
    const original=passwordValue(draft.environment.variables)
    if (original!==passwordValue(variables)) save.pendingPasswordBeforeEdit=original
  }
  const awaitingPassword=env.passwordMigrationPending && save.pendingPasswordBeforeEdit===undefined
  const errors:LoginErrors & {name?:string}=environmentLoginErrors({...env,passwordMigrationPending:awaitingPassword})
  if (!env.name) errors.name='환경 이름을 입력하세요.'
  if (draft.explicitOrigin && !env.apiOrigin) errors.apiOrigin='토큰을 보낼 API 서버 주소를 입력하세요.'
  const loginErrors={
    loginBody:loginRowErrors(draft.loginBody.rows,'loginBody',variables,awaitingPassword),
    loginHeaders:loginRowErrors(draft.loginHeaders.rows,'loginHeaders',variables,awaitingPassword),
  }
  for (const key of ['loginBody','loginHeaders'] as const) {
    const issue=draft[key].parseError || Object.values(loginErrors[key])[0]?.message
    if (issue) errors[key]=issue
  }
  return {errors,rowErrors,loginErrors,save}
}
