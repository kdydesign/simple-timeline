import {ShellPromptMark} from './shell-prompt-mark'
import {StartupPrompt} from './startup-prompt'

const defaultIntervalMs = 100
const localSleep = /^sleep +((?:\d+(?:\.\d*)?|\.\d+))$/u
const maxTimerMs = 2_147_483_647

interface FileEvents {
  writable(): boolean
  send(line: string): void
  done(): void
  stopped(): void
}

// Owns the timer and cursor for one authenticated PTY. A timer can delay an
// observed shell prompt; it cannot manufacture a prompt after a command.
export class PostLoginFile {
  private lines: string[]
  private index = 0
  private waitingAtPrompt = false
  private promptComplete = false
  private identity?: string
  private mark?: ShellPromptMark
  private started = false
  private closed = false
  private prompt?: StartupPrompt
  private timer?: NodeJS.Timeout

  constructor(body: string, private readonly username: string, private readonly events: FileEvents) {
    this.lines = body.replaceAll('\r\n', '\n').split('\n')
    if (this.lines.at(-1) === '') this.lines.pop()
    this.prompt = this.detector()
  }

  private detector(echo?: string) {
    return new StartupPrompt(echo, {username: this.username, shellOnly: true})
  }

  get preparing() { return !this.started && !this.closed }

  get needsConfirmation() { return this.preparing && this.promptComplete && !!this.prompt?.bareShell }

  confirmShell() {
    if (!this.needsConfirmation || !this.events.writable()) return false
    this.started = true
    this.mark = new ShellPromptMark()
    this.waitForReturn()
    this.events.send(this.mark.install())
    return true
  }

  manualInput(submitted: boolean) {
    if (!this.preparing) return this.interrupt()
    // A fresh line may bring the operator back from a device-specific login.
    this.promptComplete = false
    this.prompt = submitted ? this.detector() : undefined
  }

  receive(chunk: Buffer, stderr: boolean): 'manual' | undefined {
    if (this.closed || !chunk.length) return
    if (this.mark) {
      const signal = stderr ? undefined : this.mark.observe(chunk)
      if (signal === 'restored') {
        if (this.events.writable()) this.finish()
        else this.interrupt()
        return
      }
      this.promptComplete = signal === 'ready'
      if (!this.promptComplete && this.waitingAtPrompt && signal !== 'partial') this.interrupt()
    } else {
      const signal = stderr || !this.prompt ? 'manual' : this.prompt.push(chunk)
      if (signal === 'manual' || (this.started && this.prompt?.bareShell)) {
        this.prompt = undefined
        this.promptComplete = false
        if (this.started) this.interrupt()
        return 'manual'
      }
      this.promptComplete = signal === 'prompt'
      if (this.needsConfirmation) return 'manual'
      if (this.promptComplete && this.prompt) {
        if (this.identity !== undefined && this.identity !== this.prompt.shellIdentity) {
          this.interrupt()
          return
        }
        this.identity = this.prompt.shellIdentity
      }
    }
    if (this.waitingAtPrompt || !this.promptComplete) return
    this.waitingAtPrompt = true
    clearTimeout(this.timer)
    this.timer = undefined
    const first = this.index === 0
    this.started = true
    let delay = 0
    let explicit = false
    while (this.index < this.lines.length) {
      const sleep = localSleep.exec(this.lines[this.index].trim())
      if (!sleep) break
      explicit = true
      delay += Math.ceil(Number(sleep[1]) * 1000)
      if (!Number.isSafeInteger(delay)) { this.interrupt(); return }
      this.index++
    }
    if (!explicit && !first && this.index < this.lines.length) delay = defaultIntervalMs
    this.after(delay)
  }

  private after(delay: number) {
    if (delay > 0) {
      const interval = Math.min(delay, maxTimerMs)
      this.timer = setTimeout(() => this.after(delay - interval), interval)
      this.timer.unref()
      return
    }
    this.timer = undefined
    if (!this.promptComplete || !this.events.writable()) return this.interrupt()
    if (this.index === this.lines.length) {
      if (this.mark) {
        this.waitForReturn()
        this.events.send(this.mark.restore())
      } else this.finish()
      return
    }
    const line = this.lines[this.index++]
    if (/[\x00-\x1f\x7f-\x9f\u2028\u2029]/u.test(line)) return this.interrupt()
    this.waitForReturn(line)
    this.events.send(line)
  }

  private waitForReturn(line?: string) {
    this.waitingAtPrompt = false
    this.promptComplete = false
    if (this.mark) this.mark.reset()
    else this.prompt = this.detector(line)
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.interrupt(), 10_000)
    this.timer.unref()
  }

  private finish() {
    this.dispose()
    this.events.done()
  }

  private interrupt() {
    if (this.closed) return
    this.dispose()
    this.events.stopped()
  }

  dispose() {
    this.closed = true
    clearTimeout(this.timer)
    this.timer = undefined
    this.prompt = undefined
    this.lines = []
  }
}
