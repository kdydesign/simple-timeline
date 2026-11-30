import {mapPathNames, postRailHeaderNameError, urlWithQuery} from '../../shared/postrail-parameters'
import {parsePostRailUrl, passwordUrlError, postRailHeaderValueError, resolvePostRailTokenOrigin} from '../../shared/postrail-environment'
import {PostRailRunError, requestOptions} from './request-options'
import {extendedBody, type OpenFile} from './body'
import type { PrEnv, PrLibrary, PrRequest } from '../../shared/postrail'
import { usesPostRailIndex, validPostRailCount, type PrStart } from '../../shared/postrail-run'

export {PostRailRunError} from './request-options'

function invalid(message: string): never {
  throw new PostRailRunError(message)
}

type Variables = Record<string,string>
function substitute(template: string, variables: Variables, index?: string): string {
  if (typeof template !== 'string') invalid('문자열 입력을 확인하세요.')
  return template.replace(/\$\{([^{}]*)\}/g, (_placeholder, name: string) => {
    if (name === 'index') {
      if (index === undefined) invalid('index는 POST 본문의 문자열 값에서만 사용할 수 있습니다.')
      return index
    }
    if (!Object.hasOwn(variables, name)) invalid('등록되지 않았거나 이 위치에서 사용할 수 없는 변수입니다.')
    return variables[name]
  })
}

function checkedTarget(address:string):URL {
  const url = parsePostRailUrl(address)
  if (typeof url === 'string') invalid(url)
  return url
}

function checkHeaderName(name:string) {
  const message=postRailHeaderNameError(name)
  if (message) invalid(message)
}

export function setHeader(headers: Headers, name: string, value: string) {
  checkHeaderName(name)
  if (headers.has(name)) invalid('동일한 이름의 요청 헤더가 이미 있습니다.')
  const error = postRailHeaderValueError(value)
  if (error) invalid(error)
  try { headers.set(name, value) } catch { invalid('HTTP 헤더 값을 확인하세요.') }
}

function prepareHeaders(definition: Variables, variables: Variables) {
  if (!definition || typeof definition !== 'object' || Array.isArray(definition)) invalid('HTTP 헤더 목록을 확인하세요.')
  const headers = new Headers()
  for (const [name, value] of Object.entries(definition)) setHeader(headers, name, substitute(value, variables))
  return headers
}

// Node 24 supports source-aware JSON parsing and raw JSON numeric literals.
// The shared ES2022 TypeScript library predates these two runtime APIs.
const sourceJson = JSON as unknown as {
  parse(text:string, reviver:(key:string, value:unknown, context:{source:string}) => unknown):unknown
  rawJSON(source:string):object
}

function jsonTemplate(text: string, variables: Variables, indexed = false): (index?: string) => string | undefined {
  if (typeof text !== 'string') invalid('JSON 본문을 확인하세요.')
  if (!text.trim()) return () => undefined
  if (!text.trimStart().startsWith('{')) invalid('본문은 JSON 객체여야 합니다.')
  let object: unknown
  try {
    object = sourceJson.parse(text, (_key, value, context) =>
      typeof value === 'number' ? sourceJson.rawJSON(context.source) : value)
  } catch { invalid('본문에 올바른 JSON 객체를 입력하세요.') }
  const render = (index?: string) => {
    return JSON.stringify(object, (_key, value: unknown) => typeof value === 'string' ? substitute(value, variables, index) : value)
  }
  const initial = render(indexed ? '1' : undefined)
  return indexed ? render : () => initial
}

function withJsonHeader(headers: Headers, body: string | undefined) {
  if (body !== undefined && !headers.has('content-type')) headers.set('Content-Type', 'application/json')
}

export function prepareRun(input: PrStart, library: PrLibrary, defaultTimeoutMs: number, loggedIn: boolean, openFile?:OpenFile) {
  const request: PrRequest = structuredClone(input.request)
  const env: PrEnv | undefined = library.environments.find(item => item.id === input.environmentId)
  if (!env) invalid('대상 환경을 선택하세요.')
  if (!request || !['GET','POST','DELETE'].includes(request.method) || typeof request.useAuth !== 'boolean' ||
      typeof request.name !== 'string' || typeof request.body !== 'string') invalid('요청 입력을 확인하세요.')
  if (!validPostRailCount(input.count) || (request.method !== 'POST' && input.count !== '1')) invalid('반복 횟수는 POST에만 사용할 수 있는 양의 정수입니다.')
  const timeoutMs = request.timeoutMs === null ? defaultTimeoutMs : request.timeoutMs
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2147483647) invalid('응답 대기 시간을 확인하세요.')
  Object.assign(request,requestOptions(request))
  const indexed = usesPostRailIndex(request)
  if ((indexed || input.count !== '1') && !library.requests.some(saved => saved.id === request.id)) invalid('인덱스 또는 반복을 사용하려면 요청을 먼저 저장하세요.')
  const variables = env.variables
  const expandUrl=(value:string)=>{
    if (value.includes('${password}')) invalid(passwordUrlError)
    return substitute(value,variables)
  }
  let address=request.url
  if (request.pathValues !== undefined) {
    const paths=request.pathValues
    address=mapPathNames(address,name=>{
      if (!Object.hasOwn(paths,name) || !paths[name]) invalid('경로 파라미터의 빈 값을 입력하세요.')
      const value=expandUrl(paths[name])
      if (!value || value==='.' || value==='..') invalid('경로 파라미터 값을 확인하세요.')
      return encodeURIComponent(value)
    })
  }
  // Preserve whole-template substitution for imported URLs. Structured rows encode
  // edited components independently while retaining each untouched source segment.
  const url = checkedTarget(request.queryRows === undefined ? expandUrl(address) : urlWithQuery(address,request.queryRows,expandUrl))
  const definition=request.headerRows === undefined ? request.headers :
    Object.fromEntries(request.headerRows.filter(r=>r.enabled).map(r=>[r.name,r.value]))
  const headers = prepareHeaders(definition, variables)
  const jsonMode=request.method!=='POST' || (request.bodyMode ?? 'json')==='json'
  const json = jsonTemplate(jsonMode && request.method!=='GET' ? request.body : '', variables, indexed)
  const body = jsonMode ? json : extendedBody(request,headers,t=>substitute(t,variables),openFile)
  if (jsonMode) withJsonHeader(headers, json(indexed ? '1' : undefined))
  const httpUrls = new Set<string>()
  if (url.protocol === 'http:') httpUrls.add(url.href)
  let login: {url:string, headers:Headers, body:string | undefined} | undefined
  if (request.useAuth) {
    const loginUrl = checkedTarget(expandUrl(env.loginUrl))
    if (url.origin !== resolvePostRailTokenOrigin(env)) invalid('요청 주소가 환경에 지정한 토큰 수신 API 주소와 일치하지 않습니다.')
    checkHeaderName(env.tokenHeader)
    if (headers.has(env.tokenHeader)) invalid('인증 헤더와 같은 이름의 요청 헤더를 제거하세요.')
    if (!env.tokenPath.trim() || env.tokenPath.split('.').some(key => !key)) invalid('토큰 JSON 경로를 확인하세요.')
    // A cached token is usable only while its login settings still resolve, including a migrated password.
    const loginHeaders = prepareHeaders(env.loginHeaders, variables)
    const loginBody = jsonTemplate(env.loginBody, variables)()
    if (!loggedIn) {
      if (loginUrl.protocol === 'http:') httpUrls.add(loginUrl.href)
      withJsonHeader(loginHeaders, loginBody)
      login = { url:loginUrl.href, headers:loginHeaders, body:loginBody }
    }
  }
  return { request, env, timeoutMs, indexed, url:url.href, headers, body, login, httpUrls:[...httpUrls], total:BigInt(input.count) }
}

export type PreparedRun = ReturnType<typeof prepareRun>
