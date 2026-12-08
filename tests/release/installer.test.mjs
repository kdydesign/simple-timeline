import {releaseNotes} from '../../src/shared/release-content.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { shellIconName } from '../../scripts/release/shell-icon-name.mjs'
const require=createRequire(import.meta.url)
const {load}=require('js-yaml')
test('per-user assisted installer exposes checked launch without deleting data',()=>{
  const c=load(readFileSync('electron-builder.yml','utf8'))
  assert.equal(c.nsis.oneClick,false)
  assert.equal(c.nsis.runAfterFinish,true)
  assert.equal(c.nsis.perMachine,false)
  assert.equal(c.nsis.allowElevation,false)
  assert.equal(c.nsis.deleteAppDataOnUninstall,false)
  assert.equal(c.win.requestedExecutionLevel,'asInvoker')
})
test('installer configuration conforms to the installed builder schema',async()=>{
  const {validateConfiguration}=require('app-builder-lib/out/util/config/config.js')
  await validateConfiguration(load(readFileSync('electron-builder.yml','utf8')),{add(){}})
})
test('window, tray, title bar, installer and Windows shell use the same icon set',async()=>{
  const c=load(readFileSync('electron-builder.yml','utf8'))
  assert.equal(c.win.icon,'resources/icon.ico')
  assert.ok(c.files.includes('resources/icon.png'), 'package the window icon referenced by main')
  assert.ok(c.files.includes('resources/icon.ico'), 'package the native Windows icon referenced by main')
  assert.equal(c.nsis.installerIcon,c.win.icon)
  assert.equal(c.nsis.uninstallerIcon,c.win.icon)
  assert.ok(c.win.extraResources.some(r=>r.from===c.win.icon && r.to==='${env.ST_SHELL_ICON_NAME}'))
  const ico=readFileSync(c.win.icon)
  assert.equal(shellIconName,`WorkRail-${createHash('sha256').update(ico).digest('hex')}.ico`)
  const {default:config}=await import('../../electron.vite.config.mts')
  assert.equal(JSON.parse(config.main.define.__WORKRAIL_SHELL_ICON_NAME__),shellIconName)
  assert.equal(ico.readUInt16LE(2),1)
  assert.equal(ico.readUInt16LE(4),9)
  const sizes=Array.from({length:ico.readUInt16LE(4)},(_,i)=>ico[6+i*16]||256)
  assert.deepEqual(sizes.sort((a,b)=>a-b),[16,20,24,32,40,48,64,128,256])
  const bootstrap=readFileSync('src/main/bootstrap.ts','utf8')
  assert.match(bootstrap,/import windowsIcon from '..\/..\/resources\/icon.ico\?asset'/)
  assert.match(bootstrap,/const desktopIcon = process.platform === 'win32' \? windowsIcon : icon/)
  assert.match(bootstrap,/createTray\)\(desktopIcon,/)
  const titlebar=readFileSync('src/renderer/components/Titlebar.tsx','utf8')
  assert.match(titlebar,/import brandIcon from '.*\/resources\/icon\.png'/)
  assert.match(titlebar,/<img src=\{brandIcon\}/)
})

test('WorkRail rename preserves installer identity and offers directory selection without elevation',()=>{
 const c=load(readFileSync('electron-builder.yml','utf8'))
 const pkg=JSON.parse(readFileSync('package.json','utf8'))
 assert.equal(c.productName,'WorkRail')
 assert.equal(c.win.executableName,'Planrail')
 assert.equal(c.appId,'com.kdydesign.simpletimeline')
 assert.equal(pkg.name,'simple-timeline')
 assert.equal(pkg.version,releaseNotes[0].version)
 const lock=JSON.parse(readFileSync('package-lock.json','utf8'))
 assert.equal(lock.version,pkg.version)
 assert.equal(lock.packages[''].version,pkg.version)
 assert.equal(c.nsis.include,'scripts/release/installer.nsh')
 assert.notEqual(c.nsis.allowToChangeInstallationDirectory,true)
 assert.equal(c.nsis.packElevateHelper,false)
})
test('manual installer embeds a fail-closed exact identity gate and shared startup lifecycle',()=>{
 const gate=readFileSync('scripts/release/installer.nsh','utf8')
 assert.match(gate,/!macro customCheckAppRunning/)
 assert.match(gate,/BUILD_UNINSTALLER/)
 assert.match(gate,/\$\{Silent\}/)
 assert.match(gate,/\$\{isUpdated\}/)
 assert.match(gate,/PLANRAIL_INSTALL_MANUAL/)
 assert.match(gate,/install-gate\.ps1/)
 assert.match(gate,/SetErrorLevel 2/)
 assert.doesNotMatch(gate,/taskkill|Stop-Process|KILL_PROCESS|nsProcess::Kill/i)
 assert.match(gate,/SetEnvironmentVariableW/)
 assert.match(gate,/Page custom PlanrailStartupPage PlanrailStartupLeave/)
 assert.match(gate,/!macro customInstall/)
 assert.match(gate,/!macro customUnInstall/)
 const helper=readFileSync('resources/windows/install-gate.ps1','utf8')
 for(const token of ['GetProcessTimes','QueryFullProcessImageName','OpenProcessToken','WindowsIdentity','TerminateProcess','WaitForSingleObject','0.8.0','--planrail-install-exit','--planrail-install-target'])assert.ok(helper.includes(token),token)
 assert.doesNotMatch(helper,/taskkill|Stop-Process|ExecutionPolicy|RunAs/i)
 const c=load(readFileSync('electron-builder.yml','utf8'))
 assert.ok(c.win.extraResources.some(r=>r.from==='resources/windows/login-startup.ps1'))
})
test('updater HTTP redaction uses the external runtime registry shared with electron-updater',async()=>{
 const {default:config}=await import('../../electron.vite.config.mts')
 assert.ok(config.main.build.rollupOptions.external?.includes('builder-util-runtime/out/httpExecutor'), 'Bundling this module would create a second redaction registry and leave updater debug logging unprotected')
})

test('Start icon repair runs outside NSIS and preserves the existing app shortcut', () => {
  const script = readFileSync('scripts/release/installer.nsh', 'utf8')
  const repair = script.match(/Function WorkRailRepairStartIcon\r?\n([\s\S]*?)FunctionEnd/)?.[1]
  assert.ok(repair)
  assert.match(repair, /ExecWait.*workrail-repair-start-icon\.exe.*\$newStartMenuLink.*\$appExe/)
  assert.doesNotMatch(repair, /System::Call|SetErrorLevel|Quit|Abort|powershell/i)
  const helper = readFileSync('scripts/release/RepairStartIcon.cs', 'utf8')
  for (const operation of ['System.AppUserModel.ID', 'link.TargetPath', 'link.IconLocation = location', 'link.Save()', 'SHChangeNotify'])
    assert.ok(helper.includes(operation), operation)
  assert.doesNotMatch(helper, /link\.(TargetPath|Description|Arguments)\s*=/)
})

test('registers English as the NSIS fallback and localizes every WorkRail installer message', () => {
  const config = load(readFileSync('electron-builder.yml', 'utf8'))
  assert.deepEqual(config.nsis.installerLanguages, ['en_US', 'ko_KR', 'ja_JP', 'zh_CN'])
  assert.equal(config.nsis.displayLanguageSelector, false)
  const installer = readFileSync(config.nsis.include, 'utf8')
  const translations = installer.match(/!macro customHeader\b([\s\S]*?)!macroend/)?.[1]
  assert.ok(translations, 'the installer and uninstaller share the language resources')
  for (const [, key] of installer.matchAll(/\$\((WorkRail\w+)\)/g)) {
    for (const language of ['ENGLISH', 'KOREAN', 'JAPANESE', 'SIMPCHINESE'])
      assert.ok(translations.includes('LangString ' + key + ' ${LANG_' + language + '}'), key + ' ' + language)
  }
})

test('macOS distribution checks the Developer ID team using an inline codesign requirement for the app and DMG', () => {
  const script = readFileSync('scripts/release/build-macos.mjs', 'utf8')
  // A bare requirement argument is interpreted as a filename by codesign(1).
  assert.match(script, /const requirement = `=anchor apple generic and certificate leaf\[field\.1\.2\.840\.113635\.100\.6\.1\.13\] exists and certificate leaf\[subject\.OU\] = "\$\{team\}"`/)
  assert.match(script, /\['-R', requirement\]\), appPath\]/)
  assert.match(script, /'--strict', '-R', requirement, dmg\]/)
})

test('macOS declares Apple Silicon DMG and ZIP targets, the four localizations, and loopback access', () => {
  const { mac, dmg } = load(readFileSync('electron-builder.yml', 'utf8'))
  assert.deepEqual(mac.target, [{ target: 'dmg', arch: ['arm64'] }, { target: 'zip', arch: ['arm64'] }])
  assert.equal(dmg.writeUpdateInfo, false, 'the Mac LAN feed must refer only to the application ZIP')
  assert.equal(mac.minimumSystemVersion, '13.0')
  assert.deepEqual(mac.extendInfo.CFBundleLocalizations, ['en', 'ko', 'ja', 'zh-Hans'])
  assert.deepEqual(mac.extendInfo.NSAppTransportSecurity, { NSAllowsLocalNetworking: true })
  for (const language of mac.extendInfo.CFBundleLocalizations) {
    assert.match(readFileSync(`resources/macos/locales/${language}.lproj/InfoPlist.strings`, 'utf8'), /"NSLocalNetworkUsageDescription" = ".+";/)
  }
})
