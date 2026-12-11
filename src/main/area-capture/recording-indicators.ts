import {screen, type BrowserWindow, type BaseWindow} from 'electron'
import {tr} from '../../shared/locale'
import type {CaptureRegion} from '../../shared/capture-engine'
import {contains, outsideRecording, recordingControls, recordingOutlineWindows} from './engine-geometry'
import {handle, makeWindow, outlineWindow, useShapedOutline, showAtBounds, type EngineOptions} from './engine-window'

export function prepareRecordingHud(options: EngineOptions) {
  const win = makeWindow(options, {view:'control', locale:options.locale(), startedAt:null})
  const discard = () => { if (!win.isDestroyed()) win.destroy() }
  win.webContents.once('render-process-gone', discard)
  win.webContents.once('preload-error', discard)
  let ready = false
  const loaded = win.loadURL(options.rendererUrl).then(async () => {
    await win.webContents.executeJavaScript('window.captureViewReady')
    ready = true
  })
  void loaded.catch(discard)
  return {win, loaded, ready:() => ready}
}

// These windows belong to the confirmed region from file/permission setup through encoder shutdown.
export class RecordingIndicators {
  private strips: BaseWindow[] = []
  private hud?: BrowserWindow
  private retired = false
  private readonly lifetime = new AbortController()
  get signal() { return this.lifetime.signal }

  private ready = false
  private startedAt?: number
  private onStop?: () => void

  constructor(options: EngineOptions, region: CaptureRegion, prepared?: ReturnType<typeof prepareRecordingHud>) {
    this.hud = prepared?.win
    const unavailable = () => {
      if (!this.retired) this.lifetime.abort(new Error(tr('캡처를 완료하지 못했습니다.')))
    }
    try {
      for (const {bounds, shape} of recordingOutlineWindows(region, useShapedOutline)) {
        const strip = outlineWindow(bounds, shape)
        this.strips.push(strip)
        strip.once('closed', unavailable)
        const shown = showAtBounds(strip, bounds, unavailable, actual => (shape !== undefined || outsideRecording(region, actual)) &&
          contains(region.displayBounds, actual) && Math.abs(actual.x - bounds.x) <= 1 && Math.abs(actual.y - bounds.y) <= 1 &&
          Math.abs(actual.width - bounds.width) <= 1 && Math.abs(actual.height - bounds.height) <= 1)
        if (!shown) {
          if (shape) throw new Error(tr('캡처를 완료하지 못했습니다.'))
          // A compositor can reserve a strip near a menu bar. Keep the other
          // visible edges and never put an incorrectly positioned strip in the video.
          strip.removeListener('closed', unavailable)
          strip.destroy()
        }
      }
      const displays = screen.getAllDisplays().sort((a,b) => Number(b.id === region.displayId) - Number(a.id === region.displayId))
      const areas = displays.map(display => display.workArea)
      const candidates = [...recordingControls(region, areas)]
      const [bounds] = candidates
      if (!bounds) {
        if (this.hud && !this.hud.isDestroyed()) this.hud.destroy()
        this.hud = undefined
        return
      }
      const control = prepared && !prepared.win.isDestroyed() ? prepared : prepareRecordingHud(options)
      const hud = control.win
      this.hud = hud
      hud.once('closed', unavailable)
      handle(hud, options, 'stop', () => this.onStop?.())
      const show = () => {
        if (hud.isDestroyed()) return
        this.ready = true
        this.notifyStart()
        const shown = candidates.some(placement => showAtBounds(hud, placement, unavailable, actual =>
          actual.width >= bounds.width - 1 && actual.height >= bounds.height - 1 &&
          areas.some(area => contains(area, actual)) && outsideRecording(region, actual)))
        if (!shown) unavailable()
      }
      if (control.ready()) show()
      else void control.loaded.then(show).catch(unavailable)
    } catch (error) {
      this.close()
      throw error
    }
  }

  start(onStop: () => void) {
    this.startedAt = Date.now()
    this.onStop = onStop
    this.notifyStart()
  }
  private notifyStart() {
    if (this.ready && this.startedAt !== undefined && this.hud && !this.hud.isDestroyed()) {
      this.hud.webContents.send('capture:started', this.startedAt)
    }
  }
  reveal() {
    if (this.hud && !this.hud.isDestroyed() && this.hud.isVisible()) this.hud.focus()
  }
  close() {
    this.retired = true
    this.onStop = undefined
    if (this.hud && !this.hud.isDestroyed()) this.hud.destroy()
    for (const strip of this.strips) if (!strip.isDestroyed()) strip.destroy()
    this.strips = []
  }
}
