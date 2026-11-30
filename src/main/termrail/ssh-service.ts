import { stripVTControlCharacters } from 'node:util'
import { createHash } from 'node:crypto'
import { Client, type ClientCallback, type ClientChannel, type NextAuthHandler } from 'ssh2'
import { startupInputBlocked, isTermRailEndpoint, termRailSessionLimit, type TermRailEndpoint, type TermRailStartupAction, type TermRailSshPhase, type TermRailSshRead } from '../../shared/termrail-ssh'
import { SshHostKeys } from './ssh-host-keys'
import { TerminalSecretEcho } from './terminal-secret-echo'
import { isStartupPasswordPrompt, StartupPrompt } from './startup-prompt'
import { SshOutput } from './ssh-output'
import type { TermRailStartup } from './startup-files'

const deviceQuestion = (line: string) => /[?？:：]\s*(?:\[[^\]]*\]|\([^)]*\))?\s*$|\[(?:y\/n|yes\/no)\]\s*$|--more--|\bpress\s+\[?(?:enter|any key|return)\b/iu.test(line)
const invalid = () => new Error('잘못된 터미널 요청입니다.')

class SshSession {
  private readonly client = new Client()
  private channel?: ClientChannel
  private readonly output = new SshOutput()
  private phase: TermRailSshPhase = 'connecting'
  private message?: string
  private fingerprint?: string
  private previousFingerprint?: string
  private verifiedFingerprint?: string
  private verifyKey?: (trusted: boolean) => void
  private startupLines?: string[]
  private startupPrompt?: StartupPrompt
  private startupInput?: TermRailSshRead['startupInput']
  private startupRevision = 0
  private interactive = false
  private deviceText = ''
  private previousLine?: string
  private canConfirm = false
  private deviceDecoder = new TextDecoder()
  private secretEcho?: TerminalSecretEcho
  private authenticate?: NextAuthHandler
  private pendingWrite?: (error?: Error | null) => void
  private deadline?: ReturnType<typeof setTimeout>
  private cols = 80
  private rows = 24

  constructor(
    private readonly endpoint: TermRailEndpoint,
    private readonly keys: SshHostKeys,
    private startup?: TermRailStartup,
  ) {}

  start() {
    this.armDeadline()
    this.client.on('error', () => this.finish('SSH 서버 연결에 실패했습니다. 주소와 연결 상태를 확인하세요.'))
    this.client.on('close', () => this.finish(this.phase === 'connected' ? undefined : 'SSH 연결이 종료되었습니다.'))
    this.client.on('change password', () => this.finish('서버에서 비밀번호 변경을 요구했습니다.'))
    this.client.once('ready', () => this.startShell())
    try {
      this.client.connect({
        ...this.endpoint,
        // ssh2 requires a config username. The auth handler supplies the actual user only after verification.
        username: '',
        readyTimeout: 0,
        keepaliveInterval: 30_000,
        keepaliveCountMax: 3,
        hostVerifier: (key: Buffer, verify: (trusted: boolean) => void) => {
          if (this.finished) return verify(false)
          const fingerprint = 'SHA256:' + createHash('sha256').update(key).digest('base64').replace(/=+$/, '')
          try {
            if (this.verifiedFingerprint) {
              verify(fingerprint === this.verifiedFingerprint)
              return
            }
            const previous = this.keys.get()
            if (previous === fingerprint) {
              this.verifiedFingerprint = fingerprint
              verify(true)
              return
            }
            if (this.phase !== 'connecting') {
              this.finish('연결 중 서버 호스트 키가 바뀌었습니다.')
              return
            }
            this.clearDeadline()
            this.phase = 'host-key'
            this.previousFingerprint = previous
            this.fingerprint = fingerprint
            this.verifyKey = verify
          } catch {
            this.finish('저장된 호스트 키를 확인할 수 없습니다.')
          }
        },
        authHandler: (_methods, _partial, next) => {
          if (this.finished) return
          if (!this.verifiedFingerprint || this.phase !== 'connecting') {
            this.finish('SSH 인증에 실패했습니다. 아이디와 비밀번호를 확인하세요.')
            return
          }
          this.clearDeadline()
          this.phase = 'login'
          this.authenticate = next
          if (this.startup) {
            const { username, password, body, interactive } = this.startup
            this.startup = undefined
            this.login(username, password, body, interactive)
          }
        },
      })
    } catch {
      this.finish('SSH 서버에 연결할 수 없습니다.')
    }
  }

  private get finished() {
    return this.phase === 'closed' || this.phase === 'failed'
  }

  private clearDeadline() {
    clearTimeout(this.deadline)
    this.deadline = undefined
  }

  private armDeadline(message = 'SSH 서버 응답 시간이 초과되었습니다.') {
    this.clearDeadline()
    this.deadline = setTimeout(() => this.finish(message), 30_000)
    this.deadline.unref()
  }

  trust(fingerprint: string) {
    if (this.phase !== 'host-key' || !this.verifyKey || fingerprint !== this.fingerprint) throw invalid()
    this.keys.approve(fingerprint, this.previousFingerprint)
    this.verifiedFingerprint = fingerprint
    const verify = this.verifyKey
    this.verifyKey = undefined
    this.phase = 'connecting'
    this.armDeadline()
    verify(true)
  }

  get loginEndpoint() {
    if (this.phase !== 'login' || !this.verifiedFingerprint) throw invalid()
    return { ...this.endpoint }
  }

  login(username: string, password: string, startupBody?: string, interactive = false) {
    if (this.phase !== 'login' || !this.authenticate || typeof username !== 'string' || !username.length ||
        username.length > 256 || /[\x00-\x1f\x7f]/.test(username) || typeof password !== 'string' || password.length > 4096)
      throw invalid()
    const next = this.authenticate
    this.authenticate = undefined
    // Pop in file order, without retaining the password or reparsing the file on reattach.
    this.startupLines = startupBody?.split('\n').filter(line => line.trim()).reverse()
    this.interactive = interactive
    this.phase = 'authenticating'
    this.armDeadline('SSH 인증 응답 시간이 초과되었습니다.')
    // ssh2 copies the Buffer into its auth packet synchronously, retaining a reference in curAuth.
    const secret = Buffer.from(password)
    try {
      // @ts-expect-error ssh2 accepts Buffer for password auth; @types/ssh2 currently declares only string.
      next({ type: 'password', username, password: secret })
    } catch {
      this.finish('SSH 인증 요청에 실패했습니다.')
    } finally {
      secret.fill(0)
    }
  }

  private startShell() {
    if (this.phase !== 'authenticating') return this.finish('SSH 인증 상태를 확인할 수 없습니다.')
    const { cols, rows } = this
    const pty = { term: 'xterm-256color', cols, rows }
    this.phase = 'opening-shell'
    this.armDeadline('서버에서 터미널을 여는 시간이 초과되었습니다.')
    const opened: ClientCallback = (error, channel) => {
      if (this.finished) return channel?.destroy()
      if (error) return this.finish('서버에서 기본 터미널을 열 수 없습니다.')
      this.clearDeadline()
      this.phase = 'connected'
      this.channel = channel
      if (this.startupLines?.length) this.waitForPrompt()
      if (cols !== this.cols || rows !== this.rows) channel.setWindow(this.rows, this.cols, 0, 0)
      channel.on('readable', () => this.drainOutput())
      channel.stderr.on('readable', () => this.drainOutput())
      channel.on('error', () => this.finish('터미널 연결이 끊겼습니다.'))
      channel.stderr.on('error', () => this.finish('터미널 연결이 끊겼습니다.'))
      channel.once('close', () => this.finish())
    }
    this.client.shell(pty, opened)
  }

  private setInput(status?: TermRailSshRead['startupInput']) {
    this.startupRevision++
    this.startupInput = status
  }

  private waitForPrompt(previousLine?: string) {
    this.setInput('waiting')
    this.canConfirm = false
    this.previousLine = previousLine
    this.deviceText = ''
    this.deviceDecoder = new TextDecoder()
    this.startupPrompt = new StartupPrompt(previousLine)
    this.clearDeadline()
    this.deadline = setTimeout(() => this.pauseStartup(), 10_000)
    this.deadline.unref()
  }

  private pauseStartup() {
    this.clearDeadline()
    this.startupPrompt = undefined
    this.setInput('manual')
  }

  private stopStartup(status?: 'legacy' | 'stopped') {
    this.clearDeadline()
    this.startupLines = undefined
    this.startupPrompt = undefined
    this.deviceText = ''
    this.previousLine = undefined
    this.canConfirm = false
    this.setInput(status)
  }

  private sendLine(line?: string) {
    if (line === undefined) return this.stopStartup()
    if (/[\x00-\x1f\x7f-\x9f]/u.test(line)) return this.stopStartup('stopped')
    // The last line may itself open a password challenge.
    this.waitForPrompt(line)
    this.writeStartupLine(line)
  }

  private writeStartupLine(line: string) {
    try {
      this.channel!.write(line + '\r', (error?: Error | null) => {
        if (error && !this.finished) this.stopStartup('stopped')
      })
    } catch {
      this.stopStartup('stopped')
    }
  }

  private promptOutput(chunk: Buffer, stdout: boolean) {
    if (!this.startupLines || !this.channel || !chunk.length) return
    const combined = this.deviceText + this.deviceDecoder.decode(chunk, {stream:true})
    this.deviceText = combined.slice(-8192)
    const text = stripVTControlCharacters(combined)
    const lines = text.split(/[\r\n]/)
    const lastLine = lines.pop() ?? ''
    const challenge = isStartupPasswordPrompt(lastLine)
    const verifying = this.startupInput === 'verifying' || this.startupInput === 'confirm'
    if (lines.some(isStartupPasswordPrompt)) return this.stopStartup('stopped')
    const visibleLine = lastLine.trim()
    const canConfirm = !!visibleLine && !this.previousLine?.trim().startsWith(visibleLine) && !deviceQuestion(lastLine)
    if (verifying) {
      if (challenge || /\b(?:denied|incorrect|failed|failure|invalid|rejected|wrong)\b|거부|실패|틀렸|올바르지/iu.test(text)
          || deviceQuestion(lastLine) || lines.some(deviceQuestion)) {
        this.stopStartup('stopped')
      } else if (canConfirm && !/^\*+$/u.test(lastLine.trim())) {
        this.canConfirm = true
        if (!this.interactive && this.startupLines.length) this.stopStartup('legacy')
        else this.setInput('confirm')
      } else {
        this.canConfirm = false
        this.setInput('verifying')
      }
      return
    }
    this.canConfirm = canConfirm
    if (challenge) {
      this.clearDeadline()
      this.startupPrompt = undefined
      if (this.startupInput !== 'password') this.setInput('password')
      return
    }
    if (this.startupInput === 'password') {
      // A new device question invalidates the displayed password challenge.
      if (lastLine.trim() || /[\r\n]/.test(chunk.toString())) this.stopStartup('stopped')
      return
    }
    if (!this.startupPrompt) {
      if (this.startupInput === 'manual') this.setInput('manual')
      return
    }
    if (!stdout || this.channel.stderr.readableLength) return this.pauseStartup()
    const signal = this.startupPrompt.push(chunk)
    if (!signal) {
      if (!combined.includes('\x1b') && /[>#$] $/.test(lastLine)) this.pauseStartup()
      return
    }
    if (signal === 'manual' || this.channel.readableLength) return this.pauseStartup()
    this.sendLine(this.startupLines.pop())
  }

  assist(revision: number, action: TermRailStartupAction, value?: string) {
    this.drainOutput()
    if (this.phase !== 'connected' || !this.channel || !this.startupLines || revision !== this.startupRevision) throw invalid()
    if (action === 'cancel' && value === undefined) return this.stopStartup()
    if (this.channel.readableLength || this.channel.stderr.readableLength) throw invalid()
    if (action === 'password' && (this.startupInput === 'password' || this.startupInput === 'manual')) {
      if (typeof value !== 'string' || !value.length || value.length > 4096 || /[\x00-\x1f\x7f-\x9f]/u.test(value)) throw invalid()
      this.secretEcho?.dispose()
      this.secretEcho = new TerminalSecretEcho(value)
      this.previousLine = undefined
      this.deviceText = ''
      this.canConfirm = false
      this.deviceDecoder = new TextDecoder()
      this.startupPrompt = undefined
      this.setInput('verifying')
      this.writeStartupLine(value)
      return
    }
    if (this.startupInput !== 'manual' && this.startupInput !== 'confirm') throw invalid()
    if (action === 'ready' && this.canConfirm && value === undefined) return this.sendLine(this.startupLines.pop())
    if (action === 'line' && typeof value === 'string' && value.trim() && value.length <= 4096 &&
        !/[\x00-\x1f\x7f-\x9f]/u.test(value)) {
      if (value === this.startupLines.at(-1)) this.startupLines.pop()
      return this.sendLine(value)
    }
    throw invalid()
  }

  private drainOutput() {
    if (!this.channel) return
    for (const stream of [this.channel, this.channel.stderr]) {
      while (stream.readableLength && this.output.allowance) {
        const chunk = stream.read(Math.min(stream.readableLength, this.output.allowance)) as Buffer | null
        if (!chunk) break
        const stdout = stream === this.channel
        const visible = this.secretEcho?.push(chunk, !stdout) ?? chunk
        this.output.append(visible)
        this.promptOutput(visible, stdout)
      }
      // Consume the EOF notification even when the last readable event carries no bytes.
      // ssh2 delivers channel close after the readable side has emitted end.
      if (!stream.readableLength && stream.readable) stream.read(0)
    }
  }

  read(cursor: number): TermRailSshRead {
    this.output.acknowledge(cursor)
    this.drainOutput()
    const page = this.output.read(cursor)
    return {
      ...this.endpoint, ...page, phase: this.phase, message: this.message, startupInput: this.startupInput,
      startupRevision: this.startupRevision, startupCanConfirm: this.canConfirm,
      fingerprint: this.fingerprint, previousFingerprint: this.previousFingerprint,
      more: page.more || !!(this.channel?.readableLength || this.channel?.stderr.readableLength),
    }
  }

  resize(cols: number, rows: number) {
    if (![cols, rows].every(value => Number.isInteger(value) && value > 0 && value <= 4096)) throw invalid()
    this.cols = cols
    this.rows = rows
    if (!this.finished) this.channel?.setWindow(rows, cols, 0, 0)
  }

  write(data: string | Uint8Array): Promise<void> {
    if (this.phase !== 'connected' || !this.channel || this.pendingWrite) throw invalid()
    if (typeof data !== 'string' && !(data instanceof Uint8Array)) throw invalid()
    if (Buffer.byteLength(data) > 64 * 1024) throw invalid()
    if (this.startupInput === 'password' || this.startupInput === 'verifying' || this.startupInput === 'confirm') throw Error(startupInputBlocked)
    if (this.startupInput) {
      const monitor = !!this.startupLines
      this.stopStartup()
      // Direct terminal input abandons queued lines. A subsequent device
      // password challenge still belongs to the same interactive shell.
      if (monitor) this.startupLines = []
    }
    const channel = this.channel
    return new Promise((resolve, reject) => {
      const done = (error?: Error | null) => {
        if (this.pendingWrite !== done) return
        this.pendingWrite = undefined
        if (error) reject(new Error('터미널 입력을 전송할 수 없습니다.'))
        else resolve()
      }
      this.pendingWrite = done
      try {
        channel.write(data, done)
      } catch {
        done(invalid())
      }
    })
  }

  finish(message?: string) {
    if (this.finished) return
    this.stopStartup()
    this.phase = message ? 'failed' : 'closed'
    this.message = message
    this.verifyKey = undefined
    this.authenticate = undefined
    this.startup = undefined
    this.pendingWrite?.(invalid())
    this.client.destroy()
  }

  dispose() {
    this.finish()
    this.secretEcho?.dispose()
    this.secretEcho = undefined
  }
}

export function isSshSessionId(id: unknown): id is string {
  return typeof id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)
}

export class TermRailSshService {
  private readonly sessions = new Map<string, SshSession>()
  constructor(private readonly pinFile: string) {}

  open(id: string, endpoint: TermRailEndpoint, startup?: TermRailStartup) {
    if (!isSshSessionId(id) || this.sessions.has(id) || !isTermRailEndpoint(endpoint)) throw invalid()
    if (this.sessions.size >= termRailSessionLimit) throw new Error(`터미널은 최대 ${termRailSessionLimit}개까지 열 수 있습니다.`)
    const target = { host: endpoint.host, port: endpoint.port }
    const session = new SshSession(target, new SshHostKeys(this.pinFile, target), startup)
    this.sessions.set(id, session)
    session.start()
  }

  private get(id: string) {
    const session = this.sessions.get(id)
    if (!session) throw new Error('터미널 세션을 찾을 수 없습니다.')
    return session
  }

  prepareProfileStart(id: string) {
    const session = this.get(id)
    return {
      endpoint: session.loginEndpoint,
      start: ({ username, password, body, interactive }: TermRailStartup) => {
        if (this.sessions.get(id) !== session) throw invalid()
        session.login(username, password, body, interactive)
      },
    }
  }

  read(id: string, cursor: number) { return this.get(id).read(cursor) }
  trust(id: string, fingerprint: string) { this.get(id).trust(fingerprint) }
  login(id: string, username: string, password: string) { this.get(id).login(username, password) }
  resize(id: string, cols: number, rows: number) { this.get(id).resize(cols, rows) }
  write(id: string, data: string | Uint8Array) { return this.get(id).write(data) }
  assist(id: string, revision: number, action: TermRailStartupAction, value?: string) {
    return this.get(id).assist(revision, action, value)
  }
  close(id: string) {
    this.sessions.get(id)?.dispose()
    this.sessions.delete(id)
  }
  dispose() {
    for (const id of this.sessions.keys()) this.close(id)
  }
}
