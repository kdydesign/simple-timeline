import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, readdir, rmdir } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright'

// Exercise the actual Finder installation destination and default profile only on a fresh hosted VM.
if (process.platform !== 'darwin' || process.arch !== 'arm64' || process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted') throw Error('A disposable Apple Silicon GitHub runner is required')
const destination = '/Applications/WorkRail.app'
const profile = join(homedir(), 'Library/Application Support/SimpleTimeline')
if (existsSync(destination) || existsSync(profile)) throw Error('Fresh VM with no installation or existing WorkRail data required')
const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const output = resolve(process.argv[2])
const images = (await readdir(output)).filter(name => name.endsWith('.dmg'))
assert.equal(images.length, 1)
const mount = await mkdtemp(join(tmpdir(), 'workrail-install-'))
try {
  execFileSync('hdiutil', ['attach', '-readonly', '-nobrowse', '-mountpoint', mount, join(output, images[0])])
  try { execFileSync('ditto', [join(mount, 'WorkRail.app'), destination]) }
  finally { execFileSync('hdiutil', ['detach', mount]) }
} finally { await rmdir(mount).catch(error => { if (error.code !== 'ENOENT') throw error }) }
const executablePath = join(destination, 'Contents/MacOS/WorkRail')
let project
for (const firstLaunch of [true, false]) {
  const instance = await _electron.launch({ executablePath, chromiumSandbox: true, timeout: 45000 })
  try {
    const page = await instance.firstWindow()
    await page.locator('html[data-timeline-phase="ready"]').waitFor({ state: 'attached', timeout: 45000 })
    const identity = await instance.evaluate(({ app }) => [app.isPackaged, app.getVersion(), app.getPath('userData'), process.arch])
    assert.deepEqual(identity, [true, version, profile, 'arm64'])
    if (firstLaunch) {
      const result = await page.evaluate(() => window.simpleTimeline.createProject({ name: 'macOS persistence', color: '#336699', participants: [] }))
      assert.equal(result.ok, true)
      project = result.data.id
      const visible = await instance.evaluate(({ BrowserWindow, app }) => {
        const win = BrowserWindow.getAllWindows().find(window => window.webContents.getURL().endsWith('/index.html'))
        if (!win) return false
        win.close()
        if (win.isVisible()) return false
        app.emit('activate', {}, false)
        return win.isVisible()
      })
      assert.ok(visible, 'Dock activation should reopen the hidden window')
    } else {
      const snapshot = await page.evaluate(() => window.simpleTimeline.getSnapshot())
      assert.ok(snapshot.ok && snapshot.data.projects.some(item => item.id === project))
    }
  } finally { await instance.close() }
}
