import {postRailDiagnostic} from '../../shared/postrail-display'
import { tr } from '../../shared/locale'
import {useId, useLayoutEffect, useRef} from 'react'
import {Icon} from '../components/Icon'
import {TemplateField} from './TemplateField'
import type {DraftRow, RowErrors} from './login-object-draft'

export function EnvironmentRows({label,rows,errors,onChange,variable=false}:{
  label:string
  variable?:boolean
  rows:DraftRow[]
  errors?:RowErrors
  onChange:(rows:DraftRow[])=>void
}) {
  const id=useId()
  const focus=useRef<string|null>(null)
  const nameLabel=variable ? tr("이름") : tr("키")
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
  return <div className="pr-env-rows" role="group" aria-label={label+tr(" 표")}>
    <div className="pr-variable pr-variable-heading"><span>{nameLabel}</span><span>{tr("값")}</span></div>
    {rows.map((row,index)=>{
      const issue=errors?.[row.id]
      const descriptionId=nameId(row)+'-error'
      const prefix=variable ? label+' ' : label+' '+(index+1)+tr("행 ")
      const field=(key:'name'|'value',title:string) => {
        const attributes={id:key==='name' ? nameId(row) : undefined,'aria-label':prefix+title,placeholder:title,
          'aria-invalid':issue?.field===key,'aria-describedby':issue?.field===key ? descriptionId : undefined}
        const change=(value:string)=>edit(index,{[key]:value})
        if (variable) return <input {...attributes} value={row[key]} spellCheck={false} onChange={e=>change(e.target.value)}/>
        if (key==='name') return <textarea {...attributes} rows={1} wrap="off" value={row.name} spellCheck={false}
          onChange={e=>change(e.target.value)}/>
        return <TemplateField {...attributes} multiline rows={1} value={row[key]} onValueChange={change}/>
      }
      const removeName=variable ? (row.name+tr(" 변수 삭제")).trim() : prefix+tr("삭제")
      return <div key={row.id} className="pr-variable">
        {field('name',nameLabel)}{field('value',tr("값"))}
        <button type="button" className="pr-variable-icon" aria-label={removeName} title={tr("행 삭제")}
          onClick={()=>remove(index)}><Icon name="trash"/></button>
        {issue && <small role="alert" id={descriptionId}>{postRailDiagnostic(issue.message)}</small>}
      </div>
    })}
    <button id={addId} type="button" className="pr-variable-icon" aria-label={label+tr(" 추가")} title={label+tr(" 추가")}
      onClick={add}><Icon name="plus"/></button>
  </div>
}
