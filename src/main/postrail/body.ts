import {randomUUID} from 'node:crypto'
import type {PrFile, PrRequest} from '../../shared/postrail'
import {PostRailRunError} from './request-options'

export type OpenFile = (id:string,file:PrFile)=>()=>Promise<Blob>

function chooseFile(requestId:string, ref:PrFile|null|undefined, field:string, open?:OpenFile) {
  const message=field+': 파일을 다시 선택하세요.'
  try {
    if (!ref || !open) throw Error()
    const load=open(requestId,ref)
    return async ()=>{
      try {return await load()} catch {throw new PostRailRunError(message)}
    }
  } catch {throw new PostRailRunError(message)}
}

function defaultType(headers:Headers,type:string) {
  if (!headers.has('content-type')) headers.set('content-type',type)
}

export function multipartQuoted(value:string) {
  return value.replace(/\r/g,'%0D').replace(/\n/g,'%0A').replace(/"/g,'%22').replace(/\\/g,'%5C')
}

export type RepeatValues=Record<string,string>
export type RenderText=(values:RepeatValues)=>string
export interface BodyTemplate {
  loadFiles?:()=>Promise<Blob[]>
  render:(values:RepeatValues,files:Blob[])=>string|Blob|undefined
}

export function extendedBody(request:PrRequest, headers:Headers, expand:(template:string)=>string,
  compile:(template:string)=>RenderText, open?:OpenFile):BodyTemplate {
  switch (request.bodyMode) {
    case 'raw': {
      defaultType(headers,'text/plain; charset=utf-8')
      return {render:compile(request.rawBody ?? '')}
    }
    case 'urlencoded': {
      defaultType(headers,'application/x-www-form-urlencoded')
      const rows=(request.formRows ?? []).filter(row=>row.enabled)
        .map(row=>({name:expand(row.name),value:compile(row.value)}))
      return {render:values=>{
        const form=new URLSearchParams()
        for (const row of rows) form.append(row.name,row.value(values))
        return form.toString()
      }}
    }
    case 'binary': {
      defaultType(headers,'application/octet-stream')
      const load=chooseFile(request.id,request.binaryFile,'binary',open)
      return {loadFiles:async()=>[await load()],render:(_values,files)=>files[0]}
    }
    case 'multipart': {
      if (headers.has('content-type') && headers.get('content-type')!.trim().toLowerCase()!=='multipart/form-data') {
        throw new PostRailRunError('form-data의 Content-Type과 boundary는 자동으로 생성합니다. 자동값으로 복원하거나 raw를 선택하세요.')
      }
      const boundary='----PostRail'+randomUUID()
      headers.set('content-type','multipart/form-data; boundary='+boundary)
      const loads:(()=>Promise<Blob>)[]=[]
      const parts=(request.parts ?? []).flatMap((part,i)=>{
        if (!part.enabled) return []
        const field='form-data '+(i+1)+'행'
        const mime=expand(part.mime)
        if (mime && (!/^[\w!#$%&'*+.^`|~-]+\/[\w!#$%&'*+.^`|~-]+(?:[ \t]*;[ -~]+)?$/.test(mime) || /[\r\n]/.test(mime))) {
          throw new PostRailRunError(field+': MIME 형식을 확인하세요.')
        }
        let head='--'+boundary+'\r\nContent-Disposition: form-data; name="'+multipartQuoted(expand(part.name))+'"'
        const load=part.kind==='file' ? chooseFile(request.id,part.file,field,open) : null
        if (load) head+='; filename="'+multipartQuoted(part.file!.name)+'"'
        if (mime || load) head+='\r\nContent-Type: '+(mime || 'application/octet-stream')
        const fileIndex=load ? loads.push(load)-1 : -1
        return [{head:head+'\r\n\r\n',fileIndex,text:load ? null : compile(part.value)}]
      })
      return {
        loadFiles:loads.length ? ()=>Promise.all(loads.map(load=>load())) : undefined,
        render:(values,files)=>{
          const chunks:BlobPart[]=[]
          for (const p of parts) chunks.push(p.head,p.text ? p.text(values) : files[p.fileIndex],'\r\n')
          chunks.push('--'+boundary+'--\r\n')
          return new Blob(chunks)
        },
      }
    }
    default: return {render:()=>undefined}
  }
}
