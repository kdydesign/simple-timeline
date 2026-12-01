import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {PostLoginFile} from '../../src/main/termrail/post-login-file'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function session(body:string) {
  const sent:string[] = []
  let writable = true
  const done = vi.fn()
  const stopped = vi.fn()
  const file = new PostLoginFile(body,'user',{send:line => sent.push(line),writable:() => writable,done,stopped})
  const output = (chunk:string, stderr = false) => file.receive(Buffer.from(chunk),stderr)
  return {file,sent,output,done,stopped,close:() => {writable = false; file.dispose()}}
}

it('replaces one gap with the specified local wait and restores the default on the next gap', () => {
  const s = session('pwd\r\nsleep 0.25\r\nsleep .5\r\n\r\necho sleep 2\r\n')
  s.output('user@box:~$ ')
  expect(s.sent).toEqual(['pwd'])
  vi.advanceTimersByTime(900)
  expect(s.sent).toEqual(['pwd'])
  s.output('pwd\r\n/fixture\r\nuser@box:~$ ')
  vi.advanceTimersByTime(749)
  expect(s.sent).toEqual(['pwd'])
  vi.advanceTimersByTime(1)
  expect(s.sent).toEqual(['pwd',''])
  s.output('\r\nuser@box:~$ ')
  vi.advanceTimersByTime(99)
  expect(s.sent).toEqual(['pwd',''])
  vi.advanceTimersByTime(1)
  expect(s.sent).toEqual(['pwd','','echo sleep 2'])
  s.output('echo sleep 2\r\nsleep 2\r\nuser@box:~$ ')
  expect(s.done).toHaveBeenCalledOnce()
})

it.each(['user input','disconnect','question','stderr'])('drops unsent lines during a local sleep on %s', reason => {
  const s = session('pwd\nsleep 1\nls')
  s.output('user@box:~$ ')
  s.output('pwd\r\n/fixture\r\nuser@box:~$ ')
  if (reason === 'user input') s.file.manualInput(false)
  if (reason === 'disconnect') s.close()
  if (reason === 'question') s.output('Continue?')
  if (reason === 'stderr') s.output('closed',true)
  vi.advanceTimersByTime(2_000)
  expect(s.sent).toEqual(['pwd'])
  expect(s.done).not.toHaveBeenCalled()
})

it('waits for explicit confirmation of a bare prompt and a shell-generated mark before the first command', () => {
  const s = session('pwd\nsleep 0\nls')
  s.output('#')
  s.output(' ')
  s.output('\x1b[?25h')
  expect(s.sent).toEqual([])
  expect(s.file.confirmShell()).toBe(true)
  const tag = /wr=([a-f0-9]+)/u.exec(s.sent[0])![1]
  const mark = '\x1b]133;B;wr=' + tag + '\x07'
  s.output(s.sent[0] + '\r\n# ')
  expect(s.sent).toHaveLength(1)
  s.output(mark.slice(0,-1))
  expect(s.sent).toHaveLength(1)
  s.output('\x07')
  expect(s.sent.slice(1)).toEqual(['pwd'])
  s.output('pwd\r\n# ')
  vi.advanceTimersByTime(2_000)
  expect(s.sent.slice(1)).toEqual(['pwd'])
  s.output('\r\n# ' + mark)
  expect(s.sent.slice(1)).toEqual(['pwd','ls'])
  s.close()
})

it.each([
  {device:'장비#>', banner:['#', ' Login banner\r\n#', '\r\n']},
  {device:'장비(192.0.2.10)#>', banner:['#\r\n']},
])('starts at the first file line after direct authentication at $device', ({device, banner}) => {
  const s = session('pwd\nls')
  s.output(device)
  expect(s.file.confirmShell()).toBe(false)
  s.file.manualInput(true)
  s.output('Password: ')
  expect(s.file.confirmShell()).toBe(false)
  s.file.manualInput(true)
  s.output('\r\n')
  for (const chunk of banner) s.output(chunk)
  expect(s.file.confirmShell()).toBe(false)
  expect(s.sent).toEqual([])

  s.output('# ')
  expect(s.file.confirmShell()).toBe(true)
  const mark = /wr=[a-f0-9]+/u.exec(s.sent[0])![0]
  const ready = '\x1b]133;B;' + mark + '\x07'
  s.output('# ' + ready)
  expect(s.sent.slice(1)).toEqual(['pwd'])
  s.output('pwd\r\n/#\r\n# ')
  vi.advanceTimersByTime(500)
  expect(s.sent.slice(1)).toEqual(['pwd'])
  s.output('\r\n# ' + ready)
  vi.advanceTimersByTime(100)
  expect(s.sent.slice(1)).toEqual(['pwd','ls'])
  s.output('ls\r\nfile.txt\r\n# ' + ready)
  s.output('\x1b]133;D;' + mark + '\x07\r\n# ')
  expect(s.done).toHaveBeenCalledOnce()
  expect(s.stopped).not.toHaveBeenCalled()
})

it('does not send while an authenticated channel is asking for interactive input', () => {
  const s = session('pwd\nsleep 0\nls')
  s.output('user@box:~$ ')
  s.output('pwd\r\nPassword: ')
  vi.advanceTimersByTime(60_000)
  expect(s.sent).toEqual(['pwd'])
  expect(s.stopped).toHaveBeenCalledOnce()
})

it('holds a bare hash fragment for the operator and never treats an SSH banner as a shell', () => {
  const s = session('pwd')
  s.output('#')
  vi.advanceTimersByTime(5_000)
  expect(s.sent).toEqual([])
  s.output(' Welcome to the appliance\r\nDevice#>')
  expect(s.sent).toEqual([])
  expect(s.file.needsConfirmation).toBe(false)
})

it('accepts the authenticated login name in a root Bash prompt split just before its space', () => {
  const s = session('pwd')
  s.output('\x1b[?2004huser@box:~#')
  expect(s.sent).toEqual([])
  s.output(' ')
  expect(s.sent).toEqual(['pwd'])
  s.close()
})
