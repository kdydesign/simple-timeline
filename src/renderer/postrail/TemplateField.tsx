import { tr } from '../../shared/locale'
import {createContext,useContext,useId,useLayoutEffect,useRef,useState,type AriaAttributes,type KeyboardEvent,type MouseEvent} from 'react'
import type {PrRepeatVariable} from '../../shared/postrail'
import {Popover,PopoverAnchor,PopoverContent} from '../components/ui/popover'
import {JsonText,templateText} from './JsonBody'
import './template-field.css'

export const EnvironmentVariables=createContext<Record<string,string>|undefined>(undefined)

type Control=HTMLInputElement|HTMLTextAreaElement
type Props = AriaAttributes & {
  value:string
  onValueChange:(value:string)=>void
  completeUrl?:boolean
  repeatVariables?:readonly PrRepeatVariable[]
  json?:'values'|'all'
  multiline?:boolean
  rows?:number
  id?:string
  disabled?:boolean
  placeholder?:string
  className?:string
  required?:boolean
  pattern?:string
  autoFocus?:boolean
}

function completionRange(value:string,caret:number) {
  const start=value.lastIndexOf('${',caret-2)
  if (start<0 || caret<start+2) return null
  const prefix=value.slice(start+2,caret)
  if (/[{}\n]/.test(prefix)) return null
  // Replace the remainder of a closed reference, preserving any path or query after it.
  const tail=/^[^{}\n]*\}/.exec(value.slice(caret))
  return {start,end:caret+(tail?.[0].length ?? 0),prefix}
}

/** The native control owns selection, IME, scrolling and clipboard. Its mirror also locates the token under the pointer. */
export function TemplateField({value,onValueChange,completeUrl,repeatVariables,json,multiline,rows,className='',...props}:Props) {
  const environment=useContext(EnvironmentVariables)
  const ink=useRef<HTMLSpanElement>(null)
  const field=useRef<Control|null>(null)
  const restoreCaret=useRef<number|null>(null)
  const listId=useId()
  const [caret,setCaret]=useState<number|null>(null)
  const [selected,setSelected]=useState(0)
  const [hover,setHover]=useState<HTMLElement|null>(null)
  const range=completeUrl && caret!==null ? completionRange(value,caret) : null
  const choices=range && environment ? Object.keys(environment).filter(key=>key && key.toLowerCase().startsWith(range.prefix.toLowerCase())) : []
  const current=Math.min(selected,choices.length-1)
  const hoverKey=hover?.dataset.variable
  const repeat=repeatVariables?.find(row=>row.name===hoverKey)
  const tip=repeat ? tr("요청 반복 변수 · 다음 값 ")+repeat.next :
    environment && hoverKey!==undefined && Object.hasOwn(environment,hoverKey) ? tr("환경 변수 · ")+environment[hoverKey] : ''

  function sync() {
    if (ink.current && field.current) {
      ink.current.scrollLeft=field.current.scrollLeft
      ink.current.scrollTop=field.current.scrollTop
    }
  }
  useLayoutEffect(()=>{
    if (restoreCaret.current!==null) {
      field.current?.setSelectionRange(restoreCaret.current,restoreCaret.current)
      restoreCaret.current=null
    }
    sync()
  },[value,caret])
  useLayoutEffect(()=>{
    if (current>=0) document.getElementById(listId+current)?.scrollIntoView?.({block:'nearest'})
  },[current,listId])
  function track(control:Control) {
    if (!completeUrl) return
    setCaret(control.selectionStart===control.selectionEnd ? control.selectionStart : null)
    setSelected(0)
  }
  function complete(key:string) {
    if (!range) return
    const inserted='${'+key+'}'
    restoreCaret.current=range.start+inserted.length
    setCaret(null)
    setHover(null)
    field.current?.focus()
    onValueChange(value.slice(0,range.start)+inserted+value.slice(range.end))
  }
  function keyDown(e:KeyboardEvent<Control>) {
    if (e.nativeEvent.isComposing || !choices.length) return
    if (e.key==='ArrowDown' || e.key==='ArrowUp') {
      e.preventDefault()
      setSelected((current+(e.key==='ArrowDown'?1:-1)+choices.length)%choices.length)
    } else if (e.key==='Enter' || (e.key==='Tab' && !e.shiftKey)) {
      e.preventDefault()
      complete(choices[current])
    } else if (e.key==='Escape') {
      e.preventDefault()
      e.stopPropagation()
      setCaret(null)
    }
  }
  function point(e:MouseEvent<Control>) {
    if (!ink.current || choices.length) return
    for (const span of ink.current.querySelectorAll<HTMLElement>('[data-variable]')) {
      const box=span.getBoundingClientRect()
      if (e.clientX>=box.left && e.clientX<box.right && e.clientY>=box.top && e.clientY<box.bottom) {
        setHover(span)
        return
      }
    }
    setHover(null)
  }
  const painted=!!json || value.includes('${')
  const shared={...props,value,spellCheck:false,
    ref:(element:Control|null)=>{field.current=element},
    onMouseMove:point,onMouseLeave:()=>setHover(null),
    onScroll:()=>{sync();setHover(null)},onBlur:()=>{setCaret(null);setHover(null)},
    onClick:(e:MouseEvent<Control>)=>track(e.currentTarget),
    onKeyDown:keyDown,onKeyUp:(e:KeyboardEvent<Control>)=>{
      if (['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) track(e.currentTarget)
    },
    'aria-controls':choices.length ? listId : undefined,'aria-activedescendant':choices.length ? listId+current : undefined,
    'aria-autocomplete':completeUrl ? 'list' as const : undefined,
    onChange:(e:React.ChangeEvent<Control>)=>{setHover(null);track(e.currentTarget);onValueChange(e.currentTarget.value)}}
  return <span className={'pr-template '+(multiline?'pr-template-area ':'')+className} data-painted={painted}>
    {multiline ? <textarea {...shared} rows={rows ?? 3} wrap="off"/> : <input {...shared}/>}
    {painted && <span ref={ink} aria-hidden="true" className="pr-template-ink">
      {json ? <JsonText text={value} templates={json}/> : templateText(value)}{'\u200b'}
    </span>}
    {(choices.length>0 || tip) && <Popover open>
      <PopoverAnchor virtualRef={{current:choices.length ? field.current! : hover!}}/>
      <PopoverContent container={field.current?.closest('dialog')} align="start" sideOffset={3} hideWhenDetached
        role={choices.length ? 'listbox' : 'tooltip'} id={choices.length ? listId : undefined}
        aria-label={choices.length ? tr("환경 변수 자동완성") : undefined}
        className={choices.length ? 'pr-variable-options' : 'pr-variable-tip'}
        onOpenAutoFocus={e=>e.preventDefault()} onCloseAutoFocus={e=>e.preventDefault()}>
        {choices.length ? choices.map((name,i)=><div key={name} id={listId+i} role="option" aria-selected={i===current}
          onMouseDown={e=>e.preventDefault()} onClick={()=>complete(name)}>{name}</div>) : tip}
      </PopoverContent>
    </Popover>}
  </span>
}
