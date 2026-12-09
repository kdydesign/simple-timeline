import {queryFromUrl, urlWithQuery} from '../../shared/postrail-parameters'
import type {PrField, PrQuery, PrEnv} from '../../shared/postrail'
import type {PrExportOptions} from '../../shared/postrail-transfer'
import {loginCredentialNames, sensitiveName} from './diagnostics'
import {PostRailStoreError} from './store'
import type {PortableLibrary, PortableRequest} from './transfer'

export function exportOptions(input:unknown):PrExportOptions {
  if (input === undefined) return {mode:'team',includeVariables:[]}
  if (input && typeof input==='object' && 'mode' in input) {
    if (input.mode === 'backup') return {mode:'backup'}
    if (input.mode === 'team' && 'includeVariables' in input && Array.isArray(input.includeVariables) &&
        input.includeVariables.every(row=>row && typeof row.environmentId==='string' && typeof row.name==='string')) {
      return {mode:'team',includeVariables:input.includeVariables}
    }
  }
  throw new PostRailStoreError('내보내기 옵션을 확인하세요.')
}

// Keep references usable while dropping literal credential values. Auth schemes are public syntax.
function templateOnly(value:string) {
  const variable = /\$\{[^{}]+\}/g
  const references = value.match(variable) ?? []
  const literals = value.replace(variable,'')
  if (references.length && /^(?:(?:Bearer|Basic)\s+)?[\s:/@,._-]*$/i.test(literals)) return value
  return references.join('')
}

function mapValues(values:Record<string,string>, transform:(name:string,value:string)=>string) {
  return Object.fromEntries(Object.entries(values).map(([name,value])=>[name,transform(name,value)]))
}

function shareBody(body:string, login:boolean, protectedName:(name:string)=>boolean) {
  if (!/^\s*[\[{]/.test(body)) return login ? '' : body
  // Scan JSON tokens so duplicate keys, unquoted repeat variables and large numbers
  // retain their spelling. The stack tracks protected objects and arrays.
  const protectedParents = [login]
  let protectField = false
  const tokens = /("(?:\\[\s\S]|[^"\\])*")(\s*:)?|\$\{[^{}]*\}|[{}\[\],:]|[^\s{}\[\],:"]+/g
  return body.replace(tokens,(token,quoted:string|undefined,colon:string|undefined)=>{
    const hidden = protectField || protectedParents.at(-1)
    if (colon) {
      let name:string
      try {name = JSON.parse(quoted!)} catch {name = ''}
      protectField = protectedName(name)
      return token
    }
    if (token==='[' || token==='{') protectedParents.push(!!hidden)
    else if (token===']' || token==='}') protectedParents.pop()
    else if (hidden && token!==',' && token!==':') {
      protectField = false
      if (/^\$\{[^{}]+\}$/.test(token)) return token
      if (quoted) {
        try {return JSON.stringify(templateOnly(JSON.parse(quoted)))} catch { /* malformed draft */ }
      }
      return '""'
    }
    protectField = false
    return token
  })
}

function shareEnvironment(env:PrEnv, selected:Set<string>|undefined) {
  const {passwordMigrationPending,...definition} = env
  const localValues = {...env.variables}
  if (passwordMigrationPending && !Object.hasOwn(localValues,'password')) localValues.password = ''
  return {...definition,
    loginUrl:urlWithQuery(env.loginUrl,queryFromUrl(env.loginUrl).map(({raw:_,...row})=>({...row,value:templateOnly(row.value)}))),
    tokenPrefix:/^(?:Bearer|Basic|Token)\s*$/i.test(env.tokenPrefix) ? env.tokenPrefix : '',
    variables:mapValues(localValues,(name,value)=>selected?.has(name) ? value : ''),
    omittedVariables:Object.keys(localValues).filter(name=>!selected?.has(name)),
    loginHeaders:mapValues(env.loginHeaders,(name,value)=>{
      if (/^(?:content-type|accept)$/i.test(name) &&
          /^(?:application\/json|application\/x-www-form-urlencoded|text\/plain)(?:;\s*charset=utf-8)?$/i.test(value)) return value
      return templateOnly(value)
    }),
    loginBody:shareBody(env.loginBody,true,()=>true),
  }
}

function shareRequest(request:PortableRequest, protectedName:(name:string)=>boolean) {
  function fieldValue(name:string,value:string) {
    return protectedName(name) ? templateOnly(value) : value
  }
  function field<T extends PrField>(row:T):T {
    return {...row,value:fieldValue(row.name,row.value)}
  }
  function query(row:PrQuery):PrQuery {
    if (!protectedName(row.name)) {
      if (row.raw===undefined) return row
      const original = queryFromUrl('?'+row.raw)[0]
      if (original?.name===row.name && original.value===row.value) return row
    }
    const {raw:_,...rest} = row
    return field(rest)
  }
  const url = request.url.replace(/^(https?:\/\/)[^/?#]*@/i,'$1')
  return {...request,
    url:urlWithQuery(url,queryFromUrl(url).map(query)),
    headers:mapValues(request.headers,fieldValue),headerRows:request.headerRows?.map(field),
    queryRows:request.queryRows?.map(query),pathValues:request.pathValues && mapValues(request.pathValues,fieldValue),
    parts:request.parts?.map(field),formRows:request.formRows?.map(field),
    body:shareBody(request.body,false,protectedName),rawBody:request.rawBody && shareBody(request.rawBody,false,protectedName),
    attachments:request.attachments.map(({id,name})=>({id,name})),
  }
}

export function teamLibrary(library:PortableLibrary, options:Extract<PrExportOptions,{mode:'team'}>) {
  const selected = new Map<string, Set<string>>()
  for (const {environmentId,name} of options.includeVariables) {
    const keys = selected.get(environmentId) ?? new Set<string>()
    keys.add(name)
    selected.set(environmentId,keys)
  }
  const credentialNames = new Set(library.environments.flatMap(env=>[...loginCredentialNames(env)]))
  const protectedName = (name:string)=>sensitiveName.test(name) || credentialNames.has(name.toLowerCase())
  return {...library,requests:library.requests.map(request=>shareRequest(request,protectedName)),
    environments:library.environments.map(env=>shareEnvironment(env,selected.get(env.id)))}
}
