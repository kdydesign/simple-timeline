import {expect,it} from 'vitest'
import {parseCaptureLaunch} from '../../src/main/area-capture/launch'
import {captureTasks} from '../../src/main/area-capture/tasks'
import {setLocale} from '../../src/shared/locale'

it('accepts only one known capture switch, independent of Electron argument order', () => {
  expect(parseCaptureLaunch(['exe','--workrail-capture=record','--gpu'])).toBe('record')
  expect(parseCaptureLaunch(['--workrail-capture=screenshot','exe'])).toBe('screenshot')
  for (const args of [[],['--workrail-capture=/tmp/file'],['--workrail-capture=record','--workrail-capture=screenshot'],['--workrail-capture=record','--planrail-install-exit'],['--planrail-autostart','--workrail-capture=screenshot']])
    expect(parseCaptureLaunch(args)).toBeUndefined()
})

it('registers recording and screenshot as Windows tasks with external, shell-readable icons', () => {
  setLocale('ko')
  const program='C:\\Program Files\\WorkRail\\Planrail.exe'
  const tasks=captureTasks(program,'C:\\Program Files\\WorkRail\\resources')
  expect(tasks.map(t=>[t.title,t.arguments])).toEqual([['영역 녹화','--workrail-capture=record'],['스크린샷 촬영','--workrail-capture=screenshot']])
  for(const task of tasks){
    expect(task.program).toBe(program)
    expect(task.iconPath).toMatch(/resources\\capture-(record|screenshot)\.ico$/)
  }
})
