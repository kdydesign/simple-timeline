import { Dialog } from 'radix-ui'
import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { IconButton } from '../components/Icon'
import { deviceError } from './useDeviceRail'

export function DeviceDialog({ title, children, confirm, disabled, danger, keepOpenOnOutside, showCloseButton, focusAfterSubmit, validate, onSubmit, onClose }: {
  title: string
  children: ReactNode
  confirm: string
  disabled?: boolean
  danger?: boolean
  keepOpenOnOutside?: boolean
  showCloseButton?: boolean
  focusAfterSubmit?: () => void
  validate?: (form: HTMLFormElement) => boolean
  onSubmit: () => Promise<void>
  onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  const submitted = useRef(false)
  const [opener] = useState(() => document.activeElement)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (disabled || pending.current || (validate && !validate(event.currentTarget))) return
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
  return <Dialog.Root open onOpenChange={open => { if (!open && !pending.current) onClose() }}>
    <Dialog.Portal>
      <Dialog.Overlay className="workrail-dialog-overlay"
        onPointerDown={keepOpenOnOutside ? event => event.preventDefault() : undefined}/>
      <Dialog.Content className="workrail-dialog device-dialog" aria-describedby={undefined}
        onPointerDownOutside={keepOpenOnOutside ? event => event.preventDefault() : undefined}
        onCloseAutoFocus={event => {
          event.preventDefault()
          const canRestoreOpener = opener instanceof HTMLElement && opener.isConnected
          if (focusAfterSubmit && (submitted.current || !canRestoreOpener)) focusAfterSubmit()
          else if (canRestoreOpener) opener.focus()
        }}>
        <div className="quick-reminder-heading">
          <Dialog.Title>{title}</Dialog.Title>
          {showCloseButton && <Dialog.Close asChild>
            <IconButton icon="close" label={title + ' 닫기'} disabled={busy}/>
          </Dialog.Close>}
        </div>
        <form noValidate={!!validate} onSubmit={submit}>
          <fieldset disabled={busy}>{children}</fieldset>
          {error && <p role="alert" className="device-error">{error}</p>}
          <div className="device-dialog-actions">
            <Dialog.Close type="button" className="workrail-control" disabled={busy}>취소</Dialog.Close>
            <button type="submit" disabled={busy || disabled} className={'workrail-control ' + (danger ? 'device-danger' : 'workrail-primary')}>
              {busy ? '처리 중…' : confirm}
            </button>
          </div>
        </form>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
}
