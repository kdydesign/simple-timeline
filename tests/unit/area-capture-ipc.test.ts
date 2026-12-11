import {EventEmitter} from 'node:events'
import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import type {BrowserWindow} from 'electron'
const adapters = vi.hoisted(() => ({
  prepare:vi.fn(), handle:vi.fn(), removeHandler:vi.fn(), showOpenDialog:vi.fn(), openPath:vi.fn(),
  globalShortcut:{register:vi.fn((key:string) => key !== 'Alt+G'), unregister:vi.fn()},
}))
vi.mock('electron', () => ({
  app:{getPath:()=>'/Pictures'}, ipcMain:{handle:adapters.handle,removeHandler:adapters.removeHandler},
  dialog:{showOpenDialog:adapters.showOpenDialog}, shell:{openPath:adapters.openPath},
  globalShortcut:adapters.globalShortcut, clipboard:{}, ClipboardItem:class {},
}))
vi.mock('../../src/main/area-capture/engine', () => ({AreaCaptureEngine:class { prepare = adapters.prepare; discardStandby() {} }}))
import {registerAreaCapture} from '../../src/main/area-capture/controller'
const url = 'file:///app/index.html'
const frame = {url}
const sender = Object.assign(new EventEmitter(), {mainFrame:frame,getURL:()=>url,isDestroyed:()=>false,send:vi.fn()})
const window = Object.assign(new EventEmitter(),{webContents:sender,isDestroyed:()=>false,isVisible:()=>true})
let profile: string
let control: ReturnType<typeof registerAreaCapture>
let invoke: (...args:unknown[]) => Promise<any>
beforeEach(() => {
  profile = mkdtempSync(join(tmpdir(),'workrail-capture-ipc-'))
  control = registerAreaCapture({window:window as unknown as BrowserWindow,url,profile,blocked:()=>false})
  const handler = adapters.handle.mock.lastCall![1]
  invoke = (...args) => handler({sender,senderFrame:frame},...args)
})
afterEach(async () => {await control.shutdown(); rmSync(profile,{force:true,recursive:true}); vi.clearAllMocks()})

it('allows startup to prepare an idle selector before Home hover or a global shortcut', async () => {
  control.prepare()
  expect(adapters.prepare).toHaveBeenCalledOnce()
  await control.shutdown()
  control.prepare()
  expect(adapters.prepare).toHaveBeenCalledOnce()
})

it('prepares the intended capture mode and rejects malformed prepare requests', async () => {
  await invoke('prepare', 'screenshot')
  expect(adapters.prepare).toHaveBeenCalledExactlyOnceWith('screenshot')
  await expect(invoke('prepare', 'other')).rejects.toThrow('Invalid capture command')
  await expect(invoke('prepare', 'record', 'screenshot')).rejects.toThrow('Invalid capture command')
  expect(adapters.prepare).toHaveBeenCalledOnce()
})

it('accepts only main-frame capture IPC and native-selected directories', async () => {
  const handler = adapters.handle.mock.lastCall![1]
  for (const event of [{sender,senderFrame:{url}},{sender:{},senderFrame:frame}])
    await expect(handler(event,'update',{format:'gif'})).rejects.toThrow('Forbidden')
  await expect(invoke('update',{folder:profile})).rejects.toThrow()
  await expect(invoke('openFolder',profile)).rejects.toThrow()
  await expect(invoke('update',{},true)).rejects.toThrow()
  expect(adapters.openPath).not.toHaveBeenCalled()
})
it('stages the native folder until settings and shortcuts can commit together', async () => {
  adapters.showOpenDialog.mockResolvedValue({canceled:false,filePaths:[profile]})
  const initial = (await invoke('read')).settings
  expect(await invoke('chooseFolder')).toBe(profile)
  expect((await invoke('read')).settings).toEqual(initial)
  const conflict = await invoke('update',{format:'gif',recordShortcut:'Alt+G'},true)
  expect(conflict.settings).toEqual(initial)
  expect(conflict.shortcutErrors.record).toBe('unavailable')
  const saved = await invoke('update',{format:'gif',recordShortcut:'Alt+F4'},true)
  expect(saved.settings).toMatchObject({folder:profile,format:'gif',recordShortcut:'Alt+F4'})
  await expect(invoke('update',{},true)).rejects.toThrow()
})
