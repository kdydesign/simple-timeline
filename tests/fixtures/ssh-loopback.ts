import {spawn} from 'node:child_process'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import type {Connection, ServerChannel} from 'ssh2'

// ssh2 exposes setNoDelay on server connections; its declarations only list it on clients.
export function sendLoopbackRepliesImmediately(peer: Connection) {
  const connection = peer as Connection & {setNoDelay(enabled: boolean): void}
  connection.setNoDelay(true)
}

export function attachBash(channel: ServerChannel, directory: string, prompt: string) {
  writeFileSync(join(directory, '.bashrc'), "PS1='" + prompt + "'\nbind 'set enable-bracketed-paste on'\n")

  // util-linux script gives the server's normal Bash a controlling PTY and readline.
  const shell = spawn('script', ['-qef', '-c', '/bin/bash -i', '/dev/null'], {
    cwd: directory, env: { PATH: process.env.PATH, HOME: directory, SHELL: '/bin/bash', TERM: 'xterm-256color' },
  })
  channel.pipe(shell.stdin)
  shell.stdout.pipe(channel, { end: false })
  shell.stderr.pipe(channel.stderr, { end: false })
  shell.stdin.on('error', () => {})
  shell.on('close', code => { channel.exit(code ?? 1); channel.end() })
  channel.on('close', () => shell.kill())
}
