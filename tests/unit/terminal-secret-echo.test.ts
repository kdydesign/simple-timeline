import {expect,it} from 'vitest'
import {TerminalSecretEcho} from '../../src/main/termrail/terminal-secret-echo'

it('redacts both the merged and per-stream views of a password across SSH output packets', () => {
  const echo = new TerminalSecretEcho('private-test')
  const read = (text:string,stderr=false) => echo.push(Buffer.from(text),stderr).toString()
  const seen = [read('private-'),read('notice\n',true),read('test\r\nready# '),
    read('private-'),read('test\r\nsecond# ',true)].join('')
  expect(seen).toContain('notice\n')
  expect(seen).toContain('\r\nready# ')
  expect(seen).toContain('\r\nsecond# ')
  expect(seen).not.toContain('private-')
  expect(seen).not.toContain('test')
  echo.dispose()
})
