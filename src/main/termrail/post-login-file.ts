const localSleep = /^sleep +((?:\d+(?:\.\d*)?|\.\d+))$/u
const maxTimerMs = 2_147_483_647

interface FileEvents {
  writable(): boolean
  send(line: string, written: () => void): void
  done(): void
  stopped(): void
}

export class PostLoginFile {
  private lines: string[]
  private timer?: NodeJS.Timeout
  private closed = false

  constructor(body: string, private readonly events: FileEvents) {
    this.lines = body.replaceAll('\r\n', '\n').split('\n')
    if (this.lines.at(-1) === '') this.lines.pop()
    this.lines.reverse()
  }

  get commands() {
    return this.lines.filter(line => line.trim() && !localSleep.test(line.trim()))
  }

  start() { this.next() }

  private next() {
    if (this.closed) return
    const line = this.lines.pop()
    if (line === undefined) {
      this.dispose()
      this.events.done()
      return
    }
    const delay = localSleep.exec(line.trim())
    if (!this.events.writable() || /[\x00-\x1f\x7f-\x9f\u2028\u2029]/u.test(line)) return this.stop()
    if (delay) {
      const milliseconds = Math.ceil(Number(delay[1]) * 1000)
      if (!Number.isSafeInteger(milliseconds)) return this.stop()
      this.wait(milliseconds)
    } else this.events.send(line, () => this.next())
  }

  private wait(milliseconds: number) {
    const interval = Math.min(milliseconds, maxTimerMs)
    this.timer = setTimeout(() => {
      if (milliseconds > interval) this.wait(milliseconds - interval)
      else this.next()
    }, interval)
    this.timer.unref()
  }

  private stop() {
    this.dispose()
    this.events.stopped()
  }

  dispose() {
    this.closed = true
    clearTimeout(this.timer)
    this.lines = []
  }
}
