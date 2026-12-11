import {app} from 'electron'
import {mkdirSync} from 'node:fs'
import type {CaptureAction} from '../shared/area-capture'
import {parseCaptureLaunch} from './area-capture/launch'
import {parseInstallExit} from './install-exit'

type SecondLaunch = CaptureAction | 'show' | 'install'
export type DesktopLaunch =
  | {state:'blocked'; profile:string; error:unknown}
  | {
      state:'primary'
      profile:string
      autoStart:boolean
      initialCapture?:CaptureAction
      onSecondLaunch(handle:(action:SecondLaunch)=>void):void
    }

function secondLaunch(argv:string[], data:unknown): SecondLaunch | undefined {
  const launch = data as {planrailInstallTarget?:unknown; planrailAutoStart?:unknown; workrailCapture?:unknown} | null
  // Chromium may reorder switches before positional arguments. Revalidate the forwarded target.
  const request = typeof launch?.planrailInstallTarget === 'string'
    ? parseInstallExit(['--planrail-install-exit','--planrail-install-target',launch.planrailInstallTarget],process.execPath)
    : parseInstallExit(argv,process.execPath)
  if (request === 'valid') return 'install'
  if (request === 'invalid' || launch?.planrailAutoStart === true || argv.includes('--planrail-autostart')) return
  const capture = launch?.workrailCapture
  return capture === 'record' || capture === 'screenshot' ? capture : (parseCaptureLaunch(argv) ?? 'show')
}

/** Forward a secondary launch before loading the desktop service graph. */
export function claimDesktopInstance(profile:string): DesktopLaunch | undefined {
  const install = parseInstallExit(process.argv,process.execPath)
  if (install === 'invalid') { app.exit(2); return }
  const autoStart = process.argv.includes('--planrail-autostart')
  const initialCapture = parseCaptureLaunch(process.argv)
  try {
    if (install === 'none') mkdirSync(profile,{recursive:true})
    app.setName('WorkRail')
    app.setPath('userData',profile)
  } catch (error) {
    return {state:'blocked',profile,error}
  }
  if (!app.requestSingleInstanceLock({
    planrailInstallTarget:install === 'valid' ? process.execPath : null,
    planrailAutoStart:autoStart, workrailCapture:initialCapture ?? null,
  })) { app.quit(); return }
  if (install === 'valid') { app.exit(0); return }

  const pending:SecondLaunch[] = []
  let receive = (action:SecondLaunch) => { pending.push(action) }
  app.on('second-instance', (_event, argv, _cwd, data) => {
    const action = secondLaunch(argv,data)
    if (action) receive(action)
  })
  return {state:'primary',profile,autoStart,initialCapture,onSecondLaunch(handle) {
    receive = handle
    pending.splice(0).forEach(handle)
  }}
}
