import {join} from 'node:path'
import {WebContentsView, type BrowserWindow, type IpcMainEvent, type IpcMainInvokeEvent} from 'electron'
import {deviceConfirmationDecisionChannel, deviceConfirmationModelChannel, type DeviceConfirmationModel} from '../../shared/device-run-confirmation'

/** Only this transient view's main document can answer its pending request. */
export function confirmMacroRun(owner:BrowserWindow, rendererUrl:string, model:DeviceConfirmationModel, signal:AbortSignal): Promise<boolean> {
  if (signal.aborted || owner.isDestroyed() || !owner.isVisible()) return Promise.resolve(false)
  const url = new URL('run-confirmation.html', rendererUrl).href
  const view = new WebContentsView({webPreferences:{
    preload:join(__dirname,'../preload/run-confirmation.cjs'),
    partition:'device-run-confirmation',
    sandbox:true, contextIsolation:true, nodeIntegration:false, webviewTag:false, devTools:false,
  }})
  const contents = view.webContents
  const host = owner.webContents
  const ipc = contents.ipc
  return new Promise(resolve => {
    let settled = false
    let initialNavigation = true

    function trusted(event:IpcMainEvent | IpcMainInvokeEvent) {
      return !settled && !signal.aborted && !owner.isDestroyed() && owner.isVisible() && !contents.isDestroyed() &&
        event.sender === contents && !!event.senderFrame && event.senderFrame === contents.mainFrame && event.senderFrame.url === url
    }
    function decision(event:IpcMainEvent, ...args:unknown[]) {
      if (trusted(event) && args.length === 1 && (args[0] === 'cancel' || args[0] === 'run')) finish(args[0] === 'run')
    }
    function resize() {
      const [width,height] = owner.getContentSize()
      view.setBounds({x:0,y:0,width,height})
    }
    function focus() { if (!settled && !contents.isDestroyed()) contents.focus() }
    function block(event:Electron.Event) { event.preventDefault() }
    function cancel() { finish(false) }
    function stopNavigation(event:Electron.Event) { event.preventDefault(); cancel() }
    function finish(approved:boolean) {
      if (settled) return
      settled = true
      signal.removeEventListener('abort',cancel)
      owner.off('close',cancel)
      owner.off('closed',cancel)
      owner.off('hide',cancel)
      owner.off('resize',resize)
      if (!host.isDestroyed()) {
        host.off('focus',focus)
        host.off('before-input-event',block)
        host.off('before-mouse-event',block)
      }
      ipc.removeHandler(deviceConfirmationModelChannel)
      ipc.off(deviceConfirmationDecisionChannel,decision)
      if (!owner.isDestroyed()) owner.contentView.removeChildView(view)
      if (!contents.isDestroyed()) contents.close()
      if (!owner.isDestroyed() && !host.isDestroyed() && owner.isVisible()) host.focus()
      resolve(approved)
    }

    try {
      contents.session.setPermissionRequestHandler((_wc,_permission,reply) => reply(false))
      contents.session.setPermissionCheckHandler(() => false)
      contents.setWindowOpenHandler(() => ({action:'deny'}))
      contents.on('will-attach-webview',block)
      contents.on('will-frame-navigate',stopNavigation)
      contents.on('will-redirect',stopNavigation)
      contents.on('did-start-navigation',event => {
        if (!initialNavigation || !event.isMainFrame || event.url !== url) cancel()
        initialNavigation = false
      })
      contents.once('preload-error',cancel)
      contents.once('render-process-gone',cancel)
      contents.once('destroyed',cancel)
      contents.setIgnoreMenuShortcuts(true)
      contents.on('before-input-event',(event,input) => {
        if (input.type === 'keyDown' && input.key === 'Escape') { block(event); cancel() }
      })
      ipc.handle(deviceConfirmationModelChannel,(event,...args:unknown[]) => trusted(event) && !args.length ? model : null)
      ipc.on(deviceConfirmationDecisionChannel,decision)
      signal.addEventListener('abort',cancel,{once:true})
      owner.once('close',cancel)
      owner.once('closed',cancel)
      owner.once('hide',cancel)
      owner.on('resize',resize)
      host.on('before-input-event',block)
      host.on('before-mouse-event',block)
      host.on('focus',focus)
      view.setBackgroundColor('#00000000')
      resize()
      owner.contentView.addChildView(view)
      focus()
      void contents.loadURL(url).catch(cancel)
    } catch {
      cancel()
    }
  })
}
