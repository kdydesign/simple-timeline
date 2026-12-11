import { afterEach, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/dom'
import type { CaptureView } from '../../src/shared/capture-engine'
import page from '../../src/renderer/area-capture.html?raw'

async function openView(config: CaptureView) {
  document.body.innerHTML = new DOMParser().parseFromString(page, 'text/html').body.innerHTML
  const onStarted = vi.fn((_receive: (time: number) => void) => () => {})
  const onSelectorChange = vi.fn((_receive: (view: Extract<CaptureView, {view:'select'}>) => void) => () => {})
  const bridge = { onSelectorChange, config: async () => config, choose: vi.fn(), ready: vi.fn(), stop: vi.fn(), onStarted }
  vi.stubGlobal('captureEngine', bridge)
  vi.resetModules()
  const { captureViewReady } = await import('../../src/renderer/area-capture/view')
  await captureViewReady
  return bridge
}

afterEach(() => {
  window.dispatchEvent(new Event('pagehide'))
  vi.useRealTimers()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

const point = (x: number, y: number, id = 1) => ({
  pointerId: id, isPrimary: true, button: 0, clientX: x, clientY: y,
})

it('keeps the recording area editable after release, ignores unrelated pointers and restores a cancelled resize', async () => {
  const bridge = await openView({ view: 'select', action: 'record', locale: 'ko', revision:1 })
  const start = screen.getByRole('button', { name: '녹화 시작' })
  expect(bridge.ready).toHaveBeenCalledOnce()
  expect(start).toBeDisabled()
  fireEvent.pointerDown(document.body, point(220, 180))
  fireEvent.pointerUp(document.body, point(100, 80))
  expect(start).toHaveFocus()
  const selection = document.querySelector<HTMLElement>('#selection')!
  expect(selection.style.width).toBe('120px')
  expect(selection.querySelectorAll('.handle')).toHaveLength(8)
  const east = screen.getByRole('button', { name: '오른쪽 크기 조절 (방향키)' })
  fireEvent.pointerDown(east, point(217, 127))
  fireEvent.pointerMove(document.body, point(250, 180))
  expect(selection.style.width).toBe('153px')
  fireEvent.pointerUp(document.body, point(277, 180, 2))
  expect(bridge.choose).not.toHaveBeenCalled()
  fireEvent.pointerCancel(document.body, point(250, 180))
  expect(selection.style.width).toBe('120px')
  fireEvent.keyDown(east, { key: 'ArrowRight' })
  fireEvent.keyDown(east, { key: 'Enter' })
  expect(bridge.choose.mock.calls).toEqual([[{ x: 100, y: 80, width: 121, height: 100 }, 1]])
  expect(screen.getByText('녹화 준비 중')).toBeVisible()
  expect(selection).toBeVisible()
})

it('submits a screenshot on release and reuses a previous screenshot area immediately', async () => {
  const config = { view: 'select', action: 'screenshot', locale: 'ko', revision:1 } as const
  const bridge = await openView(config)
  expect(document.querySelector('.handle')).toBeNull()
  fireEvent.pointerDown(document.body, point(90, 60))
  fireEvent.pointerUp(document.body, point(-4, -16))
  const rect = { x: 0, y: 0, width: 90, height: 60 }
  expect(bridge.choose.mock.calls).toEqual([[rect, 1]])
  const reuse = await openView({ ...config, previous: rect })
  fireEvent.click(screen.getByRole('button', { name: '이전 영역' }))
  expect(reuse.choose.mock.calls).toEqual([[rect, 1]])
})

it('replaces the prepared recording handlers and ignores a late older configuration', async () => {
  const bridge = await openView({view:'select', action:'record', locale:'ko', revision:1})
  const receive = bridge.onSelectorChange.mock.calls[0][0]
  const rect = {x:75, y:80, width:195, height:110}
  receive({view:'select', action:'screenshot', locale:'en', previous:rect, revision:2})
  receive({view:'select', action:'record', locale:'ko', revision:1})
  expect(document.querySelector('.handle')).toBeNull()
  expect(document.documentElement.lang).toBe('en')
  fireEvent.click(document.querySelector('#reuse')!)
  fireEvent.keyDown(window, {key:'Escape'})
  expect(bridge.choose.mock.calls).toEqual([[rect, 2]])
  expect(bridge.ready.mock.calls).toEqual([[1], [2]])
})

it('retains the toolbar through preparation and starts timing on encoder confirmation', async () => {
  vi.useFakeTimers()
  const bridge = await openView({ view: 'control', locale: 'ko', startedAt: null })
  expect(screen.getByText('녹화 준비 중')).toBeVisible()
  const stop = screen.getByRole('button', { name: '녹화 종료' })
  expect(stop).toBeDisabled()
  vi.advanceTimersByTime(3000)
  expect(document.querySelector('#elapsed')).not.toBeVisible()
  bridge.onStarted.mock.calls[0][0](Date.now())
  expect(stop).toBeEnabled()
  expect(screen.getByText('녹화 중')).toBeVisible()
  expect(screen.getByText('00:00')).toBeVisible()
})

it('shows the recording state and elapsed time and stops only once', async () => {
  vi.useFakeTimers()
  const bridge = await openView({ view: 'control', locale: 'ko', startedAt: Date.now() - 59000 })
  expect(screen.getByText('녹화 중')).toBeVisible()
  expect(screen.getByText('00:59')).toBeVisible()
  vi.advanceTimersByTime(1000)
  expect(screen.getByText('01:00')).toBeVisible()
  const stop = screen.getByRole('button', { name: '녹화 종료' })
  stop.click()
  stop.click()
  expect(bridge.stop).toHaveBeenCalledOnce()
})
