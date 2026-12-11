import {screen, type BrowserWindow, type BaseWindow} from 'electron'
import type {CaptureRegion} from '../../shared/capture-engine'
import {contains, outsideRecording, recordingControls, recordingOutline} from './engine-geometry'
import {handle, makeWindow, outlineWindow, showAtBounds, type EngineOptions} from './engine-window'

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
  private ready = false
  private startedAt?: number
  private onStop?: () => void

  constructor(options: EngineOptions, region: CaptureRegion, prepared?: ReturnType<typeof prepareRecordingHud>) {
    this.hud = prepared?.win
    try {
      // Each native window is a single exterior edge. Its bounding box never spans the crop.
      for (const bounds of recordingOutline(region)) {
        const strip = outlineWindow(bounds)
        this.strips.push(strip)
        const discard = () => { if (!strip.isDestroyed()) strip.destroy() }
        const shown = showAtBounds(strip, bounds, discard, actual => outsideRecording(region, actual, 1) &&
          Math.abs(actual.x - bounds.x) <= 1 && Math.abs(actual.y - bounds.y) <= 1 &&
          Math.abs(actual.width - bounds.width) <= 1 && Math.abs(actual.height - bounds.height) <= 1)
        if (!shown) discard()
      }
    } catch (error) {
      this.close()
      throw error
    }
    try {
      const displays = screen.getAllDisplays().sort((a,b) => Number(b.id === region.displayId) - Number(a.id === region.displayId))
      const areas = displays.map(display => display.workArea)
      const candidates = [...recordingControls(region, areas)]
      if (!candidates.length) {
        this.closeHud()
        return
      }
      const control = prepared && !prepared.win.isDestroyed() ? prepared : prepareRecordingHud(options)
      const hud = control.win
      this.hud = hud
      handle(hud, options, 'stop', () => this.onStop?.())
      let next = 0
      const place = () => {
        if (hud.isDestroyed()) return
        try {
          while (next < candidates.length) {
            const placement = candidates[next++]
            if (showAtBounds(hud, placement, place, actual => actual.width >= placement.width - 1 &&
              actual.height >= placement.height - 1 && areas.some(area => contains(area, actual)) &&
              outsideRecording(region, actual, 1))) return
          }
        } catch { /* An unavailable native panel can also reject setBounds/showInactive. */ }
        // The global recording shortcut and the Home/taskbar actions still stop the worker.
        this.closeHud()
      }
      const show = () => {
        place()
        this.ready = true
        this.notifyStart()
      }
      if (control.ready()) show()
      else void control.loaded.then(show).catch(() => this.closeHud())
    } catch { this.closeHud() }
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
  private closeHud() {
    if (this.hud && !this.hud.isDestroyed()) this.hud.destroy()
    this.hud = undefined
  }
  close() {
    this.onStop = undefined
    this.closeHud()
    for (const strip of this.strips) if (!strip.isDestroyed()) strip.destroy()
    this.strips = []
  }
}
