import {EventEmitter} from 'node:events'
import type {BrowserWindow, IpcMainInvokeEvent} from 'electron'
import {expect, it, vi} from 'vitest'
import {registerLocaleIpc} from '../../src/main/locale-ipc'
import {getLocale, setLocale} from '../../src/shared/locale'
import {localeChanged, type LocaleState} from '../../src/shared/locale-preference'

const ipc = vi.hoisted(() => ({handle:vi.fn(), removeHandler:vi.fn()}))
vi.mock('electron', () => ({ipcMain:ipc}))
const url = 'file:///renderer/index.html'
function reader(url: string) {
  const mainFrame = {url}
  const sender = Object.assign(new EventEmitter(), {mainFrame, getURL:()=>url, isDestroyed:()=>false, send:vi.fn()})
  const event = {sender,senderFrame:mainFrame} as unknown as IpcMainInvokeEvent
  return {sender,event}
}
it('limits saves to the main document and broadcasts only after a successful save', () => {
  const main = reader(url), help = reader('file:///renderer/help.html'), outside = reader('https://example.org/')
  const window = {isDestroyed:()=>false, webContents:main.sender} as unknown as BrowserWindow
  const state:LocaleState = {preference:'system',locale:'en'}
  const save = vi.fn().mockImplementationOnce(()=>{throw Error('read-only')}).mockReturnValue(state)
  const changed = vi.fn()
  const stop = registerLocaleIpc(window,url,{read:()=>state,save},()=>false,changed)
  const invoke = ipc.handle.mock.lastCall![1]
  try {
    expect(invoke(help.event,'read')).toEqual(state)
    expect(()=>invoke(help.event,'save','ja')).toThrow()
    expect(()=>invoke(outside.event,'read')).toThrow()
    expect(()=>invoke({...main.event,senderFrame:{url}},'save','ja')).toThrow()
    expect(()=>invoke(main.event,'save','bad')).toThrow()
    expect(()=>invoke(main.event,'save','ja','extra')).toThrow()
    expect(save).not.toHaveBeenCalled()
    expect(()=>invoke(main.event,'save','system')).toThrow('read-only')
    expect(help.sender.send).not.toHaveBeenCalled()
    expect(changed).not.toHaveBeenCalled()
    expect(invoke(main.event,'save','system')).toEqual(state)
    expect(help.sender.send).toHaveBeenCalledWith(localeChanged,state)
    expect(getLocale()).toBe('en')
    expect(changed).toHaveBeenCalledOnce()
  } finally {stop();setLocale('ko')}
})
