import type { CaptureRect } from '../../shared/capture-engine'

export const resizeHandles = ['nw', 'n', 'ne', 'w', 'e', 'sw', 's', 'se'] as const
export type ResizeHandle = typeof resizeHandles[number]

export function resizeSelection(rect: CaptureRect, handle: ResizeHandle, dx: number, dy: number,
  viewport: { width: number; height: number }): CaptureRect {
  let { x, y } = rect
  let right = x + rect.width
  let bottom = y + rect.height
  if (handle.includes('w')) x = Math.max(0, Math.min(right - 2, x + dx))
  if (handle.includes('e')) right = Math.min(viewport.width, Math.max(x + 2, right + dx))
  if (handle.includes('n')) y = Math.max(0, Math.min(bottom - 2, y + dy))
  if (handle.includes('s')) bottom = Math.min(viewport.height, Math.max(y + 2, bottom + dy))
  return { x, y, width: right - x, height: bottom - y }
}
