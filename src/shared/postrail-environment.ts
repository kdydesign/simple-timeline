import type {PrAuthMode, PrEnv, PrRequest} from './postrail'
import {postRailHeaderNameError} from './postrail-parameters'

export function validPostRailAuthMode(mode:unknown): mode is PrAuthMode {
  return mode==='inherit' || mode==='environment' || mode==='none'
}

export function requestAuthMode(request:Pick<PrRequest,'authMode'|'useAuth'>):PrAuthMode {
  return request.authMode ?? (request.useAuth ? 'environment' : 'none')
}

export function usesEnvironmentLogin(mode:PrAuthMode, environment:PrEnv|undefined) {
  return mode==='inherit' ? environment?.defaultUseAuth!==false : mode==='environment'
}

export function missingLoginSettings(environment:PrEnv|undefined) {
  const missing=environment ? [
    !environment.loginUrl.trim() && '로그인 URL',
    !environment.tokenPath.trim() && '토큰 JSON 경로',
    !environment.tokenHeader.trim() && '토큰 헤더',
  ].filter(Boolean).join(', ') : '실행 환경'
  return missing ? '환경 로그인에 필요한 항목 · '+missing : ''
}

type LoginField = 'apiOrigin' | 'loginUrl' | 'loginBody' | 'loginHeaders' | 'tokenPath' | 'tokenHeader' | 'tokenPrefix'
type AddressFields = Pick<PrEnv, 'apiOrigin' | 'loginUrl' | 'variables'>
export type LoginErrors = Partial<Record<LoginField, string>>

export const passwordUrlError = 'URL에는 password 변수를 사용할 수 없습니다.'

export function loginVariableError(value:string, variables:Record<string,string>, passwordMigrationPending = false):string {
  for (const [,name] of value.matchAll(/\$\{([^{}]*)\}/g)) {
    if (name === 'index') return '이 위치에서는 예약 변수 index를 사용할 수 없습니다.'
    if (!Object.hasOwn(variables,name) && !(name === 'password' && passwordMigrationPending)) {
      return '등록되지 않은 환경 변수가 있습니다.'
    }
  }
  return ''
}

function expand(value:string, variables:Record<string,string>) {
  return value.replace(/\$\{([^{}]*)\}/g, (_,name:string) => variables[name] ?? '')
}

export function parsePostRailUrl(address:string):URL|string {
  let url:URL
  try {url = new URL(address)} catch {return '올바른 HTTP 또는 HTTPS URL을 입력하세요.'}
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'HTTP 또는 HTTPS URL을 입력하세요.'
  if (url.username || url.password || url.hash) return 'URL에서 계정 정보와 조각 식별자를 제거하세요.'
  for (const name of url.searchParams.keys()) {
    if (/^(?:password|passwd|access[_-]?token|token|api[_-]?key|authorization)$/i.test(name)) return '비밀값은 URL에 넣을 수 없습니다.'
  }
  return url
}

function environmentAddress(env:AddressFields, key:'apiOrigin'|'loginUrl'):URL|string {
  const template = env[key]
  if (template.includes('${password}')) return passwordUrlError
  const issue = loginVariableError(template, env.variables)
  if (issue) return issue
  const url = parsePostRailUrl(expand(template, env.variables))
  if (typeof url !== 'string' && key === 'apiOrigin' && (url.pathname !== '/' || url.search)) {
    return '경로와 쿼리를 제외한 토큰 수신 API 주소를 입력하세요.'
  }
  return url
}

export function resolvePostRailTokenOrigin(env:AddressFields):string {
  const target = environmentAddress(env, env.apiOrigin ? 'apiOrigin' : 'loginUrl')
  return typeof target === 'string' ? '' : target.origin
}

export function postRailHeaderValueError(value:string):string {
  // Fetch header values are bytes. Of the HTTP control characters only horizontal tab is allowed.
  return /[^\t\x20-\x7e\x80-\xff]/.test(value) ? 'HTTP 헤더 값을 확인하세요.' : ''
}

export function loginHeaderError(name:string, value:string, variables:Record<string,string>, passwordMigrationPending = false):string {
  return postRailHeaderNameError(name) || loginVariableError(value, variables, passwordMigrationPending) ||
    postRailHeaderValueError(expand(value, variables))
}

export function environmentLoginErrors(env: Pick<PrEnv, LoginField | 'variables' | 'passwordMigrationPending'>): LoginErrors {
  const errors: LoginErrors = {}
  for (const key of ['apiOrigin','loginUrl'] as const) {
    if (!env[key]) continue
    const target = environmentAddress(env, key)
    if (typeof target === 'string') errors[key] = target
  }
  if (env.loginBody.trim()) {
    try {
      const parsed: unknown = JSON.parse(env.loginBody, (_key, value:unknown) => {
        if (typeof value === 'string' && !errors.loginBody) {
          const issue = loginVariableError(value, env.variables, env.passwordMigrationPending)
          if (issue) errors.loginBody = issue
        }
        return value
      })
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw Error()
    } catch {errors.loginBody = '로그인 본문에 올바른 JSON 객체를 입력하세요.'}
  }
  const seen = new Set<string>()
  for (const [name, value] of Object.entries(env.loginHeaders)) {
    if (seen.has(name.toLowerCase())) {errors.loginHeaders = '같은 이름의 로그인 헤더가 있습니다.'; break}
    seen.add(name.toLowerCase())
    const issue = loginHeaderError(name, value, env.variables, env.passwordMigrationPending)
    if (issue) {errors.loginHeaders = issue; break}
  }
  if (env.tokenPath && env.tokenPath.split('.').some(key => !key.trim())) errors.tokenPath = '토큰 경로를 점으로 구분해 입력하세요.'
  if (env.tokenHeader && postRailHeaderNameError(env.tokenHeader)) errors.tokenHeader = '사용할 수 없는 토큰 헤더 이름입니다.'
  if (/[\r\n\0]/.test(env.tokenPrefix)) errors.tokenPrefix = '토큰 접두어에 줄바꿈이나 제어 문자를 넣을 수 없습니다.'
  return errors
}
