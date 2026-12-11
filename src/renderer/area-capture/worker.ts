import type { CaptureEngineBridge, CaptureView } from '../../shared/capture-engine'
import { captureProfiles } from '../../shared/capture-profiles'
import { createGifBuffers, gifFrame, gifHeader } from './gif'

type WorkerConfig = Extract<CaptureView, {view:'worker'}>

export function createWorker(config: WorkerConfig, bridge: CaptureEngineBridge) {
  const {region, encoding} = config
  const gif = encoding.format === 'gif'
  const { maxEdge, fps } = captureProfiles[encoding.format][encoding.preset]
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d', {alpha: false, willReadFrequently: gif})!
  const video = document.createElement('video')
  video.muted = true
  let screenStream: MediaStream | undefined
  let canvasStream: MediaStream | undefined
  let recorder: MediaRecorder | undefined
  let running = false
  let recordingLoop: Promise<void> | undefined
  let wakeFrame: (() => void) | undefined
  let stoppedAt: number | undefined
  let writes = Promise.resolve()
  let queuedBytes = 0
  let stopped: Promise<void> | undefined
  let fault: Error | undefined
  const release = () => {
    running = false
    for (const stream of [screenStream, canvasStream]) stream?.getTracks().forEach(track => track.stop())
    video.srcObject = null
  }
  const fail = () => {
    if (fault) return
    fault = new Error('Capture interrupted')
    release()
    void bridge.failed().catch(() => {})
  }
  window.addEventListener('pagehide', release, {once:true})

  function setCanvasSize(scaledWidth: number, scaledHeight: number) {
    const ratio = config.action === 'screenshot' ? 1 : Math.min(1, maxEdge / Math.max(scaledWidth, scaledHeight))
    const size = (value: number) => config.action === 'record' && !gif
      ? Math.max(2, Math.round(value * ratio / 2) * 2) : Math.max(1, Math.round(value * ratio))
    canvas.width = size(scaledWidth)
    canvas.height = size(scaledHeight)
    context.imageSmoothingQuality = 'high'
  }
  const draw = (source: CanvasImageSource, width: number, height: number) => {
    const {rect, displayBounds} = region
    const scaleX = width / displayBounds.width, scaleY = height / displayBounds.height
    const left = Math.round(rect.x * scaleX), top = Math.round(rect.y * scaleY)
    const right = Math.round((rect.x + rect.width) * scaleX), bottom = Math.round((rect.y + rect.height) * scaleY)
    context.drawImage(source, left, top, right - left, bottom - top, 0, 0, canvas.width, canvas.height)
  }
  async function sample(first = false) {
    if (screenStream) {
      if (first) {
        const {rect, displayBounds} = region
        setCanvasSize(Math.round(rect.width * video.videoWidth / displayBounds.width),
          Math.round(rect.height * video.videoHeight / displayBounds.height))
      }
      draw(video, video.videoWidth, video.videoHeight)
      return
    }
    // Desktop source previews omit the cursor. Use this path on backends that cannot disable the native pointer.
    const bytes = Uint8Array.from(await bridge.thumbnail())
    const image = await createImageBitmap(new Blob([bytes], {type:'image/png'}))
    try {
      if (first) setCanvasSize(image.width, image.height)
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
    } finally { image.close() }
  }
  async function begin() {
    // Calling this function from main with user activation authorizes only the display selected in the overlay.
    if (config.action === 'screenshot' && !encoding.includeCursor) { await sample(true); return }
    const {displayBounds, scaleFactor} = region
    const constraints = {
      width: {ideal: Math.round(displayBounds.width * scaleFactor)},
      height: {ideal: Math.round(displayBounds.height * scaleFactor)},
      frameRate: {ideal: fps, max: fps},
      cursor: encoding.includeCursor ? 'always' : 'never',
    }
    screenStream = await navigator.mediaDevices.getDisplayMedia({video: constraints, audio: false})
    const track = screenStream.getVideoTracks()[0]
    if (!encoding.includeCursor && (track.getSettings() as MediaTrackSettings & {cursor?:string}).cursor !== 'never') {
      screenStream.getTracks().forEach(item => item.stop())
      screenStream = undefined
    } else {
      track.onended = fail
      video.srcObject = screenStream
      await video.play()
      // A stationary desktop can stop producing frames after the first one.
      if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
        await new Promise<void>(resolve => video.addEventListener('loadeddata', () => resolve(), {once:true}))
      }
    }
    await sample(true)
  }

  async function start() {
    await begin()
    if (config.action === 'screenshot') {
      try {
        const data = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG encoding failed')), 'image/png'))
        await bridge.chunk(new Uint8Array(await data.arrayBuffer()))
      } finally { release() }
      return
    }
    running = true
    const gifBuffers = gif ? createGifBuffers(canvas.width, canvas.height) : undefined
    let previous: Uint8ClampedArray | undefined
    let encoded: Uint8ClampedArray | undefined
    const startedAt = performance.now()
    let previousAt = startedAt
    let encodedMs = 0
    const frameDelay = (at: number) => {
      const delay = Math.max(10, Math.round((at - startedAt) / 10) * 10 - encodedMs)
      encodedMs += delay
      return delay
    }
    let encoderStarted: Promise<void> | undefined
    if (gif) {
      await bridge.chunk(gifHeader(canvas.width, canvas.height))
      previous = context.getImageData(0, 0, canvas.width, canvas.height).data
    } else {
      const mimeType = ['video/mp4;codecs=avc1', 'video/mp4;codecs=avc1.42E02A'].find(type => MediaRecorder.isTypeSupported(type))
      if (!mimeType) throw new Error('H.264 encoder unavailable')
      canvasStream = canvas.captureStream(fps)
      canvasStream.getVideoTracks()[0].contentHint = 'detail'
      recorder = new MediaRecorder(canvasStream, { mimeType, videoBitsPerSecond: captureProfiles.mp4[encoding.preset].videoBitsPerSecond })
      recorder.ondataavailable = e => {
        if (!e.data.size || fault) return
        queuedBytes += e.data.size
        if (queuedBytes > 16 * 1024 * 1024) { fail(); return }
        writes = writes.then(async () => {
          await bridge.chunk(new Uint8Array(await e.data.arrayBuffer()))
          queuedBytes -= e.data.size
        }).catch(fail)
      }
      stopped = new Promise<void>(resolve => { recorder!.onstop = () => resolve() })
      recorder.onerror = fail
      encoderStarted = new Promise<void>(resolve => { recorder!.onstart = () => resolve() })
      recorder.start(1000)
      // Deliver the already cropped first frame to the canvas stream, including on a stationary desktop.
      context.drawImage(canvas, 0, 0)
    }
    recordingLoop = (async () => {
      while (running) {
        await new Promise<void>(resolve => {
          const timer = setTimeout(resolve, Math.max(0, previousAt + 1000 / fps - performance.now()))
          wakeFrame = () => { clearTimeout(timer); resolve() }
        })
        wakeFrame = undefined
        if (!running) break
        await sample()
        if (!running) break
        const now = performance.now()
        if (previous) {
          await bridge.chunk(gifFrame(previous, canvas.width, canvas.height, frameDelay(now), encoded, gifBuffers))
          encoded = previous
          previous = context.getImageData(0, 0, canvas.width, canvas.height).data
        }
        previousAt = now
      }
      if (previous && !fault) {
        await bridge.chunk(gifFrame(previous, canvas.width, canvas.height, frameDelay(stoppedAt ?? performance.now()), encoded, gifBuffers))
        await bridge.chunk(Uint8Array.of(0x3b))
      }
    })().catch(fail)
    await encoderStarted
  }
  async function stop() {
    stoppedAt = performance.now()
    running = false
    wakeFrame?.()
    try {
      await recordingLoop
      if (recorder && recorder.state !== 'inactive') recorder.stop()
      await stopped
      await writes
      if (fault) throw fault
    } finally { release() }
  }
  return { start, stop }
}
