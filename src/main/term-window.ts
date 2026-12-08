import { randomUUID } from 'node:crypto'
import { clipboard, screen, type BrowserWindow } from 'electron'
import { termPasteChannel, termWindowChannel, type TermWindowBounds } from '../shared/term-window'

function validBounds(value: unknown): value is TermWindowBounds {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const rect = value as TermWindowBounds
  return Object.keys(rect).length === 4 && [rect.x, rect.y, rect.width, rect.height]
    .every(n => Number.isSafeInteger(n) && Math.abs(n) <= 1_000_000)
    && rect.width > 0 && rect.height > 0
}

function visibleBounds(host: BrowserWindow, saved?: TermWindowBounds): TermWindowBounds {
  const area = screen.getDisplayMatching(saved ?? host.getBounds()).workArea
  const width = Math.min(area.width, Math.max(320, saved?.width ?? 900))
  const height = Math.min(area.height, Math.max(180, saved?.height ?? 600))
  const x = saved?.x ?? area.x + Math.floor((area.width - width) / 2)
  const y = saved?.y ?? area.y + Math.floor((area.height - height) / 2)
  return {
    width, height,
    x: Math.min(area.x + area.width - width, Math.max(area.x, x)),
    y: Math.min(area.y + area.height - height, Math.max(area.y, y)),
  }
}

// window.open needs a synchronous reply to return the live same-origin WindowProxy.
// Only the main window's exact top frame can mint a single-use target name.
export function installTermWindows(host: BrowserWindow, url: string, icon?: string) {
  const contents = host.webContents
  const children = new Map<string, BrowserWindow>()
  const hiddenWithHost = new Set<BrowserWindow>()
  let grant: { name: string; expires: number; bounds: TermWindowBounds } | undefined
  contents.ipc.on(termWindowChannel, (event, ...args: unknown[]) => {
    if (args.length > 1 || host.isDestroyed() || !host.isVisible()
      || event.sender !== contents || !event.senderFrame || event.senderFrame !== contents.mainFrame
      || event.senderFrame.url !== url || (args[0] !== undefined && !validBounds(args[0]))) {
      event.returnValue = null
      return
    }
    grant = { name: 'termrail-' + randomUUID(), expires: Date.now() + 5000, bounds: visibleBounds(host, args[0]) }
    event.returnValue = grant.name
  })
  const gestures = new Map<BrowserWindow, number[]>()
  function watchPaste(target: BrowserWindow) {
    function grantPaste() {
      const now = Date.now()
      const recent = (gestures.get(target) ?? []).filter(expires => expires >= now)
      gestures.set(target, [...recent, now + 5000])
    }
    target.webContents.on('before-mouse-event', (_event, input) => {
      if (input.type === 'mouseDown' && input.button === 'right') grantPaste()
    })
    target.once('closed', () => gestures.delete(target))
  }
  watchPaste(host)
  contents.ipc.handle(termPasteChannel, async (event, frameName: unknown) => {
    if (host.isDestroyed() || event.sender !== contents || !event.senderFrame ||
        event.senderFrame !== contents.mainFrame || event.senderFrame.url !== url || typeof frameName !== 'string') return null
    const target = frameName === '' ? host : children.get(frameName)
    if (!target || target.isDestroyed()) return null
    const recent = (gestures.get(target) ?? []).filter(expires => expires >= Date.now())
    if (!recent.length) return null
    gestures.set(target, recent.slice(1))
    return clipboard.readText()
  })
  contents.setWindowOpenHandler(request => {
    const ticket = grant
    grant = undefined
    if (!ticket || Date.now() > ticket.expires || ticket.name !== request.frameName || contents.getURL() !== url
      || request.url !== 'about:blank' || request.features !== '' || request.postBody) return { action: 'deny' }
    return {
      action: 'allow', overrideBrowserWindowOptions: {
        ...ticket.bounds, icon, frame: true, title: 'TermRail', autoHideMenuBar: true,
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false },
      },
    }
  })
  contents.on('did-create-window', (child, {frameName}) => {
    children.set(frameName, child)
    watchPaste(child)
    if (process.platform !== 'darwin') child.setMenu(null)
    child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    child.webContents.on('will-frame-navigate', event => event.preventDefault())
    child.webContents.on('will-attach-webview', event => event.preventDefault())
    child.once('closed', () => { children.delete(frameName); hiddenWithHost.delete(child) })
  })
  host.on('hide', () => {
    gestures.clear()
    grant = undefined
    for (const child of children.values()) {
      if (!child.isDestroyed() && child.isVisible()) { hiddenWithHost.add(child); child.hide() }
    }
  })
  host.on('show', () => {
    for (const child of hiddenWithHost) if (!child.isDestroyed()) child.showInactive()
    hiddenWithHost.clear()
  })
  const reset = () => {
    gestures.clear()
    grant = undefined
    for (const child of children.values()) if (!child.isDestroyed()) child.destroy()
  }
  contents.on('did-start-navigation', event => { if (event.isMainFrame && !event.isSameDocument) reset() })
  contents.on('render-process-gone', reset)
  host.once('closed', reset)
}
