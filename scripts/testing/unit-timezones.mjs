export const timezones = ['UTC', 'America/New_York', 'Asia/Seoul']
// Windows runs the disk-backed suites serially. Each individual test keeps its own deadline.
export function timezoneSuiteTimeout(platform) {
  return platform === 'win32' ? 240_000 : 120_000
}
