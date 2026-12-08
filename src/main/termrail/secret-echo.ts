import {tr} from '../../shared/locale'
// A PTY can echo a password one byte at a time. Keep a matching prefix out of
// scrollback until a mismatch proves it belongs to ordinary device output.
export class SecretEcho {
  private readonly secret: Buffer
  private readonly fallback: Uint32Array
  private matched = 0
  private escape?: 'start' | 'csi' | 'osc' | 'osc-end'

  constructor(secret: string) {
    if (!secret.length) throw Error(tr("비밀번호를 입력하세요."))
    this.secret = Buffer.from(secret)
    this.fallback = new Uint32Array(this.secret.length)
    for (let i = 1, prefix = 0; i < this.secret.length; i++) {
      while (prefix && this.secret[i] !== this.secret[prefix]) prefix = this.fallback[prefix - 1]
      if (this.secret[i] === this.secret[prefix]) prefix++
      this.fallback[i] = prefix
    }
  }

  private skipFormatting(byte: number) {
    if (this.escape === 'start') {
      this.escape = byte === 0x5b ? 'csi' : byte === 0x5d ? 'osc' : undefined
    } else if (this.escape === 'csi') {
      if (byte >= 0x40 && byte <= 0x7e) this.escape = undefined
    } else if (this.escape === 'osc') {
      if (byte === 7) this.escape = undefined
      else if (byte === 0x1b) this.escape = 'osc-end'
    } else if (this.escape === 'osc-end') {
      this.escape = byte === 0x5c ? undefined : 'osc'
    } else if (byte === 0x1b && this.matched) {
      this.escape = 'start'
    } else return false
    return true
  }

  push(chunk: Buffer): Buffer {
    const output = Buffer.allocUnsafe(chunk.length + this.matched)
    let written = 0
    for (const byte of chunk) {
      if (this.skipFormatting(byte)) continue
      while (this.matched && byte !== this.secret[this.matched]) {
        const keep = this.fallback[this.matched - 1]
        written += this.secret.copy(output, written, 0, this.matched - keep)
        this.matched = keep
      }
      if (byte !== this.secret[this.matched]) output[written++] = byte
      else if (++this.matched === this.secret.length) {
        output[written++] = 42 // '*'
        this.matched = 0
      }
    }
    return output.subarray(0, written)
  }

  dispose() {
    this.secret.fill(0)
    this.fallback.fill(0)
    this.escape = undefined
    this.matched = 0
  }
}
