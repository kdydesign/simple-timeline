import {ipcMain, type BrowserWindow, type WebContents} from 'electron'
import {localeChannel, localeChanged, isLocalePreference} from '../shared/locale-preference'
import {setLocale} from '../shared/locale'
import type {openLocalePreference} from './locale-preference'

export function registerLocaleIpc(window: BrowserWindow, url: string, store: ReturnType<typeof openLocalePreference>, blocked: () => boolean, changed: () => void) {
  const urls = new Set([url, ...['help.html', 'release-notes.html', 'run-confirmation.html'].map(path => new URL(path, url).href)])
  const readers = new Set<WebContents>()
  ipcMain.handle(localeChannel, (event, ...args: unknown[]) => {
    const frame = event.senderFrame
    if (!frame || frame !== event.sender.mainFrame || !urls.has(frame.url)) throw Error('Forbidden')
    if (args.length === 1 && args[0] === 'read') {
      if (!readers.has(event.sender)) {
        readers.add(event.sender)
        event.sender.once('destroyed', () => readers.delete(event.sender))
      }
      return store.read()
    }
    if (window.isDestroyed() || event.sender !== window.webContents || frame.url !== url || blocked() ||
        args.length !== 2 || args[0] !== 'save' || !isLocalePreference(args[1])) throw Error('Forbidden')
    const state = store.save(args[1])
    setLocale(state.locale)
    for (const reader of readers) {
      if (!reader.isDestroyed() && urls.has(reader.getURL())) reader.send(localeChanged, state)
    }
    changed()
    return state
  })
  return () => { ipcMain.removeHandler(localeChannel); readers.clear() }
}
