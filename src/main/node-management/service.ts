import { incompleteZipMessage } from '../../shared/node-diagnostics'
import { win32 } from 'node:path'
import { randomBytes, randomUUID } from 'node:crypto'
import { isRemovalConfirmation, type StandaloneRemovalConfirmation } from '../../shared/node-management'
import type { EnvironmentLogHistory } from './environments'
import { selectStandaloneTarget, targetFingerprint, type MsiEvidence, type MsiRemovalResult } from './standalone'
import type { MachineMutationLease } from './mutation-lock'
import { isNodeVersion, type NodeManagementError, type NodeManagementErrorCode, type NodeManagementState, type NodeOperation, type NodeRelease } from '../../shared/node-management'
import type { MutationBarrier } from '../updates/installer'
import { samePath } from './windows-probe'
import { capabilities } from './manager-support'
import { getDownloadProxy, type NvmInstallation, type WindowsDiscovery } from './discovery'
import { zipIssueMessage, zipIssueText, type ZipIssue } from './zip-diagnostics'

interface InstallAttempt {
  family?: NvmInstallation['family']
  detail?: ZipIssue
  cleanup?: ZipIssue
  incompleteFolder?: string
}

export interface ElevatedResult {
  detail?: ZipIssue
  cleanup?: ZipIssue
  status: 'success' | 'cancelled' | 'failed' | 'unknown' | 'download-failed' | 'integrity-failed'
    | 'zip-download' | 'zip-integrity' | 'zip-permission' | 'zip-incomplete' | 'zip-extraction' | 'zip-blocked'
    | 'nvm-list-unsupported' | 'nvm-settings-check' | 'command-processor-check' | 'command-autorun' | 'nvm-staging-failed'
}

export interface WindowsNodeAdapter {
  discover(): Promise<WindowsDiscovery>
  managerVersions?(installation: NvmInstallation): Promise<string[] | null>
  recognizesVersion?(installation: NvmInstallation, version: string): Promise<boolean>
  verifiedDirectory?(root: string): Promise<boolean>
  inspectStandalone?(): Promise<MsiEvidence[]>
  removeStandalone?(target: MsiEvidence): Promise<MsiRemovalResult>
  acquireMutation?(kind: NodeOperation['kind']): Promise<MachineMutationLease>
  mutationStatus?(): Promise<'clear' | 'busy' | 'reboot-required' | 'operation-unknown'>
  changeVersion(installation: NvmInstallation, command: 'install' | 'use', version: string, phase?: (phase: NodeOperation['phase']) => void): Promise<ElevatedResult>
  installManager(phase: (phase: NodeOperation['phase']) => void): Promise<ElevatedResult>
}

const messages: Record<NodeManagementErrorCode, string> = {
  'confirmation-expired': '제거 확인 후 대상이 바뀌었거나 확인이 만료되었습니다. 다시 검사하고 확인해 주세요.',
  'removal-unavailable': '공식 MSI 설치 여부를 확인하지 못했습니다. Windows 설치된 앱에서 설치 정보를 확인해 주세요.',
  'reboot-required': 'Windows 재부팅 후 환경을 다시 검사해야 다음 Node 작업을 진행할 수 있습니다.',
  'installer-busy': '다른 Windows 설치 작업이 진행 중입니다. 해당 작업을 마친 뒤 다시 시도해 주세요.',
  forbidden: '허용되지 않은 Node 관리 요청입니다.',
  'invalid-request': 'Node 버전과 요청을 확인해 주세요.',
  'ipc-unavailable': 'Node 관리 응답을 확인하지 못했습니다. 다시 조회해 주세요.',
  unsupported: 'Node 관리는 Apple Silicon Mac과 Windows x64에서 사용할 수 있습니다.',
  busy: 'Node 작업이 진행 중입니다. 완료 후 다시 시도해 주세요.',
  shutdown: 'WorkRail 종료 또는 업데이트가 진행 중입니다.',
  'inspection-failed': 'Windows의 Node 환경을 읽지 못했습니다. 잠시 후 다시 검사해 주세요.',
  'catalog-unavailable': '공식 Node 배포 목록을 가져오지 못했습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.',
  'manager-missing': 'nvm-windows 설치를 먼저 확인해 주세요.',
  'manager-present': '기존 nvm-windows 설치가 감지되었습니다. 현재 설치를 확인해 주세요.',
  'environment-conflict': 'Node 환경에 충돌이 있습니다. 표시된 경로와 설정을 확인한 뒤 다시 검사해 주세요.',
  'version-unavailable': '공식 배포 목록에서 이 Windows x64 버전을 찾지 못했습니다. 목록을 새로고침해 주세요.',
  'version-not-installed': '이 Windows x64 버전이 nvm에 설치되어 있지 않습니다.',
  cancelled: 'Windows 권한 요청 또는 설치가 취소되었습니다.',
  'zip-download': '공식 Node 배포 파일을 받지 못했습니다. 사내 프록시와 배포 서버 연결을 확인해 주세요.',
  'zip-integrity': '공식 릴리스 서명, ZIP의 SHA-256 또는 node.exe 서명자 정책을 확인하지 못해 설치를 중단했습니다.',
  'zip-permission': 'nvm 버전 폴더의 접근 권한을 확인해 주세요. 현재 사용자의 쓰기 권한이 필요하며 2.x 저장소는 다른 일반 사용자가 쓸 수 없어야 합니다.',
  'zip-incomplete': incompleteZipMessage,
  'zip-extraction': '공식 ZIP을 설치 폴더에 준비하지 못했습니다. 디스크 여유 공간과 파일 상태를 확인해 주세요.',
  'zip-blocked': 'Windows 보안 정책이 설치 파일을 차단했습니다. 사내 보안 담당자에게 차단 기록을 확인해 주세요.',
  'nvm-list-unsupported': '이 공식 nvm의 목록 형식과 버전 폴더가 일치하는지 확인할 수 없습니다. 터미널에서 nvm list 결과와 settings.txt의 root 경로를 확인해 주세요.',
  'operation-failed': 'Node 작업에 실패했습니다. Windows 권한, 인터넷 연결 및 nvm 설정을 확인해 주세요.',
  'operation-unknown': 'Node 작업이 아직 실행 중일 수 있습니다. Windows 작업 관리자에서 설치 프로그램과 승격 작업이 끝났는지 확인해 주세요. 중복 변경은 차단됩니다. 작업이 끝난 뒤 Windows를 재부팅하고 복구 창에서 다시 검사해 주세요.',
  'operation-slow': '예상보다 오래 걸리고 있습니다. Windows 권한 확인 또는 설치 창을 확인해 주세요.',
  'download-failed': '공식 nvm-windows 설치 파일을 내려받지 못했습니다. 시스템 프록시가 필요한 환경에서는 브라우저로 공식 nvm-windows 1.2.2 설치 파일을 받아 설치한 뒤 다시 검사해 주세요.',
  'integrity-failed': 'nvm 실행 파일이나 설정의 무결성을 확인하지 못해 작업을 중단했습니다. 공식 nvm-windows 배포본과 해당 버전의 설정을 확인해 주세요.',
  'nvm-settings-check': 'nvm 설정을 변경 직전에 다시 검증하지 못했습니다. 설정 및 읽기 권한을 확인한 뒤 다시 검사해 주세요.',
  'command-processor-check': 'Windows 명령 처리기의 AutoRun 설정을 읽을 수 없습니다. 관리자 계정의 레지스트리 읽기 권한을 확인해 주세요.',
  'command-autorun': 'Windows 명령 처리기에 AutoRun이 설정되어 있어 nvm 실행을 중단했습니다. 사용자 또는 시스템의 Command Processor 설정을 관리자와 확인해 주세요.',
  'nvm-staging-failed': '관리자 권한으로 임시 폴더에 nvm 실행 파일을 준비하지 못했습니다. 임시 폴더의 여유 공간과 쓰기 권한을 확인해 주세요.',
  'verification-failed': '요청한 변경이 적용된 것을 확인하지 못했습니다. 현재 환경과 새 터미널을 확인해 주세요.',
}

export function nodeManagementError(code: NodeManagementErrorCode): NodeManagementError {
  return { code, message: messages[code] }
}

const exitErrors = {
  cancelled: 'cancelled',
  failed: 'operation-failed',
  unknown: 'operation-unknown',
  'download-failed': 'download-failed',
  'integrity-failed': 'integrity-failed',
  'zip-download': 'zip-download', 'zip-integrity': 'zip-integrity', 'zip-permission': 'zip-permission',
  'zip-incomplete': 'zip-incomplete', 'zip-extraction': 'zip-extraction', 'zip-blocked': 'zip-blocked',
  'nvm-list-unsupported': 'nvm-list-unsupported',
  'nvm-settings-check': 'nvm-settings-check',
  'command-processor-check': 'command-processor-check',
  'command-autorun': 'command-autorun',
  'nvm-staging-failed': 'nvm-staging-failed',
} as const

export function createNodeManagementService(options: {
  platform: string
  arch: string
  windows: WindowsNodeAdapter
  loadCatalog: (installation: NvmInstallation | null) => Promise<NodeRelease[]>
  changed: (state: NodeManagementState) => void
  barrier?: MutationBarrier
  slowAfterMs?: number
  history?: EnvironmentLogHistory
}) {
  const { platform, arch, windows, barrier } = options
  const supported = platform === 'win32' && arch === 'x64'
  let state: NodeManagementState = {
    ...options.history?.log,
    revision: 0,
    platform,
    supported,
    manager: { status: supported ? 'checking' : 'missing', version: null },
    activeVersion: null,
    activeSource: null,
    installedVersions: [],
    catalog: { releases: [], status: 'idle', error: null, checkedAt: null },
    busy: null,
    error: null,
    conflicts: [],
    checkedAt: null,
  }
  let inspectedInstallation: NvmInstallation | null = null
  let confirmation: { id: string; fingerprint: string; target: MsiEvidence } | null = null
  let rebootRequired = false
  let msiExitCode: number | null = null
  let machineReservation: 'busy' | 'operation-unknown' | null = null
  let pendingZip: { before: WindowsDiscovery; version: string } | null = null
  let activeLease: MachineMutationLease | undefined
  let inspection: Promise<WindowsDiscovery | null> | null = null
  let rechecking: Promise<NodeManagementState> | undefined
  let catalogRequest: Promise<void> | null = null

  let catalogRoute: string | undefined
  let catalogGeneration = 0
  function catalogForRoute(installation: NvmInstallation | null): Partial<NodeManagementState> {
    const route = installation?.downloadsBlocked ? 'blocked' : getDownloadProxy(installation)
    if (route === catalogRoute) return {}
    catalogRoute = route
    ++catalogGeneration
    catalogRequest = null
    return { catalog: { releases: [], status: 'idle', error: null, checkedAt: null } }
  }

  function publish(patch: Partial<NodeManagementState>) {
    state = { ...state, ...patch, revision: state.revision + 1 }
    options.changed(state)
  }

  function inspect() {
    if (inspection) return inspection
    inspection = (async () => {
      try {
        const { installation, activeX64, activationDigest, ...discovery } = await windows.discover()
        publish({
          ...discovery,
          ...catalogForRoute(installation),
          ...(discovery.capabilities?.list.available === false && discovery.manager.path && discovery.manager.path === state.manager.path && discovery.manager.version === state.manager.version
            ? { installedVersions: state.installedVersions } : {}),
          checkedAt: new Date().toISOString(),
          ...(state.error?.code === 'inspection-failed' ? { error: null } : {}),
        })
        const current = { installation, activeX64, activationDigest, ...discovery }
        const entries = windows.inspectStandalone && current.manager.status === 'missing' ? await windows.inspectStandalone() : []
        const manualRemoval = current.manager.status === 'missing' && (discovery.conflicts.length > 0 || entries.length > 0)
        const target = selectStandaloneTarget(entries, current)
        const fingerprint = target ? targetFingerprint(target) : null
        if (!target || confirmation?.fingerprint !== fingerprint) {
          confirmation = target ? { id: randomBytes(32).toString('hex'), fingerprint: fingerprint!, target } : null
        }
        const mutation = activeLease ? undefined : await windows.mutationStatus?.()
        if (mutation === 'busy' || mutation === 'operation-unknown') machineReservation = mutation
        if (mutation === 'clear' || mutation === 'reboot-required') machineReservation = null
        if (mutation === 'reboot-required') rebootRequired = true
        const lockError = machineReservation ?? (mutation === 'reboot-required' ? mutation : null)
        const cleared = mutation === 'clear' && !state.busy && (state.error?.code === 'busy' || state.error?.code === 'operation-unknown')
        publish({ removal: {
          status: target && !rebootRequired ? 'available' : manualRemoval ? 'manual' : 'unavailable',
          target: target ? { version: target.version, path: target.nodePath } : null,
          confirmationId: rebootRequired ? null : confirmation?.id ?? null,
          reason: manualRemoval && !target ? messages['removal-unavailable'] : null,
          rebootRequired, msiExitCode,
        }, ...(lockError ? { error: nodeManagementError(lockError) } : cleared ? { error: null } : {}) })
        inspectedInstallation = installation
        return current
      } catch {
        inspectedInstallation = null
        confirmation = null
        publish({
          ...catalogForRoute(null),
          removal: { status: 'manual', target: null, confirmationId: null, reason: messages['inspection-failed'], rebootRequired, msiExitCode },
          capabilities: capabilities(messages['inspection-failed']),
          manager: { status: 'error', version: null },
          activeVersion: null,
          activeSource: null,
          error: nodeManagementError(machineReservation ?? 'inspection-failed'),
        })
        return null
      }
    })().finally(() => { inspection = null })
    return inspection
  }

  function fetchCatalog() {
    const generation = catalogGeneration
    catalogRequest ??= (async () => {
      publish({ catalog: { ...state.catalog, status: 'loading', error: null } })
      try {
        const releases = await options.loadCatalog(inspectedInstallation)
        if (generation !== catalogGeneration) return
        publish({ catalog: { releases, status: 'ready', error: null, checkedAt: new Date().toISOString() } })
      } catch {
        if (generation !== catalogGeneration) return
        publish({ catalog: { ...state.catalog, status: 'error', error: nodeManagementError('catalog-unavailable') } })
      }
    })().finally(() => { if (generation === catalogGeneration) catalogRequest = null })
    return catalogRequest
  }

  function setPhase(phase: NodeOperation['phase']) {
    if (state.busy) publish({ busy: { ...state.busy, phase } })
  }

  function operationBlocked(current: WindowsDiscovery, operation: 'install' | 'use') {
    return current.capabilities ? !current.capabilities[operation].available : current.conflicts.length > 0
  }

  function matchesZip(check: NonNullable<typeof pendingZip>, fresh: WindowsDiscovery | null) {
    const original = check.before.installation
    const current = fresh?.installation
    return !!(original && current && fresh && fresh.manager.status === 'ready'
      && original.family === current.family && original.executableDigest === current.executableDigest && original.settingsDigest === current.settingsDigest
      && samePath(original.exe, current.exe) && samePath(original.root, current.root) && samePath(original.symlink, current.symlink)
      && fresh.activationDigest === check.before.activationDigest && fresh.activeVersion === check.before.activeVersion && fresh.activeSource === check.before.activeSource
      && fresh.activeX64 === check.before.activeX64 && fresh.installedVersions.includes(check.version))
  }

  async function verifyZip(check: NonNullable<typeof pendingZip>, fresh: WindowsDiscovery | null) {
    if (!matchesZip(check, fresh) || !fresh?.installation) return false
    if (!await windows.recognizesVersion?.(fresh.installation, check.version).catch(() => false)) return false
    // Modern list can bootstrap the profile. Check the activation link and PATH
    // after that process exits as well as after publishing the directory.
    return fresh.installation.family !== 'modern' || matchesZip(check, await inspect())
  }

  async function confirmZip(before: WindowsDiscovery, fresh: WindowsDiscovery | null, version: string) {
    const check = { before, version }
    pendingZip = check
    if (!await verifyZip(check, fresh)) return 'verification-failed'
    if (pendingZip === check) pendingZip = null
    return null
  }

  async function perform(kind: NodeOperation['kind'], version: string | null, attempt: InstallAttempt, removal?: { fingerprint: string; target: MsiEvidence }): Promise<NodeManagementErrorCode | null> {
    let current = await inspect()
    if (!current) return 'inspection-failed'
    if (kind === 'remove-standalone') {
      if (!removal || !confirmation || removal.fingerprint !== confirmation.fingerprint) return 'confirmation-expired'
      if (!windows.removeStandalone || current.manager.status !== 'missing') return 'removal-unavailable'
      confirmation = null
      setPhase('waiting')
      await activeLease?.record({ phase: 'waiting', target: { fingerprint: removal.fingerprint, productCode: removal.target.productCode, version: removal.target.version, path: removal.target.nodePath } })
      const outcome = await windows.removeStandalone(removal.target)
      msiExitCode = outcome.msiExitCode
      await activeLease?.record({ phase: 'verifying', msiExitCode })
      rebootRequired = outcome.status === 'reboot-required'
      setPhase('verifying')
      const updated = await inspect()
      if (outcome.status === 'reboot-required' || outcome.status === 'installer-busy') return outcome.status
      if (outcome.status !== 'success') return exitErrors[outcome.status]
      return updated && updated.manager.status === 'missing' && updated.conflicts.length === 0 && !confirmation ? null : 'verification-failed'
    }
    let outcome: ElevatedResult
    if (kind === 'install-manager') {
      if (current.manager.status !== 'missing') return 'manager-present'
      if (current.conflicts.length) return 'environment-conflict'
      outcome = await windows.installManager(setPhase)
    } else {
      if (!current.installation || current.manager.status !== 'ready') {
        return current.manager.status === 'missing' ? 'manager-missing' : 'environment-conflict'
      }
      if (operationBlocked(current, kind)) return 'environment-conflict'
      if (!isNodeVersion(version)) return 'invalid-request'
      if (kind === 'install') {
        if (!current.installedVersions.includes(version) && state.catalog.status !== 'ready') {
          await fetchCatalog()
          current = await inspect()
          if (!current) return 'inspection-failed'
          if (!current.installation || current.manager.status !== 'ready' || operationBlocked(current, 'install')) return 'environment-conflict'
        }
        attempt.family = current.installation.family
        if (current.installedVersions.includes(version)) {
          setPhase('verifying')
          return confirmZip(current, current, version)
        }
        if (state.catalog.status !== 'ready') return 'catalog-unavailable'
        if (!state.catalog.releases.some(release => release.version === version)) return 'version-unavailable'
      } else {
        if (!current.installedVersions.includes(version)) return 'version-not-installed'
        if (current.activeVersion === version && current.activeSource === 'nvm' && current.activeX64 !== false) return null
      }
      setPhase(kind === 'install' ? 'checking' : 'waiting')
      outcome = await windows.changeVersion(current.installation, kind, version, setPhase)
      attempt.detail = outcome.detail
      attempt.cleanup = outcome.cleanup
    }
    setPhase('verifying')
    const updated = await inspect()
    if (kind === 'install' && outcome.status === 'failed') return 'zip-extraction'
    if (outcome.status === 'zip-incomplete' && current.installation && version) attempt.incompleteFolder = win32.join(current.installation.root, 'v' + version)
    if (outcome.status !== 'success') return exitErrors[outcome.status]
    if (kind === 'install') return version ? confirmZip(current, updated, version) : 'invalid-request'
    const verified = updated && updated.manager.status === 'ready' && (kind === 'install-manager' ? updated.conflicts.length === 0 : !operationBlocked(updated, kind)) && (
      kind === 'install-manager' ? updated.installation !== null
        : updated.activeSource === 'nvm' && updated.activeVersion === version && updated.activeX64 !== false
    )
    return verified ? null : 'verification-failed'
  }

  async function operate(kind: NodeOperation['kind'], version: string | null = null, removal?: { fingerprint: string; target: MsiEvidence }): Promise<NodeManagementState> {
    if (machineReservation) return { ...state, error: nodeManagementError(machineReservation) }
    if (rebootRequired) return { ...state, error: nodeManagementError('reboot-required') }
    if (state.busy) return state.error?.code === 'operation-unknown' ? state : { ...state, error: nodeManagementError('busy') }
    if (barrier?.blocked()) return { ...state, error: nodeManagementError('shutdown') }
    if (!supported) return { ...state, error: nodeManagementError('unsupported') }
    if (kind !== 'install-manager' && kind !== 'remove-standalone' && !isNodeVersion(version)) return { ...state, error: nodeManagementError('invalid-request') }

    const id = randomUUID()
    let resolveResult!: (value: NodeManagementState) => void
    let rejectResult!: (error: unknown) => void
    const result = new Promise<NodeManagementState>((resolve, reject) => {
      resolveResult = resolve
      rejectResult = reject
    })
    const run = async () => {
      const timer = setTimeout(() => publish({ error: nodeManagementError('operation-slow') }), options.slowAfterMs ?? 300_000)
      timer.unref()
      const startedAt = new Date().toISOString()
      const attempt: InstallAttempt = {}
      let code: NodeManagementErrorCode | null
      let lease: MachineMutationLease | undefined
      let acquired = false
      try {
        // Finish any passive observation of the machine lock before acquiring our own.
        if (rechecking) await rechecking
        if (inspection) await inspection
        lease = await windows.acquireMutation?.(kind)
        acquired = true
        activeLease = lease
        code = await perform(kind, version, attempt, removal)
      } catch (error) {
        setPhase('verifying')
        code = error instanceof Error && ['busy', 'reboot-required', 'operation-unknown'].includes(error.message) ? error.message as NodeManagementErrorCode : 'operation-unknown'
        if (!acquired && code === 'reboot-required') rebootRequired = true
        await inspect()
        // The owner may have finished between the failed acquisition and this inspection.
        if (!acquired && rebootRequired) code = machineReservation ?? 'reboot-required'
      } finally {
        clearTimeout(timer)
      }
      if (lease) {
        try { await lease.finish(code === 'operation-unknown' ? 'unknown' : code === 'reboot-required' ? 'reboot-required' : 'complete') } catch { code = 'operation-unknown' }
      }
      activeLease = undefined
      if (!acquired && (code === 'busy' || code === 'operation-unknown')) machineReservation = code
      if (code === 'operation-unknown' && acquired) {
        setPhase('waiting')
        publish({ error: nodeManagementError(code) })
        resolveResult(state)
        // A snapshot can show the expected files before the child has exited.
        // Keep the shutdown reservation latched when its lifetime is unknown.
        await new Promise<never>(() => {})
      } else {
        let reason = code === 'environment-conflict' && (kind === 'install' || kind === 'use') ? state.capabilities?.[kind].reason : null
        if ((code === 'zip-permission' || code === 'zip-extraction') && attempt.detail) reason = zipIssueMessage(attempt.detail)
        if (code === 'zip-incomplete' && attempt.incompleteFolder) reason = messages[code] + ' ' + attempt.incompleteFolder
        if (code === 'verification-failed' && kind === 'install') {
          reason = '설치 폴더와 nvm 설치 목록 또는 기본 버전이 일치하지 않습니다. 환경 다시 검사로 설치 상태를 확인해 주세요.'
        }
        const error = code ? { code, message: reason ?? messages[code] } : null
        let entry: string
        if (kind === 'install' && attempt.family) {
          const fields = [startedAt, kind, version, attempt.family === 'modern' ? 'nvm 2.x' : 'nvm 1.x', code ?? '성공']
          if (attempt.detail) fields.push(zipIssueText(attempt.detail))
          if (attempt.cleanup) fields.push('추가 정리 실패', zipIssueText(attempt.cleanup))
          entry = fields.join(' · ')
        } else entry = [kind, version, code ?? '성공'].filter(Boolean).join(' · ')
        const operationLog = [...(state.operationLog ?? []).slice(-19), entry]
        publish({ busy: null, error, operationLog, operationResult: { id, error } })
        resolveResult(state)
      }
    }
    // Reserve the barrier and the operation synchronously, before another IPC request can start.
    pendingZip = null
    const scheduled = barrier?.run(() => run())
    publish({ busy: { id, kind, version, phase: 'checking' }, error: null, operationResult: undefined })
    void (scheduled ?? run()).catch(rejectResult)
    return result
  }

  async function readState(intent?: 'recheck') {
    if (supported && !state.busy) {
      const previous = state.error
      const fresh = await inspect()
      if (intent === 'recheck' && fresh && fresh.capabilities?.list.available !== false
        && !state.busy && !machineReservation && !rebootRequired) {
        const check = pendingZip
        if (check) {
          const matches = await verifyZip(check, fresh)
          if (pendingZip === check && !state.busy && !machineReservation && !rebootRequired) {
            if (matches) pendingZip = null
            publish({ error: matches ? null : nodeManagementError('verification-failed') })
          }
        } else if (fresh.installation && windows.managerVersions) {
          const listed = await windows.managerVersions(fresh.installation).catch(() => null)
          const after = fresh.installation.family === 'modern' ? await inspect() : fresh
          if (!state.busy && !machineReservation && !rebootRequired) {
            const matches = listed && after?.installation?.settingsDigest === fresh.installation.settingsDigest
              && after.installation.executableDigest === fresh.installation.executableDigest
              && after.activationDigest === fresh.activationDigest
              && after.installedVersions.every(version => listed.includes(version))
            publish({ error: matches ? null : nodeManagementError('verification-failed') })
          }
        } else if (previous && previous === state.error) publish({ error: null })
      }
    }
    return state
  }

  return {
    async verifiedManagerFolder(): Promise<string | null> {
      const before = inspectedInstallation
      if (!before || !supported || state.busy || machineReservation) return null
      const fresh = await inspect()
      const after = fresh?.installation
      if (!after || fresh.manager.status !== 'ready' || machineReservation || state.busy
        || before.executableDigest !== after.executableDigest || !samePath(before.exe, after.exe)
        || !samePath(before.root, after.root) || !await windows.verifiedDirectory?.(after.root)) return null
      return after.root
    },
    getState(intent?: 'recheck') {
      if (intent !== 'recheck') return readState()
      rechecking ??= readState(intent).finally(() => { rechecking = undefined })
      return rechecking
    },
    async refreshCatalog() {
      if (supported && !state.busy) {
        await inspect()
        if (!state.busy) await fetchCatalog()
      }
      return state
    },
    install: (version: string) => operate('install', version),
    use: (version: string) => operate('use', version),
    installManager: () => operate('install-manager'),
    async removeStandalone(input: StandaloneRemovalConfirmation) {
      if (!isRemovalConfirmation(input)) return { ...state, error: nodeManagementError('invalid-request') }
      if (!confirmation || confirmation.id !== input.confirmationId) return { ...state, error: nodeManagementError('confirmation-expired') }
      const confirmed = confirmation
      // Consume the renderer's token synchronously. Inspection will mint a new token.
      confirmation = null
      return operate('remove-standalone', null, confirmed)
    },
    isBusy: () => machineReservation !== null || state.busy !== null || state.error?.code === 'operation-unknown' || state.error?.code === 'busy',
  }
}

export type NodeManagementService = ReturnType<typeof createNodeManagementService>
