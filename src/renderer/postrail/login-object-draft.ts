import {loginHeaderError, loginVariableError} from '../../shared/postrail-environment'
import {postRailHeaderNameError} from '../../shared/postrail-parameters'

export type LoginObjectField = 'loginBody' | 'loginHeaders'
export type DraftRow = {id:number, name:string, value:string}
export type RowErrors = Record<number, {field:'name'|'value', message:string}>
export interface LoginObjectDraft {
  view:'rows'|'raw'
  text:string
  rows:DraftRow[]
  emptyText:string
  tableUnavailable?:string
  parseError?:string
}

const initialRow = ():DraftRow => ({id:0,name:'',value:''})
const isEntered = (row:DraftRow) => row.name !== '' || row.value !== ''
const duplicateMessage = (field:LoginObjectField) => field==='loginHeaders'
  ? '같은 이름의 로그인 헤더가 있습니다.' : '로그인 본문에 중복된 키가 있습니다.'

// JSON.parse discards earlier duplicate keys, including names written with different
// escapes. Keep the source order for table rows and check each object's own keys.
function topLevelKeys(text:string,field:LoginObjectField):string[]|string {
  const keys:string[]=[]
  const objects:(Set<string>|null)[]=[]
  for (const match of text.matchAll(/("(?:\\[\s\S]|[^"\\])*")(\s*:)?|([{}\[\]])/g)) {
    const [,quoted,colon,delimiter]=match
    if (delimiter==='{') objects.push(new Set())
    else if (delimiter==='[') objects.push(null)
    else if (delimiter) objects.pop()
    else if (colon) {
      const name:string=JSON.parse(quoted)
      const root=objects.length===1
      if (root && !name.trim()) return '키를 입력하세요.'
      const key=root && field==='loginHeaders' ? name.toLowerCase() : name
      // Valid JSON has an object at every property name.
      const seen=objects.at(-1)!
      if (seen.has(key)) return duplicateMessage(field)
      seen.add(key)
      if (root) keys.push(name)
    }
  }
  return keys
}

export function loginObjectDraft(text:string,field:LoginObjectField,view:LoginObjectDraft['view']='rows',emptyText='{}'):LoginObjectDraft {
  const invalid=(message:string):LoginObjectDraft=>({view:'raw',text,emptyText,rows:[],parseError:message,tableUnavailable:message})
  let object:unknown
  try { object=JSON.parse(text.trim() ? text : '{}') }
  catch { return invalid('올바른 JSON 객체를 입력하세요.') }
  if (!object || typeof object!=='object' || Array.isArray(object)) return invalid('최상위에 JSON 객체를 입력하세요.')
  const keys=topLevelKeys(text,field)
  if (typeof keys==='string') return invalid(keys)
  const values=object as Record<string,unknown>
  const rows:DraftRow[]=[]
  for (const name of keys) {
    const value=values[name]
    if (typeof value!=='string') {
      if (field==='loginHeaders') return invalid('로그인 헤더 값은 문자열로 입력하세요.')
      return {view:'raw',text,emptyText,rows:[],tableUnavailable:'표에는 문자열 값만 넣을 수 있습니다. 다른 JSON 타입은 원문에서 편집하세요.'}
    }
    rows.push({id:rows.length,name,value})
  }
  return {view,text,emptyText:rows.length ? emptyText : text,rows:rows.length ? rows : [initialRow()]}
}

export function editLoginRows(draft:LoginObjectDraft,rows:DraftRow[]):LoginObjectDraft {
  const previous=draft.rows.filter(isEntered)
  const entries=rows.filter(isEntered)
  const same=entries.length===previous.length && entries.every((row,i)=>row.name===previous[i].name && row.value===previous[i].value)
  let text=draft.text
  if (!same) {
    // Serialize pairs individually so an incomplete or duplicate key survives switching to raw.
    text=entries.length ? '{\n'+entries.map(row=>'  '+JSON.stringify(row.name)+': '+JSON.stringify(row.value)).join(',\n')+'\n}'
      : draft.emptyText
  }
  return {view:'rows',text,emptyText:draft.emptyText,rows:rows.length ? rows : [initialRow()]}
}

export function loginRowErrors(rows:DraftRow[],field:LoginObjectField,variables:Record<string,string>,pending?:boolean):RowErrors {
  const seen=new Set<string>()
  const errors:RowErrors={}
  for (const row of rows.filter(isEntered)) {
    const key=field==='loginHeaders' ? row.name.toLowerCase() : row.name
    let nameError=''
    if (!row.name.trim()) nameError='키를 입력하세요.'
    else if (seen.has(key)) nameError=duplicateMessage(field)
    else if (field==='loginHeaders') nameError=postRailHeaderNameError(row.name)
    seen.add(key)
    if (nameError) {
      errors[row.id]={field:'name',message:nameError}
      continue
    }
    const valueError=field==='loginHeaders' ? loginHeaderError(row.name,row.value,variables,pending)
      : loginVariableError(row.value,variables,pending)
    if (valueError) errors[row.id]={field:'value',message:valueError}
  }
  return errors
}

export function headerValues(draft:LoginObjectDraft):Record<string,string> {
  return Object.fromEntries(draft.rows.filter(isEntered).map(row=>[row.name,row.value]))
}
