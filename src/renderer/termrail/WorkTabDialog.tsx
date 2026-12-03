import {useLayoutEffect, useRef, useState} from 'react'
import { IconButton } from '../components/Icon'

export type WorkTabAction =
  | {kind: 'rename'; id: string; name: string; anchor: HTMLElement}
  | {kind: 'close'; ids: string[]; count: number; anchor: HTMLElement}

export function WorkTabDialog({action, dismiss, apply}: {
  action: WorkTabAction; dismiss(): void; apply(name: string): void
}) {
  const [name, setName] = useState(action.kind === 'rename' ? action.name : '')
  const dialog = useRef<HTMLDialogElement>(null)
  const rename = action.kind === 'rename'
  const heading = rename ? '작업 이름 변경' : '작업 탭 닫기'
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    const input = el.querySelector('input')
    if (input) {
      input.focus()
      input.select()
    } else el.querySelector<HTMLButtonElement>('.glass-popup-footer button')?.focus()
    return () => el.close()
  }, [rename])
  function cancel() {
    dialog.current?.close()
    dismiss()
    action.anchor.focus()
  }
  return <dialog ref={dialog} className="glass-popup termrail-dialog" aria-label={heading}
    onCancel={event => {event.preventDefault(); cancel()}}>
    <div className="glass-popup-heading">
      <h2 className="glass-popup-title">{heading}</h2>
      <IconButton icon="close" label="대화 상자 닫기" onClick={cancel}/>
    </div>
    <form className="glass-popup-form" onSubmit={event => {
      event.preventDefault()
      if (rename && !name.trim()) return
      dialog.current?.close()
      apply(name.trim())
    }}>
      <div className="glass-popup-body">
        {rename ? <label>작업 이름<input autoFocus maxLength={60} value={name} onChange={event => setName(event.target.value)}/></label>
          : <p>작업 탭 {action.ids.length}개와 연결 중이거나 연결된 터미널 {action.count}개를 닫을까요?</p>}
      </div>
      <div className="glass-popup-footer">
        <button className="workrail-control" type="button" onClick={cancel}>취소</button>
        <button className="workrail-control workrail-primary" type="submit" disabled={rename && !name.trim()}>{rename ? '저장' : '닫기'}</button>
      </div>
    </form>
  </dialog>
}
