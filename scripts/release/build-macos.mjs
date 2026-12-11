import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { copyFile, mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { releaseIdentity } from './source-identity.mjs'
import { createUpdateBundle } from './update-bundle.mjs'

if (process.platform !== 'darwin' || process.arch !== 'arm64') throw Error('Build on an Apple Silicon Mac')
const development = process.argv.includes('--development')
const output = resolve(development ? 'artifacts/macos-development' : 'release')
const sourceSha = await releaseIdentity({ output })
const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const team = process.env.APPLE_TEAM_ID, keychainProfile = process.env.APPLE_KEYCHAIN_PROFILE
if (!development && (!/^[A-Z0-9]{10}$/.test(team ?? '') || !keychainProfile)) throw Error('Set APPLE_TEAM_ID and APPLE_KEYCHAIN_PROFILE for Developer ID distribution')
const stem = `WorkRail-${version}-mac-arm64-${sourceSha}`
const dmg = join(output, stem + (development ? '-development.dmg' : '.dmg'))
const zip = join(output, stem + '.zip')
const require = createRequire(import.meta.url)
const asar = require('@electron/asar')
function run(command, args) { return execFileSync(command, args, { encoding: 'utf8' }) }
if (development) {
  // CI does not attach credentials to this job. Also ignore developer-shell credentials.
  for (const name of Object.keys(process.env)) if (/^(CSC_|APPLE_|WIN_CSC_)/.test(name)) delete process.env[name]
  process.env.CSC_FOR_PULL_REQUEST = 'true'
}
process.env.ST_SOURCE_SHA = sourceSha
const { build, Platform, Arch } = require('electron-builder')
await build({
  targets: Platform.MAC.createTarget(development ? ['dmg'] : ['dmg', 'zip'], Arch.arm64),
  publish: 'never',
  config: {
    extends: resolve('electron-builder.yml'),
    directories: { output },
    extraMetadata: { sourceSha },
    forceCodeSigning: true,
    mac: { identity: development ? '-' : team, notarize: !development, hardenedRuntime: !development },
    dmg: { sign: !development, ...(development ? { artifactName: basename(dmg) } : {}) },
  },
})
const requirement = `=anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = "${team}"`

function verifyApp(appPath) {
  const contents = join(appPath, 'Contents')
  const info = join(contents, 'Info.plist')
  const plist = key => run('plutil', ['-extract', key, 'raw', '-o', '-', info]).trim()
  assert.equal(plist('CFBundleIdentifier'), 'com.kdydesign.simpletimeline')
  assert.equal(plist('LSMinimumSystemVersion'), '13.0')
  assert.equal(plist('CFBundleShortVersionString'), version)
  const archive = join(contents, 'Resources', 'app.asar')
  const metadata = JSON.parse(asar.extractFile(archive, 'package.json'))
  assert.equal(metadata.sourceSha, sourceSha)
  assert.equal(metadata.version, version)
  assert.equal(metadata.main, 'out/main/index.cjs')
  for (const entry of ['out/preload/capture-engine.cjs', 'out/renderer/area-capture.html']) {
    assert.ok(asar.statFile(archive, entry).size > 0, `Missing capture entry: ${entry}`)
  }
  const sqlite = join(archive + '.unpacked', 'node_modules/better-sqlite3')
  const binding = ['prebuilds/darwin-arm64.node', 'build/Debug/better_sqlite3.node', 'build/Release/better_sqlite3.node']
    .map(name => join(sqlite, name)).find(path => existsSync(path))
  assert.ok(binding, 'Packaged arm64 SQLite binding missing')
  for (const binary of [join(contents, 'MacOS', 'WorkRail'), binding]) run('lipo', [binary, '-verify_arch', 'arm64'])
  run('codesign', ['--verify', '--deep', '--strict', ...(development ? [] : ['-R', requirement]), appPath])
  const signature = spawnSync('codesign', ['-dv', '--verbose=4', appPath], { encoding: 'utf8' })
  assert.equal(signature.status, 0)
  assert.match(signature.stderr, development ? /Signature=adhoc/ : /flags=0x[0-9a-f]+\([^)]*runtime[^)]*\)/i)
  if (!development) {
    run('xcrun', ['stapler', 'validate', appPath])
    run('spctl', ['--assess', '--type', 'execute', appPath])
  }
}

if (development) {
  run('codesign', ['--force', '--sign', '-', dmg])
  run('codesign', ['--verify', '--strict', dmg])
} else {
  const { notarize } = require('@electron/notarize')
  // The builder notarizes and staples the application before creating the ZIP/DMG.
  // A disk image needs its own ticket; submit only after signing that image.
  run('codesign', ['--verify', '--strict', '-R', requirement, dmg])
  await notarize({ appPath: dmg, keychainProfile, ...(process.env.APPLE_KEYCHAIN ? { keychain: process.env.APPLE_KEYCHAIN } : {}) })
  run('xcrun', ['stapler', 'validate', dmg])
  run('spctl', ['--assess', '--type', 'open', '--context', 'context:primary-signature', dmg])
}
const mount = await mkdtemp(join(tmpdir(), 'workrail-dmg-'))
try {
  run('hdiutil', ['attach', '-readonly', '-nobrowse', '-mountpoint', mount, dmg])
  try { verifyApp(join(mount, 'WorkRail.app')) }
  finally { run('hdiutil', ['detach', mount]) }
} finally { await rmdir(mount).catch(error => { if (error.code !== 'ENOENT') throw error }) }
if (!development) {
  const unpacked = await mkdtemp(join(tmpdir(), 'workrail-signed-zip-'))
  try {
    run('ditto', ['-x', '-k', zip, unpacked])
    verifyApp(join(unpacked, 'WorkRail.app'))
  } finally { await rm(unpacked, { recursive: true, force: true }) }
  await copyFile('docs/release/user-guide.md', join(output, 'USER-GUIDE.ko.md'))
  await createUpdateBundle({ directory: output, manifest: {
    version, sourceSha, platform: 'darwin', arch: 'arm64', installer: basename(zip),
    target: 'macOS 13+', distribution: 'developer-id', signed: true, validationUpdateOnly: false,
  } })
}
const hash = createHash('sha256')
for await (const data of createReadStream(dmg)) hash.update(data)
await writeFile(dmg + '.sha256', `${hash.digest('hex')}  ${basename(dmg)}\n`)
