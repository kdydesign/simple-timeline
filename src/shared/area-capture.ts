export type CaptureAction = 'record' | 'screenshot'
export type ShortcutError = 'invalid' | 'duplicate' | 'unavailable'
export interface CaptureSettings {
  folder: string
  format: 'mp4' | 'gif'
  preset: 'small' | 'standard'
  cursor: boolean
  png: 'file' | 'clipboard' | 'both'
  recordShortcut: string
  screenshotShortcut: string
}
export type CaptureSettingsPatch = Partial<Omit<CaptureSettings, 'folder'>>
export interface CaptureResult {
  status: 'saved' | 'partial' | 'failed'
  file: string | null
  copied: boolean
  error: string | null
}
export interface CaptureState {
  phase: 'idle' | 'selecting' | 'preparing' | 'recording' | 'saving'
  action: CaptureAction | null
  startedAt: number | null
  result: CaptureResult | null
}
export interface CaptureSnapshot extends CaptureState {
  settings: CaptureSettings
  shortcutErrors: Partial<Record<CaptureAction, ShortcutError>>
}
export interface AreaCaptureApi {
  prepare(action?: CaptureAction): Promise<void>
  read(): Promise<CaptureSnapshot>
  dispatch(action: CaptureAction): Promise<CaptureSnapshot>
  update(patch: CaptureSettingsPatch, useChosenFolder?: boolean): Promise<CaptureSnapshot>
  chooseFolder(): Promise<string | null>
  openFolder(): Promise<void>
  editShortcuts(editing: boolean): Promise<CaptureSnapshot>
  onChange(callback: (snapshot: CaptureSnapshot) => void): () => void
}
export const captureChannel = 'workrail:area-capture'
export const captureChanged = 'workrail:area-capture-changed'

const modifiers = ['Ctrl', 'Alt', 'Shift', 'Super'] as const
const aliases = new Map<string, string>([
  ['ctrl','Ctrl'], ['control','Ctrl'], ['alt','Alt'], ['option','Alt'], ['shift','Shift'],
  ['super','Super'], ['win','Super'], ['meta','Super'], ['cmd','Super'], ['command','Super'],
])
export function normalizeCaptureShortcut(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 64) return null
  const keys = value.split('+').map(key => key.trim())
  const main = keys.pop()?.toUpperCase()
  if (!main || !/^(?:[A-Z0-9]|F(?:[1-9]|1[0-9]|2[0-4]))$/.test(main) || !keys.length) return null
  const pressed = new Set(keys.map(key => aliases.get(key.toLowerCase())))
  if (pressed.has(undefined) || pressed.size !== keys.length) return null
  return [...modifiers.filter(key => pressed.has(key)), main].join('+')
}
