import {win32} from 'node:path'
import type {Task} from 'electron'
import {tr} from '../../shared/locale'
import {captureSwitch} from './launch'

export function captureTasks(program: string, resources: string): Task[] {
  return (['record', 'screenshot'] as const).map(action => {
    const title = action === 'record' ? tr('영역 녹화') : tr('스크린샷 촬영')
    return {program, arguments: captureSwitch + action, title, description: title,
      iconPath: win32.join(resources, 'capture-' + action + '.ico'), iconIndex: 0}
  })
}
