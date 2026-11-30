import {attachBash, sendLoopbackRepliesImmediately} from '../fixtures/ssh-loopback'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync, mkdirSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Server, type Connection, type ServerChannel} from 'ssh2'
import {expect, it, vi} from 'vitest'
import {DeviceMacros} from '../../src/main/devicerail/macros'
import type {DeviceMacro, DeviceMacroRun, RailDevice} from '../../src/shared/device-rail'
import {createTestSshHostKey} from '../fixtures/ssh-host-key'

async function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'devicerail-macro-'))
  mkdirSync(join(directory, 'nested'))
  const pinFile = join(directory, 'hosts.json')
  const macros = new DeviceMacros(pinFile)
  const users: string[] = []
  const peers = new Set<Connection>()
  const requests: string[] = []
  let exec: (command:string, channel:ServerChannel) => void = (_cmd, channel) => {
    channel.exit(0)
    channel.end()
  }
  let shell: (channel:ServerChannel) => void = channel => channel.end()
  async function listen(port:number) {
    const server = new Server({hostKeys:[createTestSshHostKey()]}, peer => {
      sendLoopbackRepliesImmediately(peer)
      peers.add(peer)
      peer.on('error', () => {}).once('close', () => peers.delete(peer))
      peer.on('authentication', auth => {
        if (auth.method === 'password') {
          users.push(auth.username)
          if (auth.password === 'fixture-password') return auth.accept()
        }
        auth.reject(['password'])
      }).on('ready', () => peer.on('session', accept => {
        accept().on('pty', permit => permit()).on('shell', permit => shell(permit())).on('exec', (permit, _reject, {command}) => {
          requests.push(command)
          exec(command, permit())
        })
      }))
    })
    server.listen(port, '127.0.0.1')
    await once(server, 'listening')
    return server
  }
  let server = await listen(0)
  const target = server.address()
  if (!target || typeof target === 'string') throw Error('Missing test SSH port')
  const {address:host, port} = target
  const macro:DeviceMacro = {id:'m1',name:'test macro',commands:'pwd'}
  const device:RailDevice = {id:'d1',name:'test device',host,port,location:'',description:'',favorite:false,service:{kind:'none'},macros:[macro]}
  const run = () => macros.state(device.id).runs.find(row => row.macroId === macro.id)!
  const phase = async (expected:DeviceMacroRun['phase']) => {
    await vi.waitFor(() => expect(run()?.phase).toBe(expected), {timeout:2500, interval:10})
    return run()
  }
  async function stopServer() {
    for (const peer of peers) peer.end()
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
  return {directory, pinFile, macros, device, macro, users, requests, run, phase, peers,
    onExec(handler:typeof exec) {exec = handler},
    onShell(handler:typeof shell) {shell = handler},
    async rotate() {await stopServer(); server = await listen(port)},
    async close() {macros.dispose(); await stopServer(); rmSync(directory, {recursive:true,force:true})},
  }
}

it('binds host approval and password login to the pending run, including after key rotation', async () => {
  const f = await fixture()
  try {
    const id = f.macros.start(f.device, f.macro)
    const first = await f.phase('host-key')
    expect(() => f.macros.login(f.device.id, id, 'operator', 'fixture-password')).toThrow()
    expect(() => f.macros.start(f.device, f.macro)).toThrow()
    expect(() => f.macros.trust(f.device.id, id, 'wrong-key')).toThrow()
    expect(f.users).toEqual([])
    f.macros.trust(f.device.id, id, first.fingerprint!)
    await f.phase('login')
    expect(() => f.macros.login(f.device.id, 'stale', 'operator', 'fixture-password')).toThrow()
    f.macros.login(f.device.id, id, 'operator', 'fixture-password')
    await f.phase('succeeded')
    expect(f.macros.state(f.device.id).account).toBe('operator')
    expect(f.users).toEqual(['operator'])
    expect(readFileSync(f.pinFile,'utf8')).not.toContain('operator')
    f.macros.disconnect(f.device.id)
    await f.rotate()
    const second = f.macros.start(f.device, f.macro)
    const changed = await f.phase('host-key')
    expect(changed.previousFingerprint).toBe(first.fingerprint)
    expect(changed.fingerprint).not.toBe(first.fingerprint)
    expect(() => f.macros.trust(f.device.id, second, first.fingerprint!)).toThrow()
    f.macros.disconnect(f.device.id)
    expect(() => f.macros.trust(f.device.id, second, changed.fingerprint!)).toThrow()
    expect(f.users).toEqual(['operator'])
    expect(f.requests).toHaveLength(1)
  } finally {await f.close()}
})

it.skipIf(process.platform !== 'linux')('keeps cwd within one Linux shell, stops on failure and opens a fresh channel on reuse', async () => {
  const f = await fixture()
  f.onExec((cmd, channel) => {
    const child = spawn('/bin/sh', ['-c', cmd], {cwd:f.directory, env:{PATH:process.env.PATH}})
    channel.pipe(child.stdin)
    child.stdin.on('error', () => {})
    child.stdout.pipe(channel, {end:false})
    child.stderr.pipe(channel.stderr, {end:false})
    child.on('close', code => {channel.exit(code ?? 1); channel.end()})
  })
  try {
    f.macro.commands = "cd nested\npwd\nprintf 'problem' >&2\nfalse\nprintf 'ran too far'"
    const id = f.macros.start(f.device, f.macro)
    f.macros.trust(f.device.id, id, (await f.phase('host-key')).fingerprint!)
    await f.phase('login')
    f.macros.login(f.device.id, id, 'operator', 'fixture-password')
    const first = await f.phase('failed')
    expect(first).toMatchObject({exitCode:1,stdout:join(f.directory, 'nested')+'\n',stderr:'problem'})
    f.macro.commands = 'pwd'
    f.macros.start(f.device,f.macro)
    const second = await f.phase('succeeded')
    expect(second).toMatchObject({exitCode:0,stdout:f.directory+'\n'})
    f.macro.commands = [
      '# preserve multiline POSIX commands and literal contents',
      'if test -d nested; then',
      '  cd nested',
      'fi',
      "cat <<'TEXT'",
      "quoted ' \" && $HOME",
      'TEXT',
      "printf '%s' " + '\\',
      "'continued '",
      "printf 'multi",
      "line'",
      'pwd',
      'cd missing-folder && pwd',
      "printf 'ran too far'",
    ].join('\n')
    f.macros.start(f.device,f.macro)
    await vi.waitFor(() => expect(f.run().finishedAt).toBeDefined())
    const compound = f.run()
    expect(compound.phase).toBe('failed')
    expect(compound.exitCode).toBeGreaterThan(0)
    expect(compound.stdout).toBe("quoted ' \" && $HOME\ncontinued multi\nline" + join(f.directory, 'nested') + '\n')
    expect(f.requests).toHaveLength(3)
    expect(f.users).toEqual(['operator'])
  } finally {await f.close()}
})

it('keeps bounded output and reports an interrupted command without retrying or reusing credentials', async () => {
  const f = await fixture()
  try {
    f.onExec((_cmd,channel) => {
      channel.write(Buffer.alloc(512 * 1024, 65))
      channel.stderr.write('fixture error')
    })
    const id = f.macros.start(f.device, f.macro)
    f.macros.trust(f.device.id, id, (await f.phase('host-key')).fingerprint!)
    await f.phase('login')
    f.macros.login(f.device.id, id, 'operator', 'fixture-password')
    await vi.waitFor(() => expect(f.run().truncated).toBe(true))
    expect(f.run().stdout.length).toBeLessThan(512 * 1024)
    expect(() => f.macros.start(f.device,f.macro)).toThrow()
    for (const peer of f.peers) peer.end()
    await f.phase('uncertain')
    expect(f.macros.state(f.device.id).account).toBeUndefined()
    expect(f.requests).toHaveLength(1)
    f.macros.start(f.device,f.macro)
    await f.phase('login')
    expect(f.users).toEqual(['operator'])
    expect(f.requests).toHaveLength(1)
  } finally {await f.close()}
})

it('isolates accounts on two registrations at the same endpoint and invalidates only the removed device', async () => {
  const f = await fixture()
  try {
    const other = {...f.device,id:'d2',name:'second registration'}
    const first = f.macros.start(f.device, f.macro)
    f.macros.trust(f.device.id, first, (await f.phase('host-key')).fingerprint!)
    await f.phase('login')
    f.macros.login(f.device.id, first, 'first-user', 'fixture-password')
    await f.phase('succeeded')

    const second = f.macros.start(other, f.macro)
    await vi.waitFor(() => expect(f.macros.state(other.id).runs[0]?.phase).toBe('login'))
    expect(() => f.macros.login(f.device.id, second, 'other-user', 'fixture-password')).toThrow()
    f.macros.login(other.id, second, 'other-user', 'fixture-password')
    await vi.waitFor(() => expect(f.macros.state(other.id).runs[0]?.phase).toBe('succeeded'))
    expect(f.macros.state(f.device.id).runs.map(run => run.id)).toEqual([first])

    f.macros.remove(f.device.id)
    expect(f.macros.state(f.device.id)).toMatchObject({runs:[],account:undefined})
    expect(f.macros.state(other.id).account).toBe('other-user')
    const replacement = f.macros.start(other, f.macro)
    await vi.waitFor(() => expect(f.macros.state(other.id).runs).toMatchObject([{id:replacement,phase:'succeeded'}]))
    expect(f.macros.state(other.id).runs).toHaveLength(1)
    expect(f.users).toEqual(['first-user','other-user'])

    const again = f.macros.start(f.device, f.macro)
    await f.phase('login')
    f.macros.login(f.device.id, again, 'failed-user','wrong password')
    await f.phase('failed')
    expect(f.users).toEqual(['first-user','other-user','failed-user'])
    expect(f.requests).toHaveLength(3)
  } finally {await f.close()}
})

it('clears an unanswered fingerprint prompt at its deadline and rejects stale approval after disposal', async () => {
  const f = await fixture()
  try {
    vi.useFakeTimers({toFake:['setTimeout','clearTimeout'], shouldClearNativeTimers:true})
    const id = f.macros.start(f.device,f.macro)
    const {fingerprint} = await f.phase('host-key')
    vi.advanceTimersByTime(120_000)
    expect(f.run()).toMatchObject({phase:'failed', message:expect.stringMatching(/시간/),finishedAt:expect.any(Number)})
    expect(() => f.macros.trust(f.device.id,id,fingerprint!)).toThrow()
    expect(f.requests).toHaveLength(0)

    const next = f.macros.start(f.device,f.macro)
    await f.phase('host-key')
    f.macros.dispose()
    expect(() => f.macros.trust(f.device.id,next,fingerprint!)).toThrow()
    expect(() => f.macros.start(f.device,f.macro)).toThrow()
    expect(f.users).toHaveLength(0)
  } finally {
    vi.useRealTimers()
    await f.close()
  }
})

it('preserves an explicit exit status when the transport closes before the channel close packet', async () => {
  const f = await fixture()
  try {
    f.onExec((_command, channel) => {
      channel.exit(17)
      for (const peer of f.peers) peer.end()
    })
    const id = f.macros.start(f.device, f.macro)
    f.macros.trust(f.device.id, id, (await f.phase('host-key')).fingerprint!)
    await f.phase('login')
    f.macros.login(f.device.id, id, 'operator', 'fixture-password')
    await vi.waitFor(() => expect(f.run().finishedAt).toBeDefined())
    expect(f.run()).toMatchObject({phase:'failed', exitCode:17})
    expect(f.macros.state(f.device.id).account).toBeUndefined()
  } finally {await f.close()}
})

it('confirms ambiguous device prompts and reuses only a confirmed shell for body runs', async () => {
  const f = await fixture()
  const startup = {username:'operator',password:'fixture-password',body:'device-mode\nold-password-line'}
  const attached = {...f.macro,startup:{id:'file1',name:'device.txt'},commands:'status'}
  const inputs:string[] = []
  const channels:ServerChannel[] = []
  f.onShell(channel => {
    channels.push(channel)
    channel.write('# workrail-user: opera')
    channel.write('tor\r\n# workrail-password: fixture-')
    channel.write('password\r\nDevice shell>')
    channel.on('data', (data:Buffer) => {
      const line = data.toString().replace(/\r$/, '')
      inputs.push(line)
      if (line === 'device-mode') channel.write(line + '\r\nPassword: ')
      if (line === 'private-test') {
        channel.write('private-')
        channel.write('test\r\ndebug# ')
      }
      if (line === 'status') channel.write('status\r\nhealthy\r\ndebug# ')
    })
  })
  try {
    const id = f.macros.start(f.device,attached,startup)
    const trust = await f.phase('host-key')
    expect(f.users).toEqual([])
    f.macros.trust(f.device.id,id,trust.fingerprint!)
    let wait = await f.phase('input')
    expect(inputs).toEqual([])
    f.macros.macroInput(f.device.id,id,wait.inputToken!, 'ready')
    wait = await f.phase('debug-password')
    expect(inputs).toEqual(['device-mode'])
    expect(() => f.macros.macroInput(f.device.id,id,wait.inputToken!, 'line','wrong')).toThrow()
    expect(() => f.macros.macroInput(f.device.id,id,wait.inputToken!, 'password','bad\nline')).toThrow()
    f.macros.macroInput(f.device.id,id,wait.inputToken!, 'password','private-test')
    wait = await f.phase('input')
    await vi.waitFor(() => expect(f.run().promptOutput).toContain('debug#'))
    expect(inputs).toEqual(['device-mode','private-test'])
    f.macros.macroInput(f.device.id,id,f.run().inputToken!, 'ready')
    wait = await f.phase('input')
    f.macros.macroInput(f.device.id,id,wait.inputToken!, 'ready')
    const first = await f.phase('uncertain')
    expect(first.stdout).toContain('healthy')
    for (const secret of ['device-mode', 'private-', 'fixture-password','old-password-line'])
      expect(JSON.stringify(first)).not.toContain(secret)
    const consoleText = JSON.stringify(f.macros.console.since(0))
    for (const hidden of ['device-mode','private-','fixture-','old-password-line','operator','workrail-password','workrail-user'])
      expect(consoleText).not.toContain(hidden)
    const second = f.macros.start(f.device,attached,startup)
    wait = await f.phase('input')
    expect(channels).toHaveLength(1)
    expect(inputs).toEqual(['device-mode','private-test','status','status'])
    f.macros.macroInput(f.device.id,second,wait.inputToken!, 'ready')
    await f.phase('uncertain')
    channels[0].write('\r\nContinue? ')
    await once(channels[0],'close')
    f.macros.start(f.device,attached,startup)
    await f.phase('input')
    expect(channels).toHaveLength(2)
    expect(inputs).toHaveLength(4)
  } finally {await f.close()}
})

it('uses a named equipment prompt after IP login once and waits for manual input after a mode change', async () => {
  const f = await fixture()
  const startup = {username:'operator',password:'fixture-password',body:'show version\nshow uptime',interactive:true}
  const attached = {...f.macro,startup:{id:'file',name:'setup.txt'},commands:''}
  const inputs:string[] = []
  f.onShell(channel => {
    const prompt = Buffer.from('검증-장비01>')
    channel.write(prompt.subarray(0,1))
    channel.write(prompt.subarray(1))
    channel.on('data',(data:Buffer) => {
      inputs.push(data.toString())
      channel.write('show version\r\n새모드>')
    })
  })
  try {
    const id = f.macros.start(f.device,attached,startup)
    f.macros.trust(f.device.id,id,(await f.phase('host-key')).fingerprint!)
    await vi.waitFor(() => expect(inputs).toEqual(['show version\r']))
    const wait = await f.phase('input')
    expect(wait.promptOutput).toContain('새모드>')
    f.macros.macroInput(f.device.id,id,wait.inputToken!,'cancel')
    await f.phase('cancelled')
    expect(inputs).toEqual(['show version\r'])
  } finally {await f.close()}
})

it('closes file-only shells after each execution and rejects stale prompt submissions', async () => {
  const f = await fixture()
  const startup = {username:'operator',password:'fixture-password',body:'show'}
  const attached = {...f.macro,startup:{id:'file1',name:'device.txt'},commands:''}
  const lines:string[] = []
  const channels:ServerChannel[] = []
  f.onShell(channel => {
    channels.push(channel)
    channel.write('Device shell>')
    channel.on('data', (chunk:Buffer) => {
      lines.push(chunk.toString())
      channel.write('show\r\ncomplete\r\nDevice>')
    })
  })
  try {
    const first = f.macros.start(f.device,attached,startup)
    f.macros.trust(f.device.id,first,(await f.phase('host-key')).fingerprint!)
    for (let i=0; i<2; i++) {
      const id = i ? f.macros.start(f.device,attached,startup) : first
      const initial = await f.phase('input')
      f.macros.macroInput(f.device.id,id,initial.inputToken!, 'ready')
      const end = await f.phase('input')
      expect(() => f.macros.macroInput(f.device.id,id,initial.inputToken!, 'ready')).toThrow()
      const closed = once(channels[i],'close')
      f.macros.macroInput(f.device.id,id,end.inputToken!, 'ready')
      await f.phase('uncertain')
      await closed
    }
    expect(lines).toEqual(['show\r','show\r'])
    expect(f.users).toEqual(['operator'])
  } finally {await f.close()}
})

it.each(['denied','cancel','disconnect'] as const)('stops input after a %s response during debug authentication', async outcome => {
  const f = await fixture()
  const startup = {username:'operator',password:'fixture-password',body:'enter-mode\nverified-tail',interactive:true}
  const attached = {...f.macro,startup:{id:'file',name:'setup.txt'}}
  let channel!:ServerChannel
  const inputs:string[] = []
  f.onShell(opened => {
    channel = opened
    channel.write('\x1b[?2004huser@host:~$ ')
    channel.on('data',(data:Buffer) => {
      const input = data.toString().trim()
      inputs.push(input)
      if (input === 'enter-mode') channel.write(input + '\r\nPassword: ')
      else if (outcome === 'denied') channel.write('Access denied\r\nDevice> ')
    })
  })
  try {
    const id = f.macros.start(f.device,attached,startup)
    f.macros.trust(f.device.id,id,(await f.phase('host-key')).fingerprint!)
    const challenge = await f.phase('debug-password')
    if (outcome === 'cancel') f.macros.macroInput(f.device.id,id,challenge.inputToken!,'cancel')
    else if (outcome === 'disconnect') {
      for (const peer of f.peers) peer.end()
    } else f.macros.macroInput(f.device.id,id,challenge.inputToken!,'password','user-input')
    await f.phase(outcome === 'denied' ? 'failed' : outcome === 'cancel' ? 'cancelled' : 'uncertain')
    expect(inputs).toEqual(outcome === 'denied' ? ['enter-mode','user-input'] : ['enter-mode'])
    expect(() => f.macros.macroInput(f.device.id,id,challenge.inputToken!,'password','again')).toThrow()
    if (outcome === 'denied')
      expect(f.macros.console.since(0).entries).toContainEqual(expect.objectContaining({text:'Access denied\r\nDevice> ',error:true}))
  } finally {await f.close()}
})

it('requires confirmation after debug login before executing the reviewed startup tail and body', async () => {
  const f = await fixture()
  const startup = {username:'operator',password:'fixture-password',body:'enter-mode\nreviewed',interactive:true}
  const attached = {...f.macro,startup:{id:'file',name:'setup.txt'},commands:'status'}
  const inputs:string[] = []
  f.onShell(channel => {
    channel.write('Device>')
    channel.on('data',(data:Buffer) => {
      const input = data.toString().trim()
      inputs.push(input)
      if (input === 'enter-mode') channel.write('Password: ')
      else if (input === 'extra-secret') channel.write('ext\x1b[0mra-secret\r\n\x1b[?2004huser@host:~$ ')
      else channel.write(input + '\r\n\x1b[?2004huser@host:~$ ')
    })
  })
  try {
    const id = f.macros.start(f.device,attached,startup)
    f.macros.trust(f.device.id,id,(await f.phase('host-key')).fingerprint!)
    f.macros.macroInput(f.device.id,id,(await f.phase('debug-password')).inputToken!,'password','extra-secret')
    const confirmed = await f.phase('input')
    expect(inputs).toEqual(['enter-mode','extra-secret'])
    f.macros.macroInput(f.device.id,id,confirmed.inputToken!,'ready')
    await f.phase('uncertain')
    expect(inputs).toEqual(['enter-mode','extra-secret','reviewed','status'])
    expect(f.run().stdout).not.toContain('ra-secret')
    expect(JSON.stringify(f.macros.console.since(0))).not.toContain('ra-secret')
  } finally {await f.close()}
})

it('waits for manual input after a newline-terminated custom challenge and discards the legacy tail', async () => {
  const f = await fixture()
  const startup = {username:'operator',password:'fixture-password',body:'enter-mode\nunreviewed'}
  const attached = {...f.macro,startup:{id:'file',name:'setup.txt'},commands:'status'}
  const inputs:string[] = []
  f.onShell(channel => {
    channel.write('Device>\r\n')
    channel.on('data',(data:Buffer) => {
      const input = data.toString().trim()
      inputs.push(input)
      channel.write(input === 'enter-mode' ? 'PIN 인증 번호?\r\n' : 'debug# ')
    })
  })
  try {
    const id = f.macros.start(f.device,attached,startup)
    f.macros.trust(f.device.id,id,(await f.phase('host-key')).fingerprint!)
    f.macros.macroInput(f.device.id,id,(await f.phase('input')).inputToken!,'ready')
    const custom = await f.phase('input')
    expect(custom.canConfirmReady).toBe(false)
    f.macros.macroInput(f.device.id,id,custom.inputToken!,'password','secret-value')
    const ready = await f.phase('input')
    expect(ready.message).toContain('건너')
    f.macros.macroInput(f.device.id,id,ready.inputToken!,'ready')
    expect(inputs).not.toContain('unreviewed')
    await vi.waitFor(() => expect(inputs).toEqual(['enter-mode','secret-value','status']))
  } finally {await f.close()}
})

it('invalidates a shell when a body returns to a different prompt and reauthenticates on account changes', async () => {
  const f = await fixture()
  const startup = {username:'operator',password:'fixture-password',body:'enter-mode'}
  const attached = {...f.macro,startup:{id:'file',name:'setup.txt'},commands:'leave'}
  let count = 0
  f.onShell(channel => {
    count++
    channel.write('Device>')
    channel.on('data',(data:Buffer) => channel.write(data.toString().trim() === 'leave' ? 'Device>' : 'debug# '))
  })
  try {
    for (const user of ['operator','operator','other']) {
      const id = f.macros.start(f.device,attached,{...startup,username:user})
      if (!count) f.macros.trust(f.device.id,id,(await f.phase('host-key')).fingerprint!)
      for (const prompt of ['debug#','Device>']) {
        const wait = await f.phase('input')
        expect(wait.promptOutput).toContain(prompt)
        f.macros.macroInput(f.device.id,id,wait.inputToken!,'ready')
      }
      await f.phase('uncertain')
    }
    expect(count).toBe(3)
    expect(f.users).toEqual(['operator','other'])
  } finally {await f.close()}
})

it('preserves remote shell status without treating PTY exit as a macro result', async () => {
  const f = await fixture()
  const startup = {username:'operator',password:'fixture-password',body:'show'}
  const attached = {...f.macro,startup:{id:'file',name:'setup.txt'},commands:''}
  f.onShell(channel => {
    channel.write('Device>')
    channel.on('data',() => {
      channel.stderr.write('remote failure\r\nsecond line\r\n')
      channel.exit(17)
      channel.end()
    })
  })
  try {
    const id = f.macros.start(f.device,attached,startup)
    f.macros.trust(f.device.id,id,(await f.phase('host-key')).fingerprint!)
    expect(await f.phase('uncertain')).toMatchObject({exitCode:17})
    expect(f.macros.console.since(0).entries).toContainEqual(expect.objectContaining({
      text:'remote failure\r\nsecond line\r\n', error:true,
    }))
  } finally {await f.close()}
})

it('runs a post-login file and the macro body in one shell, without forwarding a local sleep', async () => {
  const f = await fixture()
  const startup = {username:'operator',password:'fixture-password',body:'pwd\nsleep 0.25\n\nls\n',mode:'lines' as const}
  const attached = {...f.macro,startup:{id:'file',name:'setup.txt'},commands:'id'}
  const input:string[] = []
  const times:number[] = []
  f.onShell(channel => {
    channel.write('fixture#>')
    channel.on('data',(data:Buffer) => {
      const line = data.toString().replace(/\r$/, '')
      input.push(line)
      times.push(performance.now())
      channel.write(line + '\r\noperator@box:~$ ')
    })
  })
  try {
    const id = f.macros.start(f.device,attached,startup)
    f.macros.trust(f.device.id,id,(await f.phase('host-key')).fingerprint!)
    const initial = await f.phase('input')
    expect(input).toEqual([])
    f.macros.macroInput(f.device.id,id,initial.inputToken!,'line','manual')
    await vi.waitFor(() => expect(input.at(-1)).toBe('id'))
    const bodyReturn = await f.phase('input')
    f.macros.macroInput(f.device.id,id,bodyReturn.inputToken!,'ready')
    await f.phase('uncertain')
    expect(input).toEqual(['manual','pwd','','ls','id'])
    expect(times[2] - times[1]).toBeGreaterThanOrEqual(240)
  } finally {await f.close()}
})

it.skipIf(process.platform !== 'linux')('waits for operator confirmation at bare #, then finishes the file on a real PTY', async () => {
  const f = await fixture()
  const startup = {username:'operator',password:'fixture-password',body:'pwd\nsleep .125\n\nls',mode:'lines' as const}
  const macro = {...f.macro,startup:{id:'file',name:'work.txt'},commands:''}
  const input: string[] = []
  f.onShell(channel => {
    channel.on('data',(chunk:Buffer) => input.push(chunk.toString()))
    attachBash(channel,f.directory,'# ')
  })
  try {
    const id = f.macros.start(f.device,macro,startup)
    f.macros.trust(f.device.id,id,(await f.phase('host-key')).fingerprint!)
    const ready = await f.phase('input')
    expect(ready.canConfirmReady).toBe(true)
    expect(input).toEqual([])
    f.macros.macroInput(f.device.id,id,ready.inputToken!,'ready')
    const result = await f.phase('uncertain')
    expect(result.stdout).toContain('nested')
    expect(input.join('')).toContain('\rpwd\r\rls\r')
  } finally {await f.close()}
})

it.each(['eof','exit'])('drops the post-login queue on a remote %s and preserves the macro body', async ending => {
  const f = await fixture()
  const startup = {username:'operator',password:'fixture-password',body:'pwd\nsleep .2\nls',mode:'lines' as const}
  const macro = {...f.macro,startup:{id:'file',name:'work.txt'},commands:'id'}
  const input:string[] = []
  f.onShell(channel => {
    channel.write('operator@box:~$ ')
    channel.on('data',(chunk:Buffer) => {
      input.push(chunk.toString())
      channel.write('pwd\r\n/tmp\r\noperator@box:~$ ')
      if (ending === 'eof') channel.eof()
      else channel.exit(7)
    })
  })
  try {
    const id = f.macros.start(f.device,macro,startup)
    f.macros.trust(f.device.id,id,(await f.phase('host-key')).fingerprint!)
    await f.phase('uncertain')
    expect(f.run().finishedAt).toBeDefined()
    expect(input).toEqual(['pwd\r'])
  } finally {await f.close()}
})
