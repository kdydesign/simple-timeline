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
export interface SelectorView {
  view: 'select'
  locale: string
  action: 'record' | 'screenshot'
  previous?: CaptureRect
  revision: number
}
export type CaptureView =
  | SelectorView
  | { view: 'control'; locale: string; startedAt: number | null }
  | { view: 'worker'; region: CaptureRegion; encoding: CaptureEncoding; action: 'record' | 'screenshot' }

export interface CaptureEngineBridge {
  ready(revision: number): Promise<void>
  onSelectorChange(callback: (config: SelectorView) => void): () => void
  config(): Promise<CaptureView | undefined>
  choose(rect: CaptureRect | null, revision: number): Promise<void>
  onStarted(callback: (startedAt: number) => void): () => void
  stop(): Promise<void>
  chunk(bytes: Uint8Array): Promise<void>
  thumbnail(): Promise<Uint8Array>
  failed(): Promise<void>
}
