import type { CaptureRect, CaptureRegion } from '../../shared/capture-engine'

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

type DisplayRegion = Pick<CaptureRegion, 'rect' | 'displayBounds'>

function absoluteRegion(region: DisplayRegion) {
  const {rect, displayBounds} = region
  return {...rect, x:displayBounds.x + rect.x, y:displayBounds.y + rect.y}
}

export function contains(area: CaptureRect, rect: CaptureRect) {
  return rect.x >= area.x && rect.y >= area.y && rect.x + rect.width <= area.x + area.width &&
    rect.y + rect.height <= area.y + area.height
}

// Leave a small gap so fractional DIP scaling and video resampling cannot tint boundary pixels.
const gap = 3
export function recordingOutline(region: DisplayRegion) {
  const {x,y,width,height} = absoluteRegion(region)
  const line = 3
  return [
    {x, y:y - gap - line, width, height:line},
    {x, y:y + height + gap, width, height:line},
    {x:x - gap - line, y, width:line, height},
    {x:x + width + gap, y, width:line, height},
  ].filter(strip => contains(region.displayBounds, strip))
}

export function outsideRecording(region: DisplayRegion, bounds: CaptureRect, clearance = gap) {
  const r = absoluteRegion(region)
  return bounds.x + bounds.width + clearance <= r.x || bounds.x >= r.x + r.width + clearance ||
    bounds.y + bounds.height + clearance <= r.y || bounds.y >= r.y + r.height + clearance
}

export const recordingControlSize = {width:260, height:48}
export function* recordingControls(region: DisplayRegion, workAreas: CaptureRect[]) {
  const r = absoluteRegion(region)
  const {width, height} = recordingControlSize
  for (const area of workAreas) {
    const left = area.x, top = area.y, right = left + area.width, bottom = top + area.height
    const center = Math.floor((left + right - width) / 2)
    const xPositions = [center, left, right - width]
    const yPositions = [top + 12, top, r.y + r.height + gap, bottom - height]
    for (const y of yPositions) {
      for (const x of xPositions) {
        const bounds = {x, y, width, height}
        if (contains(area, bounds) && outsideRecording(region, bounds)) yield bounds
      }
    }
  }
}
