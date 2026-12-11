import {win32} from 'node:path'
import type {Task} from 'electron'
import {tr} from '../../shared/locale'

const switchName = '--workrail-capture='
export function parseCaptureLaunch(args: readonly string[]): 'record' | 'screenshot' | undefined {
  if (args.includes('--planrail-install-exit') || args.includes('--planrail-autostart')) return
  const flags = args.filter(argument => argument.startsWith(switchName))
  if (flags.length !== 1) return
  const action = flags[0].slice(switchName.length)
  if (action === 'record' || action === 'screenshot') return action
}

export function captureTasks(program: string, resources: string): Task[] {
  return (['record', 'screenshot'] as const).map(action => {
    const title = action === 'record' ? tr('영역 녹화') : tr('스크린샷 촬영')
    return {program, arguments: switchName + action, title, description: title,
      iconPath: win32.join(resources, 'capture-' + action + '.ico'), iconIndex: 0}
  })
}
