import type { CaptureEngineBridge, CaptureRect, CaptureView } from '../../shared/capture-engine'
import { capturePointer } from '../../shared/capture-engine'
import { createWorker } from './worker'

declare global {
  interface Window {
    captureEngine: CaptureEngineBridge
    captureWorker?: ReturnType<typeof createWorker>
  }
}
const bridge = window.captureEngine
const ui = {
  ko: ['드래그하여 영역을 선택하세요', '이전 영역', '녹화 시작', '취소', '종료'],
  en: ['Drag to select an area', 'Previous area', 'Start recording', 'Cancel', 'Stop'],
  ja: ['ドラッグして範囲を選択', '前回の範囲', '録画開始', 'キャンセル', '停止'],
  'zh-CN': ['拖动选择区域', '上次区域', '开始录制', '取消', '停止'],
}
const tools = document.querySelector<HTMLElement>('#tools')!
const label = document.querySelector<HTMLElement>('#instruction')!
const start = document.querySelector<HTMLButtonElement>('#start')!
const reuse = document.querySelector<HTMLButtonElement>('#reuse')!
const cancel = document.querySelector<HTMLButtonElement>('#cancel')!
const selection = document.querySelector<HTMLElement>('#selection')!

function showView(config: CaptureView) {
  if (config.view === 'worker') {
    window.captureWorker = createWorker(config, bridge)
    return
  }
  const strings = ui[config.locale as keyof typeof ui] ?? ui.en
  document.documentElement.lang = config.locale
  tools.hidden = false
  document.body.className = config.view
  if (config.view === 'control') {
    const update = () => {
      const seconds = Math.max(0, Math.floor((Date.now() - config.startedAt) / 1000))
      label.textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
    }
    update()
    setInterval(update, 500)
    start.hidden = false
    start.textContent = strings[4]
    start.onclick = () => void bridge.stop()
    return
  }
  label.textContent = strings[0]
  reuse.textContent = strings[1]
  start.textContent = strings[2]
  cancel.textContent = strings[3]
  cancel.hidden = false
  cancel.onclick = () => void bridge.choose(null)
  let origin: { x: number; y: number } | undefined
  let selected: CaptureRect | undefined
  const draw = (rect: CaptureRect) => {
    selection.hidden = false
    Object.assign(selection.style, { left: rect.x + 'px', top: rect.y + 'px', width: rect.width + 'px', height: rect.height + 'px' })
  }
  const accept = () => { if (selected) void bridge.choose(selected) }
  start.onclick = accept
  reuse.hidden = !config.previous
  reuse.onclick = () => {
    selected = config.previous
    if (!selected) return
    draw(selected)
    if (config.action === 'screenshot') accept()
    else { start.hidden = false; start.focus() }
  }
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape') void bridge.choose(null)
    if (e.key === 'Enter' && e.target === document.body) accept()
  })
  document.body.onpointerdown = e => {
    if (e.button !== 0 || tools.contains(e.target as Node)) return
    origin = capturePointer(e.clientX, e.clientY, innerWidth, innerHeight)
    selected = undefined
    start.hidden = true
    tools.hidden = true
    document.body.setPointerCapture(e.pointerId)
    draw({ ...origin, width: 0, height: 0 })
  }
  const drag = (e: PointerEvent): CaptureRect | undefined => {
    if (!origin) return
    const {x, y} = capturePointer(e.clientX, e.clientY, innerWidth, innerHeight)
    return { x: Math.min(origin.x, x), y: Math.min(origin.y, y), width: Math.abs(x - origin.x), height: Math.abs(y - origin.y) }
  }
  document.body.onpointermove = e => { const rect = drag(e); if (rect) draw(rect) }
  document.body.onpointerup = e => {
    const rect = drag(e)
    if (!rect) return
    origin = undefined
    tools.hidden = false
    if (rect.width < 2 || rect.height < 2) { selection.hidden = true; return }
    selected = rect
    draw(rect)
    if (config.action === 'screenshot') accept()
    else { start.hidden = false; start.focus() }
  }
}
export const captureViewReady = bridge.config().then(showView)
// Main waits for the exact document's initialization before dispatching a user-activated capture.
Object.assign(window, { captureViewReady })
