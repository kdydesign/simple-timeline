import { spawn } from 'node:child_process'

export class MacNodeTimeout extends Error {}

function signalGroup(pid: number, signal: NodeJS.Signals | 0) {
  try { process.kill(-pid, signal); return true }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false
    throw error
  }
}

// Finder launches WorkRail without a controlling terminal. A separate POSIX
// process group lets a deadline reach nvm/node-build and their downloaders even
// if the command's immediate child exits before the downloader does.
export function runMacNodeProcess(file: string, args: string[], options: {
  env: NodeJS.ProcessEnv; timeout: number; maxBuffer: number; terminateGraceMs?: number
}): Promise<{code: number | null; stdout: string}> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {cwd: '/', env: options.env, detached: true,
      stdio: ['ignore', options.maxBuffer ? 'pipe' : 'ignore', 'ignore']})
    const chunks: Buffer[] = []
    let bytes = 0
    let stopping = false
    const deadline = setTimeout(() => stop(new MacNodeTimeout('Node manager command timed out')), options.timeout)

    function stop(reason: Error) {
      if (stopping) return
      stopping = true
      clearTimeout(deadline)
      child.stdout?.destroy()
      const pid = child.pid
      try {
        if (!pid || !signalGroup(pid, 'SIGTERM')) { reject(reason); return }
      } catch (error) { reject(error); return }
      // Keep the escalation scheduled after the group leader exits. A
      // downloader can ignore TERM or retain an inherited output pipe.
      setTimeout(() => {
        try { signalGroup(pid, 'SIGKILL') } catch (error) { reject(error); return }
        reject(reason)
      }, options.terminateGraceMs ?? 1500)
    }

    child.stdout?.on('data', (chunk: Buffer) => {
      bytes += chunk.length
      if (bytes <= options.maxBuffer) chunks.push(chunk)
      else stop(Error('Node manager output exceeded the limit'))
    })
    child.once('error', () => { clearTimeout(deadline); reject(Error('Cannot start Node manager command')) })
    child.once('close', code => {
      clearTimeout(deadline)
      if (stopping) return
      try {
        if (!options.maxBuffer && child.pid && signalGroup(child.pid, 0)) {
          stop(Error('Node manager exited with background work still running'))
          return
        }
      } catch (error) { reject(error); return }
      resolve({code, stdout: Buffer.concat(chunks).toString('utf8')})
    })
  })
}
