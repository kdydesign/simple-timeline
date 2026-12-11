import {afterEach, expect, it, vi} from 'vitest'
import {createWorker} from '../../src/renderer/area-capture/worker'
import type {CaptureEngineBridge} from '../../src/shared/capture-engine'

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

it('feeds the first cursor-free frame to MP4 without another desktop read and waits for encoder startup', async () => {
  const source = {getSettings:() => ({cursor:'always'}), stop:vi.fn()}
  const output = {stop:vi.fn()}
  vi.stubGlobal('navigator', {mediaDevices:{getDisplayMedia:async () => ({getVideoTracks:() => [source], getTracks:() => [source]})}})
  vi.stubGlobal('createImageBitmap', async () => ({width:16,height:16,close:vi.fn()}))
  const drawImage = vi.fn()
  const createElement = document.createElement.bind(document)
  const canvas = Object.assign(createElement('canvas'), {
    getContext:() => ({drawImage}),
    captureStream:() => ({getTracks:() => [output], getVideoTracks:() => [output]}),
  })
  vi.stubGlobal('document', {createElement:(name:string) => name === 'canvas' ? canvas : createElement(name)})
  let encoderReady!: () => void
  class Recorder {
    static isTypeSupported() { return true }
    onstart?: () => void
    onstop?: () => void
    state = 'inactive'
    start() { this.state = 'recording'; encoderReady = () => this.onstart?.() }
    stop() { this.state = 'inactive'; this.onstop?.() }
  }
  vi.stubGlobal('MediaRecorder', Recorder)
  const thumbnail = vi.fn(async () => Uint8Array.of(1))
  const options = {view:'worker', action:'record', encoding:{format:'mp4', preset:'standard', includeCursor:false},
    region:{displayId:1,displayBounds:{x:0,y:0,width:16,height:16},scaleFactor:1,rotation:0,rect:{x:0,y:0,width:16,height:16}}} as const
  const worker = createWorker(options, {thumbnail} as unknown as CaptureEngineBridge)
  let active = false
  const starting = worker.start().then(() => { active = true })
  // Drain the media setup microtasks before the first periodic desktop sample.
  await new Promise<void>(resolve => setTimeout(resolve, 0))
  expect(thumbnail).toHaveBeenCalledTimes(1)
  expect(drawImage).toHaveBeenLastCalledWith(canvas, 0, 0)
  expect(active).toBe(false)
  encoderReady()
  await starting
  await worker.stop()
  expect(output.stop).toHaveBeenCalledOnce()
})
