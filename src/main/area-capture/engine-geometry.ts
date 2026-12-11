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

interface OutlineWindow {
  bounds: CaptureRect
  shape?: CaptureRect[]
}

export function recordingOutlineWindows(region: DisplayRegion, shaped: boolean): OutlineWindow[] {
  const edges = recordingOutline(region)
  if (!shaped || !edges.length) return edges.map(bounds => ({bounds}))

  // Windows may enlarge a three-DIP native window. Give it a normal-sized host
  // and clip drawing to the exterior edge pixels before the window is shown.
  const display = region.displayBounds
  const left = Math.min(...edges.map(edge => edge.x))
  const top = Math.min(...edges.map(edge => edge.y))
  const right = Math.max(...edges.map(edge => edge.x + edge.width))
  const bottom = Math.max(...edges.map(edge => edge.y + edge.height))
  const width = Math.min(display.width, Math.max(160, right - left))
  const height = Math.min(display.height, Math.max(96, bottom - top))
  const x = Math.min(left, display.x + display.width - width)
  const y = Math.min(top, display.y + display.height - height)
  return [{bounds:{x, y, width, height}, shape:edges.map(edge => ({...edge, x:edge.x - x, y:edge.y - y}))}]
}

export function outsideRecording(region: DisplayRegion, bounds: CaptureRect) {
  const r = absoluteRegion(region)
  return bounds.x + bounds.width + gap <= r.x || bounds.x >= r.x + r.width + gap ||
    bounds.y + bounds.height + gap <= r.y || bounds.y >= r.y + r.height + gap
}

export function* recordingControls(region: DisplayRegion, workAreas: CaptureRect[]) {
  const r = absoluteRegion(region)
  const width = 260, height = 48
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
