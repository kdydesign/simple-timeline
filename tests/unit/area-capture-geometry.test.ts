import { describe, expect, it } from 'vitest'
import { translateRect } from '../../src/main/area-capture/engine-geometry'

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
