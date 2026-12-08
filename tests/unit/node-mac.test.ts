import { mkdtemp, mkdir, readFile, rm, writeFile, chmod } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, expect, it, vi } from 'vitest'
import { readMacNodeEnvironment } from '../../src/main/node-management/mac-host'
import { createMacNodeHost, createMacNodeService } from '../../src/main/node-management/mac'
import { createEnvironmentCoordinator, environmentSelectionStore } from '../../src/main/node-management/environments'
import { parseNodeCatalog } from '../../src/main/node-management/catalog'

const cleanups: string[] = []
afterEach(async () => { await Promise.all(cleanups.splice(0).map(path => rm(path, { recursive: true, force: true }))) })
const posix = it.skipIf(process.platform === 'win32')
const releases = [{ version: '22.0.0', date: '2024-04-24', lts: null, npm: null, security: false }]

async function setup(installTimeoutMs?: number) {
  const home = await mkdtemp(join(tmpdir(), 'workrail mac '))
  cleanups.push(home)
  const env = { HOME: home, NVM_DIR: join(home, '.nvm'), NODENV_ROOT: join(home, '.nodenv'), PATH: '/usr/bin:/bin' }
  const binaryTemplate = join(home, 'fixture-node')
  await writeFile(binaryTemplate, '#!/bin/sh\nprintf "22.0.0 arm64\\n"\n', {mode: 0o755})
  const context = vi.fn(async () => env)
  const terminalBinary = vi.fn(async () => join(env.NVM_DIR, 'versions/node/v22.0.0/bin/node'))
  const host = createMacNodeHost({ context, terminalBinary, installTimeoutMs, terminateGraceMs: 60, brewPrefix: join(home, 'brew') })
  const store = environmentSelectionStore(home)
  const opener = {openExternal: vi.fn(async () => {}), openPath: vi.fn(async () => '')}
  const coordinator = () => createEnvironmentCoordinator({
    platform: 'darwin', arch: 'arm64', discover: host.discover, store, opener, start: vi.fn(), createWindows: vi.fn(), createWsl: vi.fn(),
    createMac: (environment, changed, history) => createMacNodeService({ environment, host, changed, history, loadCatalog: async () => releases }),
    changed: vi.fn(),
  })
  async function nvm() {
    await mkdir(env.NVM_DIR, { recursive: true })
    await writeFile(join(env.NVM_DIR, 'nvm.sh'), `
nvm() {
 case "$1" in
  --version) echo 0.40.3;;
  version) cat "$NVM_DIR/alias/default" 2>/dev/null || echo N/A;;
  install) mkdir -p "$NVM_DIR/alias" "$NVM_DIR/versions/node/v22.0.0/bin"
    cp "$HOME/fixture-node" "$NVM_DIR/versions/node/v22.0.0/bin/node"
    [ -e "$NVM_DIR/alias/default" ] || echo 22.0.0 > "$NVM_DIR/alias/default";;
  alias) echo "$3" > "$NVM_DIR/alias/default";;
  unalias) rm "$NVM_DIR/alias/default";;
  *) return 1;;
 esac
}
`)
  }
  async function nodenv() {
    const dir = join(env.NODENV_ROOT, 'bin')
    await mkdir(dir, { recursive: true })
    const path = join(dir, 'nodenv')
    await writeFile(path, `#!/bin/bash
case "$1" in
 --version) echo 'nodenv 1.5.0';;
 commands) echo install;;
 root) echo "$NODENV_ROOT";;
 global) if [ -n "$2" ]; then echo "$2" > "$NODENV_ROOT/version"; else cat "$NODENV_ROOT/version" 2>/dev/null || echo system; fi;;
 install) mkdir -p "$NODENV_ROOT/versions/22.0.0/bin"; cp "$HOME/fixture-node" "$NODENV_ROOT/versions/22.0.0/bin/node";;
esac
`)
    await chmod(path, 0o755)
  }
  return { opener, binaryTemplate, home, env, host, store, coordinator, nvm, nodenv, terminalBinary }
}

posix('auto-selects the sole manager, asks when both appear, and restores an explicit choice after restart', async () => {
  const f = await setup()
  const coordinator = f.coordinator()
  expect(await coordinator.getState()).toMatchObject({ supported: true, environments: { items: [], selectedId: null } })
  await coordinator.openManagerRelease('mac:nodenv')
  expect(f.opener.openExternal).not.toHaveBeenCalled()
  await coordinator.openManagerRelease('mac:nvm')
  expect(f.opener.openExternal).toHaveBeenCalledExactlyOnceWith('https://github.com/nvm-sh/nvm#installing-and-updating')
  await f.nvm()
  expect((await coordinator.getState()).environments?.selectedId).toBe('mac:nvm')
  await f.nodenv()
  expect((await coordinator.getState()).environments?.selectedId).toBeNull()
  expect((await coordinator.selectEnvironment('mac:nodenv')).manager.kind).toBe('nodenv')
  expect(await f.store.read()).toBe('mac:nodenv')
  expect((await f.coordinator().getState()).environments?.selectedId).toBe('mac:nodenv')
  await rm(f.env.NODENV_ROOT, { recursive: true })
  expect((await coordinator.getState()).environments?.selectedId).toBe('mac:nvm')
})

posix.each(['nvm', 'nodenv'] as const)('installs with %s, sets the new-terminal default, and preserves project version files', async manager => {
  const f = await setup()
  await f[manager]()
  const project = join(f.home, 'project')
  await mkdir(project)
  for (const filename of ['.nvmrc', '.node-version']) await writeFile(join(project, filename), '20.2.0\n')
  if (manager === 'nodenv') f.terminalBinary.mockResolvedValue(join(f.env.NODENV_ROOT, 'versions/22.0.0/bin/node'))
  const service = f.coordinator()
  await service.getState()
  expect((await service.install('99.0.0')).error?.code).toBe('version-unavailable')
  expect(await service.install('22.0.0')).toMatchObject({ installedVersions: ['22.0.0'], activeVersion: null, error: null })
  expect(await service.use('22.0.0')).toMatchObject({ activeVersion: '22.0.0', error: null })
  expect(f.terminalBinary).toHaveBeenCalled()
  for (const filename of ['.nvmrc', '.node-version']) expect(await readFile(join(project, filename), 'utf8')).toBe('20.2.0\n')
  f.terminalBinary.mockResolvedValue('/usr/local/bin/node')
  expect((await service.use('22.0.0')).error?.code).toBe('verification-failed')
  expect((await service.getState('recheck')).error?.code).toBe('verification-failed')
  const binary = manager === 'nvm' ? join(f.env.NVM_DIR, 'versions/node/v22.0.0/bin/node') : join(f.env.NODENV_ROOT, 'versions/22.0.0/bin/node')
  f.terminalBinary.mockResolvedValue(binary)
  expect((await service.getState('recheck')).error).toBeNull()
})

it('offers only official native Apple Silicon binaries on macOS', () => {
  const row = { version: 'v22.0.0', date: '2024-04-24', files: ['osx-arm64-tar'] }
  expect(parseNodeCatalog([row, { ...row, version: 'v20.0.0', files: ['osx-x64-tar', 'src'] }], 'mac-arm64').map(r => r.version)).toEqual(['22.0.0'])
})

posix('rejects a mismatched native binary before changing the nodenv global version', async () => {
  const f = await setup()
  await f.nodenv()
  await writeFile(f.binaryTemplate, '#!/bin/sh\necho "22.0.0 x64"\n')
  const service = f.coordinator()
  await service.getState()
  expect((await service.install('22.0.0')).error?.code).toBe('verification-failed')
  expect((await service.use('22.0.0')).error?.code).toBe('verification-failed')
  await expect(readFile(join(f.env.NODENV_ROOT, 'version'))).rejects.toMatchObject({code: 'ENOENT'})
})

posix('releases the quit lock after a stalled install and terminates a stubborn downloader before retry', async () => {
  const f = await setup(300)
  await f.nodenv()
  const managerPath = join(f.env.NODENV_ROOT, 'bin/nodenv')
  const original = await readFile(managerPath, 'utf8')
  await writeFile(managerPath, original.replace('case "$1" in', `
if [ "$1" = install ]; then
  echo started > "$HOME/started"
  # The direct child exits on TERM; the downloader ignores it.
  (trap '' TERM; sleep 0.95; echo stale-write > "$HOME/late") &
  trap 'exit 1' TERM
  wait
  exit 1
fi
case "$1" in`))
  const service = f.coordinator()
  await service.getState()
  const operation = service.install('22.0.0')
  await vi.waitFor(() => expect(readFile(join(f.home, 'started'), 'utf8')).resolves.toContain('started'))
  expect(service.isBusy()).toBe(true)
  const failed = await operation
  expect(failed.error?.message).toContain('시간 제한')
  expect(service.isBusy()).toBe(false)
  await writeFile(managerPath, original)
  expect((await service.install('22.0.0')).error).toBeNull()
  await new Promise(resolve => setTimeout(resolve, 750))
  await expect(readFile(join(f.home, 'late'))).rejects.toMatchObject({code: 'ENOENT'})
})

posix('reads only selected login-shell settings and passes proxy values as data to the manager', async () => {
  const f = await setup()
  const shell = join(f.home, 'login-shell')
  await writeFile(shell, `#!/bin/sh
export https_proxy='https://tester:local-fixture@localhost:1234'
export NO_PROXY='localhost,example.invalid'
export NODE_BUILD_CACHE_PATH="$HOME/node cache"
export CFLAGS='-O2 -g'
export UNRELATED_WORKRAIL_TEST_SECRET='must not be collected'
unset HTTP_PROXY
exec /bin/sh -c "$2"
`, {mode: 0o755})
  const values = await readMacNodeEnvironment(shell, {...f.env, HTTP_PROXY: 'old'})
  expect(values.https_proxy).toBe('https://tester:local-fixture@localhost:1234')
  expect(values.NODE_BUILD_CACHE_PATH).toBe(join(f.home, 'node cache'))
  expect(values.NO_PROXY).toBe('localhost,example.invalid')
  expect(values.CFLAGS).toBe('-O2 -g')
  expect(values.HTTP_PROXY).toBeUndefined()
  expect(values.UNRELATED_WORKRAIL_TEST_SECRET).toBeUndefined()
  await f.nodenv()
  const host = createMacNodeHost({context: async () => values, brewPrefix: join(f.home, 'brew')})
  const envs = await host.discover()
  expect(JSON.stringify(envs)).not.toContain('local-fixture')
  const svc = createMacNodeService({environment: envs[0], host, changed: vi.fn(), loadCatalog: async () => releases})
  const managerPath = join(f.env.NODENV_ROOT, 'bin/nodenv')
  const original = await readFile(managerPath, 'utf8')
  await writeFile(managerPath, original.replace(' install) mkdir', ' install) [ "$https_proxy" = "https://tester:local-fixture@localhost:1234" ] && [ "$NODE_BUILD_CACHE_PATH" = "$HOME/node cache" ] || exit 1; echo "$https_proxy" >&2; mkdir'))
  const installed = await svc.install('22.0.0')
  expect(installed.error).toBeNull()
  expect(JSON.stringify(installed)).not.toContain('local-fixture')
})

posix('restores the absent nvm default when a first install creates its alias before stalling', async () => {
  const f = await setup(250)
  await f.nvm()
  const path = join(f.env.NVM_DIR, 'nvm.sh')
  const original = await readFile(path, 'utf8')
  await writeFile(path, original.replace('echo 22.0.0 > "$NVM_DIR/alias/default";;', 'echo 22.0.0 > "$NVM_DIR/alias/default"; sleep 1;;'))
  const service = f.coordinator()
  await service.getState()
  const state = await service.install('22.0.0')
  expect(state.error?.message).toContain('시간 제한')
  expect(state.activeVersion).toBeNull()
  await expect(readFile(join(f.env.NVM_DIR, 'alias/default'))).rejects.toMatchObject({code: 'ENOENT'})
})
