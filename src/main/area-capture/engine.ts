import { screen, type BaseWindow, type BrowserWindow, type Display } from 'electron'
import type { CaptureEncoding, CaptureRect, CaptureRegion, CaptureView, SelectorView } from '../../shared/capture-engine'
import { authorizeWorker, denyCapturePermissions, captureError, checkRegion, handle, makeWindow, sameDisplay, type EngineOptions } from './engine-window'

import { tr } from '../../shared/locale'
import { prepareRecordingHud, RecordingIndicators } from './recording-indicators'
import { translateRect } from './engine-geometry'

export type { CaptureRegion } from '../../shared/capture-engine'
type Action = 'record' | 'screenshot'
const aborted = () => new Error('Capture cancelled')
const destroy = (win: BaseWindow) => { if (!win.isDestroyed()) win.destroy() }
const timeout = (milliseconds: number, onTimeout: () => void) => setTimeout(onTimeout, milliseconds)

function loadCaptureWindow(win: BrowserWindow, options: EngineOptions, unavailable: string) {
  let fault: Error | undefined
  const fail = () => {
    if (win.isDestroyed()) return
    fault = new Error(unavailable)
    destroy(win)
  }
  win.webContents.once('preload-error', fail)
  win.webContents.once('render-process-gone', fail)
  const loaded = win.loadURL(options.rendererUrl)
  void loaded.catch(fail)
  return {loaded, error:() => fault}
}

function workerWindow(options: EngineOptions) {
  type Config = Extract<CaptureView, {view:'worker'}>
  let activate!: (value: Config | undefined) => void
  const config = new Promise<Config | undefined>(resolve => { activate = resolve })
  const win = makeWindow(options, () => config, undefined, 'worker')
  win.once('closed', () => activate(undefined))
  return {win, activate, ...loadCaptureWindow(win, options, 'Capture worker unavailable')}
}

function sameRect(a?: CaptureRect, b?: CaptureRect) {
  return a === b || (!!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height)
}

function selectorWindow(options: EngineOptions, display: Display, action: Action, previous?: CaptureRegion) {
  let config: SelectorView
  let requested = false
  const win = makeWindow(options, async () => { requested = true; return config }, display.bounds)
  let placed = display
  let readyRevision = 0
  let onReady: (() => void) | undefined
  const configure = (target: Display, action: Action, previous?: CaptureRegion) => {
    const moved = placed.id !== target.id || placed.scaleFactor !== target.scaleFactor ||
      placed.rotation !== target.rotation || !sameRect(placed.bounds, target.bounds)
    if (moved) win.setBounds(target.bounds)
    placed = target
    const locale = options.locale()
    const rect = previous && sameDisplay(previous, target)
      ? translateRect(previous.rect, target.bounds, win.getContentBounds()) : undefined
    if (config && !moved && config.action === action && config.locale === locale && sameRect(config.previous, rect)) return
    config = {view:'select', action, locale, previous:rect, revision:(config?.revision ?? 0) + 1}
    // Before the document requests its config, the getter already serves the latest revision.
    if (requested) win.webContents.send('capture:selector-changed', config)
  }
  configure(display, action, previous)
  handle(win, options, 'ready', revision => {
    if (revision !== config.revision || revision === readyRevision) return
    readyRevision = revision
    onReady?.()
  })
  const whenReady = (callback: () => void) => {
    onReady = callback
    if (readyRevision === config.revision) callback()
  }
  return {win, configure, whenReady, ...loadCaptureWindow(win, options, 'Capture selector unavailable')}
}

// Let the compositor map the native outline while the original selection is still visible.
// Occluded selectors may stop receiving animation frames.
async function presentOutline(selector: BrowserWindow) {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      selector.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))'),
      new Promise<void>(resolve => { timer = setTimeout(resolve, 100) }),
    ])
  } finally { clearTimeout(timer) }
}

export class AreaCaptureEngine {
  private previous = new Map<number, CaptureRegion>()
  private visible = new Set<BrowserWindow>()
  private indicators?: RecordingIndicators
  private standby?: ReturnType<typeof selectorWindow>
  private worker?: ReturnType<typeof workerWindow>
  private hud?: ReturnType<typeof prepareRecordingHud>
  private preparing?: ReturnType<typeof setImmediate>
  prepare() {
    try {
      const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
      if (this.standby && !this.standby.win.isDestroyed()) this.standby.configure(display, 'record', this.previous.get(display.id))
      else this.standby = selectorWindow(this.options, display, 'record', this.previous.get(display.id))
    } catch { this.discardStandby() } // Explicit selection can retry after a speculative load failed.
  }
  discardStandby() {
    if (this.standby) destroy(this.standby.win)
    this.standby = undefined
  }
  private prepareRecording() {
    this.preparing = setImmediate(() => {
      this.preparing = undefined
      try {
        this.hud = prepareRecordingHud(this.options)
        this.worker = workerWindow(this.options)
      } catch { this.clearIndicators() } // Confirmation retries any failed speculative load.
    })
  }
  private showIndicators(region: CaptureRegion) {
    clearImmediate(this.preparing)
    this.preparing = undefined
    const hud = this.hud
    this.hud = undefined
    this.indicators = new RecordingIndicators(this.options, region, hud)
  }
  clearIndicators() {
    clearImmediate(this.preparing)
    this.preparing = undefined
    if (this.worker) destroy(this.worker.win)
    this.worker = undefined
    if (this.hud) destroy(this.hud.win)
    this.hud = undefined
    this.indicators?.close()
    this.indicators = undefined
  }
  constructor(private options: EngineOptions) { denyCapturePermissions() }
  reveal() {
    const win = [...this.visible].find(it => !it.isDestroyed() && it.isVisible())
    if (win) { win.show(); win.focus() }
    else this.indicators?.reveal()
  }
  async select(action: Action, signal: AbortSignal): Promise<CaptureRegion | null> {
    signal.throwIfAborted()
    return new Promise((resolve, reject) => {
      const windows: BrowserWindow[] = []
      const waiting = new Map<BrowserWindow, ReturnType<typeof setTimeout>>()
      let nextDisplay: ReturnType<typeof setImmediate> | undefined
      let done = false, confirming = false
      const finish = (region: CaptureRegion | null, error?: Error) => {
        if (done) return
        done = true
        clearImmediate(nextDisplay)
        for (const timer of waiting.values()) clearTimeout(timer)
        if (!region) this.clearIndicators()
        signal.removeEventListener('abort', abort)
        screen.off('display-removed', changed)
        screen.off('display-metrics-changed', changed)
        for (const win of windows) { this.visible.delete(win); destroy(win) }
        if (error) reject(error)
        else resolve(region)
      }
      const abort = () => finish(null, aborted())
      const changed = () => finish(null, new Error(tr('선택한 화면이 변경되었습니다. 영역을 다시 선택하세요.')))
      signal.addEventListener('abort', abort, {once:true})
      screen.on('display-removed', changed)
      screen.on('display-metrics-changed', changed)
      try {
        const nearest = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
        const displays = screen.getAllDisplays()
        if (!displays.length) throw new Error('Capture display unavailable')
        const first = displays.find(display => display.id === nearest.id) ?? displays[0]
        const additional = displays.filter(display => display.id !== first.id)
        const openNextDisplay = () => {
          const display = additional.shift()
          if (!display || done || confirming) return
          try {
            openDisplay(display)
            if (additional.length) nextDisplay = setImmediate(openNextDisplay)
          } catch (error) { finish(null, error as Error) }
        }
        const openDisplay = (display: Display) => {
          const previous = this.previous.get(display.id)
          const selector = this.standby && !this.standby.win.isDestroyed() ? this.standby : selectorWindow(this.options, display, action, previous)
          this.standby = undefined
          const {win} = selector
          waiting.set(win, setTimeout(() => finish(null, new Error('Capture selector unavailable')), 15000))
          windows.push(win)
          this.visible.add(win)
          handle(win, this.options, 'choose', async value => {
            if (done || confirming || waiting.has(win)) return
            if (value === null) { finish(null); return }
            const rect = translateRect(value, win.getContentBounds(), display.bounds)
            if (!rect) throw new Error('Invalid capture area')
            const region = {displayId:display.id, displayBounds:display.bounds, scaleFactor:display.scaleFactor, rotation:display.rotation, rect}
            checkRegion(region)
            try {
              if (action === 'record') {
                confirming = true
                for (const timer of waiting.values()) clearTimeout(timer)
                clearImmediate(nextDisplay)
                this.showIndicators(region)
                await presentOutline(win)
                if (done) return
              }
            } catch (error) { finish(null, error as Error); return }
            this.previous.set(display.id, region)
            finish(region)
          })
          win.once('closed', () => finish(null, selector.error()))
          selector.configure(display, action, previous)
          selector.whenReady(() => {
            if (done || confirming || !waiting.has(win)) return
            clearTimeout(waiting.get(win))
            waiting.delete(win)
            if (display.id === first.id) {
              win.show()
              if (additional.length) nextDisplay = setImmediate(openNextDisplay)
              if (action === 'record') this.prepareRecording()
            } else win.showInactive()
          })
        }
        openDisplay(first)
      } catch (e) { finish(null, e as Error) }
    })
  }
  async screenshot(region: CaptureRegion, options: {includeCursor:boolean}, signal: AbortSignal) {
    let png: Uint8Array | undefined
    await this.run('screenshot', region, {...options, format:'mp4', preset:'standard'}, async bytes => { png = bytes },
      () => {}, () => {}, signal)
    if (!png || png.length < 8 || png[0] !== 137 || png[1] !== 80) throw new Error('PNG encoding failed')
    return png
  }
  async record(region: CaptureRegion, encoding: CaptureEncoding, write: (bytes: Uint8Array) => Promise<void>,
    onStop: () => void, onError: (e: Error) => void, signal: AbortSignal) {
    try {
      if (!this.indicators) this.showIndicators(region)
      this.indicators!.signal.throwIfAborted()
      return await this.run('record', region, encoding, write, onStop, onError, signal)
    } catch (error) { this.clearIndicators(); throw error }
  }
  private async run(action: Action, region: CaptureRegion, encoding: CaptureEncoding, write: (bytes: Uint8Array) => Promise<void>,
    onStop: () => void, onError: (e: Error) => void, signal: AbortSignal) {
    signal.throwIfAborted()
    checkRegion(region)
    const worker = this.worker && !this.worker.win.isDestroyed() ? this.worker : workerWindow(this.options)
    this.worker = undefined
    const {win} = worker
    let revoke: () => void
    try { revoke = authorizeWorker(win, this.options, region, encoding.includeCursor, action === 'screenshot') }
    catch (error) { denyCapturePermissions(); destroy(win); throw error }
    const indicators = this.indicators
    let started = false, closed = false, writing = false
    let fault: Error | undefined
    const cleanup = () => {
      if (closed) return
      closed = true
      signal.removeEventListener('abort', abort)
      screen.off('display-removed', changed)
      screen.off('display-metrics-changed', changed)
      indicators?.signal.removeEventListener('abort', indicatorFailed)
      revoke()
      this.clearIndicators()
      destroy(win)
    }
    const fail = (error: Error) => {
      if (closed) return
      fault = error
      cleanup()
      if (started) onError(error)
    }
    const indicatorFailed = () => fail(indicators!.signal.reason)
    indicators?.signal.addEventListener('abort', indicatorFailed, {once:true})
    const abort = () => fail(aborted())
    const changed = () => { try { checkRegion(region) } catch (e) { fail(e as Error) } }
    signal.addEventListener('abort', abort, {once:true})
    screen.on('display-removed', changed)
    screen.on('display-metrics-changed', changed)
    win.once('closed', () => fail(new Error('Capture worker closed')))
    win.webContents.once('render-process-gone', () => fail(new Error('Capture worker exited')))
    handle(win, this.options, 'failed', () => fail(captureError('Screen capture interrupted')))
    handle(win, this.options, 'chunk', async value => {
      if (closed || writing || !(value instanceof Uint8Array) || !value.length || value.length > (action === 'record' ? 16 : 256) * 1024 * 1024) {
        throw new Error('Invalid capture data')
      }
      writing = true
      try { await write(value) } catch (e) { fail(e as Error); throw e }
      finally { writing = false }
    })
    // Destroying the window can leave an outstanding executeJavaScript promise pending.
    const closedPromise = new Promise<never>((_resolve, reject) => {
      win.once('closed', () => reject(fault ?? aborted()))
    })
    void closedPromise.catch(() => {})
    const runCommand = (name: 'start' | 'stop') =>
      Promise.race([win.webContents.executeJavaScript('window.captureWorker.' + name + '()', true), closedPromise])

    const timer = timeout(45000, () => fail(captureError('Capture timed out')))
    try {
      worker.activate({view:'worker', action, region, encoding})
      await Promise.race([worker.loaded, closedPromise])
      await Promise.race([win.webContents.executeJavaScript('window.captureViewReady'), closedPromise])
      await runCommand('start')
      if (fault) throw fault
      if (action === 'screenshot') cleanup()
      else {
        indicators?.start(onStop)
        started = true
      }
    } catch (e) { cleanup(); throw fault ?? captureError(e) }
    finally { clearTimeout(timer) }
    let stopping: Promise<void> | undefined
    const stop = async () => {
      const timer = timeout(30000, () => fail(new Error('Encoder finalization timed out')))
      try {
        if (fault) throw fault
        await runCommand('stop')
        if (fault) throw fault
      } finally { clearTimeout(timer); cleanup() }
    }
    return {stop: () => stopping ??= stop()}
  }
}
