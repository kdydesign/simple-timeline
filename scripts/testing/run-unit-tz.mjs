import { spawnSync } from 'node:child_process'
import { timezoneSuiteTimeout, timezones } from './unit-timezones.mjs'
const suiteTimeoutMs = timezoneSuiteTimeout(process.platform)
for (const tz of timezones) {
  console.log(`Timezone: ${tz}`)
  const r = spawnSync(
    process.execPath,
    ['node_modules/vitest/vitest.mjs', 'run', '--config', 'vitest.config.mts'],
    { env: { ...process.env, TZ: tz }, stdio: 'inherit', timeout: suiteTimeoutMs },
  )
  if (r.error || r.status !== 0) {
    console.error(`Timezone ${tz} failed (suite limit ${suiteTimeoutMs / 1000}s)`, r.error ?? `Exit ${r.status}`)
    process.exit(1)
  }
}
