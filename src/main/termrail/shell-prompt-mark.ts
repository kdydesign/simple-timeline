import {randomBytes} from 'node:crypto'

// An unadorned '#' can also occur in ordinary command output. After the user
// confirms a POSIX shell, tag its PS1 for this run, without changing any file.
export class ShellPromptMark {
  private readonly id = randomBytes(12).toString('hex')
  private readonly saved = '_wr_ps1_' + this.id
  private tail = ''
  private restoring = false

  private marker(kind:'B'|'D') { return '133;' + kind + ';wr=' + this.id }
  private printf(kind:'B'|'D') { return "printf '\\033]" + this.marker(kind) + "\\007'" }

  install() {
    const suffix = '$(' + this.printf('B') + ')'
    // Bash/readline needs nonprinting delimiters to keep its cursor column correct.
    return ' ' + this.saved + '=$PS1; if [ -n "${BASH_VERSION-}" ]; then PS1=$PS1\'\\[\'' +
      suffix + '\'\\]\'; else PS1=$PS1' + suffix + '; fi'
  }

  restore() {
    this.restoring = true
    this.reset()
    return ' PS1=$' + this.saved + '; unset ' + this.saved + '; ' + this.printf('D')
  }

  reset() { this.tail = '' }

  observe(chunk:Buffer):'ready'|'restored'|'partial'|undefined {
    // An echo contains the printable printf expression, never its control bytes.
    this.tail = (this.tail + chunk.toString('latin1')).slice(-1024)
    const marker = '\x1b]' + this.marker(this.restoring ? 'D' : 'B') + '\x07'
    const found = this.tail.lastIndexOf(marker)
    if (found < 0) return
    const after = this.tail.slice(found + marker.length).replace(/\x1b\[(?:[\d;]*m|[012]?K|\?25[hl]|\?2004h)/gu,'')
    if (this.restoring) return /^[\r\n]*# ?$/u.test(after) ? 'restored' : undefined
    if (!after.length) return 'ready'
    if (/^(?:\x1b|\x1b\[\??[\d;]*)$/u.test(after)) return 'partial'
  }
}
