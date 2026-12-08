import {postRailDiagnostic} from '../../shared/postrail-display'
import { tr } from '../../shared/locale'
import {useId} from 'react'
import {EnvironmentRows} from './EnvironmentRows'
import {TemplateField} from './TemplateField'
import {editLoginRows, loginObjectDraft, type LoginObjectDraft, type LoginObjectField, type RowErrors} from './login-object-draft'

export function LoginObjectEditor({field,draft,onChange,error,rowErrors}:{
  field:LoginObjectField
  draft:LoginObjectDraft
  onChange:(draft:LoginObjectDraft)=>void
  error?:string
  rowErrors?:RowErrors
}) {
  const id=useId()
  const title=field==='loginBody' ? tr("본문") : tr("헤더")
  const label=field==='loginBody' ? tr("로그인 본문") : tr("로그인 헤더")
  const raw=draft.view==='raw'
  const messageId=id+'-message'
  const reasonId=id+'-table'
  const rawError=error || draft.parseError
  const tableReason = draft.tableUnavailable !== rawError ? draft.tableUnavailable : undefined
  const textError=raw ? rawError : (rowErrors && Object.keys(rowErrors).length ? undefined : error)
  return <section className="pr-login-object" aria-label={label}>
    <div className="pr-login-object-heading"><h4>{title}</h4>
      <div className="pr-login-views" role="group" aria-label={label+tr(" 보기")}>
        <button type="button" aria-pressed={!raw} aria-label={label+tr(" 표")} disabled={!!draft.tableUnavailable}
          aria-describedby={draft.tableUnavailable ? (tableReason ? reasonId : messageId) : undefined}
          onClick={()=>onChange({...draft,view:'rows'})}>{tr("표")}</button>
        <button type="button" aria-pressed={raw} aria-label={label+tr(" JSON 원문")}
          onClick={()=>onChange(loginObjectDraft(draft.text,field,'raw',draft.emptyText))}>{tr("JSON 원문")}</button>
      </div>
    </div>
    {raw
      ? <TemplateField multiline json="values" className="pr-code-editor" rows={field==='loginBody' ? 4 : 3} aria-label={label+' (JSON)'} value={draft.text}
          aria-invalid={!!rawError} aria-describedby={rawError ? messageId : undefined}
          onValueChange={text=>onChange(loginObjectDraft(text,field,'raw',draft.emptyText))}/>
      : <EnvironmentRows label={label} rows={draft.rows} errors={rowErrors} onChange={rows=>onChange(editLoginRows(draft,rows))}/>}
    {textError && <small id={messageId} role="alert">{postRailDiagnostic(textError)}</small>}
    {tableReason && <small id={reasonId} className="pr-env-note">{postRailDiagnostic(tableReason)}</small>}
  </section>
}
