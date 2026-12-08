import { tr } from '../../shared/locale'
import { AlertDialog, Dialog } from 'radix-ui'
import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { IconButton } from '../components/Icon'
import { deviceError } from './useDeviceRail'

export function DeviceDialog({ title, children, confirm, disabled, danger, keepOpenOnOutside, showCloseButton, discardMessage, className, focusAfterSubmit, validate, onSubmit, onClose }: {
  title: string
  children: ReactNode
  confirm: string
  disabled?: boolean
  danger?: boolean
  keepOpenOnOutside?: boolean
  showCloseButton?: boolean
  discardMessage?: string
  className?: string
  focusAfterSubmit?: () => void
  validate?: (form: HTMLFormElement) => boolean
  onSubmit: () => Promise<void>
  onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const returnFocus = useRef<HTMLElement | null>(null)
  const pending = useRef(false)
  const submitted = useRef(false)
  const [opener] = useState(() => document.activeElement)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (disabled || confirmDiscard || pending.current || (validate && !validate(event.currentTarget))) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      await onSubmit()
      submitted.current = true
      onClose()
    } catch (cause) {
      setError(deviceError(cause))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  function requestClose() {
    if (pending.current || confirmDiscard) return
    if (discardMessage) {
      returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      setConfirmDiscard(true)
    } else onClose()
  }
  return <Dialog.Root open onOpenChange={open => { if (!open) requestClose() }}>
    <Dialog.Portal>
      <Dialog.Overlay className="workrail-dialog-overlay"
        onPointerDown={keepOpenOnOutside ? event => event.preventDefault() : undefined}/>
      <Dialog.Content data-slot="dialog-content" className={'workrail-dialog glass-popup device-dialog' + (className ? ' ' + className : '')} aria-describedby={undefined}
        onPointerDownOutside={keepOpenOnOutside ? event => event.preventDefault() : undefined}
        onCloseAutoFocus={event => {
          event.preventDefault()
          const canRestoreOpener = opener instanceof HTMLElement && opener.isConnected
          if (focusAfterSubmit && (submitted.current || !canRestoreOpener)) focusAfterSubmit()
          else if (canRestoreOpener) opener.focus()
        }}>
        <div className="glass-popup-heading">
          <Dialog.Title className="glass-popup-title">{title}</Dialog.Title>
          {showCloseButton && <Dialog.Close asChild>
            <IconButton icon="close" label={title + tr(" 닫기")} disabled={busy}/>
          </Dialog.Close>}
        </div>
        <form className="glass-popup-form" noValidate={!!validate} onSubmit={submit}>
          <div className="glass-popup-body device-dialog-body planrail-scroll">
            <fieldset disabled={busy}>{children}</fieldset>
          </div>
          {error && <p role="alert" className="device-error">{error}</p>}
          <div className="glass-popup-footer">
            <Dialog.Close type="button" className="workrail-control" disabled={busy}>{tr("취소")}</Dialog.Close>
            <button type="submit" disabled={busy || disabled} className={'workrail-control ' + (danger ? 'device-danger' : 'workrail-primary')}>
              {busy ? tr("처리 중…") : confirm}
            </button>
          </div>
        </form>
        {confirmDiscard && <AlertDialog.Root open onOpenChange={open => { if (!open) setConfirmDiscard(false) }}>
          <AlertDialog.Portal>
            <AlertDialog.Overlay className="workrail-dialog-overlay device-discard-overlay"/>
            <AlertDialog.Content className="workrail-dialog glass-popup device-dialog device-discard-dialog" onCloseAutoFocus={event => {
              event.preventDefault()
              if (returnFocus.current?.isConnected) returnFocus.current.focus()
            }}>
              <div className="glass-popup-heading">
                <AlertDialog.Title className="glass-popup-title">{tr("변경사항을 버릴까요?")}</AlertDialog.Title>
              </div>
              <div className="glass-popup-body">
                <AlertDialog.Description>{discardMessage}</AlertDialog.Description>
              </div>
              <div className="glass-popup-footer">
                <AlertDialog.Cancel className="workrail-control workrail-primary">{tr("편집 계속")}</AlertDialog.Cancel>
                <AlertDialog.Action className="workrail-control" onClick={onClose}>{tr("변경사항 버리기")}</AlertDialog.Action>
              </div>
            </AlertDialog.Content>
          </AlertDialog.Portal>
        </AlertDialog.Root>}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
}
