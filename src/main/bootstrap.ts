/// <reference types="electron-vite/node" />
import {updateTarget} from '../shared/updates'
import {setLocale, tr} from '../shared/locale'
import {openLocalePreference,readLocalePreference} from './locale-preference'
import {registerLocaleIpc} from './locale-ipc'
import {parseCaptureLaunch, captureTasks} from './area-capture/launch'
import {registerAreaCapture} from './area-capture/controller'
import {configureTaskbarDetails} from './taskbar-details'
import {createNotificationStore} from './db/notifications'
import {createUpdateNotifications} from './notifications/updates'
import {dueReminders} from '../domain/reminder'
import {reportedVersion} from '../domain/holidays'
import { macLoginStartup } from './macos-login-startup'
import { windowsLoginStartup } from './windows-login-startup'
import { createHelpPerformance } from './help-performance'
import { createHelpWindow } from './help-window'
import { createReleaseWindow } from './release-window'
import { parseInstallExit, createInstallExit } from './install-exit'
import { UpdateCatalog } from './updates/catalog'
import { createPublisherAuthority } from './updates/publisher-authority'
import { createPublisherRuntime } from './updates/publisher-runtime'
import { createUpdateRoutes, type UpdateRoutes } from './updates/transport'
import { createUpdateService, type UpdateService } from './updates/service'
import { createInstallCoordinator, prepareProductionInstaller } from './updates/installer'
import { registerUpdateIpc } from './updates/ipc'
import { loadNodeCatalog } from './node-management/catalog'
import { registerNodeManagementIpc } from './node-management/ipc'
import {createNodeMaintenanceController} from './node-maintenance/controller'
import {createNodeRouting} from './node-management-routing'
import { createEnvironmentCoordinator, environmentSelectionStore } from './node-management/environments'
import { createMacNodeHost, createMacNodeService } from './node-management/mac'
import { windowsWslHost } from './node-management/wsl-host'
import { createWslService, openWslLog } from './node-management/wsl'
import { createNodeManagementService } from './node-management/service'
import { getDownloadProxy } from './node-management/discovery'
import { officialNodeTransport } from './node-management/zip-transport'
import { createWindowsNodeAdapter } from './node-management/windows'
import { appMutationBarrier } from './ipc-core'
import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { SharingNetworkError } from './sharing/transport'
import {createSharingService,type SharingTransport} from './sharing/service'
import {registerPostRailIpc} from './postrail/ipc'
import {registerFileRailIpc} from './filerail/ipc'
import {registerDeviceRailIpc} from './devicerail/ipc'
import {registerSharingIpc} from './sharing/ipc'
import type {ProtectedSecrets} from './sharing/secrets'
import {createReminderSnapshotReader} from './db/repository'
import {createReminderStore} from './db/reminders'
import {createReminderEngine,type ReminderSender} from './reminders/engine'
import {createNativeReminderSender} from './reminders/native'
import {registerReminderIpc} from './reminders/ipc'
import { app, Menu, dialog, net, powerMonitor, safeStorage, shell } from 'electron'
import icon from '../../resources/icon.png?asset'
import windowsIcon from '../../resources/icon.ico?asset'
import { startupRecorder, rendererStartupProbe, observeStartupRequests } from './startup'
import { mkdirSync } from 'node:fs'
import { join,dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { initializeStorage, type StorageState } from './db/lifecycle'
import { profileDirectory } from './profile'
import { createWindow } from './window'
import { registerTimelineIpc } from './ipc'
import { registerWindowIpc } from './window-ipc'
import { TermRailSshService } from './termrail/ssh-service'
import { registerTermRailSshIpc } from './termrail/ssh-ipc'
import { TermRailStartupFiles } from './termrail/startup-files'
import { isTrustedSender, resolveRendererUrl } from './ipc-core'
import { createAbout } from './about'
import { installCloseGuard, type CloseChoice } from './close'
import { createTray, updateSharingTray, updateRecordingTray } from './tray'
import { toPublicError } from './errors'
import type { Result } from '../shared/types'
declare const __WORKRAIL_SHELL_ICON_NAME__: string
const desktopIcon = process.platform === 'win32' ? windowsIcon : icon

export interface BootstrapOptions {
  preferredLanguages?: readonly string[]
  developmentMember?: boolean
  createUpdates?: typeof createUpdateService
  sharingTransport?: Partial<SharingTransport>
  sharingSecrets?: (profile:string)=>Promise<ProtectedSecrets>
  sharingClock?: ()=>number
  changeSender?: ReminderSender
  reminderSender?: ReminderSender
  reminderClock?: ()=>Date
  profileDir?: string
  rendererUrl?: string
  preloadPath?: string
  notifyBlocked?: (storage: StorageState) => void
  afterDispatch?: (
    method: string,
    result: Result<unknown>,
  ) => Result<unknown> | Promise<Result<unknown>>
  createTray?: typeof createTray
  notifyTrayFailure?: () => void
  confirmClose?: () => Promise<boolean>
  chooseClose?: (canHide: boolean) => Promise<CloseChoice>
}
export async function bootstrap(options: BootstrapOptions = {}) {
  const installRequest = parseInstallExit(process.argv, process.execPath)
  if (installRequest === 'invalid') { app.exit(2); return null }
  const initialCapture = parseCaptureLaunch(process.argv)
  let pendingCapture = initialCapture
  let capture: ReturnType<typeof registerAreaCapture> | undefined
  const autoStart = process.argv.includes('--planrail-autostart')
  const profile = options.profileDir ?? profileDirectory(app.getPath('appData'))
  try {
    if (installRequest === 'none') mkdirSync(profile, { recursive: true })
    app.setName('WorkRail')
    app.setPath('userData', profile)
  } catch (error) {
    // The profile can fail before Electron exposes the full OS language list.
    const languages=options.preferredLanguages ?? [Intl.DateTimeFormat().resolvedOptions().locale]
    setLocale(readLocalePreference(profile,languages).locale)
    const blocked: StorageState = {
      state: 'blocked',
      error: toPublicError(error),
    }
    if (options.notifyBlocked) options.notifyBlocked(blocked)
    else
      dialog.showErrorBox(
        tr('앱 데이터 폴더를 준비하지 못했습니다'),
        `${blocked.error.message}\n${tr('기존 파일은 보존합니다. 경로를 확인하고 앱을 다시 실행해 주세요.')}\n${profile}`,
      )
    app.exit(1)
    return null
  }
  if (!app.requestSingleInstanceLock({planrailInstallTarget:installRequest === 'valid' ? process.execPath : null,planrailAutoStart:autoStart,workrailCapture:initialCapture ?? null})) {
    app.quit()
    return null
  }
  // A cold request helper must never initialize services, SQLite, or a window.
  if (installRequest === 'valid') { app.exit(0); return null }
  const installExit = createInstallExit(appMutationBarrier)
  let nodeIpc: ReturnType<typeof registerNodeManagementIpc> | undefined
  const nodeFetch: Parameters<typeof loadNodeCatalog>[0] = (url, init) => net.fetch(url, init)
  const wsl = windowsWslHost()
  const mac = createMacNodeHost()
  const nodeManagement = createEnvironmentCoordinator({
    platform: process.platform, arch: process.arch, store: environmentSelectionStore(profile),
    discover: process.platform === 'darwin' ? mac.discover : async () => [{ id: 'windows', label: 'Windows', kind: 'windows', running: true }, ...await wsl.discover()],
    start: wsl.start, opener: shell,
    createWindows: (changed, history) => createNodeManagementService({
      platform: process.platform, arch: process.arch,
      windows: createWindowsNodeAdapter(globalThis.fetch, officialNodeTransport), loadCatalog: async manager => loadNodeCatalog(await officialNodeTransport(getDownloadProxy(manager))),
      changed, history, barrier: appMutationBarrier,
    }),
    createMac: (environment, changed, history) => createMacNodeService({
      environment, host: mac, loadCatalog: () => loadNodeCatalog(nodeFetch, 'mac-arm64'), changed, history, barrier: appMutationBarrier,
    }),
    createWsl: (environment, changed, history) => createWslService({
      environment, runner: wsl, openLog: () => openWslLog(profile), loadCatalog: linuxArch => loadNodeCatalog(nodeFetch, { linuxArch }),
      changed, history, barrier: appMutationBarrier,
    }),
    changed: state => nodeIpc?.changed(state), barrier: appMutationBarrier,
  })
  const nodeMaintenance=createNodeMaintenanceController({runtimeDirectory:dirname(process.execPath),buildDirectory:dirname(__dirname),maintenanceRoot:join(app.getPath('appData'),'WorkRail','node-maintenance'),version:app.isPackaged?app.getVersion():await readFile(join(app.getAppPath(),'package.json'),'utf8').then(value=>String(JSON.parse(value).version)).catch(()=>''),changed:()=>{void nodeManagement.getState().then(state=>nodeIpc?.changed(state)).catch(()=>{})}})
  const nodeRouting=createNodeRouting(nodeManagement,{required:!app.isPackaged,isActive:()=>nodeMaintenance.isActive(),open:()=>nodeMaintenance.open(),getState:nodeMaintenance.getState})
  function nodeOperationPreventsExit() {
    if (!nodeManagement.isBusy() && !nodeMaintenance.getState().busy) return false
    dialog.showErrorBox(tr('Node 작업 진행 중'), tr('Node 작업이 완료된 뒤 WorkRail 종료 또는 업데이트를 다시 시도해 주세요.'))
    return true
  }
  let installPending = false, pendingShow = false, installExitFailed = false
  let freezeInputs = () => {}
  let showExisting = () => { pendingShow = true }
  app.on('second-instance', (_event, argv, _cwd, data) => {
    // Chromium reorders switches before positional arguments in second-instance.
    // Transport the already validated separate CLI target through Electron's data.
    const launchData = data as {planrailInstallTarget?:unknown;planrailAutoStart?:unknown;workrailCapture?:unknown} | undefined
    const request = typeof launchData?.planrailInstallTarget === 'string'
      ? parseInstallExit(['--planrail-install-exit','--planrail-install-target',launchData.planrailInstallTarget], process.execPath)
      : parseInstallExit(argv, process.execPath)
    if (request === 'valid') {
      requestInstallExit()
    } else if (request === 'none' && launchData?.planrailAutoStart !== true && !argv.includes('--planrail-autostart')) {
      const forwarded = launchData?.workrailCapture
      const action = forwarded === 'record' || forwarded === 'screenshot' ? forwarded : parseCaptureLaunch(argv)
      if (action && !installPending) {
        if (capture) capture.dispatch(action)
        else pendingCapture ??= action
      } else if (!action) showExisting()
    }
  })
  function requestInstallExit() {
    if (nodeOperationPreventsExit()) return
    installPending = true; installExitFailed = false
    freezeInputs()
    void installExit.request().catch(() => {
      installExitFailed = true
      showExisting()
      dialog.showErrorBox(tr('설치를 위한 종료를 완료하지 못했습니다'), tr('저장소 정리가 완료되지 않아 설치를 중단했습니다. 데이터 보호를 위해 편집은 차단합니다. 트레이 메뉴에서 완전 종료를 다시 시도한 뒤 설치 프로그램을 실행해 주세요.'))
    })
  }
  const startup = startupRecorder(profile, app.getVersion())
  startup.mark('bootstrap')
  await app.whenReady()
  startup.mark('app-ready')
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]))
  }
  if (installPending) { app.exit(0); return null }
  if (process.platform === 'win32') app.setAppUserModelId('com.kdydesign.simpletimeline')
  const language = openLocalePreference(profile, options.preferredLanguages ?? app.getPreferredSystemLanguages())
  setLocale(language.read().locale)
  const storage = await initializeStorage(profile)
  startup.mark('storage-' + storage.state)
  if (installPending) { if (storage.state === 'ready' && storage.db.open) storage.db.close(); app.exit(0); return null }
  const rendererUrl =
    options.rendererUrl ??
    resolveRendererUrl(
      pathToFileURL(join(__dirname, '../renderer/index.html')).href,
      {
        packaged: app.isPackaged,
        development: process.env.NODE_ENV === 'development',
        devUrl: process.env.ELECTRON_RENDERER_URL,
      },
    )
  let stopRequestObservation = () => {}
  const window = createWindow(
    options.preloadPath ?? join(__dirname, '../preload/index.cjs'),
    rendererUrl,
    () => startup.mark('window-shown'),
    desktopIcon,
    { hidden: (pendingCapture !== undefined || autoStart || (process.platform === 'darwin' && app.isPackaged && app.getLoginItemSettings().wasOpenedAtLogin)) && storage.state === 'ready' && !pendingShow, mark: startup.mark, observeRequests: w => { stopRequestObservation = observeStartupRequests(w, startup) } },
  )
  function refreshCaptureTasks() {
    if (process.platform === 'win32' && app.isPackaged) app.setUserTasks(captureTasks(process.execPath,process.resourcesPath))
  }
  const unregisterLocale = registerLocaleIpc(window, rendererUrl, language, () => installPending || appMutationBarrier.blocked(),
    () => { refreshCaptureTasks(); nodeMaintenance.updateLocale(); if (tray) updateSharingTray(tray, sharing?.getState()) })
  const fileRailIpc = registerFileRailIpc(window, rendererUrl, profile, () => installPending || appMutationBarrier.blocked())
  const postRailIpc = registerPostRailIpc(window, rendererUrl, profile, () => installPending || appMutationBarrier.blocked())
  const termRailSsh = new TermRailSshService(join(profile, 'termrail-known-hosts.json'))
  const termRailIpc = registerTermRailSshIpc(termRailSsh,
    (event, method) => isTrustedSender(event, window, rendererUrl) &&
      (method === 'read' || method === 'close' || method === 'finishStartup' || (!installPending && !appMutationBarrier.blocked())),
    new TermRailStartupFiles(profile, safeStorage),
    async () => {
      const choice = await dialog.showOpenDialog(window, {title: tr('시작 파일 가져오기'), properties: ['openFile']})
      return choice.canceled ? undefined : choice.filePaths[0]
    },
  )
  // A new renderer cannot own sessions opened by the previous document.
  window.webContents.on('render-process-gone', fileRailIpc.resetDocument)
  window.webContents.on('destroyed', fileRailIpc.resetDocument)
  window.webContents.on('render-process-gone', termRailIpc.disposeSessions)
  window.webContents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) {
      fileRailIpc.resetDocument()
      termRailIpc.disposeSessions()
    }
  })
  nodeIpc = registerNodeManagementIpc(window, rendererUrl, nodeManagement,nodeRouting)
  configureTaskbarDetails(window,{platform:process.platform,packaged:app.isPackaged,exePath:process.execPath,shellIconName:__WORKRAIL_SHELL_ICON_NAME__})
  let help:ReturnType<typeof createHelpWindow>|undefined
  freezeInputs = () => { window.setEnabled(false); window.hide();help?.hideWithMain();releases.hideWithMain() }
  let exiting = false, shutdownComplete = false, finishingShutdown = false
  let tray: ReturnType<typeof createTray> | undefined
  const stopRecording = () => capture?.dispatch('record')
  if (storage.state === 'ready') {
    capture = registerAreaCapture({window, url:rendererUrl, profile,
      onState:state => {if (tray) updateRecordingTray(tray,state.phase === 'recording' ? stopRecording : undefined)},
      blocked:()=>exiting || installPending || appMutationBarrier.blocked()})
    refreshCaptureTasks()
  }
  const notificationPolicy=storage.state==='ready'?createNotificationStore(storage.db):undefined
  const localReminderStore=storage.state==='ready'?createReminderStore(storage.db):undefined
  const nativeReminders = createNativeReminderSender(icon)
  const deviceRailIpc = registerDeviceRailIpc(window, rendererUrl, profile, () => installPending || appMutationBarrier.blocked(), {
    muted: () => appMutationBarrier.blocked() || (notificationPolicy?.state().muted ?? true),
    send: options.reminderSender ?? nativeReminders.send,
    open: () => { if (!exiting && !appMutationBarrier.blocked()) show() },
  }, new TermRailStartupFiles(profile,safeStorage,'devicerail-startup'))
  window.webContents.on('render-process-gone',deviceRailIpc.resetDocument)
  window.webContents.on('did-start-navigation',details => {
    if (details.isMainFrame && !details.isSameDocument) deviceRailIpc.resetDocument()
  })
  let evaluateReminders = () => {}
  let updates:UpdateService|undefined,updateRoutes:UpdateRoutes|undefined,uiReady=false
  let publisher:ReturnType<typeof createPublisherRuntime>|undefined
  const refreshUpdates=()=>{if(!exiting)void publisher?.refresh().catch(()=>{})}
  const updateNotifications=notificationPolicy?createUpdateNotifications({store:notificationPolicy,send:options.changeSender??nativeReminders.send,open:()=>{if(exiting||appMutationBarrier.blocked())return;show();void updates?.requestOpen()},changed:()=>{if(updates)updatesIpc.changed(updates.getState())}}):undefined
  let sharingIpc:ReturnType<typeof registerSharingIpc>|undefined
  let runningVersion=app.isPackaged?reportedVersion(app.getVersion())??undefined:undefined
  if(!app.isPackaged){try{runningVersion=reportedVersion(JSON.parse(await readFile(join(app.getAppPath(),'package.json'),'utf8')).version+'-dev')??undefined}catch{/* Unavailable development metadata must not report Electron's version. */}}
  const sharing=storage.state==='ready'?createSharingService({storage,profile,appVersion:runningVersion,mutationsBlocked:()=>appMutationBarrier.blocked(),roleSwitchBlocked:()=>{const state=updates?.getState();return !!(state?.host?.importing||state?.phase==='installing'||state?.editingBlocked)},beforeRoleSwitch:async()=>{
    const state=updates?.getState()
    if(state?.host?.importing||state?.phase==='installing'||state?.editingBlocked)throw new Error('공유 역할을 변경하기 전에 업데이트 작업을 마쳐 주세요.')
    await updates?.setSharing({role:'personal',connected:false,revoked:true})
    await updates?.cancel()
    // Withdrawal is a durable prerequisite, even during recovery before the UI service exists.
    await withdrawLegacy()
  },roleChanged:()=>{evaluateReminders();refreshUpdates()},updateChanged:refreshUpdates,
    publisherGrant:async deviceId=>{
      if(!publisher)throw new SharingNetworkError('UNAVAILABLE',503)
      return publisher.grantFor(deviceId)
    },
    onPublisherGrant:async(grant,current)=>{await publisher?.accept(grant,current)},
    updates:async(req,res,authenticate)=>{
      const authorize=()=>{
        if(!publisher?.legacyAllowed())throw new SharingNetworkError('UNAVAILABLE',503)
        return authenticate()
      }
      if(!updateRoutes)throw new SharingNetworkError('UNAVAILABLE',503)
      await updateRoutes(req,res,authorize)
    },transport:options.sharingTransport,secrets:options.sharingSecrets,clock:options.sharingClock,reminderClock:options.reminderClock,changeSender:options.changeSender??nativeReminders.send,onChangeClick:show,changed:state=>{sharingIpc?.changed(state);if(tray)updateSharingTray(tray,state)}}):undefined
  sharingIpc=registerSharingIpc(window,rendererUrl,sharing,()=>evaluateReminders())
  const updatesIpc=registerUpdateIpc(window,rendererUrl,()=>updates)
  const localAppData=process.platform==='win32' ? process.env.LOCALAPPDATA??join(homedir(),'AppData','Local') : undefined
  const updateRoot=options.profileDir||!localAppData?join(profile,'updates'):join(localAppData,'Planrail','updates')
  const catalogs=new Map<string|undefined,Promise<UpdateCatalog>>()
  function catalog(scope?:string):Promise<UpdateCatalog>{
    if(scope!==undefined&&!/^[a-f0-9]{64}$/.test(scope))return Promise.reject(new Error('Invalid update catalog scope'))
    const existing=catalogs.get(scope)
    if(existing)return existing
    const opening=(async()=>{
      if(!sharing)throw Error('Sharing unavailable')
      const metadata=JSON.parse(await readFile(join(app.getAppPath(),'package.json'),'utf8'))
      const result=await UpdateCatalog.open({root:scope?join(updateRoot,'publisher',scope):updateRoot,hostId:sharing.getUpdateHostId(),hostVersion:app.getVersion(),hostSourceSha:metadata.sourceSha})
      if(!scope)updateRoutes=createUpdateRoutes(result)
      return result
    })().catch(error=>{catalogs.delete(scope);throw error})
    catalogs.set(scope,opening)
    return opening
  }
  async function withdrawLegacy(){
    if(!catalogs.has(undefined)){
      try{await stat(join(updateRoot,'catalog.json'))}
      catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return;throw error}
    }
    const legacy=await catalog()
    // Queue behind any publication already hashing its files when the host was disabled.
    await legacy.withdraw(true)
  }
  if(sharing){
    const vault=options.sharingSecrets
    publisher=createPublisherRuntime({
      sharing,catalog,withdrawLegacy,authority:createPublisherAuthority({profile,secrets:vault?()=>vault(profile):undefined}),
      apply:async context=>{await updates?.setSharing(context)}
    })
  }
  const coordinator=createInstallCoordinator({barrier:appMutationBarrier,prepare:prepareProductionInstaller,
    freezeRenderer:()=>nodeOperationPreventsExit()?Promise.resolve(false):updatesIpc.guard.freeze(),releaseRenderer:()=>updatesIpc.guard.release(),
    record:async(input,files)=>{if(!updates)throw Error('Updates unavailable');await updates.recordAttempt(input,files)},
    shutdown:async()=>{await stopServices();await finishShutdown();exiting=true;shutdownComplete=true},
  })
  // Rehash/catalog I/O never delays window creation, initial snapshot, or sharing startup.
  if(storage.state==='ready')void (options.createUpdates??createUpdateService)({target:updateTarget(process.platform,process.arch),notifications:updateNotifications,root:join(updateRoot,'member'),version:app.getVersion(),catalog,
    onSetPublisher:async id=>{
      if(!publisher)throw Error('배포 설정을 사용할 수 없습니다.')
      await publisher.select(id)
    },
    updaterCacheRoot:localAppData ? (options.developmentMember?join(profile,'updates','updater-cache'):join(localAppData,'simple-timeline-updater')) : undefined,editingBlocked:()=>appMutationBarrier.blocked(),
    chooseBundle:async()=>{const choice=await dialog.showOpenDialog(window,{title:tr('업데이트 ZIP 등록'),properties:['openFile'],filters:[{name:'Planrail update ZIP',extensions:['zip']}]});return choice.canceled?undefined:choice.filePaths[0]},
    install:async input=>{if(options.developmentMember)throw Error('개발용 멤버에서는 앱 업데이트를 설치할 수 없습니다.');if(nodeOperationPreventsExit())throw Error('Node 작업이 진행 중입니다.');return coordinator.install(input)},changed:state=>updatesIpc.changed(state),
  }).then(async service=>{
    if(exiting||window.isDestroyed()){await service.dispose();return}
    updates=service
    refreshUpdates();updatesIpc.changed(service.getState())
    if(uiReady)await service.confirmHealthyStartup()
  }).catch(()=>{/* Storage initialization failure is exposed by unavailable update IPC; existing app data remains usable. */})
  void sharing?.start()
  help=createHelpWindow({performance:createHelpPerformance(profile,app.getVersion()),mainWindow:window,url:new URL('help.html',rendererUrl).href,preload:join(__dirname,'../preload/help.cjs'),role:()=>sharing?.getState().role??'personal',version:runningVersion,icon:desktopIcon,
    onError:()=>{show();dialog.showErrorBox(tr('도움말을 열지 못했습니다'),tr('주 창은 계속 사용할 수 있습니다. 물음표 버튼을 눌러 도움말을 다시 열어 주세요.'))},
  })
  const releases=createReleaseWindow({mainWindow:window,url:new URL('release-notes.html',rendererUrl).href,preload:join(__dirname,'../preload/release-notes.cjs'),version:runningVersion??'',icon:desktopIcon,onError:()=>{show();dialog.showErrorBox(tr('릴리즈노트를 열지 못했습니다'),tr('주 창은 계속 사용할 수 있습니다. 릴리즈노트 버튼을 눌러 다시 열어 주세요.'))}})
  const unregisterWindow = registerWindowIpc(window, rendererUrl,section=>{if(!exiting&&!installPending)help?.open(section)},()=>{if(!exiting&&!installPending)releases.open()},runningVersion)
  const unregister = registerTimelineIpc(
    window,
    storage.state==='ready'&&sharing?{...storage,repository:sharing.repository}:storage,
    rendererUrl,
    async (method, result) => {
      if(result.ok && !method.startsWith('get')){sharing?.notifyLocalMutation();evaluateReminders()}
      const response = options.afterDispatch ? await options.afterDispatch(method, result) : result
      if (method === 'getSnapshot' && response.ok) startup.mark('snapshot-served')
      return response
    },
  )
  window.webContents.once('did-finish-load', () => {
    startup.mark('renderer-loaded')
    void window.webContents.executeJavaScript(rendererStartupProbe)
      .then(timing => startup.renderer(timing)).catch(() => {}).finally(() => stopRequestObservation())
    // A fixed trusted renderer probe observes the ready UI without expanding the preload API.
    void window.webContents.executeJavaScript(`new Promise(resolve => {
      const deadline = performance.now() + 60000;
      const check = () => {
        if (document.documentElement.dataset.timelinePhase === 'ready') resolve(true);
        else if (performance.now() >= deadline) resolve(false);
        else setTimeout(check, 20);
      }; check();
    })`).then(ready => {
      if (!ready) return
      startup.mark('ui-ready')
      uiReady = true
      capture?.prepare()
      const idleHelp = setTimeout(() => {
        try { help?.prepare() } catch { /* Explicit help opening can retry after a failed prewarm. */ }
      }, 1000)
      idleHelp.unref()
      if (storage.state === 'ready') void updates?.confirmHealthyStartup()
    }).catch(() => {})
  })
  if (storage.state === 'blocked') {
    if (options.notifyBlocked) options.notifyBlocked(storage)
    else
      dialog.showErrorBox(
        tr('저장소를 열 수 없습니다'),
        `${storage.error.message}\n${tr('원본을 보존합니다.')}\n${join(profile, 'data', 'timeline.sqlite3')}`,
      )
  }
  function show() {
    if (window.isDestroyed() || (installPending && !installExitFailed)) return
    if (window.isMinimized()) window.restore()
    window.show()
    help?.restoreWithMain();releases.restoreWithMain()
    window.focus()
  }
  let reminderIpc: ReturnType<typeof registerReminderIpc> | undefined
  const readLocalReminders = storage.state === 'ready' ? createReminderSnapshotReader(storage.db) : undefined
  const reminderEngine = readLocalReminders ? createReminderEngine({
    generation:()=>notificationPolicy!.state().generation,muted:()=>notificationPolicy!.state().muted,store:localReminderStore!,snapshot:readLocalReminders,clock:options.reminderClock,
    send:options.reminderSender ?? nativeReminders.send,
    onClick:id=>{if(appMutationBarrier.blocked())return;show();reminderIpc?.open(id)},onChange:()=>reminderIpc?.changed(),
  }) : undefined
  const sharedReminderEngine=sharing?createReminderEngine({generation:()=>notificationPolicy!.state().generation,muted:()=>{const p=notificationPolicy!.state();return p.muted||p.sharedResume},store:sharing.memberReminderStore,snapshot:sharing.memberSnapshot,clock:options.reminderClock,
    beforeSchedule:()=>sharing.authorizeReminder(),send:options.reminderSender??nativeReminders.send,
    onClick:id=>{if(appMutationBarrier.blocked())return;show();reminderIpc?.open(id)},onChange:()=>reminderIpc?.changed(),
  }):undefined
  const reminderIssues=()=>{
    const local=reminderEngine?.issues()??{failed:0,unknown:0,storageError:true},shared=sharedReminderEngine?.issues()
    return {muted:notificationPolicy?.state().muted??null,failed:local.failed+(shared?.failed??0),unknown:local.unknown+(shared?.unknown??0),storageError:local.storageError||!!shared?.storageError}
  }
  reminderIpc=registerReminderIpc(window,rendererUrl,reminderIssues,async()=>{await Promise.all([reminderEngine?.evaluate(true),sharedReminderEngine?.evaluate(true)])})
  evaluateReminders=()=>{if(appMutationBarrier.blocked())return;void reminderEngine?.evaluate();void sharedReminderEngine?.evaluate()}
  const reminderTimer=setInterval(evaluateReminders,30000)
  const resume=()=>{
    deviceRailIpc.resume()
    if(appMutationBarrier.blocked())return
    void reminderEngine?.evaluate()
    void publisher?.resume().catch(()=>{})
    void sharing?.resume().then(()=>sharedReminderEngine?.evaluate())
  }
  const suspend=()=>{
    deviceRailIpc.suspend()
    void publisher?.suspend().catch(()=>{})
    if(!appMutationBarrier.blocked())void sharing?.suspend()
  }
  powerMonitor.on('resume',resume)
  powerMonitor.on('suspend',suspend)
  evaluateReminders()
  let shutdown:Promise<void>|undefined
  const stopServices=()=>{
    if(!shutdown){
      clearInterval(reminderTimer)
      deviceRailIpc.shutdown()
      updateNotifications?.dispose()
      shutdown=Promise.all([capture?.shutdown(),fileRailIpc.shutdown(),postRailIpc.shutdown(),reminderEngine?.dispose(),sharedReminderEngine?.dispose(),publisher?.dispose(),sharing?.dispose()]).then(()=>{})
    }
    return shutdown
  }
  const showAbout = createAbout(icon)
  const openSharingSettings=()=>{show();sharing?.requestSettings()}
  const requestQuit = () => {
    if (installPending) { if (installExitFailed) requestInstallExit(); return }
    if (exiting) return
    show()
    if (nodeOperationPreventsExit()) return
    requestClose()
  }
  try {
    tray = (options.createTray ?? createTray)(desktopIcon, show, requestQuit, showAbout, openSharingSettings, sharing?.getState(), (process.platform === 'darwin' ? macLoginStartup(app) : windowsLoginStartup(app.isPackaged)), error => { show(); dialog.showErrorBox(process.platform === 'darwin' ? tr('로그인 시 자동 실행을 변경하지 못했습니다') : tr('Windows 시작 설정을 변경하지 못했습니다'), String(error)) }, {read:()=>{if(!notificationPolicy)throw Error(tr('저장소를 사용할 수 없습니다'));return notificationPolicy.state().muted},set:muted=>{if(!notificationPolicy||storage.state!=='ready'||appMutationBarrier.blocked())throw Error(tr('지금 알림 설정을 변경할 수 없습니다'));const result=notificationPolicy.setMuted(muted,()=>localReminderStore!.suppress(readLocalReminders!().schedules.flatMap(s=>dueReminders(s,(options.reminderClock??(()=>new Date()))()))));reminderIpc?.changed();evaluateReminders();if(!muted){void sharing?.sync().catch(()=>{});void updates?.check(true)}return result.muted},error:error=>{show();dialog.showErrorBox(tr('알림 설정을 변경하지 못했습니다'),String(error))}})
  } catch {
    show()
    if (options.notifyTrayFailure) options.notifyTrayFailure()
    else dialog.showErrorBox(tr('트레이를 만들지 못했습니다'), tr('창 닫기로 앱을 종료할 수 있습니다. 저장하지 않은 입력은 완전 종료 시 폐기됩니다.'))
  }
  const requestClose = installCloseGuard(
    window,
    options.confirmClose ??
      (async () => {
        dialog.showErrorBox(tr('종료 준비를 확인하지 못했습니다'), tr('진행 중인 저장 상태를 확인할 수 없습니다. 잠시 후 다시 종료해 주세요.'))
        return false
      }),
    {
      allowClose:()=>shutdownComplete,
      hide: tray ? () => {window.hide();help?.hideWithMain();releases.hideWithMain()} : undefined,
      chooseClose: tray ? undefined : () => options.chooseClose ? options.chooseClose(!!tray) : (async () => {
        const choices: CloseChoice[] = ['quit', 'cancel']
        const result = await dialog.showMessageBox(window, {
          type: 'question', title: tr('WorkRail 닫기'), message: tr('어떻게 닫을까요?'),
          detail: tr('트레이에서는 일정 알림과 편집 중인 입력이 유지됩니다. 완전히 종료하면 일정 알림이 제공되지 않습니다.') + (tray ? '' : '\n' + tr('트레이를 사용할 수 없습니다.')),
          buttons: [tr('완전 종료'), tr('취소')],
          defaultId: choices.length - 1, cancelId: choices.length - 1, noLink: true,
        })
        return choices[result.response] ?? 'cancel'
      })(),
      onQuitRequested: postRailIpc.stopDispatch,
      beforeClose: async () => { await Promise.all([postRailIpc.shutdown(),appMutationBarrier.freezeForShutdown()]);await updates?.dispose();await stopServices();exiting = true;help?.dispose();releases.dispose() },
      afterClose: () => app.quit(),
    },
  )
  window.webContents.on('before-input-event', (event) => { if (installPending) event.preventDefault() })
  if (process.platform === 'darwin') app.on('activate', () => { if (!exiting) show() })
  showExisting = show
  if (pendingShow) show()
  if (pendingCapture && !installPending) capture?.dispatch(pendingCapture)
  pendingCapture = undefined
  app.on('before-quit', event => {
    if (exiting) return
    event.preventDefault()
    requestQuit()
  })
  app.on('window-all-closed', () => { if (exiting) app.quit() })
  async function finishShutdown(){
    unregisterLocale()
    fileRailIpc.dispose()
    deviceRailIpc.dispose()
    postRailIpc.dispose()
    termRailIpc.unregister()
    help?.dispose();releases.dispose()
    powerMonitor.removeListener('resume',resume);powerMonitor.removeListener('suspend',suspend)
    nativeReminders.dispose()
    if(storage.state==='ready'&&storage.db.open)storage.db.close()
    nodeIpc?.dispose();reminderIpc?.dispose();sharingIpc?.dispose();if(tray&&!tray.isDestroyed())tray.destroy();unregister()
  }
  app.on('will-quit', event => {
    if(shutdownComplete)return
    event.preventDefault()
    if(finishingShutdown)return
    finishingShutdown=true
    void stopServices().then(finishShutdown).then(()=>{shutdownComplete=true;updatesIpc.dispose();unregisterWindow();app.quit()}).catch(()=>{
      finishingShutdown=false
      dialog.showErrorBox(tr('앱 종료를 완료하지 못했습니다'),tr('저장소 정리가 완료되지 않아 업데이트 설치를 중단했습니다. 앱을 다시 종료한 뒤 실행해 주세요.'))
    })
  })
  installExit.ready(async () => {
    // Main blocks new IPC writes synchronously; the renderer is disabled without
    // consulting its dirty guard. Accepted writes drain before services and DB.
    exiting = true
    window.setEnabled(false)
    window.hide()
    await Promise.all([postRailIpc.shutdown(), updates?.dispose()])
    await stopServices()
    await finishShutdown()
    updatesIpc.dispose(); unregisterWindow()
    shutdownComplete = true
    window.destroy()
    app.quit()
  })
  return { window, storage, profile, sharing, desktop: { show, requestQuit, showAbout, openSharingSettings } }
}
