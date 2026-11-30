import {SecretEcho} from './secret-echo'

// PTYs normally merge both streams. Some appliances echo on one stream while
// emitting diagnostics on the other, or deliver the echo across both streams.
export class TerminalSecretEcho {
  private readonly merged:SecretEcho
  private readonly stdout:SecretEcho
  private readonly stderr:SecretEcho

  constructor(secret:string) {
    this.merged = new SecretEcho(secret)
    this.stdout = new SecretEcho(secret)
    this.stderr = new SecretEcho(secret)
  }

  push(chunk:Buffer, stderr:boolean):Buffer {
    const merged = this.merged.push(chunk)
    const single = (stderr ? this.stderr : this.stdout).push(chunk)
    if (merged.equals(single)) return merged
    // One view may release a prefix held since an earlier packet, while the other
    // view recognized it as a credential. Publish only their agreed output tail.
    let count = 0
    const limit = Math.min(merged.length,single.length)
    while (count < limit && merged[merged.length-count-1] === single[single.length-count-1]) count++
    return merged.subarray(merged.length-count)
  }

  dispose() {
    this.merged.dispose()
    this.stdout.dispose()
    this.stderr.dispose()
  }
}
