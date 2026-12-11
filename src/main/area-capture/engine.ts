import { screen, type BaseWindow, type BrowserWindow } from 'electron'
import type { CaptureEncoding, CaptureRegion, CaptureView } from '../../shared/capture-engine'
import { authorizeWorker, denyCapturePermissions, captureError, checkRegion, handle, makeWindow, sameDisplay, type EngineOptions } from './engine-window'

import { tr } from '../../shared/locale'
import { RecordingIndicators } from './recording-indicators'
import { translateRect } from './engine-geometry'

export type { CaptureRegion } from '../../shared/capture-engine'
type Action = 'record' | 'screenshot'
const aborted = () => new Error('Capture cancelled')
const destroy = (win: BaseWindow) => { if (!win.isDestroyed()) win.destroy() }
const timeout = (milliseconds: number, onTimeout: () => void) => setTimeout(onTimeout, milliseconds)

type SelectorConfig = Extract<CaptureView, {view:'select'}>
function selectorWindow(options: EngineOptions) {
  let activate!: (config: SelectorConfig | undefined) => void
  const config = new Promise<SelectorConfig | undefined>(resolve => { activate = resolve })
  const win = makeWindow(options, () => config)
  // Resolve any pending config IPC when an unused standby expires.
  win.once('closed', () => activate(undefined))
  let fault: Error | undefined
  const fail = () => {
    if (win.isDestroyed()) return
    fault = new Error('Capture selector unavailable')
    destroy(win)
  }
  win.webContents.once('preload-error', fail)
  win.webContents.once('render-process-gone', fail)
  void win.loadURL(options.rendererUrl).catch(fail)
  return {win, activate, error:() => fault}
}

export class AreaCaptureEngine {
  private previous = new Map<number, CaptureRegion>()
  private visible = new Set<BrowserWindow>()
  private indicators?: RecordingIndicators
  private standby?: ReturnType<typeof selectorWindow>
  private expiry?: ReturnType<typeof setTimeout>
  prepare() {
    clearTimeout(this.expiry)
    try {
      if (!this.standby || this.standby.win.isDestroyed()) this.standby = selectorWindow(this.options)
      this.expiry = setTimeout(() => this.discardStandby(), 15000)
      this.expiry.unref()
    } catch { this.discardStandby() } // Explicit selection can retry after a speculative load failed.
  }
  discardStandby() {
    clearTimeout(this.expiry)
    if (this.standby) destroy(this.standby.win)
    this.standby = undefined
  }
  clearIndicators() {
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
      const waiting = new Set<BrowserWindow>()
      let readyTimer: ReturnType<typeof setTimeout> | undefined
      let done = false
      const finish = (region: CaptureRegion | null, error?: Error) => {
        if (done) return
        done = true
        clearTimeout(readyTimer)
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
      readyTimer = setTimeout(() => finish(null, new Error('Capture selector unavailable')), 15000)
      try {
        const nearest = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
        const displays = screen.getAllDisplays()
        if (!displays.length) throw new Error('Capture display unavailable')
        // Start the display under the pointer first; additional displays load independently.
        displays.sort((a, b) => Number(b.id === nearest.id) - Number(a.id === nearest.id))
        for (const display of displays) {
          clearTimeout(this.expiry)
          const selector = this.standby && !this.standby.win.isDestroyed() ? this.standby : selectorWindow(this.options)
          this.standby = undefined
          const {win} = selector
          waiting.add(win)
          windows.push(win)
          this.visible.add(win)
          handle(win, this.options, 'choose', value => {
            if (value === null) { finish(null); return }
            const rect = translateRect(value, win.getContentBounds(), display.bounds)
            if (!rect) throw new Error('Invalid capture area')
            const region = {displayId:display.id, displayBounds:display.bounds, scaleFactor:display.scaleFactor, rotation:display.rotation, rect}
            checkRegion(region)
            try {
              if (action === 'record') this.indicators = new RecordingIndicators(this.options, region)
            } catch (error) { finish(null, error as Error); return }
            this.previous.set(display.id, region)
            finish(region)
          })
          win.once('closed', () => finish(null, selector.error()))
          handle(win, this.options, 'ready', () => {
            if (done || !waiting.delete(win)) return
            if (!waiting.size) clearTimeout(readyTimer)
            if (display.id === nearest.id) win.show()
            else win.showInactive()
          })
          win.setBounds(display.bounds)
          const previous = this.previous.get(display.id)
          selector.activate({view:'select', action, locale:this.options.locale(),
            previous:previous && sameDisplay(previous, display) ?
              translateRect(previous.rect, display.bounds, win.getContentBounds()) : undefined})
        }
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
      this.indicators ??= new RecordingIndicators(this.options, region)
      this.indicators.signal.throwIfAborted()
      return await this.run('record', region, encoding, write, onStop, onError, signal)
    } catch (error) { this.clearIndicators(); throw error }
  }
  private async run(action: Action, region: CaptureRegion, encoding: CaptureEncoding, write: (bytes: Uint8Array) => Promise<void>,
    onStop: () => void, onError: (e: Error) => void, signal: AbortSignal) {
    signal.throwIfAborted()
    checkRegion(region)
    const win = makeWindow(this.options, {view:'worker', action, region, encoding})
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
      await Promise.race([win.loadURL(this.options.rendererUrl), closedPromise])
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
