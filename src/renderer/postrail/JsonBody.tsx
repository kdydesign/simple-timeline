import {memo, type ReactNode} from 'react'

export function templateText(text:string) {
  if (!text.includes('${')) return text
  return text.split(/(\$\{[^{}\n]*\})/g).map((part,i)=>
    i%2 ? <span key={i} className="pr-json-variable" data-variable={part.slice(2,-1)}>{part}</span> : part)
}

/** Paint incomplete JSON as typed. The editor and clipboard retain the original text. */
export const JsonText = memo(function JsonText({text, templates}: {text:string, templates?:'values'|'all'}) {
  const color=text.length<=65536
  if (!color && (!templates || !text.includes('${'))) return <>{text}</>
  if (!color && templates==='all') return <>{templateText(text)}</>
  const parts: ReactNode[] = []
  const tokens = /"(?:\\[^\n]|[^"\\\n])*"?|\$\{[^{}\n]*\}|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\b(?:true|false|null)\b/g
  let end = 0
  const literal=(s:string)=>templates==='all' ? templateText(s) : s
  for (const match of text.matchAll(tokens)) {
    const token = match[0]
    if (!color && !token.includes('${')) continue
    parts.push(literal(text.slice(end, match.index)))
    end = match.index + token.length
    if (token.startsWith('${')) {parts.push(literal(token));continue}
    let kind: string
    let content: ReactNode = token
    if (token.startsWith('"')) {
      kind = token.endsWith('"') && /^\s*:/.test(text.slice(end)) ? 'key' : 'string'
      if (templates && (kind === 'string' || templates==='all')) content=templateText(token)
    } else {
      kind = token === 'null' ? 'null' : /^(true|false)$/.test(token) ? 'boolean' : 'number'
    }
    parts.push(<span key={match.index} className={color ? 'pr-json-' + kind : undefined}>{content}</span>)
  }
  return <>{parts}{literal(text.slice(end))}</>
})
