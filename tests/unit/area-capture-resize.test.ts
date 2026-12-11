import { describe, expect, it } from 'vitest'
import { resizeSelection, type ResizeHandle } from '../../src/renderer/area-capture/selection-geometry'

const region = { x: 20, y: 30, width: 40, height: 25 }
const viewport = { width: 100, height: 80 }

describe('recording selection handles', () => {
  const cases: [ResizeHandle, number[]][] = [
    ['nw', [25, 36, 35, 19]], ['n', [20, 36, 40, 19]], ['ne', [20, 36, 45, 19]],
    ['w', [25, 30, 35, 25]], ['e', [20, 30, 45, 25]],
    ['sw', [25, 30, 35, 31]], ['s', [20, 30, 40, 31]], ['se', [20, 30, 45, 31]],
  ]
  it.each(cases)('moves only the %s edges by the pointer delta', (handle, [x, y, width, height]) => {
    expect(resizeSelection(region, handle, 5, 6, viewport)).toEqual({ x, y, width, height })
  })
  it('keeps the opposite corner fixed when crossing it', () => {
    expect(resizeSelection(region, 'nw', 75, 99, viewport)).toEqual({ x: 58, y: 53, width: 2, height: 2 })
    expect(resizeSelection(region, 'se', -75, -99, viewport)).toEqual({ ...region, width: 2, height: 2 })
  })
  it('reaches the viewport edges and clips further drags there', () => {
    expect(resizeSelection(region, 'nw', -21, -59, viewport)).toEqual({ x: 0, y: 0, width: 60, height: 55 })
    expect(resizeSelection(region, 'se', 75, 99, viewport)).toEqual({ ...region, width: 80, height: 50 })
  })
})
