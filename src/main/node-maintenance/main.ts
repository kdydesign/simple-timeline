import {localizeNodeError, localizeNodeState} from '../../shared/node-diagnostics'
import type {NodeManagementState} from '../../shared/node-management'
import {getLocale, setLocale} from '../../shared/locale'
import {isLocalePreference} from '../../shared/locale-preference'
import labels from '../../shared/locales/maintenance'
import {readLocalePreference, localeFilename} from '../locale-preference'
import {profileDirectory} from '../profile'
import {watchFile, unwatchFile} from 'node:fs'
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { mkdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadNodeCatalog } from '../node-management/catalog'
import { dispatchNodeManagement } from '../node-management/ipc-core'
import { createNodeManagementService, nodeManagementError } from '../node-management/service'
import { getDownloadProxy } from '../node-management/discovery'
import { officialNodeTransport } from '../node-management/zip-transport'
import { createWindowsNodeAdapter } from '../node-management/windows'
import { verifyMaintenance } from './runtime'
import { prepareMaintenanceProfile } from './profile'

// This entry deliberately never boots the regular app, DB, sharing or updater.
const artifactDirectory = resolve(__dirname, '../..')
const maintenanceRoot = dirname(artifactDirectory)
const profile = prepareMaintenanceProfile(maintenanceRoot)
app.setPath('userData', profile.userData)
app.setPath('sessionData', profile.sessionData)
app.setName('WorkRail Node Recovery')
const session = process.argv.find(value => value.startsWith('--workrail-maintenance-session='))?.split('=')[1]
const needsHandoff = session !== undefined || typeof process.send === 'function'
let accepted = !needsHandoff
let window: BrowserWindow | undefined
let lastNodeState: NodeManagementState | undefined
type RecoveryLabel = keyof typeof labels
function recoveryText(key: RecoveryLabel) {
  const locale = getLocale()
  return locale === 'ko' ? key : labels[key][({en:0,ja:1,'zh-CN':2} as const)[locale]]
}
function language() {
  const locale = getLocale()
  return {locale, messages:Object.fromEntries((Object.keys(labels) as RecoveryLabel[]).map(key => [key, recoveryText(key)]))}
}
function changeLanguage(value: unknown) {
  if (!isLocalePreference(value) || value === 'system') return
  setLocale(value)
  if (window && !window.isDestroyed() && window.webContents.getURL() === localUrl) {
    window.webContents.send('node-maintenance:language', language())
    if (lastNodeState) window.webContents.send('node-maintenance:changed', localizeNodeState(lastNodeState))
  }
}
let ready = false
let rendererReady = false
let artifactId = ''
let recoveryShortcut = ''
const localUrl = pathToFileURL(join(__dirname, 'maintenance-ui', 'index.html')).href
const service = createNodeManagementService({
  platform: process.platform, arch: process.arch,
  windows: createWindowsNodeAdapter(globalThis.fetch, officialNodeTransport),
  loadCatalog: async manager => loadNodeCatalog(await officialNodeTransport(getDownloadProxy(manager))),
  changed(state) {
    lastNodeState = state
    if (ready && process.connected && process.send) process.send({type:'state',session,artifactId,pid:process.pid,busy:state.busy !== null}, () => {})
    if (ready && window && !window.isDestroyed() && window.webContents.getURL() === localUrl) window.webContents.send('node-maintenance:changed', localizeNodeState(state))
  },
})
function focus() { if (window) { if (window.isMinimized()) window.restore(); window.show(); window.focus() } }
function sendReady() {
  if (!ready || !rendererReady || !process.connected || !process.send) return
  process.send({ type: 'ready', session, artifactId, pid: process.pid, rendererReady: true, shortcutReady: true, recoveryShortcut }, () => {})
}
process.on('message', value => {
  if (!value || typeof value !== 'object') return
  const message = value as Record<string, unknown>
  if (message.type === 'accepted' && message.session === session && message.artifactId === artifactId) {
    accepted = true
  }
  if (message.type === 'language' && message.session === session) changeLanguage(message.locale)
  if (message.type === 'focus') { focus(); sendReady() }
})
// A parent going away never terminates recovery, even during an elevated mutation.
process.on('disconnect', () => {})
app.on('before-quit', event => { if (service.isBusy()) { event.preventDefault(); window?.hide() } })
app.on('window-all-closed', () => { if (!service.isBusy()) app.quit() })
app.on('second-instance', focus)

async function createRecoveryShortcut() {
  const directory = join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'WorkRail')
  await mkdir(directory, { recursive: true })
  const shortcut = join(directory, 'WorkRail Node 환경 복구.lnk')
  const target = join(artifactDirectory, 'runtime', 'electron.exe')
  const args = `"${join(artifactDirectory, 'app')}"`
  if (!shell.writeShortcutLink(shortcut, 'create', { target, args, cwd: artifactDirectory, description: recoveryText('Node 없이 WorkRail Node 환경 복구를 계속합니다.') })) throw Error(recoveryText('복구 바로가기를 만들지 못했습니다.'))
  const actual = shell.readShortcutLink(shortcut)
  if (actual.target !== target || actual.args !== args || actual.cwd !== artifactDirectory) throw Error(recoveryText('복구 바로가기를 확인하지 못했습니다.'))
  return shortcut
}
async function start() {
  if (process.platform !== 'win32' || process.arch !== 'x64') throw Error(recoveryText('Node 복구는 Windows x64에서 사용할 수 있습니다.'))
  if (needsHandoff && (!process.connected || !process.send || !session || !/^[a-f0-9]{64}$/.test(session))) throw Error(recoveryText('복구 창 인계 정보를 확인하지 못했습니다.'))
  if (needsHandoff) {
    changeLanguage(process.argv.find(a => a.startsWith('--workrail-language='))?.split('=')[1])
  } else {
    const directory = profileDirectory(app.getPath('appData'))
    const file = join(directory, localeFilename)
    const refresh = () => changeLanguage(readLocalePreference(directory, app.getPreferredSystemLanguages()).locale)
    refresh()
    watchFile(file, {interval:1000, persistent:false}, refresh)
    app.once('will-quit', () => unwatchFile(file, refresh))
  }
  artifactId = await verifyMaintenance(artifactDirectory)
  if (resolve(process.execPath) !== resolve(artifactDirectory, 'runtime', 'electron.exe')) throw Error(recoveryText('독립 Electron 실행 경로를 확인하지 못했습니다.'))
  recoveryShortcut = await createRecoveryShortcut()
  window = new BrowserWindow({
    title: recoveryText('WorkRail · Node 환경 복구'), width: 900, height: 740, minWidth: 650, minHeight: 540,
    backgroundColor: '#151b23', show: false,
    webPreferences: { preload: join(__dirname, '../preload/node-maintenance.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true },
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', event => event.preventDefault())
  window.webContents.on('will-attach-webview', event => event.preventDefault())
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  window.webContents.session.setPermissionCheckHandler(() => false)
  window.on('close', event => {
    if (service.isBusy()) { event.preventDefault(); window?.hide(); return }
    if (ready && !lastActiveVersion && dialog.showMessageBoxSync(window!, {
      type: 'info', title: recoveryText('Node 환경 복구'), message: recoveryText('Node가 아직 준비되지 않았습니다.'),
      detail: recoveryText('개발 명령을 실행하려면 Node 설치와 사용 선택을 마쳐야 합니다. 시작 메뉴의 “WorkRail Node 환경 복구”로 돌아올 수 있습니다.')+'\n'+recoveryShortcut,
      buttons: [recoveryText('계속 설정'), recoveryText('창 닫기')], defaultId: 0, cancelId: 0,
    }) === 0) event.preventDefault()
  })
  ipcMain.handle('node-maintenance:command', async (event, ...args: unknown[]) => {
    if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame || event.senderFrame.url !== localUrl) return { ok: false, error: localizeNodeError(nodeManagementError('forbidden')) }
    const [method] = args
    if (args.length === 1 && method === 'ready') {
      rendererReady = true; sendReady()
      return { ok: true, recoveryShortcut, accepted, ready, language: language() }
    }
    if (args.length === 1 && method === 'openRecoveryLocation') { shell.showItemInFolder(recoveryShortcut); return { ok: true } }
    if (!ready || (!accepted && method !== 'getState' && method !== 'recheck' && method !== 'refreshCatalog')) return { ok: false, error: localizeNodeError(nodeManagementError('busy')) }
    if (method === 'removeStandalone') {
      const current = await service.getState()
      const target = current.removal?.target
      if (!target || current.removal?.status !== 'available') return { ok: false, error: localizeNodeError(nodeManagementError('environment-conflict')) }
      const answer = await dialog.showMessageBox(window, {
        type: 'warning', title: recoveryText('기존 Node.js 제거'),
        message: recoveryText('Node.js {0}를 제거하시겠습니까?').replace('{0}',() => target.version),
        detail: target.path+'\n\n'+recoveryText('Node와 npm 사용이 중단됩니다. 프로젝트 작업을 저장하고 실행 중인 Node 작업을 종료해 주세요. 전역 도구와 npm 설정은 필요한 경우 직접 백업하고 재설치해야 합니다. Windows 표준 제거 화면에서 계속하거나 취소할 수 있습니다.'),
        buttons: [recoveryText('취소'), recoveryText('제거 진행')], defaultId: 0, cancelId: 0,
      })
      if (answer.response !== 1) return { ok: false, error: localizeNodeError(nodeManagementError('cancelled')) }
    }
    const result = await dispatchNodeManagement(service, args, true)
    if (result.ok) lastActiveVersion = result.data.activeSource === 'nvm' ? result.data.activeVersion : null
    return result.ok ? {...result, data: localizeNodeState(result.data)} : {...result, error: localizeNodeError(result.error)}
  })
  await window.loadURL(localUrl)
  // The accepted renderer refreshes the catalog and inspects the MSI target.
  // Network and Windows inspection deadlines must not delay the ready handshake.
  ready = true
  window.show()
  sendReady()
}
let lastActiveVersion: string | null = null
if (!app.requestSingleInstanceLock()) app.quit()
else void app.whenReady().then(start).catch(error => {
  dialog.showErrorBox(recoveryText('Node 복구 창 준비 실패'), `${error instanceof Error ? error.message : recoveryText('복구 자산을 확인하지 못했습니다.')}\n${recoveryText('기존 Node 제거는 시작하지 않았습니다.')}`)
  app.quit()
})
