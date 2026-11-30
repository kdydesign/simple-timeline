import {useId, useLayoutEffect, useRef} from 'react'
import {Icon} from '../components/Icon'
import {TemplateField} from './TemplateField'
import type {DraftRow, RowErrors} from './login-object-draft'

export function EnvironmentRows({label,rows,errors,onChange}:{
  label:'변수'|'로그인 본문'|'로그인 헤더'
  rows:DraftRow[]
  errors?:RowErrors
  onChange:(rows:DraftRow[])=>void
}) {
  const id=useId()
  const focus=useRef<string|null>(null)
  const variable=label==='변수'
  const nameLabel=variable ? '이름' : '키'
  const addId=id+'-add'
  const nameId=(row:DraftRow)=>id+'-row-'+row.id
  useLayoutEffect(()=>{
    if (focus.current) document.getElementById(focus.current)?.focus()
    focus.current=null
  },[rows])
  function add() {
    const nextId=rows.reduce((next,row)=>Math.max(next,row.id+1),0)
    const row={id:nextId,name:'',value:''}
    focus.current=nameId(row)
    onChange([...rows,row])
  }
  function remove(index:number) {
    const next=rows[index+1] ?? rows[index-1]
    focus.current=next ? nameId(next) : addId
    onChange(rows.filter((_,i)=>i!==index))
  }
  function edit(index:number,patch:Partial<Pick<DraftRow,'name'|'value'>>) {
    onChange(rows.map((row,i)=>i===index ? {...row,...patch} : row))
  }
  return <div className="pr-env-rows" role="group" aria-label={label+' 표'}>
    <div className="pr-variable pr-variable-heading"><span>{nameLabel}</span><span>값</span></div>
    {rows.map((row,index)=>{
      const issue=errors?.[row.id]
      const descriptionId=nameId(row)+'-error'
      const prefix=variable ? label+' ' : label+' '+(index+1)+'행 '
      const field=(key:'name'|'value',title:string) => {
        const attributes={id:key==='name' ? nameId(row) : undefined,'aria-label':prefix+title,placeholder:title,
          'aria-invalid':issue?.field===key,'aria-describedby':issue?.field===key ? descriptionId : undefined}
        const change=(value:string)=>edit(index,{[key]:value})
        if (variable) return <input {...attributes} value={row[key]} spellCheck={false} onChange={e=>change(e.target.value)}/>
        if (key==='name') return <textarea {...attributes} rows={1} wrap="off" value={row.name} spellCheck={false}
          onChange={e=>change(e.target.value)}/>
        return <TemplateField {...attributes} multiline rows={1} value={row[key]} onValueChange={change}/>
      }
      const removeName=variable ? (row.name+' 변수 삭제').trim() : prefix+'삭제'
      return <div key={row.id} className="pr-variable">
        {field('name',nameLabel)}{field('value','값')}
        <button type="button" className="pr-variable-icon" aria-label={removeName} title="행 삭제"
          onClick={()=>remove(index)}><Icon name="trash"/></button>
        {issue && <small role="alert" id={descriptionId}>{issue.message}</small>}
      </div>
    })}
    <button id={addId} type="button" className="pr-variable-icon" aria-label={label+' 추가'} title={label+' 추가'}
      onClick={add}><Icon name="plus"/></button>
  </div>
}
