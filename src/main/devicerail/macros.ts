import {tr} from '../../shared/locale'
import {createHash, randomUUID} from 'node:crypto'
import {StringDecoder} from 'node:string_decoder'
import {Client, type NextAuthHandler} from 'ssh2'
import type {DeviceMacro, DeviceMacroInputAction, DeviceMacroRun, DeviceMacroState, RailDevice} from '../../shared/device-rail'
import type {TermRailEndpoint} from '../../shared/termrail-ssh'
import {SecretEcho} from '../termrail/secret-echo'
import {TerminalSecretEcho} from '../termrail/terminal-secret-echo'
import {SshHostKeys} from '../termrail/ssh-host-keys'
import type {TermRailStartup} from '../termrail/startup-files'
import {DeviceConsoleBuffer} from './console-buffer'
import {InteractiveMacroShell} from './interactive-shell'
import {macroScript} from './macro-script'

export class DeviceMacroError extends Error {}
const stale = () => new DeviceMacroError(tr("이 매크로 실행은 더 이상 해당 입력을 기다리지 않습니다."))
const unknownResult = () => tr('연결 종료 · 결과 확인 필요')

class MacroConnection {
  private readonly client = new Client()
  private closed = false
  private fingerprint?: string
  private approve?: (ok:boolean) => void
  private authenticate?: NextAuthHandler
  private deadline?: NodeJS.Timeout
  private outputUpdate?: NodeJS.Timeout
  private pending?: {run:DeviceMacroRun; commands:string; signal?:string; fileId?:string; startup?:TermRailStartup}
  private shell?:InteractiveMacroShell
  private prepared?:InteractiveMacroShell
  private readonly sshEcho = new Map<'stdout'|'stderr'|'error', SecretEcho[]>()
  private terminalEcho:TerminalSecretEcho[] = []
  private lastPhase?:DeviceMacroRun['phase']
  account?: string

  constructor(
    readonly endpoint: TermRailEndpoint,
    private readonly keys: SshHostKeys,
    private readonly notify: () => void,
    private readonly console:DeviceConsoleBuffer,
    private readonly removed: () => void,
  ) {}

  get active() {return this.pending?.run}

  private changed() {
    const run = this.active
    if (run && run.phase !== this.lastPhase) {
      this.console.write(run)
      this.lastPhase = run.phase
    }
    this.notify()
  }

  forgetMacro(macroId:string) {
    if (this.prepared?.macroId === macroId) this.prepared.dispose()
  }

  private trusted() {
    try {return !!this.fingerprint && this.keys.get() === this.fingerprint}
    catch {return false}
  }

  reusable(device:RailDevice, username?:string) {
    if (username && this.account !== username) return false
    if (device.host !== this.endpoint.host || device.port !== this.endpoint.port || !this.account) return false
    return this.trusted()
  }

  start(run:DeviceMacroRun, commands:string, fileId?:string, startup?:TermRailStartup) {
    this.pending = {run,commands,fileId,startup}
    this.lastPhase = undefined
    this.changed()
    if (this.account) return this.execute()
    this.arm(30_000, tr("SSH 연결 시간이 초과되었습니다."))
    this.client.on('error', error => this.close(this.errorText(error)))
    this.client.once('close', () => this.close(tr('SSH 연결이 종료되었습니다.'), false, true))
    this.client.on('change password', () => this.close(tr("서버에서 비밀번호 변경을 요구했습니다.")))
    this.client.once('ready', () => {
      if (this.closed || !run.account || !this.fingerprint) return this.close(tr("SSH 인증에 실패했습니다."))
      this.account = run.account
      this.execute()
    })
    try {
      this.client.connect({
        ...this.endpoint, username:'', readyTimeout:0, keepaliveInterval:30_000, keepaliveCountMax:3,
        hostVerifier:(key:Buffer, verify:(ok:boolean)=>void) => {
          if (this.closed) return verify(false)
          const presented = 'SHA256:' + createHash('sha256').update(key).digest('base64').replace(/=+$/, '')
          if (this.fingerprint) return verify(presented === this.fingerprint)
          try {
            const previous = this.keys.get()
            run.fingerprint = presented
            if (previous === presented) {
              this.fingerprint = presented
              return verify(true)
            }
            run.previousFingerprint = previous
            run.phase = 'host-key'
            this.approve = verify
            this.arm(120_000, tr("호스트 키 확인 시간이 초과되었습니다."))
            this.changed()
          } catch {this.close(tr("저장된 호스트 키를 확인할 수 없습니다."))}
        },
        authHandler:(_methods, _partial, next) => {
          if (this.closed) return
          if (!this.fingerprint || run.account || this.authenticate) return this.close(tr("SSH 인증에 실패했습니다."))
          this.authenticate = next
          run.phase = 'login'
          if (this.pending?.startup) {
            const {username,password} = this.pending.startup
            this.login(run.id,username,password)
            return
          }
          this.arm(120_000, tr("로그인 입력 시간이 초과되었습니다."))
          this.changed()
        },
      })
    } catch (error) {this.close(error instanceof Error ? this.errorText(error) : tr("SSH 서버에 연결할 수 없습니다."))}
  }

  trust(id:string, fingerprint:string) {
    const run = this.active
    if (!run || run.id !== id || run.phase !== 'host-key' || !this.approve || run.fingerprint !== fingerprint) throw stale()
    try {this.keys.approve(fingerprint, run.previousFingerprint)}
    catch {
      this.close(tr("호스트 키를 저장할 수 없습니다. 다시 연결해 확인하세요."))
      throw new DeviceMacroError(tr("호스트 키를 저장할 수 없습니다. 다시 연결해 확인하세요."))
    }
    const verify = this.approve
    this.approve = undefined
    this.fingerprint = fingerprint
    run.phase = 'connecting'
    this.arm(30_000, tr("SSH 인증 응답 시간이 초과되었습니다."))
    verify(true)
    this.changed()
  }

  login(id:string, username:string, password:string) {
    const run = this.active
    if (!run || run.id !== id || run.phase !== 'login' || !this.authenticate || !this.fingerprint) throw stale()
    if (typeof username !== 'string' || !username.length || username.length > 256 || /[\x00-\x1f\x7f]/.test(username)
      || typeof password !== 'string' || password.length > 4096) throw new DeviceMacroError(tr("SSH 로그인 입력을 확인하세요."))
    try {
      if (this.keys.get() !== this.fingerprint) return this.close(tr("호스트 키가 바뀌었습니다. 다시 연결해 확인하세요."))
    } catch {return this.close(tr("저장된 호스트 키를 확인할 수 없습니다."))}
    const next = this.authenticate
    this.authenticate = undefined
    run.account = username
    run.phase = 'connecting'
    this.arm(30_000, tr("SSH 인증 응답 시간이 초과되었습니다."))
    // Each independent stream can split a credential at a different byte boundary.
    const protectedText = [password,username,'workrail-user:','workrail-password:'].filter(Boolean)
    this.terminalEcho = protectedText.map(text => new TerminalSecretEcho(text))
    for (const stream of ['stdout','stderr','error'] as const) {
      this.sshEcho.set(stream,protectedText.map(text => new SecretEcho(text)))
    }
    const secret = Buffer.from(password)
    try {
      // ssh2 encodes password bytes synchronously, but its declaration only accepts string.
      // @ts-expect-error ssh2 supports a Buffer password.
      next({type:'password',username,password:secret})
    } catch {this.close(tr("SSH 인증 요청에 실패했습니다."))}
    finally {secret.fill(0)}
    this.changed()
  }

  private publishable(stream:'stdout'|'stderr'|'error', chunk:Buffer):Buffer {
    let safe = chunk
    for (const filter of this.sshEcho.get(stream) ?? []) safe = filter.push(safe)
    return safe
  }

  private errorText(error:Error) {
    const code:unknown = 'code' in error ? error.code : undefined
    const detail = (typeof code === 'string' || typeof code === 'number' ? code + ' · ' : '') + error.message
    const sanitized = this.publishable('error',Buffer.from(detail)).toString('utf8')
    return this.shell?.protectError(sanitized) ?? sanitized
  }

  macroInput(id:string, token:string, action:DeviceMacroInputAction, value?:string) {
    if (this.active?.id !== id || !this.shell) throw stale()
    if (!this.trusted()) {
      this.close(tr("호스트 키를 확인할 수 없습니다. 다시 연결하세요."))
      throw stale()
    }
    if (!this.shell.input(id,token,action,value)) throw stale()
  }

  private interactive(run:DeviceMacroRun, fileId:string, startup:TermRailStartup, commands:string) {
    if (commands.trim() && this.prepared?.canReuse(fileId)) {
      this.shell = this.prepared
      this.arm(300_000,tr("실행 제한 시간 초과 · 결과 확인 필요"))
      this.shell.start(run,commands)
      this.changed()
      return
    }
    this.prepared?.dispose()
    this.client.shell({term:'xterm-256color',rows:24,cols:80}, (error,channel) => {
      if (this.closed || this.active !== run) return channel?.destroy()
      if (error) return this.finish('failed',this.errorText(error))
      const shell = new InteractiveMacroShell(fileId,run.macroId,channel,{
        changed:() => this.changed(),
        authorized:() => this.trusted(),
        publishable:(chunk,stderr) => {
          let safe = chunk
          for (const filter of this.terminalEcho) safe = filter.push(safe,stderr)
          return safe
        },
        errorText:error => this.errorText(error),
        output:(current,text,isError) => {
          // A PTY merges the streams. Keep the same ordering in the result and console.
          const room = 32 * 1024 - current.stdout.length
          current.stdout += text.slice(0,room)
          if (text.length > room) current.truncated = true
          this.console.write(current,text,isError)
          if (!this.outputUpdate) {
            this.outputUpdate = setTimeout(() => {this.outputUpdate = undefined; this.changed()},150)
            this.outputUpdate.unref()
          }
        },
        finish:(phase,message,isError) => {
          if (this.shell !== shell) return
          this.shell = undefined
          this.finish(phase,message,isError)
        },
        invalidated:() => {
          if (this.prepared === shell) this.prepared = undefined
          if (this.shell === shell) this.shell = undefined
        },
      })
      this.shell = shell
      if (commands.trim()) this.prepared = shell
      this.arm(300_000,tr("실행 제한 시간 초과 · 결과 확인 필요"))
      shell.start(run,commands,startup)
      this.changed()
    })
  }

  private execute() {
    const pending = this.pending
    if (!pending || this.closed) return
    const {run,commands} = pending
    run.account = this.account
    run.fingerprint = this.fingerprint
    this.arm(30_000, tr("원격 셸을 여는 시간이 초과되었습니다."))
    try {
      if (pending.fileId && pending.startup) {
        const startup = pending.startup
        delete pending.startup
        return this.interactive(run,pending.fileId,startup,commands)
      }
      this.prepared?.dispose()
      // Reserve the channel before sending any commands. Each exec gets a fresh non-interactive shell.
      this.client.exec('sh -se', (error, channel) => {
        if (this.pending !== pending || this.closed) return channel?.destroy()
        if (error) return this.finish('failed', this.errorText(error))
        run.phase = 'running'
        this.arm(300_000, tr("실행 제한 시간 초과 · 결과 확인 필요"))
        for (const stream of ['stdout','stderr'] as const) {
          const readable = stream === 'stdout' ? channel : channel.stderr
          const decoder = new StringDecoder('utf8')
          const consoleDecoder = new StringDecoder('utf8')
          let remaining = 32 * 1024
          readable.on('data', (chunk:Buffer) => {
            if (this.pending !== pending) return
            const safe = this.publishable(stream,chunk)
            const output = consoleDecoder.write(safe)
            if (output) this.console.write(run,output,stream === 'stderr')
            const size = Math.min(remaining, safe.length)
            const firstTruncation = !run.truncated && safe.length > size
            if (safe.length > size) run.truncated = true
            if (size) {
              remaining -= size
              run[stream] += decoder.write(safe.subarray(0,size))
            }
            if ((output || firstTruncation) && !this.outputUpdate) {
              this.outputUpdate = setTimeout(() => {this.outputUpdate = undefined; this.changed()}, 150)
              this.outputUpdate.unref()
            }
          })
          readable.once('end', () => {
            run[stream] += decoder.end()
            const tail = consoleDecoder.end()
            if (tail) this.console.write(run,tail,stream === 'stderr')
          })
          readable.on('error', error => {if (this.pending === pending) this.close(this.errorText(error))})
        }
        channel.once('exit', (code:number|null, signal?:string) => {
          if (this.pending !== pending) return
          if (typeof code === 'number') run.exitCode = code
          else if (signal) pending.signal = signal.slice(0, 32)
        })
        channel.once('close', () => {
          if (this.pending === pending && !this.finishWithExitStatus()) this.close(unknownResult())
        })
        channel.end(macroScript(commands))
        this.changed()
      })
    } catch (error) {this.close(error instanceof Error ? this.errorText(error) : tr("원격 셸을 열 수 없습니다."))}
  }

  private finishWithExitStatus() {
    if (this.pending?.fileId) return false
    const code = this.active?.exitCode
    if (typeof code === 'number') this.finish(code === 0 ? 'succeeded' : 'failed', tr("종료 코드 ") + code)
    else if (this.pending?.signal) this.finish('failed', tr("종료 신호 ") + this.pending.signal)
    else return false
    return true
  }

  private arm(ms:number, message:string) {
    clearTimeout(this.deadline)
    this.deadline = setTimeout(() => this.close(message), ms)
    this.deadline.unref()
  }

  private finish(phase:DeviceMacroRun['phase'], message:string, error = phase === 'failed') {
    const run = this.active
    if (run) {
      delete run.inputToken
      delete run.canConfirmReady
      delete run.promptOutput
      Object.assign(run, {phase,message,finishedAt:Date.now()})
      this.console.write(run,message,error)
    }
    this.pending = undefined
    clearTimeout(this.outputUpdate)
    this.outputUpdate = undefined
    clearTimeout(this.deadline)
    this.changed()
  }

  close(message = tr("사용자가 연결을 해제했습니다."), cancelled = false, remoteClosed = false) {
    if (this.closed) return
    this.closed = true
    this.removed()
    this.approve = undefined
    this.authenticate = undefined
    this.account = undefined
    this.shell?.dispose()
    this.prepared?.dispose()
    clearTimeout(this.outputUpdate)
    this.client.destroy()
    for (const filters of this.sshEcho.values()) for (const filter of filters) filter.dispose()
    this.sshEcho.clear()
    for (const filter of this.terminalEcho) filter.dispose()
    this.terminalEcho = []
    if (this.finishWithExitStatus()) return
    if (this.active && ['running','input','debug-password'].includes(this.active.phase) && (!cancelled || !this.pending?.fileId))
      this.finish('uncertain', remoteClosed ? unknownResult() : message, true)
    else this.finish(cancelled ? 'cancelled' : 'failed', message)
  }
}

export class DeviceMacros {
  readonly console = new DeviceConsoleBuffer()
  private readonly connections = new Map<string, MacroConnection>()
  private readonly results = new Map<string, Map<string, DeviceMacroRun>>()
  private disposed = false

  constructor(private readonly pinFile:string, private readonly changed:()=>void = () => {}) {}

  state(deviceId:string):DeviceMacroState {
    return {account:this.connections.get(deviceId)?.account, runs:Array.from(this.results.get(deviceId)?.values() ?? [], run => ({...run}))}
  }

  start(device:RailDevice, macro:DeviceMacro, startup?:TermRailStartup) {
    if (!!macro.startup !== !!startup || macro.requiresStartup && !startup) throw new DeviceMacroError(tr("시작 파일을 다시 선택하세요."))
    if (this.disposed) throw new DeviceMacroError(tr("앱이 종료 중입니다."))
    let connection = this.connections.get(device.id)
    if (connection?.active) throw new DeviceMacroError(tr("이 장비에서 이미 매크로를 실행하고 있습니다."))
    if (!connection?.reusable(device,startup?.username)) {
      connection?.close()
      const endpoint = {host:device.host, port:device.port}
      connection = new MacroConnection(endpoint, new SshHostKeys(this.pinFile,endpoint), this.changed, this.console,
        () => this.connections.delete(device.id))
      this.connections.set(device.id,connection)
    }
    const run:DeviceMacroRun = {
      id:randomUUID(), deviceId:device.id, deviceName:device.name, host:device.host, port:device.port,
      macroId:macro.id, macroName:macro.name, startedAt:Date.now(), phase:'connecting', stdout:'',stderr:'',truncated:false,
    }
    const results = this.results.get(device.id) ?? new Map<string,DeviceMacroRun>()
    // Move a replacement to the newest position even when the system clock repeats or goes backwards.
    results.delete(macro.id)
    results.set(macro.id,run)
    this.results.set(device.id,results)
    connection.start(run,macro.commands,macro.startup?.id,startup)
    this.changed()
    return run.id
  }

  trust(deviceId:string, runId:string, fingerprint:string) {
    const connection = this.connections.get(deviceId)
    if (!connection) throw stale()
    connection.trust(runId,fingerprint)
  }

  login(deviceId:string, runId:string, username:string, password:string) {
    const connection = this.connections.get(deviceId)
    if (!connection) throw stale()
    connection.login(runId,username,password)
  }

  macroInput(deviceId:string, runId:string, token:string, action:DeviceMacroInputAction, value?:string) {
    const connection = this.connections.get(deviceId)
    if (!connection) throw stale()
    connection.macroInput(runId,token,action,value)
  }

  disconnect(deviceId:string) {
    this.connections.get(deviceId)?.close(tr("사용자가 연결을 해제했습니다."), true)
  }

  forgetMacro(deviceId:string, macroId:string) {
    if (this.connections.get(deviceId)?.active?.macroId === macroId) this.disconnect(deviceId)
    this.connections.get(deviceId)?.forgetMacro(macroId)
    this.results.get(deviceId)?.delete(macroId)
  }

  remove(deviceId:string) {
    this.results.delete(deviceId)
    this.disconnect(deviceId)
  }

  dispose() {
    this.disposed = true
    for (const id of this.connections.keys()) this.disconnect(id)
    this.results.clear()
  }
}
