import type { CaptureEngineBridge, CaptureRect, CaptureView } from '../../shared/capture-engine'
import { capturePointer } from '../../shared/capture-engine'
import type { createWorker } from './worker'
import { resizeHandles, resizeSelection, type ResizeHandle } from './selection-geometry'
import { viewLabels } from './view-labels'

declare global {
  interface Window {
    captureEngine: CaptureEngineBridge
    captureWorker?: ReturnType<typeof createWorker>
  }
}

const bridge = window.captureEngine
const tools = document.querySelector<HTMLElement>('#tools')!
const mode = document.querySelector<HTMLElement>('#mode')!
const instruction = document.querySelector<HTMLElement>('#instruction')!
const elapsed = document.querySelector<HTMLTimeElement>('#elapsed')!
const start = document.querySelector<HTMLButtonElement>('#start')!
const reuse = document.querySelector<HTMLButtonElement>('#reuse')!
const cancel = document.querySelector<HTMLButtonElement>('#cancel')!
const selection = document.querySelector<HTMLElement>('#selection')!
const arrowDeltas: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
}

function draw(rect: CaptureRect) {
  selection.hidden = false
  Object.assign(selection.style, { left: rect.x + 'px', top: rect.y + 'px', width: rect.width + 'px', height: rect.height + 'px' })
}

let selectorInput: AbortController | undefined
let renderedRevision = 0

function showSelector(config: Extract<CaptureView, { view: 'select' }>, strings: typeof viewLabels.en) {
  selectorInput?.abort()
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  selectorInput = new AbortController()
  selection.replaceChildren()
  selection.hidden = true
  selection.classList.remove('adjustable')
  instruction.hidden = false
  const recording = config.action === 'record'
  mode.textContent = recording ? strings.record : strings.screenshot
  instruction.textContent = recording ? strings.select : strings.snap
  reuse.textContent = strings.reuse
  start.textContent = strings.start
  cancel.textContent = strings.cancel
  reuse.hidden = !config.previous
  cancel.hidden = false
  start.hidden = !recording
  start.disabled = true

  let selected: CaptureRect | undefined
  let drag: { pointerId: number; origin: { x: number; y: number }; handle?: ResizeHandle } | undefined
  let submitted = false
  const choose = (rect: CaptureRect | null) => {
    if (submitted) return
    submitted = true
    if (recording && rect) {
      mode.textContent = strings.preparing
      instruction.hidden = true
      start.hidden = true
      reuse.hidden = true
      cancel.hidden = true
      selection.classList.remove('adjustable')
    }
    void bridge.choose(rect, config.revision)
  }
  const updateSelection = (rect?: CaptureRect) => {
    selected = rect
    selection.hidden = !rect
    if (rect) draw(rect)
    selection.classList.toggle('adjustable', recording && !!rect)
    start.disabled = !rect
    if (recording) instruction.textContent = rect ? strings.adjust : strings.select
  }
  const confirm = (rect: CaptureRect) => {
    updateSelection(rect)
    if (!recording) choose(rect)
    else start.focus({ preventScroll: true })
  }

  start.onclick = () => { if (selected && !drag) choose(selected) }
  reuse.onclick = () => { if (config.previous && !drag) confirm(config.previous) }
  cancel.onclick = () => choose(null)
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); choose(null) }
    if (event.key === 'Enter' && selected && !drag && (event.target === document.body || selection.contains(event.target as Node))) {
      event.preventDefault()
      choose(selected)
    }
  }, {signal:selectorInput.signal})

  if (recording) {
    resizeHandles.forEach((handle, index) => {
      const button = document.createElement('button')
      button.className = 'handle'
      button.dataset.handle = handle
      button.setAttribute('aria-label', strings.resize(strings.handles[index]))
      button.onkeydown = event => {
        const delta = arrowDeltas[event.key]
        if (!delta || !selected || drag) return
        event.preventDefault()
        updateSelection(resizeSelection(selected, handle, ...delta, { width: innerWidth, height: innerHeight }))
      }
      selection.append(button)
    })
  }

  const point = (e: PointerEvent) => capturePointer(e.clientX, e.clientY, innerWidth, innerHeight)
  const draft = (event: PointerEvent): CaptureRect | undefined => {
    if (!drag || event.pointerId !== drag.pointerId) return
    const { x, y } = point(event)
    const dx = x - drag.origin.x, dy = y - drag.origin.y
    if (drag.handle && selected) return resizeSelection(selected, drag.handle, dx, dy, { width: innerWidth, height: innerHeight })
    return { x: Math.min(drag.origin.x, x), y: Math.min(drag.origin.y, y), width: Math.abs(dx), height: Math.abs(dy) }
  }
  document.body.onpointerdown = event => {
    const target = event.target as HTMLElement
    if (event.button !== 0 || !event.isPrimary || submitted || drag || tools.contains(target)) return
    const handle = target.closest<HTMLButtonElement>('.handle')?.dataset.handle as ResizeHandle | undefined
    drag = { pointerId: event.pointerId, origin: point(event), handle }
    document.body.setPointerCapture(event.pointerId)
    if (!handle) {
      selection.classList.remove('adjustable')
      start.disabled = true
      draw({ ...drag.origin, width: 0, height: 0 })
    }
  }
  document.body.onpointermove = event => { const rect = draft(event); if (rect) draw(rect) }
  document.body.onpointerup = event => {
    const rect = draft(event)
    if (!rect || !drag) return
    const resizing = !!drag.handle
    drag = undefined
    if (resizing) updateSelection(rect)
    else if (rect.width >= 2 && rect.height >= 2) confirm(rect)
    else updateSelection(selected)
  }
  const cancelDrag = (event: PointerEvent) => {
    if (drag?.pointerId !== event.pointerId) return
    drag = undefined
    updateSelection(selected)
  }
  document.body.onpointercancel = cancelDrag
  document.body.onlostpointercapture = cancelDrag
}

async function showView(config: CaptureView) {
  if (config.view === 'worker') {
    const { createWorker } = await import('./worker')
    window.captureWorker = createWorker(config, bridge)
    return
  }
  if (config.view === 'select') {
    if (config.revision <= renderedRevision) return
    renderedRevision = config.revision
  }
  const strings = viewLabels[config.locale as keyof typeof viewLabels] ?? viewLabels.en
  document.documentElement.lang = config.locale
  document.body.className = config.view
  tools.hidden = false
  if (config.view === 'select') {
    showSelector(config, strings)
    await bridge.ready(config.revision)
    return
  }

  instruction.hidden = true
  start.hidden = false
  start.disabled = true
  start.textContent = strings.stop
  start.onclick = () => { start.disabled = true; void bridge.stop() }
  let timer: number | undefined
  const showRecording = (startedAt: number) => {
    if (timer !== undefined) return
    document.body.classList.remove('preparing')
    mode.textContent = strings.recording
    elapsed.hidden = false
    start.disabled = false
    const updateTime = () => {
      const seconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1000))
      elapsed.textContent = String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0')
    }
    updateTime()
    timer = window.setInterval(updateTime, 500)
  }
  if (config.startedAt === null) {
    document.body.classList.add('preparing')
    mode.textContent = strings.preparing
    const unsubscribe = bridge.onStarted(showRecording)
    window.addEventListener('pagehide', unsubscribe, { once: true })
  } else showRecording(config.startedAt)
  window.addEventListener('pagehide', () => clearInterval(timer), { once: true })
}

const stopSelectorUpdates = bridge.onSelectorChange(config => { void showView(config) })
window.addEventListener('pagehide', () => { stopSelectorUpdates(); selectorInput?.abort() }, {once:true})
export const captureViewReady = bridge.config().then(config => config && showView(config))
// Main waits for the exact document's initialization before dispatching a user-activated capture.
Object.assign(window, { captureViewReady })
