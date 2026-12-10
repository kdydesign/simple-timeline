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

it.each(['exec', 'shell'] as const)('retains the latest complete stdout characters after long %s output', async mode => {
  const f = await fixture()
  const text = '최초 줄\n' + '장비'.repeat(8500) + '\n최신 결과'
  const startup = {username:'operator', password:'fixture-password', body:'show'}
  const attached = {...f.macro, startup:{id:'file',name:'setup.txt'}, commands:''}
  try {
    f.onExec((_command, channel) => {
      channel.write(text)
      channel.stderr.write('확인 실패')
      channel.exit(1)
      channel.end()
    })
    f.onShell(channel => {
      channel.write('Device>')
      channel.once('data', () => { channel.write(text); channel.end() })
    })
    const id = mode === 'exec' ? f.macros.start(f.device, f.macro) : f.macros.start(f.device, attached, startup)
    f.macros.trust(f.device.id, id, (await f.phase('host-key')).fingerprint!)
    if (mode === 'exec') {
      await f.phase('login')
      f.macros.login(f.device.id, id, 'operator', 'fixture-password')
    }
    await vi.waitFor(() => expect(f.run().finishedAt).toBeDefined())
    const result = f.run()
    expect(result.stdout).toContain('최신 결과')
    expect(result.stdout).not.toMatch(/최초 줄|�/)
    expect(Buffer.byteLength(result.stdout)).toBeLessThanOrEqual(32 * 1024)
    expect(result.truncated).toBe(true)
    if (mode === 'exec') {
      expect(f.macros.console.since(0).entries).toContainEqual(expect.objectContaining({text:'확인 실패',error:true}))
    }
  } finally { await f.close() }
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

it('sends both parts despite device questions, masks startup echoes and reuses a confirmed shell', async () => {
  const f = await fixture()
  const startup = {username:'operator',password:'fixture-password',body:'device-mode'}
  const attached = {...f.macro,startup:{id:'file1',name:'device.txt'},commands:'sleep .15\nstatus'}
  const inputs:string[] = []
  const channels:ServerChannel[] = []
  f.onShell(channel => {
    channels.push(channel)
    channel.on('data', (data:Buffer) => {
      const line = data.toString().trim()
      inputs.push(line)
      if (line === 'device-mode') {
        channel.write('device-')
        channel.write('mode\r\nPassword: ')
      } else channel.write('status\r\nhealthy\r\noperator@box:~$ ')
    })
  })
  try {
    const id = f.macros.start(f.device,attached,startup)
    f.macros.trust(f.device.id,id,(await f.phase('host-key')).fingerprint!)
    for (let i=0; i<2; i++) {
      if (i) f.macros.start(f.device,attached,startup)
      await f.phase('uncertain')
      await vi.waitFor(() => expect(f.run().stdout).toContain('healthy'))
      expect(JSON.stringify(f.macros.console.since(0))).not.toContain('device-mode')
    }
    expect(inputs).toEqual(['device-mode','status','status'])
    expect(channels).toHaveLength(1)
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
      const end = await f.phase('input')
      expect(() => f.macros.macroInput(f.device.id,id,'stale', 'ready')).toThrow()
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
  const startup = {username:'operator',password:'fixture-password',body:'enter-mode'}
  const attached = {...f.macro,startup:{id:'file',name:'setup.txt'},commands:''}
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
    if (outcome === 'denied') {
      expect(f.run().stdout).toContain('Access denied\r\nDevice> ')
      expect(f.run().stderr).toBe('')
      expect(f.macros.console.since(0).entries).toContainEqual(expect.objectContaining({text:'Access denied\r\nDevice> ',error:true}))
    }
  } finally {await f.close()}
})

it('preserves manual debug login and echo masking for file-only sessions', async () => {
  const f = await fixture()
  const startup = {username:'operator',password:'fixture-password',body:'enter-mode'}
  const attached = {...f.macro,startup:{id:'file',name:'setup.txt'},commands:''}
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
    expect(inputs).toEqual(['enter-mode','extra-secret'])
    expect(f.run().stdout).not.toContain('ra-secret')
    expect(JSON.stringify(f.macros.console.since(0))).not.toContain('ra-secret')
  } finally {await f.close()}
})

it('keeps manual input available for a file-only custom challenge', async () => {
  const f = await fixture()
  const startup = {username:'operator',password:'fixture-password',body:'enter-mode'}
  const attached = {...f.macro,startup:{id:'file',name:'setup.txt'},commands:''}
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
    const custom = await f.phase('input')
    expect(custom.canConfirmReady).toBe(false)
    f.macros.macroInput(f.device.id,id,custom.inputToken!,'password','secret-value')
    const ready = await f.phase('input')
    f.macros.macroInput(f.device.id,id,ready.inputToken!,'ready')
    await f.phase('uncertain')
    expect(inputs).toEqual(['enter-mode','secret-value'])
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
      await f.phase('uncertain')
      await vi.waitFor(() => expect(f.run().stdout).toContain('debug#'))
    }
    expect(count).toBe(3)
    expect(f.users).toEqual(['operator','other'])
  } finally {await f.close()}
})

it('keeps interleaved SSH extended data out of PTY stdout and preserves remote shell status', async () => {
  const f = await fixture()
  const startup = {username:'operator',password:'fixture-password',body:'show'}
  const attached = {...f.macro,startup:{id:'file',name:'setup.txt'},commands:''}
  f.onShell(channel => {
    channel.write('Device>')
    channel.on('data',() => {
      const value = Buffer.from('결과\r\n')
      channel.write(value.subarray(0,1))
      channel.stderr.write('remote failure\r\nsecond line\r\n')
      channel.write(value.subarray(1))
      channel.exit(17)
      channel.end()
    })
  })
  try {
    const id = f.macros.start(f.device,attached,startup)
    f.macros.trust(f.device.id,id,(await f.phase('host-key')).fingerprint!)
    const result = await f.phase('uncertain')
    expect(result).toMatchObject({exitCode:17, stdout:'Device>결과\r\n', stderr:'remote failure\r\nsecond line\r\n'})
    const remote = f.macros.console.since(0).entries.filter(e => e.text.includes('remote failure') || e.text.includes('결과\r\n'))
    expect(remote.map(({text,error}) => [text,error])).toEqual([
      ['remote failure\r\nsecond line\r\n',true], ['결과\r\n',false],
    ])
  } finally {await f.close()}
})

it('sends startup lines without output, waits locally, and continues to the macro body in the same shell', async () => {
  const f = await fixture()
  const startup = {username:'operator',password:'fixture-password',body:'first-command\nsleep 0.25\n\nfirst-command argument\n'}
  const attached = {...f.macro,startup:{id:'file',name:'setup.txt'},commands:'id'}
  const input:string[] = []
  const times:number[] = []
  f.onShell(channel => {
    channel.on('data',(data:Buffer) => {
      const line = data.toString().replace(/\r$/, '')
      input.push(line)
      times.push(performance.now())
      if (line === 'first-command') channel.stderr.write('no prompt here\r\n')
      if (line === 'first-command argument') channel.write('first-command argument\r\nfirst-command\r\noutput\r\noperator@box:~$ ')
      if (line === 'id') channel.write('id\r\naccount detail\r\noperator@box:~$ ')
    })
  })
  try {
    const id = f.macros.start(f.device,attached,startup)
    f.macros.trust(f.device.id,id,(await f.phase('host-key')).fingerprint!)
    await vi.waitFor(() => expect(input).toEqual(['first-command','','first-command argument','id']))
    await vi.waitFor(() => expect(f.run().stdout).toContain('account detail'))
    const result = await f.phase('uncertain')
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(225)
    expect(result.stdout).toContain('output')
    expect(result.stdout).not.toMatch(/first-command|argument/)
  } finally {await f.close()}
})

it.skipIf(process.platform !== 'linux')('sends the file into a real PTY and lets the operator confirm the final bare prompt', async () => {
  const f = await fixture()
  const startup = {username:'operator',password:'fixture-password',body:'pwd\nsleep .125\n\nls'}
  const macro = {...f.macro,startup:{id:'file',name:'work.txt'},commands:''}
  const input: string[] = []
  f.onShell(channel => {
    channel.on('data',(chunk:Buffer) => input.push(chunk.toString()))
    attachBash(channel,f.directory,'# ')
  })
  try {
    const id = f.macros.start(f.device,macro,startup)
    f.macros.trust(f.device.id,id,(await f.phase('host-key')).fingerprint!)
    await vi.waitFor(() => {
      expect(f.run()).toMatchObject({phase:'input', canConfirmReady:true})
      expect(f.run().stdout).toContain('nested')
    })
    expect(input.join('')).toBe('pwd\r\rls\r')
    f.macros.macroInput(f.device.id,id,f.run().inputToken!,'ready')
    const result = await f.phase('uncertain')
    expect(result.stdout).toContain('nested')
    expect(input.join('')).toBe('pwd\r\rls\r')
  } finally {await f.close()}
})

it.each(['eof','exit'])('drops the post-login queue on a remote %s and preserves the macro body', async ending => {
  const f = await fixture()
  const startup = {username:'operator',password:'fixture-password',body:'pwd\nsleep .2\nls'}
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

it('plays the shell commands after credentials alone without waiting for any device output', async () => {
  const f = await fixture()
  const received: string[] = []
  let channel: ServerChannel | undefined
  f.onShell(opened => {
    channel = opened
    opened.on('data', (data:Buffer) => received.push(data.toString()))
  })
  const macro = {...f.macro,startup:{id:'file',name:'login.txt'},commands:'키워드1\r\nsleep 1\r\nsleep1\r\n\r\n키워드2\r\n키워드3\r\n'}
  try {
    const id = f.macros.start(f.device,macro,{username:'operator',password:'fixture-password',body:''})
    f.macros.trust(f.device.id,id,(await f.phase('host-key')).fingerprint!)
    await vi.waitFor(() => expect(received.join('')).toBe('키워드1\r'))
    await new Promise(resolve => setTimeout(resolve, 350))
    expect(received.join('')).toBe('키워드1\r')
    expect(f.run().phase).toBe('running')
    await f.phase('uncertain')
    await vi.waitFor(() => expect(received.join('')).toBe('키워드1\rsleep1\r\r키워드2\r키워드3\r'))
    expect(f.run().inputToken).toBeUndefined()
    channel!.write('장비 처리 결과\r\n')
    await vi.waitFor(() => expect(f.run().stdout).toContain('장비 처리 결과'))
  } finally {await f.close()}
})

it.each(['disconnect','remote EOF'])('cancels the remaining shell commands during local sleep on %s', async ending => {
  const f = await fixture()
  const input: string[] = []
  f.onShell(channel => channel.on('data', (data:Buffer) => {
    input.push(data.toString())
    if (ending === 'remote EOF') channel.eof()
  }))
  try {
    const macro = {...f.macro,startup:{id:'file',name:'login.txt'},commands:'first\nsleep .25\nsecond'}
    const id = f.macros.start(f.device,macro,{username:'operator',password:'fixture-password',body:''})
    f.macros.trust(f.device.id,id,(await f.phase('host-key')).fingerprint!)
    await vi.waitFor(() => expect(input).toEqual(['first\r']))
    if (ending === 'disconnect') f.macros.disconnect(f.device.id)
    await f.phase(ending === 'disconnect' ? 'cancelled' : 'uncertain')
    await new Promise(resolve => setTimeout(resolve,300))
    expect(input).toEqual(['first\r'])
  } finally {await f.close()}
})
