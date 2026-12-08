import { installTermWindows } from './term-window'
import { BrowserWindow, screen } from 'electron'
import { initialWindowBounds } from './window-bounds'
import { release } from 'node:os'
import { windowMaterial } from './window-material'
export function createWindow(preload: string, url: string, onShown?: () => void, icon?: string, startup?: { hidden?: boolean; mark: (name: string, errorCode?: number) => void; observeRequests: (window: BrowserWindow) => void }): BrowserWindow {
  const window = new BrowserWindow({
    icon,
    ...initialWindowBounds(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea),
    show: false,
    frame: false,
    ...windowMaterial(process.platform, release()),
    title: 'WorkRail',
    webPreferences: {
      preload,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webviewTag: false,
    },
  })
  const reveal = () => { if (!window.isDestroyed()) window.show() }
  startup?.mark('window-created')
  window.webContents.once('dom-ready', () => startup?.mark('dom-ready'))
  window.once('ready-to-show', () => startup?.mark('first-paint-ready'))
  window.webContents.on('did-fail-load', (_event, code, _description, _url, isMainFrame) => {
    if (isMainFrame) { startup?.mark('load-failed', code); reveal() }
  })
  window.webContents.once('preload-error', () => { startup?.mark('preload-failed'); reveal() })
  window.webContents.once('render-process-gone', () => { startup?.mark('renderer-exited'); reveal() })
  window.once('show', () => onShown?.())
  if (process.platform !== 'darwin') window.setMenu(null)
  installTermWindows(window, url, icon)
  window.webContents.on('will-navigate', (event, next) => {
    if (next !== url) event.preventDefault()
  })
  window.webContents.on('will-attach-webview', (event) =>
    event.preventDefault(),
  )
  window.webContents.session.setPermissionRequestHandler(
    (_contents, _permission, callback) => callback(false),
  )
  window.webContents.session.setPermissionCheckHandler(() => false)
  startup?.observeRequests(window)
  startup?.mark('load-requested')
  void window
    .loadURL(url)
    .catch((error) => { console.error('UI load failed', String(error)); reveal() })
  // Make the window visible independently of the first renderer/GPU paint.
  if (!startup?.hidden) window.show()
  return window
}
