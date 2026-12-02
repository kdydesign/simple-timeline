import {expect, it} from 'vitest'
import {StartupPrompt} from '../../src/main/termrail/startup-prompt'

const paste = '\x1b[?2004h'
const start = '\x1b]133;A\x07'
const end = '\x1b]133;B\x1b\\'

it.each([
  start + '\x1b]133;P;k=i\x07remote$ ' + end,
  start + '\x1b[32m작업 ❯\x1b[0m ' + end,
  paste + '\x1b]0;터미널\x07\x1b[32malice@dev:~/작업\x1b[0m$ ',
  paste + '[root@dev.example tmp]# ',
])('recognizes the entire prompt across any packet boundary', sample => {
  const prompt = new StartupPrompt()
  const bytes = Buffer.from(sample)
  for (const byte of bytes.subarray(0, -1)) {
    expect(prompt.push(Buffer.from([byte]))).toBeUndefined()
  }
  expect(prompt.push(bytes.subarray(-1))).toBe('prompt')
})

it.each([
  '$ ', '> file.txt\r\n', 'alice@dev:~$ ', end, paste + '$ ',
  paste + 'printed alice@dev:~$ ', start + 'alice@dev:~$ ',
  start + paste + 'alice@dev:~$ ', '\x1b]0;' + paste + 'alice@dev:~$ \x07',
])('requires evidence for a complete primary prompt', sample => {
  expect(new StartupPrompt().push(Buffer.from(sample))).not.toBe('prompt')
})

it.each([
  '\x1b]133;A;k=s\x07' + 'next $ ' + end,
  '\x1b]133;P;k=s\x1b\\' + '> ',
  start + '> ' + end, start + '>' + end, paste + 'heredoc> ',
  'Continue (yes/no)? ', '[sudo] password for alice: ', 'Overwrite [y/N] ',
  start + 'Enter a value: ' + end, start + 'Input:' + end, 'Press ENTER to continue',
  'Password:\r\n' + start + '$ ' + end,
  '계속하시겠습니까? [예/아니요] ', 'Continue? (default yes) ',
  'Press [Enter] to continue', 'Select option [1-3] ',
  paste + 'alice@dev:~$ already typed',
  start + '$ ' + end + 'already typed',
  paste + 'alice@dev:~$ \r\nother output',
  start + '$ ' + end + '\r\nother output',
  'Continue?\r\n' + paste + 'alice@dev:~$ ',
  paste + '\x1b[2Jalice@dev:~$ ',
])('relinquishes automation on questions, continuations and stale prompts', sample => {
  const prompt = new StartupPrompt()
  expect(prompt.push(Buffer.from(sample))).toBe('manual')
  expect(prompt.push(Buffer.from(start + '$ ' + end))).toBe('manual')
})

it.each([
  ['', start + '$ ' + end],
  ['', paste + 'alice@dev:~$ '],
  ['\r\nordinary output\r\n', start + '$ ' + end],
  ['ls\r', paste + 'alice@dev:~$ '],
  ['listing mentions ls\r\n', paste + 'alice@dev:~$ '],
  ['other output\r\nls\r\n', start + '$ ' + end],
])('hands over on a redraw without evidence that the previous line was submitted', (output, redraw) => {
  const prompt = new StartupPrompt('ls')
  expect(prompt.push(Buffer.from(output))).toBeUndefined()
  const bytes = Buffer.from(redraw)
  expect(prompt.push(bytes.subarray(0, -1))).toBeUndefined()
  expect(prompt.push(bytes.subarray(-1))).toBe('manual')
  expect(prompt.push(Buffer.from('ls\r\n' + start + '$ ' + end))).toBe('manual')
})

it.each([
  ['ls\r', '\nlisting.txt\r\n', start + '$ ' + end],
  ['ls', '\nlisting.txt\r\n', start + '$ ' + end],
  ['\x1b]133;C', '\x07', start + '$ ' + end],
  ['\x1b]133;D;', '0\x1b\\', start + '$ ' + end],
  ['\x1b[?2004', 'l\r\nlisting.txt\r\n', paste + 'alice@dev:~$ '],
])('accepts the next prompt after the shell acknowledges submission', (before, after, next) => {
  const prompt = new StartupPrompt('ls')
  expect(prompt.push(Buffer.from(before))).toBeUndefined()
  expect(prompt.push(Buffer.from(after))).toBeUndefined()
  expect(prompt.push(Buffer.from(next))).toBe('prompt')
})

it('keeps a blank line from turning ordinary newlines into submission evidence', () => {
  expect(new StartupPrompt('').push(Buffer.from('\r\n' + start + '$ ' + end))).toBe('manual')
})

it('recognizes the returning prompt after normal tabulated terminal output', () => {
  const listing = 'ls\r\nfile-a\tfile-b\r\n'
  expect(new StartupPrompt().push(Buffer.from(listing + paste + 'alice@dev:~$ '))).toBe('prompt')
})

it('rejects incomplete UTF-8 trailing a semantic prompt until the byte arrives', () => {
  const prompt = new StartupPrompt()
  const extra = Buffer.from('값')
  const first = Buffer.concat([Buffer.from(start + '$ ' + end), extra.subarray(0, 1)])
  expect(prompt.push(first)).toBeUndefined()
  expect(prompt.push(extra.subarray(1))).toBe('manual')
})

it('hands over on excessive output and unterminated escape strings', () => {
  for (const data of ['\x1b]0;' + 'x'.repeat(16_384), 'hello world\r\n'.repeat(100_000)]) {
    expect(new StartupPrompt().push(Buffer.from(data + start + '$ ' + end))).toBe('manual')
  }
})

const login = {username:'alice'}

it.each(['alice@build:~/work$ ', '[alice@build work]$ ', 'qa01>', 'qa01.example.test>', '장비명>', '3동-라우터>', '장비명#>', '장비명(192.0.2.10)#>', '\x1b[?25h\x1b[2K장비명#>'])(
  'recognizes an unmarked prompt with the SSH login or equipment identity across packets', sample => {
    const prompt = new StartupPrompt(undefined, {...login})
    const bytes = Buffer.from(sample)
    for (const byte of bytes.subarray(0, -1)) expect(prompt.push(Buffer.from([byte]))).toBeUndefined()
    expect(prompt.push(bytes.subarray(-1))).toBe('prompt')
  })

it.each([
  'heredoc> ', 'dquote>', 'Password>', 'debug-password>', '관리자암호>', start + '비밀번호>' + end, 'Select>', '계속>', '127>', 'alice@build:~# ', 'other@build:~$ ', 'qa01(config)# ', 'qa01# ', 'qa01(config)#>', 'qa01(300.1.2.3)#>', 'Password(192.0.2.10)#>',
  'Example prompt: alice@build:~$ ', 'Manual: qa01> ', '$ ', '# ', '> ',
  'Password: \r\nalice@build:~$ ', 'Confirm? [y/n] ', 'qa01> command',
  'alice@build:~$ not empty', paste + 'root@build:/# ', start + 'admin# ' + end,
])('does not treat a banner, question, different user, or privileged prompt as an unprivileged plain prompt', sample => {
  expect(new StartupPrompt(undefined, {...login}).push(Buffer.from(sample))).not.toBe('prompt')
})

it('requires submission evidence before accepting another plain prompt', () => {
  expect(new StartupPrompt('pwd', login).push(Buffer.from('alice@build:~$ '))).toBe('manual')
})

it.each(['다른질문>', 'other>', '장비명#', 'alice@build:~$ ', start + 'other$ ' + end,
  '다른질문>\r\n장비명>', '장비명(config)#\r\n장비명>', 'heredoc>\r\n장비명>'])(
  'abandons a device startup queue on a different prompt even after echo', changed => {
    const session = {username:'alice'}
    expect(new StartupPrompt(undefined, session).push(Buffer.from('장비명>'))).toBe('prompt')
    const next = new StartupPrompt('pwd', session)
    expect(next.push(Buffer.from('pwd\r\n' + changed))).toBe('manual')
    expect(next.push(Buffer.from('장비명>'))).toBe('manual')
  })

it('does not follow an equipment prompt when the previous command started in a shell', () => {
  const next = new StartupPrompt('pwd', login)
  expect(next.push(Buffer.from('pwd\r\n장비명>'))).toBe('manual')
})

it('matches the complete initial equipment prompt and hands over at mode changes', () => {
  const session = {username:'alice'}
  expect(new StartupPrompt(undefined, session).push(Buffer.from('QA#>'))).toBe('prompt')
  const next = new StartupPrompt('pwd', session)
  expect(next.push(Buffer.from('pwd\r\nQA#'))).toBeUndefined()
  expect(next.push(Buffer.from('>'))).toBe('prompt')
  for (const changed of ['#', 'QA>', 'QA#\r\nQA#>', 'Password#>']) {
    expect(new StartupPrompt('pwd', session).push(Buffer.from('pwd\r\n' + changed))).toBe('manual')
  }
})
