import { runMacNodeProcess } from './mac-process'
import { constants } from 'node:fs'
import { access, lstat, readFile, readdir, realpath, stat } from 'node:fs/promises'
import { homedir, userInfo } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { isNodeVersion, type NodeEnvironment } from '../../shared/node-management'
import { compareStableVersions } from '../../shared/updates'

const marker = 'WORKRAIL_MAC_NODE\0'
const systemPath = '/usr/bin:/bin:/usr/sbin:/sbin'
const nvmCommand = '. "$1" --no-use || exit 1; shift; nvm "$@"'
const defaultShell = () => userInfo().shell ?? process.env.SHELL ?? '/bin/zsh'
async function loginShell(command: string, shell = defaultShell(), inherited = process.env) {
  const env: NodeJS.ProcessEnv = { ...inherited, PATH: systemPath }
  delete env.NVM_BIN
  delete env.NODENV_VERSION
  delete env.NODENV_DIR
  delete env.ELECTRON_RUN_AS_NODE
  // A GUI application started from Finder does not inherit Terminal's shell setup.
  // The fixed POSIX command also works when the user's interactive shell is fish.
  const { code, stdout } = await runMacNodeProcess(shell, ['-ilc', '/bin/sh -c ' + "'" + command.replaceAll("'", "'\\''") + "'"], {
    env, timeout: 15_000, maxBuffer: 256 * 1024,
  })
  const start = stdout.lastIndexOf(marker)
  if (code !== 0 || start < 0) throw Error('Cannot read terminal environment')
  return stdout.slice(start + marker.length).split('\0')
}

// Capture exported manager/network/build settings from the initialized shell.
// The command line contains names only. Proxy credentials and multiline values
// travel over the private stdout pipe and never enter the renderer state or log.
const shellSettings = [
  'HOME', 'PATH', 'NVM_DIR', 'NODENV_ROOT', 'XDG_CONFIG_HOME',
  'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy', 'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY',
  'SSL_CERT_FILE', 'SSL_CERT_DIR', 'CURL_CA_BUNDLE', 'NODE_EXTRA_CA_CERTS', 'NVM_NODEJS_ORG_MIRROR', 'NVM_AUTH_HEADER',
  'npm_config_proxy', 'npm_config_https_proxy', 'npm_config_noproxy', 'npm_config_cafile', 'npm_config_registry',
  'NPM_CONFIG_PROXY', 'NPM_CONFIG_HTTPS_PROXY', 'NPM_CONFIG_NOPROXY', 'NPM_CONFIG_CAFILE', 'NPM_CONFIG_REGISTRY',
  'NODENV_HOOK_PATH', 'NODENV_BUILD_ROOT', 'NODE_BUILD_ROOT', 'NODE_BUILD_DEFINITIONS', 'NODE_BUILD_CACHE_PATH', 'NODE_BUILD_BUILD_PATH',
  'NODE_BUILD_MIRROR_URL', 'NODE_BUILD_MIRROR_PACKAGE_URL', 'NODE_BUILD_MIRROR_CMD', 'NODE_BUILD_SKIP_MIRROR', 'NODE_BUILD_HTTP_CLIENT', 'NODE_BUILD_CURL_OPTS', 'NODE_BUILD_WGET_OPTS',
  'NODE_BUILD_ARIA2_OPTS', 'NODE_BUILD_TARBALL_OVERRIDE', 'TMPDIR', 'CC', 'CXX',
  'CFLAGS', 'NODE_CFLAGS', 'CXXFLAGS', 'CPPFLAGS', 'LDFLAGS', 'CONFIGURE_OPTS', 'NODE_CONFIGURE_OPTS', 'MAKE', 'MAKE_OPTS',
  'MAKEOPTS', 'MAKE_INSTALL_OPTS', 'NODE_MAKE_OPTS', 'NODE_MAKE_INSTALL_OPTS', 'PKG_CONFIG_PATH', 'SDKROOT', 'MACOSX_DEPLOYMENT_TARGET',
]
export async function readMacNodeEnvironment(shell = defaultShell(), inherited = process.env): Promise<NodeJS.ProcessEnv> {
  const argumentsList = shellSettings.map(key => '"${' + key + '+set}" "$' + key + '"').join(' ')
  const values = await loginShell('printf "WORKRAIL_MAC_NODE\\0"; printf "%s\\0" ' + argumentsList, shell, inherited)
  const env = {...inherited}
  for (const [i, key] of shellSettings.entries()) {
    if (values[i * 2] === 'set') env[key] = values[i * 2 + 1]
    else delete env[key]
  }
  if (!env.HOME || !isAbsolute(env.HOME)) throw Error('Invalid terminal home')
  return env
}
async function defaultTerminalBinary(version: string) {
  if (!isNodeVersion(version)) throw Error('Invalid version')
  const [binary, actual, arch] = await loginShell(`cd / && node -p '["WORKRAIL_MAC_NODE", process.execPath, process.versions.node, process.arch, ""].join(String.fromCharCode(0))'`)
  return actual === version && arch === 'arm64' ? binary : null
}

interface MacManager {
  id: string
  kind: 'nvm-sh' | 'nodenv'
  root: string
  path: string
  env: NodeJS.ProcessEnv
}
async function usableFile(path: string, executable = true) {
  try {
    await access(path, executable ? constants.X_OK : constants.R_OK)
    return (await stat(path)).isFile()
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) return false
    throw error
  }
}
async function firstFile(paths: string[], executable: boolean) {
  for (const path of new Set(paths)) if (await usableFile(path, executable)) return realpath(path)
}
const rootOr = (value: string | undefined, fallback: string) => value && isAbsolute(value) ? value : fallback
const versionsRoot = (m: MacManager) => join(m.root, m.kind === 'nodenv' ? 'versions' : 'versions/node')
const binaryFor = (m: MacManager, version: string) => join(versionsRoot(m), (m.kind === 'nodenv' ? '' : 'v') + version, 'bin/node')

function invocation(m: MacManager, args: string[]) {
  return m.kind === 'nvm-sh' ? { file: '/bin/bash', args: ['--noprofile', '--norc', '-c', nvmCommand, 'workrail', m.path, ...args] } : { file: m.path, args }
}

async function query(m: MacManager, ...args: string[]) {
  const command = invocation(m, args)
  const {code, stdout} = await runMacNodeProcess(command.file, command.args, {env: m.env, timeout: 15_000, maxBuffer: 1024 * 1024})
  const value = stdout.trim()
  // nvm returns exit code 3 when no default alias resolves to an installed Node.
  if (code === 3 && args[0] === 'version' && args[1] === 'default' && value === 'N/A') return value
  if (code !== 0) throw Error('Node manager query failed')
  return value
}

async function inspect(m: MacManager) {
  const version = (await query(m, '--version')).replace(/^nodenv /, '')
  if (!/^\d+(\.\d+)+(?:[-+][\w.-]+)?$/.test(version)) throw Error('Unknown manager version')
  let entries: string[]
  try { entries = await readdir(versionsRoot(m)) } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
    entries = []
  }
  const names = entries.map(name => m.kind === 'nodenv' ? name : name.startsWith('v') ? name.slice(1) : '')
  const installed: string[] = []
  for (const name of names.filter(isNodeVersion)) if (await usableFile(binaryFor(m, name))) installed.push(name)
  const global = m.kind === 'nodenv' ? await query(m, 'global') : await query(m, 'version', 'default')
  const selected = global.replace(/^v/, '')
  const canInstall = m.kind === 'nvm-sh' || (await query(m, 'commands')).split(/\s+/).includes('install')
  return { version, selected, installed: installed.sort((a, b) => compareStableVersions(b, a)), canInstall }
}

async function aliasStat(file: string) {
  try { return await lstat(file) } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

async function change(m: MacManager, kind: 'install' | 'use', version: string, timeout: number, terminateGraceMs?: number) {
  if (!isNodeVersion(version)) throw Error('Invalid Node version')
  const args = kind === 'install'
    ? m.kind === 'nvm-sh' ? ['install', '-b', '--no-progress', version] : ['install', '-s', version]
    : m.kind === 'nvm-sh' ? ['alias', 'default', version] : ['global', version]
  const command = invocation(m, args)
  const alias = join(m.root, 'alias/default')
  // nvm may set the first default before it finishes installing packages.
  // Restore an initially absent alias from the supervising process even on timeout.
  const restore = kind === 'install' && m.kind === 'nvm-sh' && !await aliasStat(alias)
  try {
    const {code} = await runMacNodeProcess(command.file, command.args, {env: m.env, timeout, terminateGraceMs, maxBuffer: 0})
    if (code !== 0) throw Error('Node manager command failed')
  } finally {
    if (restore) {
      const created = await aliasStat(alias)
      if (created?.isFile() && created.size <= version.length + 2 && (await readFile(alias, 'utf8')).trim() === version) {
        await query(m, 'unalias', 'default')
      }
    }
  }
}

export function createMacNodeHost(options: {
  context?: () => Promise<NodeJS.ProcessEnv>
  terminalBinary?: (version: string) => Promise<string | null>
  brewPrefix?: string
  installTimeoutMs?: number
  terminateGraceMs?: number
} = {}) {
  const brew = options.brewPrefix ?? '/opt/homebrew'
  async function targets() {
    const variables = await (options.context ?? readMacNodeEnvironment)()
    const home = rootOr(variables.HOME, homedir())
    const nvmRoot = rootOr(variables.NVM_DIR, variables.XDG_CONFIG_HOME ? join(variables.XDG_CONFIG_HOME, 'nvm') : join(home, '.nvm'))
    const nodenvRoot = rootOr(variables.NODENV_ROOT, join(home, '.nodenv'))
    const dirs = (variables.PATH ?? systemPath).split(':').filter(isAbsolute)
    const env = { ...variables, HOME: home, NVM_DIR: nvmRoot, NODENV_ROOT: nodenvRoot, PATH: [...new Set([...dirs, join(brew, 'bin'), ...systemPath.split(':')])].join(':') }
    for (const key of ['NODENV_VERSION', 'NODENV_DIR', 'BASH_ENV', 'ENV', 'CDPATH', 'ELECTRON_RUN_AS_NODE']) delete (env as NodeJS.ProcessEnv)[key]
    const nvmPath = await firstFile([join(nvmRoot, 'nvm.sh'), join(brew, 'opt/nvm/nvm.sh')], false)
    const nodenvPath = await firstFile([...dirs.map(dir => join(dir, 'nodenv')), join(nodenvRoot, 'bin/nodenv'), join(brew, 'bin/nodenv')], true)
    const result: MacManager[] = []
    if (nvmPath) result.push({ id: 'mac:nvm', kind: 'nvm-sh', root: nvmRoot, path: nvmPath, env })
    if (nodenvPath) result.push({ id: 'mac:nodenv', kind: 'nodenv', root: nodenvRoot, path: nodenvPath, env })
    return result
  }

  let discovered: MacManager[] | undefined
  return {
    discover: async (): Promise<NodeEnvironment[]> => (discovered = await targets()).map(m => ({
      id: m.id, kind: 'macos', label: m.kind === 'nvm-sh' ? 'macOS · nvm' : 'macOS · nodenv', running: true,
    })),
    async resolve(id: string, fresh = false) {
      if (fresh || !discovered) discovered = await targets()
      const target = discovered.find(m => m.id === id)
      if (!target) throw Error('Mac Node manager is unavailable')
      return target
    },
    inspect,
    change: (m: MacManager, kind: 'install' | 'use', version: string) => change(m, kind, version,
      kind === 'install' ? options.installTimeoutMs ?? 60 * 60_000 : 30_000, options.terminateGraceMs),
    async verifyInstalled(m: MacManager, version: string) {
      if (!isNodeVersion(version)) return false
      const { code, stdout } = await runMacNodeProcess(binaryFor(m, version), ['-p', 'process.versions.node + " " + process.arch'], {
        env: m.env, timeout: 10_000, maxBuffer: 1024,
      })
      return code === 0 && stdout.trim() === version + ' arm64'
    },
    async verifyTerminal(m: MacManager, version: string) {
      const binary = await (options.terminalBinary ?? defaultTerminalBinary)(version)
      return !!binary && isAbsolute(binary) && await realpath(binary) === await realpath(binaryFor(m, version))
    },
  }
}
