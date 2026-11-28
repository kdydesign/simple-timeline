import { execFileSync, spawnSync } from 'node:child_process'
import { isAbsolute } from 'node:path'

export function runNsis(file: string, args: string[], env?: NodeJS.ProcessEnv): void {
  // NSIS reads /D= as the unquoted remainder of the command line, including spaces.
  const result = spawnSync(file, args, {
    argv0: `"${file}"`, windowsVerbatimArguments: true, env, encoding: 'utf8', timeout: 90000,
  })
  if (result.error) throw result.error
  if (result.status !== 0)
    throw Error(`Installer ${file} (PID ${result.pid}) exited with ${result.status ?? result.signal}: ${result.stderr ?? ''}`)
}

export function userProgramsDirectory(): string {
  const script = `
    Add-Type -Namespace WorkRailTest -Name KnownFolder -MemberDefinition @'
[DllImport("shell32.dll")] public static extern int SHGetKnownFolderPath(
  [MarshalAs(UnmanagedType.LPStruct)] Guid id, int flags, IntPtr token, [MarshalAs(UnmanagedType.LPWStr)] out string path);
'@
    $path = ''
    # KF_FLAG_DONT_VERIFY also returns a redirected folder that has yet to be created.
    $result = [WorkRailTest.KnownFolder]::SHGetKnownFolderPath([Guid]'5CD7AEE2-2219-4A67-B85D-6C9CE15660CB', 0x4000, [IntPtr]::Zero, [ref]$path)
    if ($result -ne 0) { $path = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Programs' }
    ConvertTo-Json -InputObject $path -Compress -EscapeHandling EscapeNonAscii
  `
  const encoded = execFileSync('pwsh.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8', timeout: 30000,
  })
  const path: string = JSON.parse(encoded)
  if (!isAbsolute(path)) throw Error('Windows user programs directory unavailable')
  return path
}
