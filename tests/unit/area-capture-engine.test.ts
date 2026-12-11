import {EventEmitter} from 'node:events'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import type {CaptureRect, CaptureView} from '../../src/shared/capture-engine'

const native = vi.hoisted(() => ({
  makeWindow:vi.fn(), outlineWindow:vi.fn(), showAtBounds:vi.fn(), authorizeWorker:vi.fn(),
  revoke:vi.fn(), checkRegion:vi.fn(), denyCapturePermissions:vi.fn(),
}))
vi.mock('electron', async () => {
  const {EventEmitter} = await import('node:events')
  return {screen:Object.assign(new EventEmitter(), {
    getAllDisplays:() => displays, getDisplayNearestPoint:() => display, getCursorScreenPoint:() => ({x:0,y:0}),
  })}
})
vi.mock('../../src/main/area-capture/engine-window', () => ({
  ...native, sameDisplay:() => true, captureError:(error:unknown) => new Error(String(error)),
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
  choose(rect: CaptureRect | null, revision = 1) { return this.commands.get('choose')!({rect, revision}) }
  dead = false
  isDestroyed = () => this.dead
  destroy = vi.fn(() => { this.dead = true; this.emit('closed') })
  loadURL = vi.fn().mockResolvedValue(undefined)
  hide = vi.fn()
  show = vi.fn()
  showInactive = vi.fn()
  private bounds = display.bounds
  setBounds = vi.fn((bounds: CaptureRect) => { this.bounds = bounds })
  getBounds = () => this.bounds
  getContentBounds = () => display.bounds
  constructor(readonly config?: CaptureView | (() => Promise<CaptureView | undefined>)) { super() }
}
let engine: AreaCaptureEngine
let windows: TestWindow[]
beforeEach(() => {
  vi.clearAllMocks()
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
  win.choose(region.rect)
  expect(native.checkRegion).not.toHaveBeenCalled()
  vi.advanceTimersByTime(60000)
  engine.prepare()
  expect(windows).toHaveLength(1)
  const selecting = engine.select('record', new AbortController().signal)
  expect(win.show).toHaveBeenCalledOnce()
  expect(win.setBounds).not.toHaveBeenCalled()
  expect(native.authorizeWorker).not.toHaveBeenCalled()
  win.choose(null)
  await expect(selecting).resolves.toBeNull()
  expect(win.hide).toHaveBeenCalledOnce()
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
  await win.choose(null)
  expect(win.isDestroyed()).toBe(false)
  expect(win.show).not.toHaveBeenCalled()
  const config = await (win.config as () => Promise<CaptureView>)()
  expect(config).toMatchObject({view:'select', action:'screenshot', locale:'en', revision:2})
  expect(win.webContents.send).toHaveBeenCalledWith('capture:selector-changed', config)
  win.commands.get('ready')!(2)
  expect(win.show).toHaveBeenCalledOnce()
  win.choose(null, 2)
  await selecting
})
it('updates the hidden selector when the pointer moves to a display with no previous region', async () => {
  const first = engine.select('screenshot', new AbortController().signal)
  windows[0].commands.get('ready')!(1)
  await windows[0].choose(region.rect)
  await first
  engine.prepare()
  const standby = windows[0]
  expect(await (standby.config as () => Promise<CaptureView>)()).toMatchObject({previous:region.rect})
  standby.commands.get('ready')!(2)
  const other = {...display, id:2, bounds:{...display.bounds, x:1280}}
  displays = [other]
  const selection = engine.select('record', new AbortController().signal)
  expect(standby.setBounds).toHaveBeenCalledWith(other.bounds)
  expect(standby.show).toHaveBeenCalledOnce()
  expect(await (standby.config as () => Promise<CaptureView>)()).toMatchObject({revision:3, previous:undefined})
  standby.commands.get('ready')!(3)
  standby.choose(null, 3)
  await selection
})

it('retains the selector after a screenshot and rejects an old selection after it reopens', async () => {
  const first = engine.select('screenshot', new AbortController().signal)
  const [win] = windows
  win.commands.get('ready')!(1)
  await win.choose(null)
  await expect(first).resolves.toBeNull()
  expect(win.hide).toHaveBeenCalledOnce()
  expect(win.dead).toBe(false)
  const second = engine.select('screenshot', new AbortController().signal)
  expect(windows).toEqual([win])
  const config = await (win.config as () => Promise<CaptureView>)()
  expect(config).toMatchObject({revision:2})
  win.commands.get('ready')!(2)
  win.choose(region.rect)
  win.choose(null, 2)
  await expect(second).resolves.toBeNull()
})

it('replaces an unresponsive warm selector on the same request', async () => {
  vi.useFakeTimers()
  engine.prepare()
  const selection = engine.select('screenshot', new AbortController().signal)
  await vi.advanceTimersByTimeAsync(2000)
  expect(windows).toHaveLength(2)
  expect(windows[0].dead).toBe(true)
  const replacement = windows[1]
  replacement.commands.get('ready')!(1)
  replacement.choose(null)
  await expect(selection).resolves.toBeNull()
})

it('reopens a crashed selector once and reports a localized error when the replacement fails', async () => {
  const selection = engine.select('record', new AbortController().signal)
  const [primary] = windows
  primary.commands.get('ready')!(1)
  primary.emit('unresponsive')
  expect(primary.dead).toBe(true)
  expect(windows).toHaveLength(2)
  windows[1].webContents.emit('preload-error')
  await expect(selection).rejects.toThrow('영역 선택 창을 열 수 없습니다. 다시 시도하세요.')
  expect(windows.every(win => win.dead)).toBe(true)
  expect(screen.listenerCount('display-removed')).toBe(0)
})

it('keeps a working primary selector interactive when a secondary renderer repeatedly fails', async () => {
  displays = [display, {...display, id:2}]
  const selection = engine.select('screenshot', new AbortController().signal)
  const [primary] = windows
  primary.commands.get('ready')!(1)
  await new Promise<void>(resolve => setImmediate(resolve))
  windows[1].webContents.emit('render-process-gone')
  expect(windows).toHaveLength(3)
  windows[2].webContents.emit('render-process-gone')
  expect(primary.dead).toBe(false)
  primary.choose(region.rect)
  await expect(selection).resolves.toEqual(region)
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
  windows[1].choose(null)
  await expect(selecting).resolves.toBeNull()
  expect(windows.filter(win => !win.dead)).toEqual([windows[0]])
  expect(windows[0].hide).toHaveBeenCalledOnce()
})
it('cancels deferred secondary monitors when a selector closes', async () => {
  displays = [display, {...display, id:2}]
  const selecting = engine.select('screenshot', new AbortController().signal)
  windows[0].commands.get('ready')!(1)
  windows[0].choose(null)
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
it.each(['stop','abort','display-removed','encoder failure'])('releases worker, HUD, strips and permissions on %s', async reason => {
  const controller = new AbortController()
  const onError = vi.fn()
  const selection = engine.select('record', controller.signal)
  windows[0].commands.get('ready')!(1)
  windows[0].choose(region.rect)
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
  } else windows[6].commands.get('failed')!()
  expect(windows.filter(win => !win.dead)).toEqual([windows[0]])
  expect(windows[0].hide).toHaveBeenCalledOnce()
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
  windows[0].choose(region.rect)
  await expect(selection).resolves.toEqual(region)
  expect(windows).toHaveLength(6)
  engine.clearIndicators()
  expect(windows.filter(win => !win.dead)).toEqual([windows[0]])
  expect(windows[0].hide).toHaveBeenCalledOnce()
  expect(native.authorizeWorker).not.toHaveBeenCalled()
})

it('shows an interactive primary selector before constructing any auxiliary capture windows', async () => {
  displays = [display, {...display, id:2}]
  const selection = engine.select('record', new AbortController().signal)
  const [primary] = windows
  let painted!: () => void
  primary.webContents.executeJavaScript.mockImplementationOnce(() => new Promise<void>(resolve => { painted = resolve }))
  primary.commands.get('ready')!(1)
  expect(primary.show).toHaveBeenCalledOnce()
  await new Promise<void>(resolve => setImmediate(resolve))
  expect(windows).toEqual([primary])
  painted()
  await vi.waitFor(() => expect(windows).toHaveLength(4))
  primary.choose(null)
  await expect(selection).resolves.toBeNull()
})

it('loads the HUD and worker during selection, then shows the ready HUD before hiding the selector', async () => {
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
  const confirmation = selector.choose(region.rect)
  expect(selector.dead).toBe(false)
  selector.choose(null)
  expect(selector.dead).toBe(false)
  const placement = native.showAtBounds.mock.calls.findIndex(([win]) => win === hud)
  expect(placement).toBeGreaterThanOrEqual(0)
  painted()
  await confirmation
  expect(native.showAtBounds.mock.invocationCallOrder[placement]).toBeLessThan(selector.hide.mock.invocationCallOrder[0])
  await selection
  expect(native.authorizeWorker).not.toHaveBeenCalled()
  expect(hud!.webContents.send).not.toHaveBeenCalled()
  const recording = await engine.record(region,encoding,vi.fn(),vi.fn(),vi.fn(),signal)
  await expect(config).resolves.toMatchObject({view:'worker',action:'record',region,encoding})
  expect(native.authorizeWorker.mock.calls[0][0]).toBe(worker)
  expect(worker!.loadURL).toHaveBeenCalledTimes(1)
  await recording.stop()
  expect(windows.filter(win => !win.dead)).toEqual([windows[0]])
  expect(windows[0].hide).toHaveBeenCalledOnce()
})

it('disposes unopened recording resources and pending worker config on selection cancellation', async () => {
  const selection = engine.select('record', new AbortController().signal)
  const [selector] = windows
  selector.commands.get('ready')!(1)
  await new Promise<void>(resolve => setImmediate(resolve))
  const worker = windows.find(win => win !== selector && typeof win.config === 'function')
  expect(worker).toBeDefined()
  const config = (worker!.config as () => Promise<CaptureView | undefined>)()
  selector.choose(null)
  await expect(selection).resolves.toBeNull()
  await expect(config).resolves.toBeUndefined()
  expect(windows.filter(win => !win.dead)).toEqual([windows[0]])
  expect(windows[0].hide).toHaveBeenCalledOnce()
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
    selector.choose(region.rect)
    expect(selector.dead).toBe(false)
    if (abort) {
      controller.abort()
      await expect(selection).rejects.toThrow()
    } else {
      await vi.advanceTimersByTimeAsync(120)
      await expect(selection).resolves.toEqual(region)
    }
    engine.clearIndicators()
    engine.discardStandby()
    expect(windows.every(win => win.dead)).toBe(true)
  }
})


it('places each native window entirely outside the recording, including the Windows frame', async () => {
  const selection = engine.select('record', new AbortController().signal)
  windows[0].commands.get('ready')!(1)
  await windows[0].choose(region.rect)
  await expect(selection).resolves.toEqual(region)
  expect(native.outlineWindow).toHaveBeenCalledTimes(4)
  for (const [, bounds, , safe] of native.showAtBounds.mock.calls.slice(0,4)) {
    expect(Math.min(bounds.width, bounds.height)).toBe(3)
    expect(safe(bounds)).toBe(true)
    expect(safe(region.rect)).toBe(false)
  }
  const [, top, , safeTop] = native.showAtBounds.mock.calls[0]
  expect(safeTop({...top, y:top.y + 1})).toBe(true)
  expect(safeTop({...top, height:top.height + 20})).toBe(false)
  expect(native.authorizeWorker).not.toHaveBeenCalled()
  engine.clearIndicators()
})

it('keeps recording when the compositor reserves space for one of the native strips', async () => {
  native.showAtBounds.mockReturnValueOnce(false)
  const selection = engine.select('record', new AbortController().signal)
  windows[0].commands.get('ready')!(1)
  await windows[0].choose(region.rect)
  await expect(selection).resolves.toEqual(region)
  const recording = await engine.record(region, encoding, vi.fn(), vi.fn(), vi.fn(), new AbortController().signal)
  await recording.stop()
  expect(windows.filter(win => !win.dead)).toEqual([windows[0]])
  expect(windows[0].hide).toHaveBeenCalledOnce()
})

it('drops a displaced strip and moves the HUD to another safe candidate during recording', async () => {
  const {showAtBounds} = await vi.importActual<typeof import('../../src/main/area-capture/engine-window')>(
    '../../src/main/area-capture/engine-window')
  native.showAtBounds.mockImplementation(showAtBounds)
  const onStop = vi.fn(), onError = vi.fn()
  const recording = await engine.record(region, encoding, vi.fn(), onStop, onError, new AbortController().signal)
  const [strip] = native.showAtBounds.mock.calls[0]
  const [hud, placement] = native.showAtBounds.mock.calls[4]
  strip.setBounds(region.rect)
  strip.emit('resize')
  expect(strip.hide).toHaveBeenCalledOnce()
  expect(strip.isDestroyed()).toBe(true)
  hud.setBounds(region.rect)
  hud.emit('move')
  expect(hud.hide).toHaveBeenCalledOnce()
  expect(hud.listenerCount('move')).toBe(1)
  const [movedHud, nextPlacement] = native.showAtBounds.mock.calls[5]
  expect(movedHud).toBe(hud)
  expect(nextPlacement).not.toEqual(placement)
  hud.commands.get('stop')!()
  expect(onStop).toHaveBeenCalledOnce()
  expect(onError).not.toHaveBeenCalled()
  await recording.stop()
  expect(windows.every(win => win.dead)).toBe(true)
})

it.each(['the crop fills the only display', 'the compositor rejects all placements'])('keeps recording without a HUD when %s', async reason => {
  const target = reason === 'the crop fills the only display' ? {...region, rect:display.bounds} : region
  native.showAtBounds.mockReturnValue(false)
  const onError = vi.fn()
  const recording = await engine.record(target, encoding, vi.fn(), vi.fn(), onError, new AbortController().signal)
  expect(onError).not.toHaveBeenCalled()
  expect(windows.filter(win => !win.dead)).toHaveLength(1)
  await recording.stop()
  expect(windows.every(win => win.dead)).toBe(true)
})

it.each(['render-process-gone', 'preload-error'])('continues after a HUD %s and can still finalize the recording', async fault => {
  const onError = vi.fn()
  const pending = engine.record(region, encoding, vi.fn(), vi.fn(), onError, new AbortController().signal)
  const hud = windows.find(win => typeof win.config !== 'function' && win.config?.view === 'control')!
  if (fault === 'preload-error') hud.webContents.emit(fault)
  const recording = await pending
  if (fault === 'render-process-gone') hud.webContents.emit(fault)
  expect(hud.dead).toBe(true)
  expect(native.revoke).not.toHaveBeenCalled()
  await recording.stop()
  expect(onError).not.toHaveBeenCalled()
  expect(native.revoke).toHaveBeenCalledOnce()
  expect(windows.every(win => win.dead)).toBe(true)
})
