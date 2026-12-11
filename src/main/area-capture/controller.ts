import {app, clipboard, ClipboardItem, dialog, globalShortcut, ipcMain, shell, type BrowserWindow} from 'electron'
import {mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {captureChannel, captureChanged, type CaptureAction, type CaptureState, type CaptureSnapshot} from '../../shared/area-capture'
import {getLocale, tr} from '../../shared/locale'
import {AreaCaptureEngine} from './engine'
import {CapturePreferences, validSettingsPatch} from './settings'
import {CaptureShortcuts} from './shortcuts'
import {CaptureSession} from './session'

interface CaptureOptions {
  window: BrowserWindow
  url: string
  profile: string
  onState?: (state:CaptureState) => void
  blocked: () => boolean
}

export function registerAreaCapture({window, url, profile, blocked, onState}: CaptureOptions) {
  const store = new CapturePreferences(profile, app.getPath('pictures'))
  const engine = new AreaCaptureEngine({
    rendererUrl:new URL('area-capture.html', url).href,
    preload:join(__dirname,'../preload/capture-engine.cjs'),
    locale:getLocale,
  })
  let disposed = false
  let chosenFolder: string | undefined
  let folderPicker: Promise<string | null> | undefined
  const session = new CaptureSession(engine, () => store.read(), async bytes => {
    const png = new Blob([Buffer.from(bytes)], {type:'image/png'})
    try { await clipboard.write([new ClipboardItem({'image/png':png})]) }
    catch { throw new Error(tr('클립보드에 이미지를 복사하지 못했습니다.')) }
  }, stateChanged)
  function dispatch(action: CaptureAction) {
    if (!disposed && !blocked()) session.dispatch(action)
    return snapshot()
  }
  const shortcuts = new CaptureShortcuts(globalShortcut, dispatch)
  shortcuts.restore(store.read())

  function snapshot(): CaptureSnapshot {
    return {...session.read(), settings:store.read(), shortcutErrors:{...shortcuts.registrationErrors}}
  }
  function publish() {
    if (!disposed && !window.isDestroyed() && !window.webContents.isDestroyed() && window.webContents.getURL() === url)
      window.webContents.send(captureChanged, snapshot())
  }
  function prepare(action?: CaptureAction) {
    if (!disposed && !blocked() && session.read().phase === 'idle') engine.prepare(action)
  }
  function stateChanged() {
    if (session.read().phase === 'idle') {
      engine.clearIndicators()
      prepare()
    }
    if (!disposed) onState?.(session.read())
    publish()
    const result = session.read().result
    if (!disposed && !window.isDestroyed() && (!window.isVisible() || window.isMinimized()) &&
        result && result.status !== 'saved') {
      // The taskbar and global shortcuts can start a capture without a visible Home window.
      void dialog.showMessageBox({
        type:'warning', title:tr('영역 캡처'),
        message:result.status === 'partial' ? tr('캡처 결과의 일부만 저장했습니다.') : tr('캡처를 완료하지 못했습니다.'),
        detail:[result.file, result.error].filter(Boolean).join('\n'),
      }).catch(() => {})
    }
  }
  const endEditing = () => { if (!disposed) shortcuts.edit(false, store.read()) }
  window.on('blur', endEditing)
  window.on('hide', endEditing)
  window.webContents.on('render-process-gone', endEditing)
  window.webContents.on('did-start-navigation', endEditing)

  async function chooseFolder() {
    const choice = await dialog.showOpenDialog(window, {
      defaultPath:store.read().folder, properties:['openDirectory','createDirectory'],
    })
    if (choice.canceled || choice.filePaths.length !== 1 || disposed || blocked()) return null
    chosenFolder = choice.filePaths[0]
    return chosenFolder
  }
  ipcMain.handle(captureChannel, async (event, command: unknown, ...args:unknown[]) => {
    const frame = event.senderFrame
    if (disposed || window.isDestroyed() || event.sender !== window.webContents || !frame ||
        frame !== window.webContents.mainFrame || frame.url !== url) throw new Error('Forbidden')
    if (command === 'read' && !args.length) return snapshot()
    if (blocked()) throw new Error('Capture unavailable')
    const action = args[0]
    const validAction = args.length === 1 && (action === 'record' || action === 'screenshot')
    if (command === 'prepare' && (!args.length || validAction)) {
      prepare(validAction ? action : undefined)
      return
    }
    if (command === 'dispatch' && validAction) return dispatch(action)
    if (command === 'update' && validSettingsPatch(args[0]) &&
        (args.length === 1 || (args.length === 2 && typeof args[1] === 'boolean'))) {
      const current = store.read()
      if (args[1] && !chosenFolder) throw new Error('No selected folder')
      const next = {...current, ...args[0], folder:args[1] ? chosenFolder! : current.folder}
      if (!shortcuts.apply(current, next, settings => store.save(settings), args[0]))
        return {...snapshot(), shortcutErrors:shortcuts.errors}
      chosenFolder = undefined
    } else if (command === 'editShortcuts' && args.length === 1 && typeof args[0] === 'boolean') {
      shortcuts.edit(args[0], store.read())
    } else if (command === 'chooseFolder' && !args.length) {
      folderPicker ??= chooseFolder().finally(() => { folderPicker = undefined })
      return folderPicker
    } else if (command === 'openFolder' && !args.length) {
      const folder = store.read().folder
      await mkdir(folder, {recursive:true})
      const error = await shell.openPath(folder)
      if (error) throw new Error(error)
      return
    } else throw new Error('Invalid capture command')
    publish()
    return snapshot()
  })

  return {
    dispatch, prepare,
    async shutdown() {
      if (!disposed) {
        disposed = true
        ipcMain.removeHandler(captureChannel)
        shortcuts.dispose()
        engine.discardStandby()
        window.removeListener('blur', endEditing)
        window.removeListener('hide', endEditing)
        if (!window.isDestroyed()) {
          window.webContents.removeListener('render-process-gone', endEditing)
          window.webContents.removeListener('did-start-navigation', endEditing)
        }
      }
      await session.shutdown()
    },
  }
}
