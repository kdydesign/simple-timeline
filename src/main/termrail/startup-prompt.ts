import {isIPv4} from 'node:net'

// A conventional PS1 can also be identified by its SSH login on TermRail.
const conventionalPrompt = /^(?:[\w.-]+@[\w.-]+:[~/][\p{L}\p{N}._~+/-]*|\[[\w.-]+@[\w.-]+ [\p{L}\p{N}._~+/-]+\])[$#] /u

const bareShellPrompt = /^# ?$/u

const maxLine = 4096
const maxOutput = 1024 * 1024

export interface StartupPromptSession {
  username?: string
  equipmentPrompt?: string
  shellOnly?: boolean
}

const devicePrompt = /^([\p{L}\p{N}][\p{L}\p{M}\p{N}._-]{0,252})(?:\(([\d.]{7,15})\))?#?> ?$/u
const credentialPrompt = /password|passwd|passphrase|verification|비밀번호|암호|인증|(?:^|[._-])(?:otp|pin|token)(?:$|[._-])/iu
const reservedPrompt = /^(?:heredoc|d?quote|bquote|cmdsubst|pipe|prompt|if|then|else|elif|while|for|do|case|select|choose|confirm|continue|more|enter|input|debug|enable|login|user(?:name)?|계속|선택|확인|입력|질문)$/iu

function matchEquipmentPrompt(line: string): string | undefined {
  const match = devicePrompt.exec(line)
  if (!match || (match[2] && !isIPv4(match[2]))) return
  const name = match[1]
  if (name && /\p{L}/u.test(name) && !credentialPrompt.test(name) && !reservedPrompt.test(name)) return line.trimEnd()
}

export function isStartupPasswordPrompt(line: string): boolean {
  return /(?:\b(?:password|passphrase)(?: for [^:\r\n]{1,100})?|비밀번호(?:를?\s*입력(?:하세요)?)?)\s*[:：?？]\s*$/iu.test(line)
}

function asksForInput(line: string): boolean {
  // user@host: can be the first packet of a conventional PS1.
  return /[?？](?:\s*(?:\[[^\]]*\]|\([^)]*\)))?\s*$/.test(line)
    || (/[:：]\s*$/.test(line) && !/^[\w.-]+@[\w.-]+:$/.test(line))
    || /(?:\[(?:y\/n|yes\/no)\]|\((?:y\/n|yes\/no)\))\s*$/i.test(line)
    || /^\s*(?:[\w-]*>|\.\.\.)\s*$|--more--\s*$/i.test(line)
    || /\bpress\s+\[?(?:any key|enter|return)\b/i.test(line)
    || /\b(?:select|choose)\s+.*\[[^\]]+\]\s*$/i.test(line)
}

type Phase = 'output' | 'readline' | 'semantic' | 'ready'
type Control = 'text' | 'escape' | 'csi' | 'osc' | 'osc-escape'

export class StartupPrompt {
  private readonly decoder = new TextDecoder('utf-8', {fatal: true})
  private phase: Phase = 'output'
  private control: Control = 'text'
  private sequence = ''
  private line = ''
  private bytes = 0
  private manual = false

  private submitted: boolean
  private expectedEcho?: string
  private echoAwaitingLf = false

  private readonly initial: boolean

  constructor(previousLine?: string, private readonly session?: StartupPromptSession) {
    this.initial = previousLine === undefined
    this.submitted = this.initial
    if (previousLine?.trim() || session?.shellOnly) this.expectedEcho = previousLine
  }

  push(chunk: Buffer): 'prompt' | 'manual' | undefined {
    this.bytes += chunk.length
    if (this.bytes > maxOutput) this.manual = true
    if (this.manual) return 'manual'
    let text: string
    try {
      text = this.decoder.decode(chunk, {stream: true})
    } catch {
      this.manual = true
      return 'manual'
    }
    for (const char of text) {
      this.consume(char)
      if (this.manual) return 'manual'
    }
    if (!chunk.length || this.control !== 'text') return
    const equipment = this.session && !this.session.shellOnly && matchEquipmentPrompt(this.line)
    if (equipment && (this.phase === 'output' || this.phase === 'readline')) {
      if (this.initial || equipment === this.session?.equipmentPrompt) this.phase = 'ready'
      else this.manual = true
    } else if (this.session?.shellOnly && bareShellPrompt.test(this.line) && (this.phase === 'output' || this.phase === 'readline')) {
      this.phase = 'ready'
    } else if ((this.phase === 'output' || (this.phase === 'readline' && this.session?.shellOnly)) &&
        this.matchesLoginPrompt()) this.phase = 'ready'
    else if (!(this.session?.shellOnly && this.phase === 'ready') && this.requiresHandoff() && !this.mayCompleteEquipmentPrompt()) this.manual = true
    if (this.phase === 'readline') {
      const match = conventionalPrompt.exec(this.line)
      if (match) {
        if (match[0] !== this.line) this.manual = true
        else this.phase = 'ready'
      }
    }
    if (this.phase === 'ready' && this.session?.equipmentPrompt && equipment !== this.session.equipmentPrompt) this.manual = true
    if (this.phase === 'ready' && this.session?.shellOnly && !/[$#] ?$/u.test(this.line)) this.manual = true
    if (this.phase === 'ready' && !this.submitted) this.manual = true
    if (this.manual) return 'manual'
    // A partial UTF-8 character after a candidate can still become extra input.
    if (this.phase === 'ready' && chunk[chunk.length - 1] < 0x80) {
      // Learn the equipment's displayed name once; the registered SSH endpoint can be an IP or alias.
      if (this.initial && equipment && this.session) this.session.equipmentPrompt = equipment
      return 'prompt'
    }
  }

  get shellIdentity() {
    // The directory can change after cd. A different user, host or privilege
    // sigil represents a different input context.
    const host = /^(?:\[)?([\w.-]+@[\w.-]+)[: ]/u.exec(this.line)?.[1]
    const prompt = this.line.trimEnd()
    return host ? host + prompt.at(-1) : prompt
  }

  get bareShell() { return this.phase === 'ready' && bareShellPrompt.test(this.line) }

  private mayCompleteEquipmentPrompt(): boolean {
    // A named CLI prompt may be split between '#' and '>'. A newline closes the line.
    if (this.session?.shellOnly && this.line.endsWith('#') &&
        conventionalPrompt.exec(this.line + ' ')?.[0] === this.line + ' ') return true
    if (!this.session || this.session.shellOnly || (this.phase !== 'output' && this.phase !== 'readline') || !this.line.endsWith('#')) return false
    const candidate = matchEquipmentPrompt(this.line + '>')
    return !!candidate && (this.initial || candidate === this.session.equipmentPrompt)
  }

  private requiresHandoff(): boolean {
    return asksForInput(this.line) || (!!this.session && devicePrompt.test(this.line)) ||
      (!!this.session?.username && this.line.trimEnd().endsWith('#'))
  }

  private matchesLoginPrompt(): boolean {
    if (!this.session?.username || !(this.line.endsWith('$ ') || (this.session.shellOnly && this.line.endsWith('# '))) || conventionalPrompt.exec(this.line)?.[0] !== this.line)
      return false
    const login = this.session.username + '@'
    return this.line.startsWith(login) || this.line.startsWith('[' + login)
  }

  private consume(char: string): void {
    if (this.echoAwaitingLf) {
      if (char === '\n') this.submitted = true
      this.echoAwaitingLf = false
    }
    switch (this.control) {
      case 'escape':
        if (char === '[') this.control = 'csi'
        else if (char === ']') this.control = 'osc'
        else this.manual = true
        return
      case 'csi':
        this.sequence += char
        if (/^[@-~]$/.test(char)) {
          this.csi(this.sequence)
          this.finishControl()
        } else if (!/^[ -?]$/.test(char) || this.sequence.length > maxLine) this.manual = true
        return
      case 'osc-escape':
        if (char !== '\\') this.manual = true
        else this.finishOsc()
        return
      case 'osc':
        if (char === '\x07') this.finishOsc()
        else if (char === '\x1b') this.control = 'osc-escape'
        else if (char < ' ' || this.sequence.length >= maxLine) this.manual = true
        else this.sequence += char
        return
      case 'text':
        // Before confirmation, a bare '#' is only a candidate. More text or a
        // newline can reveal a banner line before the real working prompt.
        const provisionalHash = this.initial && this.session?.shellOnly &&
          this.phase !== 'semantic' && bareShellPrompt.test(this.line)
        if (provisionalHash) this.phase = 'output'
        if (char === '\x1b') this.control = 'escape'
        else if (char === '\r' || char === '\n') {
          // A packet may split the optional space following an appliance's '>' from its prompt.
          const echo = this.line === this.expectedEcho ||
            (this.session?.equipmentPrompt && this.expectedEcho !== undefined && this.line === ' ' + this.expectedEcho)
          if (this.phase === 'output' && echo) {
            if (char === '\n') this.submitted = true
            else this.echoAwaitingLf = true
          } else if (this.phase !== 'output' || (!provisionalHash && this.requiresHandoff())) this.manual = true
          // Only the first output line can be the command echo.
          this.expectedEcho = undefined
          this.line = ''
        } else if (char === '\x07') return
        else if (this.session?.shellOnly && this.phase === 'ready' && this.line === '#' && char === ' ') this.line += char
        else if (this.phase === 'ready' || this.line.length >= maxLine || /[\x00-\x08\x0a-\x1f\x7f-\x9f]/.test(char)) {
          this.manual = true
        } else this.line += char
    }
  }

  private csi(sequence: string): void {
    if (/^[\d;:]*m$/.test(sequence) || sequence === '?25h' || sequence === '?25l') return
    if (this.phase === 'output' && !this.line && /^(?:0|2)?K$/.test(sequence)) return
    if (sequence === '?2004h') {
      if (this.phase === 'output' && !this.line) this.phase = 'readline'
      else if (this.phase === 'output') this.manual = true
    } else if (sequence === '?2004l' && this.phase === 'output') {
      this.submitted = true
    } else this.manual = true
  }

  private finishOsc(): void {
    const [type, marker, ...options] = this.sequence.split(';')
    this.finishControl()
    if (type !== '133') {
      if (!['0', '1', '2', '7', '8'].includes(type)) this.manual = true
      return
    }
    if (options.some(option => option.startsWith('k=') && option !== 'k=i')) {
      this.manual = true
      return
    }
    switch (marker) {
      case 'A':
        if ((this.phase === 'output' || this.phase === 'readline') && !this.line) this.phase = 'semantic'
        else this.manual = true
        break
      case 'B':
        if (this.phase === 'semantic' && this.line.trim() && !asksForInput(this.line)) this.phase = 'ready'
        else this.manual = true
        break
      case 'P':
        if (this.phase !== 'semantic' || !options.includes('k=i')) this.manual = true
        break
      case 'C':
      case 'D':
        if (this.phase === 'output') this.submitted = true
        else this.manual = true
        break
      default:
        this.manual = true
    }
  }

  private finishControl(): void {
    this.sequence = ''
    this.control = 'text'
  }
}
