import {primaryShortcut} from '../shortcut'
import type {Terminal} from '@xterm/xterm'

export function bindTerminalClipboard(host: HTMLElement, term: Terminal, connected: () => boolean) {
  const doc = host.ownerDocument
  let start: {x: number; y: number; moved: boolean} | undefined
  let attached = true
  let pending = Promise.resolve()

  function copySelection() {
    term.focus()
    // xterm supplies its scrollback selection as text/plain in the native copy event.
    doc.execCommand('copy')
  }
  function paste() {
    if (!connected()) return
    term.focus()
    // Read on the gesture, then deliver in order to this particular emulator.
    const reading = window.workrailTermWindow?.readPaste(doc === document ? '' : doc.defaultView!.name)
      .catch(() => null)
    pending = pending.then(async () => {
      const text = await reading
      if (text && attached && connected()) term.paste(text)
    })
  }
  function keyDown(event: KeyboardEvent) {
    if (!primaryShortcut(event) || event.shiftKey || event.altKey || event.isComposing) return
    const key = event.key.toLowerCase()
    if (key !== 'v' && !(key === 'c' && term.getSelection())) return
    // Let Chromium deliver the platform paste shortcut to the focused xterm textarea.
    // xterm's keydown handler would otherwise translate it into terminal input.
    event.stopPropagation()
    if (key === 'v' && connected() && !event.repeat) return
    event.preventDefault()
    if (key === 'c' && !event.repeat) copySelection()
  }
  function mouseMove(event: MouseEvent) {
    if (start && (event.clientX !== start.x || event.clientY !== start.y)) start.moved = true
  }
  function mouseUp(event: MouseEvent) {
    if (event.button !== 0) return
    mouseMove(event)
    doc.removeEventListener('mousemove', mouseMove)
    doc.removeEventListener('mouseup', mouseUp)
    if (start?.moved && term.getSelection()) copySelection()
    start = undefined
  }
  function mouseDown(event: MouseEvent) {
    if (event.button === 0) {
      start = {x:event.clientX, y:event.clientY, moved:false}
      doc.addEventListener('mousemove', mouseMove)
      doc.addEventListener('mouseup', mouseUp)
    } else if (event.button === 2) {
      // Reserve the right button even when the remote program enables mouse tracking.
      event.preventDefault()
      event.stopPropagation()
      paste()
    }
  }
  function contextMenu(event: MouseEvent) {
    event.preventDefault()
    event.stopPropagation()
  }

  host.addEventListener('keydown', keyDown, true)
  host.addEventListener('mousedown', mouseDown, true)
  host.addEventListener('contextmenu', contextMenu, true)
  return () => {
    attached = false
    doc.removeEventListener('mousemove', mouseMove)
    host.removeEventListener('keydown', keyDown, true)
    host.removeEventListener('mousedown', mouseDown, true)
    host.removeEventListener('contextmenu', contextMenu, true)
    doc.removeEventListener('mouseup', mouseUp)
  }
}
