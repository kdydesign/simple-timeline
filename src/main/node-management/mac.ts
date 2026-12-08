import { MacNodeTimeout } from './mac-process'
import { randomUUID } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import { isNodeVersion, type NodeEnvironment, type NodeManagementError, type NodeManagementState, type NodeRelease } from '../../shared/node-management'
import type { MutationBarrier } from '../updates/installer'
import { emptyNodeState, type EnvironmentChanged, type EnvironmentLogHistory } from './environments'
import { availability, capabilities } from './manager-support'
import { createMacNodeHost } from './mac-host'
import { nodeManagementError } from './service'

export { createMacNodeHost }
type Host = ReturnType<typeof createMacNodeHost>
type Target = Awaited<ReturnType<Host['resolve']>>
const identity = (m: Target) => JSON.stringify([m.id, m.root, m.path])
const macMessages = {
  'inspection-failed': 'Mac의 Node 관리자를 읽을 수 없습니다. 셸 시작 설정과 관리자 경로를 확인하세요.',
  'operation-failed': 'Mac에서 Node 작업을 완료하지 못했습니다. 관리자 설정, 네트워크 연결과 폴더 권한을 확인하세요.',
  'version-not-installed': '선택한 Mac 관리자에 이 Node 버전이 설치되어 있지 않습니다.',
  'version-unavailable': 'Apple Silicon용 공식 배포 목록에서 이 버전을 찾을 수 없습니다.',
} as const
function macError(code: NodeManagementError['code']): NodeManagementError {
  const message = Object.hasOwn(macMessages, code) ? macMessages[code as keyof typeof macMessages] : nodeManagementError(code).message
  return {code, message}
}
const terminalError = (): NodeManagementError => ({ code: 'verification-failed', message: '새 터미널에서 선택한 Node를 확인하지 못했습니다. 셸 시작 설정에서 선택한 관리자를 초기화한 뒤 다시 확인하세요.' })

export function createMacNodeService(options: {
  environment: NodeEnvironment
  host: Host
  loadCatalog(): Promise<NodeRelease[]>
  changed: EnvironmentChanged
  history?: EnvironmentLogHistory
  barrier?: MutationBarrier
}) {
  const { host, environment } = options
  let state = emptyNodeState('darwin', true)
  let target: Target | undefined
  let history = options.history
  let generation = 0
  let unverified: { kind: 'install' | 'use'; version: string; target: string } | undefined
  let catalogRequest: Promise<void> | undefined
  const publish = (patch: Partial<NodeManagementState>) => {
    state = { ...state, ...patch, revision: state.revision + 1 }
    options.changed(state, undefined, target && identity(target))
    return state
  }
  async function inspect(token: number, fresh = false) {
    try {
      const m = await host.resolve(environment.id, fresh)
      const info = await host.inspect(m)
      if (token !== generation) return
      const active = info.installed.includes(info.selected) ? info.selected : null
      const replaced = target && identity(target) !== identity(m)
      target = m
      publish({
        ...(replaced ? {operationLog: [], operationResult: undefined} : history?.target === identity(m) ? history.log : {}),
        manager: { kind: m.kind, status: 'ready', version: info.version, path: m.path },
        installedVersions: info.installed, activeVersion: active, activeSource: active ? (m.kind === 'nodenv' ? 'nodenv' : 'nvm') : null,
        configuredDefaultVersion: isNodeVersion(info.selected) ? info.selected : undefined, checkedAt: new Date().toISOString(),
        capabilities: { ...capabilities(null), install: availability(info.canInstall ? null : 'nodenv로 설치하려면 node-build 플러그인을 설치하세요.') },
        ...(state.error?.code === 'inspection-failed' ? {error: null} : {}),
      })
      history = undefined
      return m
    } catch {
      if (token !== generation) return
      target = undefined
      publish({ checkedAt: null, installedVersions: [], activeVersion: null, activeSource: null, configuredDefaultVersion: undefined,
        manager: { kind: environment.id === 'mac:nvm' ? 'nvm-sh' : 'nodenv', status: 'error', version: null },
        error: macError('inspection-failed') })
    }
  }
  function catalog(token: number) {
    if (catalogRequest) return catalogRequest
    publish({catalog: {...state.catalog, status: 'loading', error: null}})
    const request = options.loadCatalog().then(releases => {
      if (token === generation) publish({catalog: {status: 'ready', checkedAt: new Date().toISOString(), releases, error: null}})
    }).catch(() => {
      if (token === generation) publish({catalog: {...state.catalog, status: 'error', error: macError('catalog-unavailable')}})
    }).finally(() => { if (request === catalogRequest) catalogRequest = undefined })
    catalogRequest = request
    return request
  }
  async function read(refresh: boolean, intent?: 'recheck') {
    if (state.busy) return state
    const token = generation
    const current = await inspect(token)
    if (current) {
      if (intent && token === generation) {
        const pending = unverified
        if (pending && identity(current) === pending.target) {
          const valid = pending.kind === 'use'
            ? state.activeVersion === pending.version && await host.verifyTerminal(current, pending.version).catch(() => false)
            : state.installedVersions.includes(pending.version) && await host.verifyInstalled(current, pending.version).catch(() => false)
          if (token === generation) {
            if (valid) unverified = undefined
            publish({error: valid ? null : pending.kind === 'use' ? terminalError() : macError('verification-failed')})
          }
        } else if (state.error && token === generation) publish({error: null})
      }
      if (refresh && token === generation) await catalog(token)
    }
    return state
  }
  async function operate(kind: 'install' | 'use', version: string) {
    const rejected = (code: NodeManagementError['code']) => ({ ...state, error: macError(code) })
    if (!isNodeVersion(version)) return rejected('invalid-request')
    if (state.busy) return rejected('busy')
    if (options.barrier?.blocked()) return rejected('shutdown')
    const expected = target && identity(target)
    const token = ++generation
    unverified = undefined
    const operation = { id: randomUUID(), kind, version, phase: 'checking' as const }
    catalogRequest = undefined
    publish({busy: operation, error: null, operationResult: undefined, operationLog: [],
      ...(state.catalog.status === 'loading' ? {catalog: {...state.catalog, status: 'idle'}} : {})})
    const perform = async () => {
      const m = await inspect(token, true)
      if (!m) return macError('inspection-failed')
      if (expected && expected !== identity(m)) return macError('environment-conflict')
      const installed = state.installedVersions.includes(version)
      if (installed && !await host.verifyInstalled(m, version).catch(() => false)) return macError('verification-failed')
      if (kind === 'install') {
        if (installed) return null
        if (!state.capabilities?.install.available) return {code: 'environment-conflict' as const, message: state.capabilities?.install.reason ?? 'nodenv로 설치하려면 node-build 플러그인을 설치하세요.'}
        if (state.catalog.status !== 'ready') await catalog(token)
        if (state.catalog.status !== 'ready') return macError('catalog-unavailable')
        if (!state.catalog.releases.some(r => r.version === version)) return macError('version-unavailable')
      } else if (!installed) return macError('version-not-installed')
      publish({busy: {...operation, phase: kind === 'install' ? 'downloading' : 'waiting'}})
      try { await host.change(m, kind, version) } catch (error) {
        await inspect(token)
        if (error instanceof MacNodeTimeout) return {code: 'operation-failed' as const,
          message: 'Node 작업이 시간 제한을 넘어 중지되었습니다. 설치 상태를 확인하고 다시 시도하세요.'}
        return macError('operation-failed')
      }
      publish({busy: {...operation, phase: 'verifying'}})
      const after = await inspect(token, true)
      if (!after || identity(after) !== identity(m) || !state.installedVersions.includes(version)) return macError('verification-failed')
      if (kind === 'install' && !await host.verifyInstalled(after, version).catch(() => false)) return macError('verification-failed')
      if (kind === 'use' && (state.activeVersion !== version || !await host.verifyTerminal(after, version).catch(() => false))) return terminalError()
      return null
    }
    let failure: NodeManagementError | null
    try { failure = await (options.barrier ? options.barrier.run(perform) : perform()) }
    catch { failure = macError('operation-failed') }
    if (failure?.code === 'verification-failed' && target) unverified = {kind, version, target: identity(target)}
    return publish({busy: null, error: failure, operationResult: {id: operation.id, error: failure},
      operationLog: [version + ' · ' + (kind === 'install' ? '설치' : '사용'), failure?.message ?? '완료']})
  }

  const unsupported = async () => ({...state, error: macError('invalid-request')})
  return {
    getState: (intent?: 'recheck') => read(false, intent), refreshCatalog: () => read(true), isBusy: () => !!state.busy,
    install: (version: string) => operate('install', version), use: (version: string) => operate('use', version),
    installManager: unsupported, removeStandalone: unsupported,
    async verifiedManagerFolder() {
      if (!target || state.busy) return null
      const current = await host.resolve(environment.id, true)
      return identity(current) === identity(target) ? realpath(current.root).catch(() => null) : null
    },
  }
}
