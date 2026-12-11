import {screen, type BrowserWindow, type Display} from 'electron'
import type {CaptureAction} from '../../shared/area-capture'
import type {CaptureRect, CaptureRegion, SelectorView} from '../../shared/capture-engine'
import {tr} from '../../shared/locale'
import {translateRect} from './engine-geometry'
import {checkRegion, handle, makeWindow, sameDisplay, type EngineOptions} from './engine-window'

const unavailable = () => new Error(tr('영역 선택 창을 열 수 없습니다. 다시 시도하세요.'))
const warmDeadline = 1200
const startupDeadline = 8000

// Let the interactive selection paint before creating auxiliary windows, and keep its
// final frame through the native indicator handoff. An occluded window can miss frames.
export async function afterSelectorPaint(selector: BrowserWindow) {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      selector.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))'),
      new Promise<void>(resolve => { timer = setTimeout(resolve, 100) }),
    ])
  } catch { /* Closing the selector also ends its last visible frame. */ }
  finally { clearTimeout(timer) }
}

const destroy = (win: BrowserWindow) => { if (!win.isDestroyed()) win.destroy() }
function sameRect(a?: CaptureRect, b?: CaptureRect) {
  return a === b || (!!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height)
}

function selectorWindow(options: EngineOptions, display: Display) {
  let config: SelectorView
  let requested = false
  let readyRevision = 0
  let failed = false
  let placed = display
  let active: {ready: () => void; choose: (rect: unknown) => Promise<void>} | undefined
  const win = makeWindow(options, async () => { requested = true; return config }, display.bounds)
  const configure = (target: Display, action: CaptureAction, previous?: CaptureRegion, reset = false) => {
    const moved = placed.id !== target.id || placed.scaleFactor !== target.scaleFactor ||
      placed.rotation !== target.rotation || !sameRect(placed.bounds, target.bounds)
    if (moved) win.setBounds(target.bounds)
    placed = target
    const locale = options.locale()
    const rect = previous && sameDisplay(previous, target)
      ? translateRect(previous.rect, target.bounds, win.getContentBounds()) : undefined
    if (!reset && config && !moved && config.action === action && config.locale === locale && sameRect(config.previous, rect)) return
    config = {view:'select', action, locale, previous:rect, revision:(config?.revision ?? 0) + 1}
    if (requested) win.webContents.send('capture:selector-changed', config)
  }
  handle(win, options, 'ready', revision => {
    if (revision !== config.revision || revision === readyRevision) return
    readyRevision = revision
    active?.ready()
  })
  handle(win, options, 'choose', value => {
    if (active && readyRevision === config.revision && value && typeof value === 'object' &&
        'revision' in value && value.revision === config.revision && 'rect' in value) return active.choose(value.rect)
  })
  const fail = () => { failed = true; destroy(win) }
  win.once('unresponsive', fail)
  win.webContents.once('preload-error', fail)
  win.webContents.once('render-process-gone', fail)
  void win.loadURL(options.rendererUrl).catch(fail)
  return {
    win, configure, failed:() => failed,
    activate(callbacks: NonNullable<typeof active>) {
      active = callbacks
      if (readyRevision === config.revision) active.ready()
    },
    deactivate() { active = undefined },
    park(previous?: CaptureRegion) {
      win.hide()
      configure(placed, config.action, previous, true)
    },
  }
}

// A hidden window has no screen permission. Its document and input handlers can stay
// resident across captures. Each activation accepts choices only for its current revision.
export class CaptureSelectors {
  private previous = new Map<number, CaptureRegion>()
  private standby?: ReturnType<typeof selectorWindow>
  private lastAction: CaptureAction = 'record'
  private visible = new Set<BrowserWindow>()
  constructor(private options: EngineOptions) {}

  prepare(action = this.lastAction) {
    try {
      const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
      if (!this.standby || this.standby.win.isDestroyed()) this.standby = selectorWindow(this.options, display)
      this.standby.configure(display, action, this.previous.get(display.id))
    } catch { this.discardStandby() }
  }
  discardStandby() {
    if (this.standby) destroy(this.standby.win)
    this.standby = undefined
  }
  reveal() {
    const win = [...this.visible].find(it => !it.isDestroyed() && it.isVisible())
    if (!win) return false
    win.show()
    win.focus()
    return true
  }
  async select(action: CaptureAction, signal: AbortSignal, onPainted: () => void,
    onConfirm: (region: CaptureRegion, win: BrowserWindow) => Promise<void>): Promise<CaptureRegion | null> {
    signal.throwIfAborted()
    this.lastAction = action
    return new Promise((resolve, reject) => {
      const selectors = new Map<ReturnType<typeof selectorWindow>, {display:Display; detach:() => void}>()
      let first: Display
      let nextDisplay: ReturnType<typeof setImmediate> | undefined
      let done = false, confirming = false, auxiliariesStarted = false
      const finish = (region: CaptureRegion | null, error?: Error) => {
        if (done) return
        done = true
        clearImmediate(nextDisplay)
        signal.removeEventListener('abort', abort)
        screen.off('display-removed', changed)
        screen.off('display-metrics-changed', changed)
        if (region) this.previous.set(region.displayId, region)
        for (const [selector, {display, detach}] of selectors) {
          detach()
          if (!error && display.id === first.id && !selector.win.isDestroyed()) {
            try {
              selector.park(this.previous.get(display.id))
              this.standby = selector
              continue
            } catch { /* A later selection can create a fresh document. */ }
          }
          destroy(selector.win)
        }
        if (error) reject(error)
        else resolve(region)
      }
      const abort = () => finish(null, new Error('Capture cancelled'))
      const changed = () => finish(null, new Error(tr('선택한 화면이 변경되었습니다. 영역을 다시 선택하세요.')))
      signal.addEventListener('abort', abort, {once:true})
      screen.on('display-removed', changed)
      screen.on('display-metrics-changed', changed)
      try {
        const nearest = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
        const displays = screen.getAllDisplays()
        if (!displays.length) throw unavailable()
        first = displays.find(display => display.id === nearest.id) ?? displays[0]
        const additional = displays.filter(display => display.id !== first.id)
        const openNext = () => {
          const display = additional.shift()
          if (done || confirming || !display) return
          openDisplay(display)
          if (additional.length) nextDisplay = setImmediate(openNext)
        }
        const show = (win: BrowserWindow, primary: boolean) => {
          if (done || confirming) return
          this.visible.add(win)
          if (!primary) { win.showInactive(); return }
          win.show()
          if (auxiliariesStarted || (action === 'screenshot' && !additional.length)) return
          const prepare = () => {
            if (done || confirming || win.isDestroyed()) return
            auxiliariesStarted = true
            if (additional.length) openNext()
            onPainted()
          }
          void afterSelectorPaint(win).then(prepare)
        }
        const choose = async (display: Display, win: BrowserWindow, value: unknown) => {
          if (done || confirming) return
          if (value === null) { finish(null); return }
          try {
            const rect = translateRect(value, win.getContentBounds(), display.bounds)
            if (!rect) throw new Error('Invalid capture area')
            const region = {displayId:display.id, displayBounds:display.bounds, scaleFactor:display.scaleFactor, rotation:display.rotation, rect}
            checkRegion(region)
            confirming = true
            if (action === 'record') await onConfirm(region, win)
            finish(region)
          } catch (error) { finish(null, error as Error) }
        }
        const openDisplay = (display: Display, retry = true) => {
          const primary = display.id === first.id
          const warm = primary ? this.standby : undefined
          if (primary) this.standby = undefined
          const recover = () => {
            if (done || confirming) return
            if (retry) openDisplay(display, false)
            else if (!selectors.size) finish(null, unavailable())
          }
          let selector: ReturnType<typeof selectorWindow>
          try {
            selector = warm && !warm.win.isDestroyed() ? warm : selectorWindow(this.options, display)
          } catch { recover(); return }
          const {win} = selector
          const detach = () => {
            clearTimeout(timer)
            selector.deactivate()
            win.removeListener('closed', closed)
            this.visible.delete(win)
            selectors.delete(selector)
          }
          const failed = () => { detach(); destroy(win); recover() }
          const closed = () => {
            detach()
            if (selector.failed()) recover()
            else if (!confirming) finish(null)
          }
          const timer = setTimeout(failed, selector === warm ? warmDeadline : startupDeadline)
          win.once('closed', closed)
          selectors.set(selector, {display, detach})
          try {
            selector.configure(display, action, this.previous.get(display.id))
            selector.activate({
              ready:() => {
                clearTimeout(timer)
                try { show(win, primary) } catch { failed() }
              },
              choose:value => choose(display, win, value),
            })
          } catch { failed() }
        }
        openDisplay(first)
      } catch (error) { finish(null, error as Error) }
    })
  }
}
