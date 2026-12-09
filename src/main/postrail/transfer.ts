import {randomUUID} from 'node:crypto'
import type {PrEnv, PrFile, PrLibrary, PrRequest} from '../../shared/postrail'
import {environmentLoginErrors} from '../../shared/postrail-environment'
import {postRailRepeatVariables, validPostRailNumber} from '../../shared/postrail-run'
import type {PrImportPreview, PrImportRow, PrTransferKind} from '../../shared/postrail-transfer'
import {exportOptions, teamLibrary} from './share-export'
import {PostRailRunError} from './request-options'
import {envDefinition, portableFileName, PostRailStoreError, requestDefinition} from './store'

export const maxTransferBytes = 8 * 1024 * 1024
const maxRows = 4096

export interface PortableRequest extends PrRequest { attachments:(PrFile & {path?:string})[] }
interface PortableEnvironment extends PrEnv { omittedVariables?:string[] }
export interface PortableLibrary extends Omit<PrLibrary,'requests'|'environments'> {
  requests:PortableRequest[]
  environments:PortableEnvironment[]
}

function invalid(message:string):never {throw new PostRailStoreError(message)}
function object(value:unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('JSON 항목 형식을 확인하세요.')
  return value as Record<string,unknown>
}
function id(value:unknown):string {
  if (typeof value !== 'string' || !value.trim() || value.length > 128 || /[\x00-\x1f]/.test(value)) invalid('저장된 ID를 확인하세요.')
  return value
}
function unique<T extends {id:string}>(values:T[]):Map<string,T> {
  const byId = new Map(values.map(value=>[id(value.id),value]))
  if (byId.size !== values.length) invalid('JSON에 중복된 ID가 있습니다.')
  return byId
}
function validateRowCount(count:number) {
  if (count > maxRows) {
    invalid('한 번에 가져올 수 있는 항목은 4096개입니다.')
  }
}

function portableRequest(input:unknown):PortableRequest {
  const item = object(input)
  const request = item as unknown as PrRequest
  const definition = requestDefinition(request)
  if (!validPostRailNumber(request.nextIndex) ||
      (request.repeatVariables && postRailRepeatVariables(request).find(row=>row.name==='index')?.next !== request.nextIndex)) {
    invalid('요청의 다음 번호를 확인하세요.')
  }
  if (!Array.isArray(item.attachments)) invalid('요청의 첨부 목록을 확인하세요.')
  const attachments = item.attachments.map(value=>{
    const file = object(value)
    if (typeof file.name !== 'string' || !file.name || /[\x00-\x1f/\\]/.test(file.name)) invalid('첨부 파일의 이름과 경로를 확인하세요.')
    const ref = {id:id(file.id),name:file.name}
    if (file.path === undefined) return ref
    if (typeof file.path !== 'string' || /[\x00-\x1f]/.test(file.path) || portableFileName(file.path) !== file.name) {
      invalid('첨부 파일의 이름과 경로를 확인하세요.')
    }
    return {...ref,path:file.path}
  })
  const files = unique(attachments)
  const refs = [definition.binaryFile,...(definition.parts ?? []).map(part=>part.file)].filter((f):f is PrFile=>!!f)
  if (refs.some(file=>files.get(file.id)?.name !== file.name) || new Set(refs.map(file=>file.id)).size !== files.size) {
    invalid('요청과 첨부 파일의 연결을 확인하세요.')
  }
  return {...definition,id:id(item.id),groupId:item.groupId===null ? null : id(item.groupId),nextIndex:request.nextIndex,attachments}
}

function portableEnv(input:unknown):PortableEnvironment {
  const item = object(input)
  const env = envDefinition(item as unknown as PrEnv)
  const omitted = item.omittedVariables
  if (omitted !== undefined && (!Array.isArray(omitted) || omitted.some(name=>
    typeof name!=='string' || !Object.hasOwn(env.variables,name) || env.variables[name]!==''))) {
    invalid('이름과 값을 확인하세요.')
  }
  const errors = environmentLoginErrors(env)
  for (const key of ['apiOrigin','loginUrl'] as const) {
    // An exported address template can only be resolved after entering local values.
    if (errors[key] === '올바른 HTTP 또는 HTTPS URL을 입력하세요.' &&
        Array.from(env[key].matchAll(/\$\{([^{}]+)\}/g)).some(([,name])=>env.variables[name]==='')) {
      delete errors[key]
    }
  }
  const issue = Object.values(errors)[0]
  if (issue) invalid(issue)
  return {...env,id:id(item.id),...(omitted && {omittedVariables:omitted as string[]})}
}

export function encodeLibrary(library:PortableLibrary, input?:unknown) {
  validateRowCount(library.groups.length + library.requests.length + library.environments.length)
  const options = exportOptions(input)
  if (options.mode==='backup' && library.environments.some(env=>env.passwordMigrationPending)) {
    invalid('환경 관리에서 이전 비밀번호를 복원한 뒤 내보내세요.')
  }
  const exported = options.mode==='team' ? teamLibrary(library,options) : {...library,
    environments:library.environments.map(({passwordMigrationPending:_,...env})=>env)}
  const json = JSON.stringify({format:'PostRail',version:1,...exported},null,2)+'\n'
  if (Buffer.byteLength(json)>maxTransferBytes) invalid('PostRail JSON 파일은 8 MiB까지 지원합니다.')
  return json
}
function decodeLibrary(json:string):PortableLibrary {
  if (Buffer.byteLength(json)>maxTransferBytes) invalid('PostRail JSON 파일은 8 MiB까지 지원합니다.')
  const doc = object(JSON.parse(json.replace(/^\uFEFF/,'')))
  if (doc.format !== 'PostRail' || doc.version !== 1) invalid('지원하지 않는 PostRail JSON 형식 또는 버전입니다.')
  if (!Array.isArray(doc.groups) || !Array.isArray(doc.requests) || !Array.isArray(doc.environments)) invalid('PostRail 항목 목록을 확인하세요.')
  validateRowCount(doc.groups.length + doc.requests.length + doc.environments.length)
  const groups = doc.groups.map(value=>{
    const group = object(value)
    if (typeof group.name !== 'string' || !group.name.trim()) invalid('그룹 이름을 확인하세요.')
    return {id:id(group.id),name:group.name.trim()}
  })
  const requests = doc.requests.map(portableRequest)
  const environments = doc.environments.map(portableEnv)
  const groupIds = unique(groups)
  unique(requests)
  const envIds = unique(environments)
  const environmentId = doc.environmentId === null ? null : id(doc.environmentId)
  if (requests.some(r=>r.groupId!==null && !groupIds.has(r.groupId)) || (environmentId!==null && !envIds.has(environmentId))) {
    invalid('JSON의 그룹 또는 환경 참조를 확인하세요.')
  }
  return {groups,requests,environments,environmentId}
}

type Entry = {kind:'group';data:PrLibrary['groups'][number]} | {kind:'environment';data:PortableEnvironment} | {kind:'request';data:PortableRequest}
function entries(library:PortableLibrary):Entry[] {
  return [...library.groups.map(data=>({kind:'group' as const,data})),
    ...library.environments.map(data=>({kind:'environment' as const,data})),
    ...library.requests.map(data=>({kind:'request' as const,data}))]
}
function key(kind:PrTransferKind,id:string) {return kind+'\0'+id}
function indexed(library:PortableLibrary) {return new Map(entries(library).map(e=>[key(e.kind,e.data.id),e]))}

export function previewLibrary(json:string, current:PortableLibrary) {
  const preview:PrImportPreview = {token:randomUUID(),rows:[],errors:[]}
  const originals = new Map<string,string>()
  let incoming:PortableLibrary|undefined
  try {
    incoming = decodeLibrary(json)
    const local = indexed(current)
    for (const entry of entries(incoming)) {
      const {kind,data} = entry
      const k = key(kind,data.id)
      const match = local.get(k)
      if (match) originals.set(k,JSON.stringify(match.data))
      const row:PrImportRow = {kind,id:data.id,name:data.name,existing:!!match}
      if (entry.kind==='environment') row.omittedVariables = entry.data.omittedVariables
      if (entry.kind==='request') {
        if (match?.kind==='request') {
          row.localNext = postRailRepeatVariables(match.data)
          row.fileNext = postRailRepeatVariables(entry.data)
        }
        row.paths = entry.data.attachments.flatMap(file=>file.path ? [file.path] : [])
      }
      preview.rows.push(row)
    }
  } catch (error) {
    preview.errors.push(error instanceof PostRailStoreError || error instanceof PostRailRunError ? error.message : 'PostRail JSON 내용을 확인하세요.')
  }
  return {incoming, originals, preview}
}

export function selectLibrary(plan:ReturnType<typeof previewLibrary>, updates:unknown, current:PortableLibrary):PortableLibrary {
  if (!plan.incoming || plan.preview.errors.length) invalid('파일 오류를 수정한 뒤 다시 가져오세요.')
  if (!Array.isArray(updates) || updates.length > plan.originals.size) invalid('갱신할 항목 목록을 확인하세요.')
  const selected = new Set<string>()
  for (const value of updates) {
    const choice = object(value)
    if (choice.kind!=='request' && choice.kind!=='environment' && choice.kind!=='group') invalid('갱신할 항목을 확인하세요.')
    const k = key(choice.kind,id(choice.id))
    if (!plan.originals.has(k) || selected.has(k)) invalid('갱신할 항목을 확인하세요.')
    selected.add(k)
  }
  const local = indexed(current)
  const result:PortableLibrary = {groups:[],requests:[],environments:[],environmentId:plan.incoming.environmentId}
  for (const entry of entries(plan.incoming)) {
    const k = key(entry.kind,entry.data.id)
    const original = plan.originals.get(k)
    const match = local.get(k)
    if (local.has(k) !== plan.originals.has(k) || (selected.has(k) && JSON.stringify(match?.data)!==original)) {
      invalid('저장된 항목이 변경되었습니다. 파일을 다시 선택하세요.')
    }
    if (original && !selected.has(k)) continue
    if (entry.kind==='request') result.requests.push(entry.data)
    else if (entry.kind==='group') result.groups.push(entry.data)
    else {
      const {omittedVariables:_, ...env} = entry.data
      result.environments.push(env)
    }
  }
  return result
}
