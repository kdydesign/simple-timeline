import { BrowserWindow, screen } from 'electron'
import type { CaptureEncoding, CaptureRegion } from '../../shared/capture-engine'
import { authorizeWorker, denyCapturePermissions, captureError, checkRegion, controlBounds, handle, makeWindow, sameDisplay, type EngineOptions } from './engine-window'

import { tr } from '../../shared/locale'
import { translateRect } from './engine-geometry'

export type { CaptureRegion } from '../../shared/capture-engine'
type Action = 'record' | 'screenshot'
const aborted = () => new Error('Capture cancelled')
const destroy = (win: BrowserWindow) => { if (!win.isDestroyed()) win.destroy() }
const timeout = (milliseconds: number, onTimeout: () => void) => setTimeout(onTimeout, milliseconds)

export class AreaCaptureEngine {
  private previous = new Map<number, CaptureRegion>()
  private visible = new Set<BrowserWindow>()
  constructor(private options: EngineOptions) { denyCapturePermissions() }
  reveal() {
    const win = [...this.visible].find(it => !it.isDestroyed() && it.isVisible())
    if (win) { win.show(); win.focus() }
  }
  async select(action: Action, signal: AbortSignal): Promise<CaptureRegion | null> {
    signal.throwIfAborted()
    return new Promise((resolve, reject) => {
      const windows: BrowserWindow[] = []
      let done = false
      const finish = (region: CaptureRegion | null, error?: Error) => {
        if (done) return
        done = true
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
      const nearest = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
      try {
        const displays = screen.getAllDisplays()
        if (!displays.length) throw new Error('Capture display unavailable')
        for (const display of displays) {
          const previous = this.previous.get(display.id)
          const win = makeWindow(this.options, {view:'select', action, locale:this.options.locale(),
            previous:previous && sameDisplay(previous, display) ? previous.rect : undefined}, display.bounds)
          windows.push(win)
          this.visible.add(win)
          handle(win, this.options, 'choose', value => {
            if (value === null) { finish(null); return }
            const rect = translateRect(value, win.getContentBounds(), display.bounds)
            if (!rect) throw new Error('Invalid capture area')
            const region = {displayId:display.id, displayBounds:display.bounds, scaleFactor:display.scaleFactor, rotation:display.rotation, rect}
            checkRegion(region)
            this.previous.set(display.id, region)
            finish(region)
          })
          win.once('closed', () => finish(null))
          win.webContents.once('render-process-gone', () => finish(null, new Error('Capture selector closed')))
          void win.loadURL(this.options.rendererUrl).then(async () => {
            if (done) return
            await win.webContents.executeJavaScript('window.captureViewReady')
            if (done) return
            win.setBounds(display.bounds)
            if (display.id === nearest.id) win.show()
            else win.showInactive()
          }).catch(() => finish(null, new Error('Capture selector unavailable')))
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
  record(region: CaptureRegion, encoding: CaptureEncoding, write: (bytes: Uint8Array) => Promise<void>,
    onStop: () => void, onError: (e: Error) => void, signal: AbortSignal) {
    return this.run('record', region, encoding, write, onStop, onError, signal)
  }
  private async run(action: Action, region: CaptureRegion, encoding: CaptureEncoding, write: (bytes: Uint8Array) => Promise<void>,
    onStop: () => void, onError: (e: Error) => void, signal: AbortSignal) {
    signal.throwIfAborted()
    checkRegion(region)
    const win = makeWindow(this.options, {view:'worker', action, region, encoding})
    const revoke = authorizeWorker(win, this.options, region, encoding.includeCursor, action === 'screenshot')
    let control: BrowserWindow | undefined
    let started = false, closed = false, writing = false
    let fault: Error | undefined
    const cleanup = () => {
      if (closed) return
      closed = true
      signal.removeEventListener('abort', abort)
      screen.off('display-removed', changed)
      screen.off('display-metrics-changed', changed)
      revoke()
      if (control) { this.visible.delete(control); destroy(control) }
      destroy(win)
    }
    const fail = (error: Error) => {
      if (closed) return
      fault = error
      cleanup()
      if (started) onError(error)
    }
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
        const bounds = controlBounds(region)
        if (bounds) {
          control = makeWindow(this.options, {view:'control', locale:this.options.locale(), startedAt:Date.now()}, bounds)
          this.visible.add(control)
          handle(control, this.options, 'stop', () => onStop())
          const hud = control
          await Promise.race([hud.loadURL(this.options.rendererUrl), closedPromise])
          await Promise.race([hud.webContents.executeJavaScript('window.captureViewReady'), closedPromise])
          // Some window managers reposition auxiliary windows. Verify the actual rectangle before showing it.
          hud.setBounds(bounds)
          const actual = hud.getBounds()
          if (actual.x === bounds.x && actual.y === bounds.y && actual.width === bounds.width && actual.height === bounds.height) hud.showInactive()
        }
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
