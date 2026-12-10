import {tr} from '../../shared/locale'
import {randomUUID} from 'node:crypto'
import {StringDecoder} from 'node:string_decoder'
import type {ClientChannel} from 'ssh2'
import type {DeviceMacroInputAction, DeviceMacroRun} from '../../shared/device-rail'
import {PostLoginFile} from '../termrail/post-login-file'
import {TerminalSecretEcho} from '../termrail/terminal-secret-echo'
import type {TermRailStartup} from '../termrail/startup-files'
import {isStartupPasswordPrompt, StartupPrompt} from '../termrail/startup-prompt'

const plain = (text:string) => text.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-?]*[ -/]*[@-~]/gu, '')
const rejected = /(?:access|permission) denied|auth(?:entication)? failed|login incorrect|(?:incorrect|invalid|wrong|bad) password|인증 실패|비밀번호.{0,12}(?:틀|오류|불일치)/iu
const question = /[?？:：]\s*$|\b(?:press|choose|select)\b|--more--|[\[(](?:y\/n|yes\/no)[\])]/iu
const validLine = (line:unknown):line is string => typeof line === 'string' && !!line.trim()
  && line.length <= 32 * 1024 && !/[\x00-\x1f\x7f-\x9f\u2028\u2029]/u.test(line)

interface ShellEvents {
  changed: () => void
  authorized: () => boolean
  publishable: (chunk:Buffer, stderr:boolean) => Buffer
  errorText: (error:Error) => string
  output: (run:DeviceMacroRun, stream:'stdout'|'stderr', text:string, error:boolean) => void
  finish: (phase:'uncertain'|'failed'|'cancelled', message:string, error?:boolean) => void
  invalidated: () => void
}

export class InteractiveMacroShell {
  private run?:DeviceMacroRun
  private closed = false
  private sentRun?:DeviceMacroRun
  private filePlayback?:PostLoginFile
  private startupUsername?:string
  private readyAfterFile?:string
  private afterPassword = false
  private preparedPrompt?:string
  private reusable = false
  private manualDeadline?:NodeJS.Timeout
  private previousLine?:string
  private previousPrompt = ''
  private prompt = new StartupPrompt()
  private readonly outputDecoders = {stdout:new StringDecoder('utf8'), stderr:new StringDecoder('utf8')}
  private safeTail = ''
  private protocolTail = ''
  private readonly protocolDecoder = new StringDecoder('utf8')
  private secret?:TerminalSecretEcho
  private manualEcho?:TerminalSecretEcho
  private fileEcho:TerminalSecretEcho[] = []

  constructor(readonly fileId:string, readonly macroId:string, private readonly channel:ClientChannel,
    private readonly events:ShellEvents) {
    channel.on('data', (chunk:Buffer) => this.receive(chunk,'stdout'))
    channel.stderr.on('data', (chunk:Buffer) => this.receive(chunk,'stderr'))
    channel.once('exit', (code:number|null) => {
      const run = this.run ?? this.sentRun
      if (run && typeof code === 'number') run.exitCode = code
      if (this.filePlayback || this.sentRun) this.lost()
    })
    channel.once('end', () => { if (this.filePlayback || this.sentRun) this.lost() })
    channel.once('close', () => this.lost())
    channel.on('error', (error:Error) => this.lost(error))
    channel.stderr.on('error', (error:Error) => this.lost(error))
  }

  canReuse(fileId:string) {
    return this.fileId === fileId && this.reusable && !this.closed && this.channel.writable &&
      !this.channel.readableLength && !this.channel.stderr.readableLength
  }

  start(run:DeviceMacroRun, body:string, startup?:TermRailStartup) {
    this.run = run
    this.sentRun = undefined
    this.reusable = false
    run.phase = 'running'
    if (!startup) return this.playBody(run,body)
    this.startupUsername = startup.username
    this.prompt = new StartupPrompt(undefined, {username: startup.username, shellOnly:true})
    this.filePlayback = new PostLoginFile(startup.body, {
      writable: () => this.writable(),
      send: (line, written) => this.send(line, {written}),
      stopped: () => this.complete('uncertain',tr("남은 시작 파일 입력을 전송하지 못했습니다.")),
      done: () => {
        this.filePlayback = undefined
        const prompt = this.readyAfterFile
        this.readyAfterFile = undefined
        if (body.trim()) {
          this.preparedPrompt = prompt
          return this.playBody(run,body)
        }
        this.startupUsername = undefined
        if (prompt) this.complete('uncertain',tr("장비 프롬프트 복귀 · 명령 결과 확인 필요"))
        else if (isStartupPasswordPrompt(this.lastLine())) this.wait('debug-password',false)
        else this.armManual()
      },
    })
    // A fast file can submit another line before the device echoes the previous one.
    this.fileEcho = [...new Set(this.filePlayback.commands)].sort((a,b) => b.length - a.length)
      .map(line => new TerminalSecretEcho(line))
    this.filePlayback.start()
  }

  private writable() {
    return !this.closed && this.channel.writable && !this.channel.readableEnded && this.events.authorized()
  }

  private playBody(run:DeviceMacroRun, body:string) {
    this.filePlayback = new PostLoginFile(body, {
      writable: () => this.writable(),
      send: (line,written) => this.send(line,{written}),
      stopped: () => this.complete('uncertain',tr("남은 셸 명령을 전송하지 못했습니다.")),
      done: () => {
        this.filePlayback = undefined
        this.sentRun = run
        this.run = undefined
        // A completed write acknowledges delivery to SSH, not execution by the device.
        // Keep this PTY available for late output until the next run or disconnect.
        this.events.finish('uncertain',tr("셸 명령 전송 완료 · 장비 결과 확인 필요"))
      },
    })
    this.filePlayback.start()
  }

  input(runId:string, token:string, action:DeviceMacroInputAction, value?:string):boolean {
    const run = this.run
    if (this.channel.readableLength || this.channel.stderr.readableLength) return false
    if (!run || run.id !== runId || !run.inputToken || run.inputToken !== token || this.closed) return false
    if (action === 'cancel') {
      this.complete('cancelled',tr("사용자가 매크로 실행을 취소했습니다."))
      return true
    }
    if (action === 'password' && (run.phase === 'debug-password' || run.phase === 'input')) {
      if (!validLine(value) || value.length > 4096) return false
      this.secret?.dispose()
      this.secret = new TerminalSecretEcho(value)
      this.afterPassword = true
      this.send(value, {password:true})
      return true
    }
    if (run.phase !== 'input') return false
    if (action === 'ready' && run.canConfirmReady) {
      this.afterPassword = false
      this.complete('uncertain',tr("장비 프롬프트 복귀 · 명령 결과 확인 필요"))
      return true
    }
    if (action === 'line' && validLine(value)) {
      this.preparedPrompt ??= this.lastLine()
      this.send(value, {hideEcho:true})
      return true
    }
    return false
  }

  private lastLine() {return plain(this.protocolTail).trimEnd().split(/[\r\n]/u).at(-1)?.trim() ?? ''}

  private receive(chunk:Buffer, stream:'stdout'|'stderr') {
    if (this.closed || !chunk.length) return
    const run = this.run ?? this.sentRun
    if (!run) return this.dispose()
    const stderr = stream === 'stderr'
    const secretSafe = this.secret?.push(chunk,stderr) ?? chunk
    const safe = this.protectFileEcho(secretSafe, stderr)
    this.protocolTail = (this.protocolTail + this.protocolDecoder.write(secretSafe)).slice(-4096)
    const denied = this.afterPassword && rejected.test(plain(this.protocolTail))
    const output = this.outputDecoders[stream].write(this.events.publishable(safe,stderr))
    if (output) {
      this.events.output(run,stream,output,stderr || denied)
      this.safeTail = (this.safeTail + output).slice(-4096)
    }
    const last = this.lastLine()
    if (this.afterPassword && (denied || isStartupPasswordPrompt(last))) {
      return this.complete('failed',tr("디버그 인증이 거부되었습니다."))
    }
    const signal = this.prompt.push(chunk)
    const promptReady = signal === 'prompt' && !stderr && !this.channel.readableLength && !this.channel.stderr.readableLength
    if (this.filePlayback) {
      this.readyAfterFile = promptReady && !this.prompt.bareShell ? last : undefined
      return
    }
    if (this.sentRun) {
      this.reusable = promptReady && !this.prompt.bareShell && (!this.preparedPrompt || this.preparedPrompt === last)
      if (this.reusable) this.preparedPrompt = last
      return
    }
    if (isStartupPasswordPrompt(last)) {
      return this.wait('debug-password',false)
    }
    const onlyLine = !/[\r\n]/u.test(plain(this.protocolTail).trimEnd())
    const echoedLine = this.previousPrompt && last.startsWith(this.previousPrompt)
      ? last.slice(this.previousPrompt.length).trimStart() : last
    const isEcho = /^\*+$/u.test(last) || (this.previousLine && (this.previousLine === echoedLine ||
      (onlyLine && !!echoedLine && this.previousLine.startsWith(echoedLine))))
    if (!last || isEcho || !secretSafe.length) {
      this.clearInput()
      this.armManual()
      this.events.changed()
      return
    }
    if (promptReady && !this.prompt.bareShell && !this.afterPassword && (!this.preparedPrompt || last === this.preparedPrompt)) {
      return this.complete('uncertain',tr("장비 프롬프트 복귀 · 명령 결과 확인 필요"))
    }
    this.wait('input',!question.test(last))
  }

  private armManual() {
    clearTimeout(this.manualDeadline)
    this.manualDeadline = setTimeout(() => {
      if (this.run?.phase === 'running') this.wait('input',false)
    },10_000)
    this.manualDeadline.unref()
  }

  private wait(phase:'input'|'debug-password', ready:boolean) {
    clearTimeout(this.manualDeadline)
    const run = this.run!
    run.phase = phase
    run.inputToken = randomUUID()
    run.promptOutput = this.safeTail.slice(-2048)
    run.canConfirmReady = ready
    run.message = phase === 'debug-password' ? tr("장비가 디버그 비밀번호를 요청했습니다.")
      : tr("장비 출력을 확인하고 다음 입력을 선택하세요.")
    this.events.changed()
  }

  private clearInput() {
    const run = this.run!
    run.phase = 'running'
    delete run.message
    delete run.inputToken
    delete run.canConfirmReady
    delete run.promptOutput
  }

  private send(line:string, {password = false, hideEcho = false, written}: {
    password?:boolean; hideEcho?:boolean; written?:() => void
  } = {}) {
    if (!this.events.authorized()) {
      return this.complete('failed',tr("호스트 키를 확인할 수 없습니다. 다시 연결하세요."))
    }
    this.previousPrompt = this.lastLine()
    this.previousLine = password ? undefined : line.trim()
    const session = this.startupUsername ? {username:this.startupUsername, shellOnly:true} : undefined
    this.prompt = new StartupPrompt(password ? undefined : line, session)
    this.readyAfterFile = undefined
    this.safeTail = ''
    this.protocolTail = ''
    this.manualEcho?.dispose()
    this.manualEcho = hideEcho ? new TerminalSecretEcho(line) : undefined
    this.clearInput()
    if (!written) {
      this.armManual()
      this.events.changed()
    }
    try {
      this.channel.write(line + '\r', (error?: Error | null) => {
        if (error) this.lost(error)
        else written?.()
      })
    } catch (error) {this.lost(error instanceof Error ? error : undefined)}
  }

  private complete(phase:'uncertain'|'failed'|'cancelled', message:string, isError = phase === 'failed') {
    clearTimeout(this.manualDeadline)
    this.clearInput()
    this.filePlayback?.dispose()
    this.filePlayback = undefined
    this.run = undefined
    this.clearFileEcho()
    this.sentRun = undefined
    this.events.finish(phase,message,isError)
    if (!this.reusable) this.dispose()
  }

  private protectFileEcho(chunk:Buffer, stderr:boolean) {
    for (const filter of this.fileEcho) {
      if (!chunk.length) break
      chunk = filter.push(chunk,stderr)
    }
    if (chunk.length && this.manualEcho) chunk = this.manualEcho.push(chunk,stderr)
    return chunk
  }

  private clearFileEcho() {
    for (const filter of this.fileEcho) filter.dispose()
    this.fileEcho = []
    this.manualEcho?.dispose()
    this.manualEcho = undefined
  }

  protectError(message:string):string {
    const raw = Buffer.from(message)
    return this.protectFileEcho(this.secret?.push(raw,true) ?? raw,true).toString('utf8')
  }

  private lost(error?:Error) {
    if (this.closed) return
    if (!this.run) return this.dispose()
    const status = this.run.exitCode === undefined ? tr("연결 종료") : tr("셸 종료 코드 ") + this.run.exitCode
    this.complete('uncertain',error ? this.events.errorText(error) : status + tr(" · 결과 확인 필요"),true)
  }

  dispose() {
    if (this.closed) return
    this.closed = true
    clearTimeout(this.manualDeadline)
    this.filePlayback?.dispose()
    this.filePlayback = undefined
    this.run = undefined
    this.clearFileEcho()
    this.sentRun = undefined
    this.secret?.dispose()
    this.channel.close()
    this.events.invalidated()
  }
}
