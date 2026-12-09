import {multipartQuoted} from './body'
import type {PreparedRun} from './prepare'
import type {PrEnv} from '../../shared/postrail'

const mask = '••••'
const maxScan = 128 * 1024
const omitted = '… 안전하게 검사할 수 있는 크기를 넘어 오류 원문을 생략했습니다.'
export const sensitiveName = /password|passwd|passphrase|authorization|cookie|credential|secret|token|(?:api|private)[-_ ]?key|session[-_ ]?id|^(?:pw|pwd|auth)$/i

function credentialSpellings(secrets:string[]) {
  const terms = new Set<string>()
  for (const secret of secrets.filter(Boolean)) {
    terms.add(secret)
    terms.add(multipartQuoted(secret))
    terms.add(JSON.stringify(secret).slice(1,-1))
    terms.add(encodeURIComponent(Buffer.from(secret, 'utf8').toString('utf8')))
    terms.add(new URLSearchParams([['',secret]]).toString().slice(1))
  }
  return [...terms].sort((a,b) => b.length - a.length)
}

function redactor(secrets:string[], shortCookies:string[]) {
  const terms = credentialSpellings(secrets)
  // A short cookie like "7" may be echoed as a separate value. Preserve the
  // same characters inside unrelated words, status codes and record numbers.
  const alternatives = credentialSpellings(shortCookies).map(term=>term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'))
  const short = alternatives.length ? new RegExp('(?<![\\p{L}\\p{N}_])(?:'+alternatives.join('|')+')(?![\\p{L}\\p{N}_])','gu') : undefined
  return (value:string) => {
    for (const term of terms) value = value.replaceAll(term,mask)
    return short ? value.replace(short,mask) : value
  }
}

function maskXml(text:string) {
  const tags = /<(\/?)([a-z_][\w.:-]*)(?:\s[^<>]*)?\s*(\/?)>/gi
  let output = '', from = 0, hidden = '', depth = 0
  for (const match of text.matchAll(tags)) {
    const [,closing,name,selfClosing] = match
    if (hidden) {
      if (name !== hidden || selfClosing) continue
      depth += closing ? -1 : 1
      if (!depth) { hidden = ''; from = match.index }
    } else if (!closing && !selfClosing && sensitiveName.test(name)) {
      output += text.slice(from, match.index+match[0].length) + mask
      hidden = name
      depth = 1
    }
  }
  return output + (hidden ? '' : text.slice(from))
}

function maskPlain(text:string) {
  return maskXml(text)
    .replace(/-----BEGIN [^-\r\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-\r\n]*PRIVATE KEY-----|$)/gi,mask)
    .replace(/\b(?:https?|file):\/\/[^\s"'<>]+/gi,url=>/[@?#]|^file:/i.test(url) ? mask : url)
    .replace(/\b(?:Bearer|Basic)\s+[\w.~+/=-]+/gi,mask)
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g,mask)
    .replace(/((?<![\w.-])(?:[\w.-]{0,64}(?:password|passwd|passphrase|authorization|cookie|credential|secret|token|api[-_]?key|private[-_]?key|session[-_]?id)[\w.-]{0,64}|pw)\s*[:=]\s*)[^\r\n]*/gi,(_all,label:string)=>label+mask)
    .replace(/(["'])(?:[A-Za-z]:[\\/]|\\\\|\/(?!\/))[^\r\n"'<>]*\1/g,(_all,quote:string)=>quote+mask+quote)
    .replace(/(^|[\s("'=:])(?:[A-Za-z]:[\\/]|\\\\|\/(?!\/))[^\s'"<>)]*(?:[ \t]+[^\s'"<>)]*[\\/][^\s'"<>)]*)*/g,(_all,prefix:string)=>prefix+mask)
    .replace(/\?[^\s'"<>]*=[^\s'"<>]*/g,mask)
}

// Skip the complete value, including nested objects and arrays, so a confidential
// property cannot leak later members. An incomplete value consumes the remainder.
function valueEnd(text:string, start:number) {
  let depth = 0, quoted = false
  for (let i=start; i<text.length; i++) {
    const char = text[i]
    if (quoted) {
      if (char === '\\') i++
      else if (char === '"') {
        quoted = false
        if (!depth) return i+1
      }
    } else if (char === '"') quoted = true
    else if (char === '{' || char === '[') depth++
    else if (char === '}' || char === ']') {
      if (!depth) return i
      if (--depth === 0) return i+1
    } else if (!depth && /[,\s]/.test(char)) return i
  }
  return text.length
}

function maskJsonStrings(text:string, clean:(value:string)=>string, sensitive?:(name:string)=>boolean) {
  // Copy unchanged tokens verbatim. Re-serializing JSON would lose formatting,
  // duplicate keys, escaped characters and the original spelling of numbers.
  const colon = /[\t\n\r ]*:[\t\n\r ]*/y
  let output = '', from = 0, next = 0
  while (next < text.length) {
    const start = text.indexOf('"',next)
    if (start < 0) break
    let end = start+1
    while (end < text.length && text[end] !== '"') end += text[end] === '\\' ? 2 : 1
    if (end >= text.length) break
    next = end+1
    const token = text.slice(start,next)
    if (!sensitive && !token.includes('\\')) continue
    let decoded:string
    try { decoded = JSON.parse(token) } catch { continue }
    colon.lastIndex = next
    if (sensitive?.(decoded) && colon.test(text)) {
      output += text.slice(from, colon.lastIndex) + JSON.stringify(mask)
      from = next = valueEnd(text,colon.lastIndex)
    } else {
      const safe = clean(decoded)
      if (safe !== decoded) {
        output += text.slice(from,start) + JSON.stringify(safe)
        from = next
      }
    }
  }
  return clean(output+text.slice(from))
}

function maskResponseBody(text:string, clean:(value:string)=>string) {
  return text.includes('\\') ? maskJsonStrings(text,clean) : clean(text)
}

function expandedCredential(value:string, env:PrEnv) {
  // Unauthenticated calls may use an environment with incomplete login settings.
  return value.replace(/\$\{([^{}]*)\}/g, (reference,name:string) =>
    Object.hasOwn(env.variables,name) ? env.variables[name] : reference)
}

function collectLoginValues(env:PrEnv, values:string[], sensitive:(name:string)=>boolean) {
  if (!env.loginBody) return
  let object:unknown
  try {
    object = JSON.parse(env.loginBody, (_key, value:unknown, context?:{source:string}) => {
      // The server may echo either the numeric literal on the wire or its parsed value.
      if (typeof value === 'number' && context && context.source !== String(value)) return [context.source,String(value)]
      return value
    })
  } catch { return }
  const queue: {value:unknown,hidden:boolean}[] = [{value:object,hidden:false}]
  while (queue.length) {
    const {value,hidden} = queue.pop()!
    if (value && typeof value === 'object') {
      for (const [name,child] of Object.entries(value)) queue.push({value:child,hidden:hidden || sensitive(name)})
    } else if (hidden && (typeof value === 'string' || typeof value === 'number')) values.push(expandedCredential(String(value),env))
  }
}

export function loginCredentialNames(env:PrEnv) {
  const names = new Set([env.tokenHeader.toLowerCase()])
  for (const name of Object.keys(env.loginHeaders)) {
    if (!/^(?:content-type|accept(?:-.*)?|user-agent|cache-control)$/i.test(name)) names.add(name.toLowerCase())
  }
  return names
}

function addHeaderCredential(values:string[], value:string) {
  values.push(value, value.replace(/^\S+\s+/, ''))
}

export function requestCredentials(run:PreparedRun) {
  const values = [run.env.variables.password ?? '']
  const names = loginCredentialNames(run.env)
  const sensitive = (name:string) => sensitiveName.test(name) || names.has(name.toLowerCase())
  for (const [name,value] of run.headers) {
    if (sensitive(name)) addHeaderCredential(values,value)
  }
  for (const [name,template] of Object.entries(run.env.loginHeaders)) {
    if (sensitive(name)) {
      // Headers strips surrounding HTTP whitespace on the wire. Cached and
      // unauthenticated runs have only the saved template available.
      const value = run.login?.headers.get(name) ?? expandedCredential(template,run.env).replace(/^[ \t]+|[ \t]+$/g,'')
      addHeaderCredential(values,value)
    }
  }
  collectLoginValues(run.env,values,sensitive)
  return [...new Set(values.filter(Boolean))]
}

const confidentialHeader = /^(?:authorization|proxy-authorization|cookie2?|set-cookie2?|password|passwd|(?:access[_-]?|refresh[_-]?)?token|(?:x-)?api[_-]?key)$/i

function collectResponseCredentials(headers:Headers, sensitive:(name:string)=>boolean, values:string[]) {
  const shortCookies:string[] = []
  for (const [name,value] of headers) {
    if (!sensitive(name)) continue
    if (/^(?:set-)?cookie2?$/.test(name)) {
      values.push(value)
      // Each Set-Cookie starts with one pair. Its semicolon-delimited
      // attributes (Path, Expires, SameSite, etc.) are ordinary metadata.
      const pairs = name.startsWith('set-') ? /(?:^|,\s*)[^=;,\s]+=(?:"([^"]*)"|([^;,\s]*))/g :
        /(?:^|[;,]\s*)[^=;,\s]+=(?:"([^"]*)"|([^;,\s]*))/g
      for (const pair of value.matchAll(pairs)) {
        const cookie = pair[1] ?? pair[2]
        if (cookie) (cookie.length <= 3 ? shortCookies : values).push(cookie)
      }
    } else addHeaderCredential(values,value)
  }
  return shortCookies
}

export function maskResponse(env:PrEnv, headers:Headers, body:string, secrets:string[]) {
  const names = loginCredentialNames(env)
  const sensitive = (name:string)=>names.has(name) || confidentialHeader.test(name)
  const values = [...secrets]
  const shortCookies = collectResponseCredentials(headers,sensitive,values)
  const clean = redactor(values,shortCookies)
  return {
    headers:Object.fromEntries([...headers].map(([name,value])=>[
      clean(name), sensitive(name) ? mask : clean(value),
    ])),
    body:values.length ? maskResponseBody(body,clean) : body,
  }
}

export function diagnosticMask(run:PreparedRun, secrets:string[], responseHeaders?:Headers, loginFailure=false) {
  const names = loginCredentialNames(run.env)
  const loginBody = run.login?.body ?? run.env.loginBody
  if (loginBody.length > maxScan) return () => omitted
  const tokenKey = run.env.tokenPath.split('.').at(-1)?.toLowerCase()
  const values = [...secrets]
  if (loginFailure && tokenKey) {
    names.add(tokenKey)
    collectLoginValues(run.env,values,name=>name.toLowerCase()===tokenKey)
  }
  const sensitive = (name:string) => sensitiveName.test(name) || names.has(name.toLowerCase())
  const shortCookies = responseHeaders ? collectResponseCredentials(responseHeaders,sensitive,values) : []
  return (value:string) => {
    if (!value) return ''
    // Truncating before inspection can disclose half of a long or multiline secret.
    // Fail closed for oversized inputs; the console caps the fully masked output again.
    if (value.length > maxScan || values.length + shortCookies.length > 256 || values.some(secret => secret.length > maxScan)) return omitted
    const clean = redactor(values,shortCookies)
    return maskJsonStrings(value,part=>maskPlain(clean(part)),sensitive)
  }
}

export function transportSource(error:unknown) {
  if (typeof error === 'string') return error
  if (!(error instanceof Error)) return ''
  const detail = error.cause && typeof error.cause === 'object' ? error.cause : error
  const code = 'code' in detail ? detail.code : undefined
  const message = 'message' in detail && typeof detail.message === 'string' ? detail.message : error.message
  return [typeof code === 'number' || typeof code === 'string' ? String(code) : '',message].filter(Boolean).join(' · ')
}
