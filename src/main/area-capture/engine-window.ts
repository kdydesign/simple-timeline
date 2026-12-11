import { BaseWindow, BrowserWindow, desktopCapturer, screen, session, systemPreferences } from 'electron'
import type { Display, IpcMainInvokeEvent } from 'electron'
import type { CaptureRect, CaptureRegion, CaptureView } from '../../shared/capture-engine'

import { tr } from '../../shared/locale'
import { validRect } from './engine-geometry'

export interface EngineOptions { rendererUrl: string; preload: string; locale: () => string }
const partition = 'workrail-area-capture'
export function denyCapturePermissions() {
  const ses = session.fromPartition(partition)
  ses.setDisplayMediaRequestHandler(null)
  ses.setPermissionCheckHandler(() => false)
  ses.setPermissionRequestHandler((_contents, _name, respond) => respond(false))
}
export function makeWindow(options: EngineOptions, config: CaptureView | (() => Promise<CaptureView | undefined>),
  bounds?: CaptureRect, deferredView: 'select' | 'worker' = 'select') {
  const view = typeof config === 'function' ? deferredView : config.view
  const worker = view === 'worker'
  const win = new BrowserWindow({
    ...(bounds ?? {width:2, height:2}), frame:false, show:false,
    transparent:view === 'select', backgroundColor:view === 'select' ? '#00000000' : '#17252b',
    skipTaskbar:true, resizable:false, movable:false, minimizable:false, maximizable:false,
    acceptFirstMouse:true, closable:view !== 'control',
    hasShadow:false, alwaysOnTop:!worker, focusable:!worker, enableLargerThanScreen:true,
    ...(process.platform === 'darwin' && !worker ? {type:'panel' as const} : {}),
    webPreferences:{partition, preload:options.preload, sandbox:true, contextIsolation:true,
      nodeIntegration:false, webviewTag:false, backgroundThrottling:!worker, autoplayPolicy:'no-user-gesture-required'},
  })
  win.setMenu(null)
  if (!worker) {
    win.setAlwaysOnTop(true, 'screen-saver')
    win.setVisibleOnAllWorkspaces(true, {visibleOnFullScreen:true, skipTransformProcessType:true})
    win.setContentProtection(true)
  }
  win.webContents.setWindowOpenHandler(() => ({action:'deny'}))
  win.webContents.on('will-navigate', e => e.preventDefault())
  win.webContents.on('will-redirect', e => e.preventDefault())
  win.webContents.on('will-frame-navigate', e => e.preventDefault())
  win.webContents.on('will-attach-webview', e => e.preventDefault())
  handle(win, options, 'config', () => typeof config === 'function' ? config() : config)
  return win
}
export function handle(win: BrowserWindow, options: EngineOptions, name: string, callback: (value: unknown) => unknown) {
  win.webContents.ipc.handle('capture:' + name, (event: IpcMainInvokeEvent, value: unknown) => {
    if (win.isDestroyed() || event.sender !== win.webContents || !event.senderFrame ||
      event.senderFrame !== win.webContents.mainFrame || event.senderFrame.url !== options.rendererUrl) {
      throw new Error('Invalid capture window')
    }
    return callback(value)
  })
}
export function sameDisplay(region: CaptureRegion, display?: Display) {
  if (!display || display.id !== region.displayId || region.scaleFactor !== display.scaleFactor || region.rotation !== display.rotation) return false
  const a = region.displayBounds, b = display.bounds
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}
export function captureError(reason: unknown) {
  const message = reason instanceof Error ? reason.message : String(reason)
  if (process.platform === 'darwin' && ['denied','restricted'].includes(systemPreferences.getMediaAccessStatus('screen'))) {
    return new Error(tr('화면 기록 권한이 필요합니다. 시스템 설정의 개인정보 보호 및 보안에서 WorkRail의 화면 기록을 허용하고 앱을 다시 여세요.'))
  }
  if (message.includes('H.264')) return new Error(tr('이 기기에서 H.264 영상을 인코딩할 수 없습니다.'))
  return new Error(tr('화면을 캡처할 수 없습니다. 화면 공유 권한과 선택한 모니터를 확인하세요.'))
}
export function checkRegion(region: CaptureRegion) {
  if (!sameDisplay(region, screen.getAllDisplays().find(it => it.id === region.displayId)) || !validRect(region.rect, region.displayBounds)) {
    throw new Error(tr('선택한 화면이 변경되었습니다. 영역을 다시 선택하세요.'))
  }
}
async function source(region: CaptureRegion, preview: boolean) {
  checkRegion(region)
  const {displayBounds, scaleFactor} = region
  const size = preview ? { width:Math.round(displayBounds.width * scaleFactor), height:Math.round(displayBounds.height * scaleFactor) } : { width:0, height:0 }
  // Let macOS present the initial consent prompt before interpreting its permission status.
  const sources = await desktopCapturer.getSources({types:['screen'], thumbnailSize:size, fetchWindowIcons:false})
  if (process.platform === 'darwin' && ['denied','restricted'].includes(systemPreferences.getMediaAccessStatus('screen'))) {
    throw captureError('Screen Recording permission denied')
  }
  const selected = sources.find(item => item.display_id === String(region.displayId)) ??
    (sources.length === 1 && !sources[0].display_id && screen.getAllDisplays().length === 1 ? sources[0] : undefined)
  if (!selected) throw new Error('Capture display unavailable')
  return selected
}

export function authorizeWorker(win: BrowserWindow, options: EngineOptions, region: CaptureRegion, includeCursor: boolean, screenshot: boolean) {
  const ses = session.fromPartition(partition)
  const trusted = () => !win.isDestroyed() && win.webContents.getURL() === options.rendererUrl
  ses.setPermissionCheckHandler((contents, permission, _origin, details) =>
    trusted() && contents === win.webContents && permission === 'display-capture' && details.isMainFrame !== false)
  ses.setPermissionRequestHandler((contents, permission, respond, details) =>
    respond(trusted() && contents === win.webContents && permission === 'display-capture' && details.isMainFrame && details.requestingUrl === options.rendererUrl))
  let granted = false
  ses.setDisplayMediaRequestHandler(async (request, respond) => {
    const allowed = () => trusted() && request.frame === win.webContents.mainFrame && request.frame.url === options.rendererUrl
    if (granted || !allowed() || !request.videoRequested || request.audioRequested) { respond({}); return }
    granted = true
    try {
      const display = await source(region, false)
      if (allowed()) respond({video:display})
      else respond({})
    } catch { if (trusted()) respond({}) }
  })
  if (!includeCursor) {
    let inFlight = false
    handle(win, options, 'thumbnail', async () => {
      if ((!granted && !screenshot) || inFlight) throw new Error('Invalid capture state')
      inFlight = true
      try {
        const {thumbnail} = await source(region, true)
        if (thumbnail.isEmpty()) throw new Error('Desktop preview unavailable')
        const size = thumbnail.getSize()
        const {rect, displayBounds} = region
        const scaleX = size.width / displayBounds.width, scaleY = size.height / displayBounds.height
        const left = Math.round(rect.x * scaleX), top = Math.round(rect.y * scaleY)
        const right = Math.round((rect.x + rect.width) * scaleX), bottom = Math.round((rect.y + rect.height) * scaleY)
        const cropped = thumbnail.crop({x:left, y:top, width:right - left, height:bottom - top})
        return cropped.toPNG({scaleFactor:Math.max(...cropped.getScaleFactors(), 1)})
      } finally { inFlight = false }
    })
  }
  return denyCapturePermissions
}

// Native strips do not allocate renderers or intercept clicks on the underlying application.
export const useShapedOutline = process.platform === 'win32'
export function outlineWindow(bounds: CaptureRect, shape?: CaptureRect[]) {
  const color = '#ff5364'
  const win = new BaseWindow({...bounds, frame:false, show:false, hasShadow:false, roundedCorners:false,
    backgroundColor:color, focusable:false, resizable:false, movable:false, skipTaskbar:true,
    minimizable:false, maximizable:false, fullscreenable:false, enableLargerThanScreen:true,
    ...(process.platform === 'darwin' ? {type:'panel' as const} : {})})
  try {
    if (shape) win.setShape(shape)
    win.contentView.setBackgroundColor(color)
    win.setMenu(null)
    win.setIgnoreMouseEvents(true)
    win.setAlwaysOnTop(true, 'screen-saver')
    win.setVisibleOnAllWorkspaces(true, {visibleOnFullScreen:true, skipTransformProcessType:true})
    // Only the shaped edge pixels exist on screen. Excluding the entire
    // bounding window could black out its transparent center on capture backends.
    if (!shape) win.setContentProtection(true)
    return win
  } catch (error) {
    win.destroy()
    throw error
  }
}

export function showAtBounds(win: BaseWindow, bounds: CaptureRect, onDisplaced: () => void, safeBounds: (actual: CaptureRect) => boolean) {
  // Some compositors impose a minimum size or move a panel clear of the menu bar.
  const positioned = () => {
    const actual = win.getBounds()
    return safeBounds(actual)
  }
  const guard = () => {
    if (!win.isDestroyed() && !positioned()) {
      win.hide()
      onDisplaced()
    }
  }
  win.setBounds(bounds)
  if (!positioned()) return false
  win.showInactive()
  if (!positioned()) {
    win.hide()
    return false
  }
  win.on('move', guard)
  win.on('resize', guard)
  return true
}
