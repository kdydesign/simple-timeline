import {randomUUID} from 'node:crypto'
import {readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {isAbsolute, join} from 'node:path'
import {normalizeCaptureShortcut, type CaptureSettings, type CaptureSettingsPatch} from '../../shared/area-capture'

export function defaultCaptureSettings(pictures: string): CaptureSettings {
  return {
    folder: join(pictures, 'Screenshots'), format:'mp4', preset:'standard', cursor:true,
    png:'clipboard', recordShortcut:'Ctrl+Shift+G', screenshotShortcut:'Ctrl+Shift+S',
  }
}

export function validSettingsPatch(value: unknown): value is CaptureSettingsPatch {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      ![null, Object.prototype].includes(Object.getPrototypeOf(value))) return false
  return Object.entries(value).every(([key, item]) => {
    switch (key) {
      case 'cursor': return typeof item === 'boolean'
      case 'format': return item === 'mp4' || item === 'gif'
      case 'preset': return item === 'small' || item === 'standard'
      case 'png': return item === 'clipboard' || item === 'file' || item === 'both'
      case 'recordShortcut': case 'screenshotShortcut': return typeof item === 'string' && item.length <= 64
      default: return false
    }
  })
}

export class CapturePreferences {
  private readonly file: string
  private settings: CaptureSettings
  constructor(profile: string, pictures: string) {
    this.file = join(profile, 'area-capture.json')
    this.settings = defaultCaptureSettings(pictures)
    try {
      const {folder, ...patch} = JSON.parse(readFileSync(this.file, 'utf8'))
      if (typeof folder !== 'string' || !isAbsolute(folder) || !validSettingsPatch(patch)) return
      const next = {...this.settings, ...patch, folder}
      const recordShortcut = normalizeCaptureShortcut(next.recordShortcut)
      const screenshotShortcut = normalizeCaptureShortcut(next.screenshotShortcut)
      if (recordShortcut && screenshotShortcut && recordShortcut !== screenshotShortcut)
        this.settings = {...next, recordShortcut, screenshotShortcut}
    } catch { /* New profiles and invalid preferences use the capture defaults. */ }
  }
  read() { return {...this.settings} }
  save(settings: CaptureSettings) {
    const temp = this.file + '.' + randomUUID() + '.tmp'
    try {
      writeFileSync(temp, JSON.stringify(settings) + '\n', {flag:'wx', mode:0o600, flush:true})
      renameSync(temp, this.file)
      this.settings = {...settings}
    } finally { rmSync(temp, {force:true}) }
  }
}
