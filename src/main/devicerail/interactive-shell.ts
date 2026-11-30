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
const lines = (source:string) => source.split(/\r?\n/u).filter(line => line.trim()).reverse()

interface ShellEvents {
  changed: () => void
  authorized: () => boolean
  publishable: (chunk:Buffer, stderr:boolean) => Buffer
  errorText: (error:Error) => string
  output: (text:string, error:boolean) => void
  finish: (phase:'uncertain'|'failed'|'cancelled', message:string, error?:boolean) => void
  invalidated: () => void
}

export class InteractiveMacroShell {
  private run?:DeviceMacroRun
  private closed = false
  private startupLines:string[] = []
  private bodyLines:string[] = []
  private fileOnly = false
  private filePlayback?:PostLoginFile
  private reviewed = false
  private afterPassword = false
  private discardedTail = false
  private preparedPrompt?:string
  private reusable = false
  private manualDeadline?:NodeJS.Timeout
  private previousLine?:string
  private previousPrompt = ''
  private prompt = new StartupPrompt()
  private readonly decoder = new StringDecoder('utf8')
  private safeTail = ''
  private protocolTail = ''
  private readonly protocolDecoder = new StringDecoder('utf8')
  private secret?:TerminalSecretEcho
  private fileEcho?:TerminalSecretEcho

  constructor(readonly fileId:string, readonly macroId:string, private readonly channel:ClientChannel,
    private readonly events:ShellEvents) {
    channel.on('data', (chunk:Buffer) => this.receive(chunk,false))
    channel.stderr.on('data', (chunk:Buffer) => this.receive(chunk,true))
    channel.once('exit', (code:number|null) => {
      if (this.run && typeof code === 'number') this.run.exitCode = code
      if (this.filePlayback) this.lost()
    })
    channel.once('end', () => { if (this.filePlayback) this.lost() })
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
    this.bodyLines = lines(body)
    this.fileOnly = !this.bodyLines.length
    this.startupLines = startup && startup.mode !== 'lines' ? lines(startup.body) : []
    this.reviewed = !!startup?.interactive
    this.reusable = false
    this.discardedTail = false
    run.phase = 'running'
    if (!startup) this.advance(this.preparedPrompt!)
    else if (startup.mode === 'lines') {
      this.filePlayback = new PostLoginFile(startup.body, startup.username, {
        writable: () => !this.closed && this.channel.writable && !this.channel.readableEnded && this.events.authorized() &&
          !this.channel.readableLength && !this.channel.stderr.readableLength,
        send: line => this.send(line, true),
        stopped: () => this.complete('uncertain','셸 입력 상태가 바뀌어 남은 시작 명령을 중단했습니다.'),
        done: () => {
          this.filePlayback = undefined
          this.afterPassword = false
          this.advance(this.lastLine())
        },
      })
      this.armManual()
    } else {
      if (this.startupLines.length) this.prompt = new StartupPrompt(undefined, {})
      this.armManual()
    }
  }

  input(runId:string, token:string, action:DeviceMacroInputAction, value?:string):boolean {
    const run = this.run
    if (this.channel.readableLength || this.channel.stderr.readableLength) return false
    if (!run || run.id !== runId || !run.inputToken || run.inputToken !== token || this.closed) return false
    if (action === 'cancel') {
      this.complete('cancelled','사용자가 매크로 실행을 취소했습니다.')
      return true
    }
    if (action === 'password' && (run.phase === 'debug-password' || run.phase === 'input')) {
      if (!validLine(value) || value.length > 4096) return false
      this.discardLegacyTail()
      this.secret?.dispose()
      this.filePlayback?.manualInput(true)
      this.secret = new TerminalSecretEcho(value)
      this.afterPassword = true
      this.send(value, false, true)
      return true
    }
    if (run.phase !== 'input') return false
    if (action === 'ready' && run.canConfirmReady) {
      this.afterPassword = false
      if (this.filePlayback) return this.filePlayback.confirmShell()
      this.advance(this.lastLine())
      return true
    }
    if (action === 'line' && validLine(value)) {
      if (this.filePlayback) {
        this.filePlayback.manualInput(true)
        this.send(value, true)
        return true
      }
      if (!this.startupLines.length) this.preparedPrompt ??= this.lastLine()
      const queued = this.startupLines.length ? this.startupLines : this.bodyLines
      if (queued.at(-1) === value) queued.pop()
      this.send(value, true)
      return true
    }
    return false
  }

  private lastLine() {return plain(this.protocolTail).trimEnd().split(/[\r\n]/u).at(-1)?.trim() ?? ''}

  private receive(chunk:Buffer, error:boolean) {
    if (this.closed || !chunk.length) return
    const run = this.run
    // An unsolicited byte means that the last confirmed prompt is no longer current.
    if (!run) return this.dispose()
    const secretSafe = this.secret?.push(chunk,error) ?? chunk
    const safe = this.fileEcho?.push(secretSafe,error) ?? secretSafe
    this.protocolTail = (this.protocolTail + this.protocolDecoder.write(secretSafe)).slice(-4096)
    const denied = this.afterPassword && rejected.test(plain(this.protocolTail))
    const output = this.decoder.write(this.events.publishable(safe,error))
    if (output) {
      this.events.output(output,error || denied)
      this.safeTail = (this.safeTail + output).slice(-4096)
    }
    const last = this.lastLine()
    if (this.afterPassword && (denied || isStartupPasswordPrompt(last))) {
      return this.complete('failed','디버그 인증이 거부되었습니다.')
    }
    const file = this.filePlayback
    if (file) {
      const signal = file.receive(chunk, error)
      if (this.filePlayback !== file) return
      if (!file.preparing) {
        this.afterPassword = false
        clearTimeout(this.manualDeadline)
        this.clearInput()
        this.events.changed()
      } else if (isStartupPasswordPrompt(last)) this.wait('debug-password',false)
      else if (signal === 'manual') this.wait('input',file.needsConfirmation)
      return
    }
    const signal = this.prompt.push(chunk)
    if (isStartupPasswordPrompt(last)) {
      this.discardLegacyTail()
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
    // Only the initial startup line accepts a plain equipment prompt. After a
    // submission the parser requires integration markers or operator confirmation.
    if (signal === 'prompt' && !this.afterPassword && !error && !this.channel.readableLength &&
        !this.channel.stderr.readableLength && (!this.preparedPrompt || last === this.preparedPrompt)) {
      return this.advance(last)
    }
    this.wait('input',!question.test(last))
  }

  private discardLegacyTail() {
    if (!this.reviewed && this.startupLines.length) {
      this.startupLines = []
      this.discardedTail = true
    }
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
    run.message = this.discardedTail ? '추가 인증 이후 기존 파일의 남은 줄은 건너뜁니다. 비밀번호 줄을 제거하고 다시 첨부하세요.'
      : this.filePlayback?.needsConfirmation ? '작업 셸(#)을 확인한 뒤 셸 준비 확인을 누르세요.'
      : phase === 'debug-password' ? '장비가 디버그 비밀번호를 요청했습니다.'
      : '장비 출력을 확인하고 다음 입력을 선택하세요.'
    this.events.changed()
  }

  private advance(prompt:string) {
    const source = this.startupLines.length > 0
    const next = (source ? this.startupLines : this.bodyLines).pop()
    if (!source) this.preparedPrompt ??= prompt
    if (next !== undefined) {
      if (!validLine(next)) return this.complete('failed','대화형 명령은 제어 문자가 없는 한 줄이어야 합니다.')
      return this.send(next,source)
    }
    this.reusable = !this.fileOnly && this.preparedPrompt === prompt && !question.test(prompt)
    this.complete('uncertain','장비 프롬프트 복귀 · 명령 결과 확인 필요')
  }

  private clearInput() {
    const run = this.run!
    run.phase = 'running'
    delete run.message
    delete run.inputToken
    delete run.canConfirmReady
    delete run.promptOutput
  }

  private send(line:string, hideEcho:boolean, password = false) {
    if (!this.events.authorized()) {
      return this.complete('failed','호스트 키를 확인할 수 없습니다. 다시 연결하세요.')
    }
    this.previousPrompt = this.lastLine()
    this.previousLine = password ? undefined : line.trim()
    this.prompt = new StartupPrompt(password ? undefined : line)
    this.safeTail = ''
    this.protocolTail = ''
    this.fileEcho?.dispose()
    this.fileEcho = hideEcho && line ? new TerminalSecretEcho(line) : undefined
    this.clearInput()
    this.armManual()
    this.events.changed()
    try {
      this.channel.write(line + '\r', (error?: Error | null) => {if (error) this.lost(error)})
    } catch (error) {this.lost(error instanceof Error ? error : undefined)}
  }

  private complete(phase:'uncertain'|'failed'|'cancelled', message:string, isError = phase === 'failed') {
    clearTimeout(this.manualDeadline)
    this.clearInput()
    this.filePlayback?.dispose()
    this.filePlayback = undefined
    this.run = undefined
    this.startupLines = []
    this.bodyLines = []
    this.events.finish(phase,message,isError)
    if (!this.reusable) this.dispose()
  }

  protectError(message:string):string {
    const raw = Buffer.from(message)
    const safe = this.secret?.push(raw,true) ?? raw
    return (this.fileEcho?.push(safe,true) ?? safe).toString('utf8')
  }

  private lost(error?:Error) {
    if (this.closed) return
    if (!this.run) return this.dispose()
    const status = this.run.exitCode === undefined ? '연결 종료' : '셸 종료 코드 ' + this.run.exitCode
    this.complete('uncertain',error ? this.events.errorText(error) : status + ' · 결과 확인 필요',true)
  }

  dispose() {
    if (this.closed) return
    this.closed = true
    clearTimeout(this.manualDeadline)
    this.filePlayback?.dispose()
    this.filePlayback = undefined
    this.run = undefined
    this.startupLines = []
    this.bodyLines = []
    this.secret?.dispose()
    this.fileEcho?.dispose()
    this.channel.close()
    this.events.invalidated()
  }
}
