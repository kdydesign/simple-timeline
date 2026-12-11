import {EventEmitter} from 'node:events'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import type {CaptureView} from '../../src/shared/capture-engine'

const native = vi.hoisted(() => ({
  makeWindow:vi.fn(), outlineWindow:vi.fn(), showAtBounds:vi.fn(), authorizeWorker:vi.fn(),
  revoke:vi.fn(), checkRegion:vi.fn(), denyCapturePermissions:vi.fn(),
}))
vi.mock('electron', async () => {
  const {EventEmitter} = await import('node:events')
  return {screen:Object.assign(new EventEmitter(), {
    getAllDisplays:() => [display], getDisplayNearestPoint:() => display, getCursorScreenPoint:() => ({x:0,y:0}),
  })}
})
vi.mock('../../src/main/area-capture/engine-window', () => ({
  ...native, sameDisplay:() => true, captureError:(error:unknown) => new Error(String(error)),
  handle:(win:TestWindow, _options:unknown, name:string, fn:(value:unknown) => unknown) => win.commands.set(name,fn),
}))
import {screen} from 'electron'
import {AreaCaptureEngine} from '../../src/main/area-capture/engine'
const display = {id:1, bounds:{x:0,y:0,width:1280,height:800}, workArea:{x:0,y:0,width:1280,height:800}, scaleFactor:1, rotation:0}
const region = {displayId:display.id,displayBounds:display.bounds,scaleFactor:1,rotation:0,rect:{x:220,y:220,width:280,height:180}}
const encoding = {includeCursor:false,format:'gif' as const,preset:'standard' as const}
class TestWindow extends EventEmitter {
  commands = new Map<string,(value?:unknown) => unknown>()
  webContents = Object.assign(new EventEmitter(), {executeJavaScript:vi.fn().mockResolvedValue(true),send:vi.fn()})
  dead = false
  isDestroyed = () => this.dead
  destroy = vi.fn(() => { this.dead = true; this.emit('closed') })
  loadURL = vi.fn().mockResolvedValue(undefined)
  show = vi.fn()
  showInactive = vi.fn()
  setBounds = vi.fn()
  getContentBounds = () => display.bounds
  constructor(readonly config?: CaptureView | (() => Promise<CaptureView | undefined>)) { super() }
}
let engine: AreaCaptureEngine
let windows: TestWindow[]
beforeEach(() => {
  vi.clearAllMocks()
  windows = []
  const add = (config?: TestWindow['config']) => {
    const win = new TestWindow(config)
    windows.push(win)
    return win
  }
  native.showAtBounds.mockReturnValue(true)
  native.makeWindow.mockImplementation((_o, config) => add(config))
  native.outlineWindow.mockImplementation(() => add())
  native.authorizeWorker.mockReturnValue(native.revoke)
  native.checkRegion.mockImplementation(() => {})
  engine = new AreaCaptureEngine({rendererUrl:'file:///area-capture.html',preload:'/capture.cjs',locale:() => 'ko'})
})
afterEach(() => {
  engine.discardStandby()
  vi.useRealTimers()
  screen.removeAllListeners()
})
it('prepares at most one permission-denied selector and activates it for the current request', async () => {
  engine.prepare()
  engine.prepare()
  expect(windows).toHaveLength(1)
  const [win] = windows
  expect(win.show).not.toHaveBeenCalled()
  expect(native.authorizeWorker).not.toHaveBeenCalled()
  const selecting = engine.select('record', new AbortController().signal)
  expect(windows).toHaveLength(1)
  expect(await (win.config as () => Promise<CaptureView>)()).toMatchObject({view:'select',action:'record'})
  win.commands.get('ready')!()
  expect(win.show).toHaveBeenCalledOnce()
  win.commands.get('choose')!(null)
  await expect(selecting).resolves.toBeNull()
  expect(win.isDestroyed()).toBe(true)
})
it('disposes an unused standby on expiry or shutdown, including its pending IPC', async () => {
  vi.useFakeTimers()
  engine.prepare()
  const pending = (windows[0].config as () => Promise<CaptureView | undefined>)()
  vi.advanceTimersByTime(15000)
  await expect(pending).resolves.toBeUndefined()
  engine.prepare()
  engine.discardStandby()
  expect(windows.map(win => win.dead)).toEqual([true,true])
})
it('drops a failed standby and releases selectors on monitor removal', async () => {
  engine.prepare()
  windows[0].webContents.emit('render-process-gone')
  const selecting = engine.select('record', new AbortController().signal)
  expect(windows).toHaveLength(2)
  screen.emit('display-removed')
  await expect(selecting).rejects.toThrow()
  expect(windows.every(win => win.dead)).toBe(true)
})
it.each(['stop','abort','display-removed','encoder failure','HUD crash','displaced strip'])('releases worker, HUD, strips and permissions on %s', async reason => {
  const controller = new AbortController()
  const onError = vi.fn()
  const selection = engine.select('record', controller.signal)
  windows[0].commands.get('choose')!(region.rect)
  await expect(selection).resolves.toEqual(region)
  expect(native.showAtBounds).toHaveBeenCalledTimes(5)
  const hud = windows[5]
  expect(hud.config).toMatchObject({view:'control',startedAt:null})
  expect(hud.webContents.send).not.toHaveBeenCalled()
  const recording = await engine.record(region,encoding,vi.fn(),vi.fn(),onError,controller.signal)
  expect(windows).toHaveLength(7)
  expect(hud.webContents.send).toHaveBeenCalledWith('capture:started', expect.any(Number))
  if (reason === 'stop') await recording.stop()
  else if (reason === 'abort') controller.abort()
  else if (reason === 'display-removed') {
    native.checkRegion.mockImplementation(() => { throw new Error('display removed') })
    screen.emit('display-removed')
  } else if (reason === 'HUD crash') hud.webContents.emit('render-process-gone')
  else if (reason === 'displaced strip') native.showAtBounds.mock.calls[0][2]()
  else windows[6].commands.get('failed')!()
  expect(windows.every(win => win.dead)).toBe(true)
  expect(native.revoke).toHaveBeenCalledOnce()
  expect(screen.listenerCount('display-removed')).toBe(0)
  if (reason !== 'stop') expect(onError).toHaveBeenCalledOnce()
})
it('cleans up a partial native frame before authorizing capture on startup failure', async () => {
  native.showAtBounds.mockImplementationOnce(() => {}).mockImplementationOnce(() => { throw new Error('window failed') })
  await expect(engine.record(region,encoding,vi.fn(),vi.fn(),vi.fn(),new AbortController().signal)).rejects.toThrow('window failed')
  expect(windows).toHaveLength(2)
  expect(windows.every(win => win.dead)).toBe(true)
  expect(native.authorizeWorker).not.toHaveBeenCalled()
})

it('releases the preparing HUD, edges and pending IPC if output setup fails before recording starts', async () => {
  const selection = engine.select('record', new AbortController().signal)
  windows[0].commands.get('choose')!(region.rect)
  await expect(selection).resolves.toEqual(region)
  expect(windows).toHaveLength(6)
  engine.clearIndicators()
  expect(windows.every(win => win.dead)).toBe(true)
  expect(native.authorizeWorker).not.toHaveBeenCalled()
})
