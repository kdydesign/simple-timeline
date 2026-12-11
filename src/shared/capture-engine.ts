export interface CaptureRect { x: number; y: number; width: number; height: number }
export function capturePointer(x: number, y: number, width: number, height: number) {
  return {x:Math.max(0, Math.min(width, Math.round(x))), y:Math.max(0, Math.min(height, Math.round(y)))}
}

export interface CaptureRegion {
  displayId: number
  displayBounds: CaptureRect
  scaleFactor: number
  rotation: number
  rect: CaptureRect
}
export interface CaptureEncoding {
  format: 'mp4' | 'gif'
  preset: 'small' | 'standard'
  includeCursor: boolean
}
export type CaptureView =
  | { view: 'select'; locale: string; action: 'record' | 'screenshot'; previous?: CaptureRect }
  | { view: 'control'; locale: string; startedAt: number }
  | { view: 'worker'; region: CaptureRegion; encoding: CaptureEncoding; action: 'record' | 'screenshot' }

export interface CaptureEngineBridge {
  config(): Promise<CaptureView>
  choose(rect: CaptureRect | null): Promise<void>
  stop(): Promise<void>
  chunk(bytes: Uint8Array): Promise<void>
  thumbnail(): Promise<Uint8Array>
  failed(): Promise<void>
}
