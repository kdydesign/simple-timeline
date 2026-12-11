export const captureSwitch = '--workrail-capture='
export function parseCaptureLaunch(args: readonly string[]): 'record' | 'screenshot' | undefined {
  if (args.includes('--planrail-install-exit') || args.includes('--planrail-autostart')) return
  const flags = args.filter(argument => argument.startsWith(captureSwitch))
  if (flags.length !== 1) return
  const action = flags[0].slice(captureSwitch.length)
  if (action === 'record' || action === 'screenshot') return action
}
