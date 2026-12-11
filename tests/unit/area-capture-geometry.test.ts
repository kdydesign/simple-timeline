import { describe, expect, it } from 'vitest'
import { recordingControls, recordingOutline, recordingOutlineWindows, translateRect } from '../../src/main/area-capture/engine-geometry'

import { capturePointer } from '../../src/shared/capture-engine'

describe('capture display and overlay coordinates', () => {
  const screen = {x:-1512,y:-120,width:1512,height:982}
  const overlay = {...screen, y:screen.y + 38, height:screen.height - 38}
  it('rounds both drag endpoints at fractional display scale and clips edge drags', () => {
    const origin = capturePointer(1.6, 17.25, 1280, 960)
    const end = capturePointer(1281.4, -23.4, 1280, 960)
    expect(origin).toEqual({x:2,y:17})
    expect(end).toEqual({x:1280,y:0})
    expect(end.x - origin.x).toBe(1278)
  })
  it('retains a selection on a negative-coordinate display below the menu bar', () => {
    const local = {x:47,y:82,width:340,height:217}
    const region = translateRect(local, overlay, screen)
    expect(region).toEqual({...local, y:120})
    expect(translateRect(region, screen, overlay)).toEqual(local)
  })
  it('clips the previous region to the new content area', () => {
    expect(translateRect({x:20,y:20,width:40,height:30}, screen, overlay)).toEqual({x:20,y:0,width:40,height:12})
    expect(translateRect({x:20,y:10,width:20,height:10}, screen, overlay)).toBeUndefined()
  })
  it('rejects out-of-window coordinates and non-integer sizes', () => {
    expect(translateRect({x:-8,y:46,width:36,height:22}, overlay, screen)).toBeUndefined()
    expect(translateRect({x:20,y:4,width:2.5,height:2}, overlay, screen)).toBeUndefined()
  })
})

describe('live recording indicators', () => {
  const displayBounds = {x:-1280, y:40, width:1280, height:800}
  const workArea = {...displayBounds, y:64, height:776}
  const nextDisplay = {x:0, y:0, width:1280, height:800}
  const region = (rect: typeof displayBounds) => ({rect, displayBounds})
  it('places four thin strokes outside the crop at mixed-scale global coordinates', () => {
    expect(recordingOutline(region({x:100,y:200,width:120,height:80}))).toEqual([
      {x:-1180,y:234,width:120,height:3}, {x:-1180,y:323,width:120,height:3},
      {x:-1186,y:240,width:3,height:80}, {x:-1057,y:240,width:3,height:80},
    ])
  })
  it('uses one normally sized Windows window with only the visible edge pixels in its shape', () => {
    for (const rect of [
      {x:100, y:200, width:120, height:80},
      {x:0, y:0, width:2, height:2},
      {x:0, y:0, width:1280, height:200},
      {x:1275, y:795, width:5, height:5},
    ]) {
      const [frame] = recordingOutlineWindows(region(rect), true)
      expect(frame.bounds.width).toBeGreaterThanOrEqual(160)
      expect(frame.bounds.height).toBeGreaterThanOrEqual(96)
      expect(frame.shape!.map(edge => ({...edge, x:edge.x + frame.bounds.x, y:edge.y + frame.bounds.y})))
        .toEqual(recordingOutline(region(rect)))
      expect(frame.bounds.x + frame.bounds.width).toBeLessThanOrEqual(0)
      expect(frame.bounds.y + frame.bounds.height).toBeLessThanOrEqual(840)
    }
    expect(recordingOutlineWindows(region({x:0,y:0,width:1280,height:800}), true)).toEqual([])
  })
  it('retains only edges with room on screen', () => {
    expect(recordingOutline(region({x:0,y:0,width:1280,height:200}))).toEqual([{x:-1280,y:243,width:1280,height:3}])
  })
  it('keeps the timer near the top of the selected monitor and moves it clear of the recorded area', () => {
    expect(recordingControls(region({x:20,y:200,width:600,height:400}), [workArea,nextDisplay]).next().value).toEqual({x:-770,y:76,width:260,height:48})
    expect(recordingControls(region({x:0,y:0,width:1280,height:150}), [workArea]).next().value).toEqual({x:-770,y:193,width:260,height:48})
  })
  it('uses the second screen for a full-screen recording, or leaves the sole screen clear', () => {
    const full = region({x:0, y:0, width:1280, height:800})
    expect(recordingOutline(full)).toEqual([])
    expect(recordingControls(full, [workArea,nextDisplay]).next().value).toEqual({x:510,y:12,width:260,height:48})
    expect(recordingControls(full, [workArea]).next().value).toBeUndefined()
  })
})
