import type { CaptureRect } from '../../shared/capture-engine'

export function validRect(value: unknown, bounds: CaptureRect): value is CaptureRect {
  if (!value || typeof value !== 'object') return false
  const {x,y,width,height} = value as CaptureRect
  return [x,y,width,height].every(Number.isSafeInteger) && x >= 0 && y >= 0 && width >= 2 && height >= 2 &&
    x + width <= bounds.width && y + height <= bounds.height
}

// Window chrome, the macOS menu bar, and a secondary display can offset the content origin.
// Both rectangles are Electron DIP coordinates in the same global desktop coordinate space.
export function translateRect(value: unknown, from: CaptureRect, to: CaptureRect): CaptureRect | undefined {
  if (!validRect(value, from)) return
  const left = Math.max(0, value.x + from.x - to.x)
  const top = Math.max(0, value.y + from.y - to.y)
  const right = Math.min(to.width, value.x + value.width + from.x - to.x)
  const bottom = Math.min(to.height, value.y + value.height + from.y - to.y)
  const rect = {x:left, y:top, width:right - left, height:bottom - top}
  return validRect(rect, to) ? rect : undefined
}
