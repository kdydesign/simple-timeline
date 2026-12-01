import type {PrSendError} from './postrail-console'
import type { PrRequest, PrRepeatVariable } from './postrail'

export interface PrStart {
  attemptId?: string
  request: PrRequest
  environmentId: string
  count: string
  allowPlaintext?: boolean
  approvedHttpUrls?: string[]
}
export type PrPhase = 'idle' | 'authenticating' | 'running' | 'stopping' | 'completed' | 'stopped' | 'failed'
export interface PrRunState {
  phase: PrPhase
  runId: string
  requestId: string
  requestName: string
  environmentId: string
  environmentName: string
  total: string
  completed: string
  failed: string
  uncertain: string
  message: string
  consoleVersion?: number
  sendErrors?: PrSendError[]
  authenticatedEnvironmentIds: string[]
}
export interface PrRow {
  iteration: string
  index: string | null
  outcome: 'success' | 'error' | 'uncertain' | 'unsent'
  status: number | null
  durationMs: number
  message: string
}
export interface PrDetail extends PrRow {
  body: string
  headers: Record<string, string>
}

export function postRailBusy(phase: PrPhase) {
  return phase === 'authenticating' || phase === 'running' || phase === 'stopping'
}
export function validPostRailCount(count: string) {
  return typeof count === 'string' && /^[1-9]\d*$/.test(count)
}
export function validPostRailNumber(value:unknown): value is string {
  return typeof value==='string' && /^(?:0|-?[1-9]\d*)$/.test(value)
}

export function postRailRepeatVariables(request:Pick<PrRequest,'repeatVariables'|'nextIndex'>):PrRepeatVariable[] {
  return request.repeatVariables ?? [{name:'index',next:request.nextIndex}]
}

export function repeatVariablesError(rows:PrRepeatVariable[]) {
  if (!Array.isArray(rows) || !rows.some(row=>row?.name==='index')) return 'index 반복 키가 필요합니다.'
  const names=new Set<string>()
  for (const row of rows) {
    if (!row || typeof row.name!=='string' || !row.name || row.name!==row.name.trim() || /[{}\r\n]/.test(row.name)) return '반복 키 이름을 확인하세요.'
    if (names.has(row.name)) return '반복 키 이름이 중복됩니다.'
    if (!validPostRailNumber(row.next)) return '다음 번호에 정수를 입력하세요.'
    names.add(row.name)
  }
  return ''
}

export function usesPostRailIndex(request:Pick<PrRequest,'method'|'body'|'bodyMode'|'rawBody'|'parts'|'formRows'>) {
  if (request.method!=='POST') return false
  const hasIndex=(text:string)=>text.includes('${index}')
  switch (request.bodyMode ?? 'json') {
    case 'raw': return hasIndex(request.rawBody ?? '')
    case 'urlencoded': return !!request.formRows?.some(row=>row.enabled && hasIndex(row.value))
    case 'multipart': return !!request.parts?.some(row=>row.enabled && row.kind==='text' && hasIndex(row.value))
    case 'json': {
      if (!hasIndex(request.body) && !request.body.includes('\\')) return false
      let found=false
      try {
        JSON.parse(request.body, (_key,value)=>{
          if (typeof value==='string' && hasIndex(value)) found=true
          return value
        })
      } catch { /* The editor also calls this while JSON is incomplete. */ }
      return found
    }
    default: return false
  }
}
