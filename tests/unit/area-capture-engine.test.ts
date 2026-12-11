import {EventEmitter} from 'node:events'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import type {CaptureView} from '../../src/shared/capture-engine'

const native = vi.hoisted(() => ({
  makeWindow:vi.fn(), outlineWindow:vi.fn(), showAtBounds:vi.fn(), authorizeWorker:vi.fn(),
  revoke:vi.fn(), checkRegion:vi.fn(), denyCapturePermissions:vi.fn(), shaped:false,
}))
vi.mock('electron', async () => {
  const {EventEmitter} = await import('node:events')
  return {screen:Object.assign(new EventEmitter(), {
    getAllDisplays:() => displays, getDisplayNearestPoint:() => display, getCursorScreenPoint:() => ({x:0,y:0}),
  })}
})
vi.mock('../../src/main/area-capture/engine-window', () => ({
  ...native, get useShapedOutline() { return native.shaped }, sameDisplay:() => true, captureError:(error:unknown) => new Error(String(error)),
  handle:(win:TestWindow, _options:unknown, name:string, fn:(value:unknown) => unknown) => win.commands.set(name,fn),
}))
import {screen} from 'electron'
import {AreaCaptureEngine} from '../../src/main/area-capture/engine'
const display = {id:1, bounds:{x:0,y:0,width:1280,height:800}, workArea:{x:0,y:0,width:1280,height:800}, scaleFactor:1, rotation:0}
let displays: (typeof display)[]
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
  native.shaped = false
  windows = []
  displays = [display]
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
it('prepares a display-sized, interactive record selector and shows it synchronously after long idle', async () => {
  vi.useFakeTimers()
  engine.prepare()
  const [win] = windows
  expect(native.makeWindow.mock.calls[0][2]).toEqual(display.bounds)
  expect(await (win.config as () => Promise<CaptureView>)()).toMatchObject({view:'select', action:'record', locale:'ko'})
  win.commands.get('ready')!(1)
  expect(win.show).not.toHaveBeenCalled()
  expect(win.commands.has('choose')).toBe(false)
  vi.advanceTimersByTime(60000)
  engine.prepare()
  expect(windows).toHaveLength(1)
  const selecting = engine.select('record', new AbortController().signal)
  expect(win.show).toHaveBeenCalledOnce()
  expect(win.setBounds).not.toHaveBeenCalled()
  expect(native.authorizeWorker).not.toHaveBeenCalled()
  win.commands.get('choose')!(null)
  await expect(selecting).resolves.toBeNull()
  expect(win.isDestroyed()).toBe(true)
})
it('requires the current mode and locale to be interactive before showing a revised standby', async () => {
  let locale = 'ko'
  engine = new AreaCaptureEngine({rendererUrl:'file:///area-capture.html',preload:'/capture.cjs',locale:() => locale})
  engine.prepare()
  const [win] = windows
  await (win.config as () => Promise<CaptureView>)()
  locale = 'en'
  const selecting = engine.select('screenshot', new AbortController().signal)
  win.commands.get('ready')!(1)
  await win.commands.get('choose')!(null)
  expect(win.isDestroyed()).toBe(false)
  expect(win.show).not.toHaveBeenCalled()
  const config = await (win.config as () => Promise<CaptureView>)()
  expect(config).toMatchObject({view:'select', action:'screenshot', locale:'en', revision:2})
  expect(win.webContents.send).toHaveBeenCalledWith('capture:selector-changed', config)
  win.commands.get('ready')!(2)
  expect(win.show).toHaveBeenCalledOnce()
  win.commands.get('choose')!(null)
  await selecting
})
it('updates the hidden selector when the pointer moves to a display with no previous region', async () => {
  const first = engine.select('screenshot', new AbortController().signal)
  windows[0].commands.get('ready')!(1)
  await windows[0].commands.get('choose')!(region.rect)
  await first
  engine.prepare()
  const standby = windows[1]
  expect(await (standby.config as () => Promise<CaptureView>)()).toMatchObject({previous:region.rect})
  standby.commands.get('ready')!(1)
  const other = {...display, id:2, bounds:{...display.bounds, x:1280}}
  displays = [other]
  const selection = engine.select('record', new AbortController().signal)
  expect(standby.setBounds).toHaveBeenCalledWith(other.bounds)
  expect(standby.show).not.toHaveBeenCalled()
  expect(await (standby.config as () => Promise<CaptureView>)()).toMatchObject({revision:2, previous:undefined})
  standby.commands.get('ready')!(2)
  standby.commands.get('choose')!(null)
  await selection
})

it('destroys the fully prepared hidden selector at shutdown', () => {
  engine.prepare()
  engine.discardStandby()
  expect(windows[0].dead).toBe(true)
})
it('shows the pointer display before constructing selectors for additional monitors', async () => {
  const secondary = {...display, id:2, bounds:{...display.bounds, x:1280}}
  displays = [secondary, display]
  const selecting = engine.select('screenshot', new AbortController().signal)
  expect(windows).toHaveLength(1)
  const [primary] = windows
  primary.commands.get('ready')!(1)
  expect(primary.show).toHaveBeenCalledOnce()
  await vi.waitFor(() => expect(windows).toHaveLength(2))
  expect(native.makeWindow.mock.calls[1][2]).toEqual(secondary.bounds)
  windows[1].commands.get('ready')!(1)
  expect(windows[1].showInactive).toHaveBeenCalledOnce()
  windows[1].commands.get('choose')!(null)
  await expect(selecting).resolves.toBeNull()
  expect(windows.every(win => win.dead)).toBe(true)
})
it('cancels deferred secondary monitors when a selector closes', async () => {
  displays = [display, {...display, id:2}]
  const selecting = engine.select('screenshot', new AbortController().signal)
  windows[0].commands.get('ready')!(1)
  windows[0].commands.get('choose')!(null)
  await selecting
  await new Promise<void>(resolve => setImmediate(resolve))
  expect(windows).toHaveLength(1)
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
  windows[0].commands.get('ready')!(1)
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
  native.showAtBounds.mockReturnValueOnce(true).mockImplementationOnce(() => { throw new Error('window failed') })
  await expect(engine.record(region,encoding,vi.fn(),vi.fn(),vi.fn(),new AbortController().signal)).rejects.toThrow('window failed')
  expect(windows).toHaveLength(2)
  expect(windows.every(win => win.dead)).toBe(true)
  expect(native.authorizeWorker).not.toHaveBeenCalled()
})

it('releases the preparing HUD, edges and pending IPC if output setup fails before recording starts', async () => {
  const selection = engine.select('record', new AbortController().signal)
  windows[0].commands.get('ready')!(1)
  windows[0].commands.get('choose')!(region.rect)
  await expect(selection).resolves.toEqual(region)
  expect(windows).toHaveLength(6)
  engine.clearIndicators()
  expect(windows.every(win => win.dead)).toBe(true)
  expect(native.authorizeWorker).not.toHaveBeenCalled()
})

it('loads the HUD and worker during selection, then shows the ready HUD before closing the selector', async () => {
  const signal = new AbortController().signal
  const selection = engine.select('record', signal)
  const [selector] = windows
  selector.commands.get('ready')!(1)
  await new Promise<void>(resolve => setImmediate(resolve))
  const hud = windows.find(win => win.config && typeof win.config !== 'function' && win.config.view === 'control')
  const worker = windows.find(win => win !== selector && typeof win.config === 'function')
  expect(hud).toBeDefined()
  expect(worker).toBeDefined()
  await vi.waitFor(() => expect(hud!.webContents.executeJavaScript).toHaveBeenCalledWith('window.captureViewReady'))
  expect(native.showAtBounds).not.toHaveBeenCalled()
  expect(native.authorizeWorker).not.toHaveBeenCalled()
  const config = (worker!.config as () => Promise<CaptureView | undefined>)()
  let painted!: () => void
  selector.webContents.executeJavaScript.mockImplementation(() => new Promise<void>(resolve => { painted = resolve }))
  const confirmation = selector.commands.get('choose')!(region.rect)
  expect(selector.dead).toBe(false)
  selector.commands.get('choose')!(null)
  expect(selector.dead).toBe(false)
  const placement = native.showAtBounds.mock.calls.findIndex(([win]) => win === hud)
  expect(placement).toBeGreaterThanOrEqual(0)
  painted()
  await confirmation
  expect(native.showAtBounds.mock.invocationCallOrder[placement]).toBeLessThan(selector.destroy.mock.invocationCallOrder[0])
  await selection
  expect(native.authorizeWorker).not.toHaveBeenCalled()
  expect(hud!.webContents.send).not.toHaveBeenCalled()
  const recording = await engine.record(region,encoding,vi.fn(),vi.fn(),vi.fn(),signal)
  await expect(config).resolves.toMatchObject({view:'worker',action:'record',region,encoding})
  expect(native.authorizeWorker.mock.calls[0][0]).toBe(worker)
  expect(worker!.loadURL).toHaveBeenCalledTimes(1)
  await recording.stop()
  expect(windows.every(win => win.dead)).toBe(true)
})

it('disposes unopened recording resources and pending worker config on selection cancellation', async () => {
  const selection = engine.select('record', new AbortController().signal)
  const [selector] = windows
  selector.commands.get('ready')!(1)
  await new Promise<void>(resolve => setImmediate(resolve))
  const worker = windows.find(win => win !== selector && typeof win.config === 'function')
  expect(worker).toBeDefined()
  const config = (worker!.config as () => Promise<CaptureView | undefined>)()
  selector.commands.get('choose')!(null)
  await expect(selection).resolves.toBeNull()
  await expect(config).resolves.toBeUndefined()
  expect(windows.every(win => win.dead)).toBe(true)
  expect(native.authorizeWorker).not.toHaveBeenCalled()
})

it('finishes handoff on an occluded selector, and honours an abort while native windows appear', async () => {
  vi.useFakeTimers()
  for (const abort of [false, true]) {
    const controller = new AbortController()
    const selection = engine.select('record', controller.signal)
    const selector = windows.at(-1)!
    selector.commands.get('ready')!(1)
    selector.webContents.executeJavaScript.mockImplementation(() => new Promise(() => {}))
    selector.commands.get('choose')!(region.rect)
    expect(selector.dead).toBe(false)
    if (abort) {
      controller.abort()
      await expect(selection).rejects.toThrow()
    } else {
      await vi.advanceTimersByTimeAsync(120)
      await expect(selection).resolves.toEqual(region)
    }
    engine.clearIndicators()
    expect(windows.every(win => win.dead)).toBe(true)
  }
})


it('shows the Windows frame as one click-through shape before authorizing a worker', async () => {
  native.shaped = true
  const selection = engine.select('record', new AbortController().signal)
  windows[0].commands.get('ready')!(1)
  await windows[0].commands.get('choose')!(region.rect)
  await expect(selection).resolves.toEqual(region)
  expect(native.outlineWindow).toHaveBeenCalledTimes(1)
  const [bounds, shape] = native.outlineWindow.mock.calls[0]
  expect(shape).toHaveLength(4)
  expect(native.showAtBounds.mock.calls[0][3](bounds)).toBe(true)
  expect(native.authorizeWorker).not.toHaveBeenCalled()
  engine.clearIndicators()
})

it('keeps recording when the compositor reserves space for one of the native strips', async () => {
  native.showAtBounds.mockReturnValueOnce(false)
  const selection = engine.select('record', new AbortController().signal)
  windows[0].commands.get('ready')!(1)
  await windows[0].commands.get('choose')!(region.rect)
  await expect(selection).resolves.toEqual(region)
  const recording = await engine.record(region, encoding, vi.fn(), vi.fn(), vi.fn(), new AbortController().signal)
  await recording.stop()
  expect(windows.every(win => win.dead)).toBe(true)
})
