import { getLocale, tr } from './locale'
import type { NodeCapabilities, NodeManagementError, NodeManagementState } from './node-management'

export const incompleteZipMessage = '같은 버전의 불완전한 설치 폴더가 있습니다. 관리자 폴더에서 해당 버전을 확인해 주세요.'
export const elevationHelperMessage = '{0} 전환에 필요한 공식 elevate.cmd 및 elevate.vbs를 확인해 주세요.'
export const lockedSettingMessage = 'Windows 정책 또는 컴퓨터 기본 설정이 {0} 값을 관리하므로 기본 버전을 전환할 수 없습니다.'

// The Windows adapter attaches only these two variable capability reasons.
// Match individual template fields, keeping version numbers and policy keys verbatim.
function capabilityMessage(message: string | null) {
  if (!message) return message
  const elevation = /^(\d+\.\d+\.\d+) 전환에 필요한 공식 elevate\.cmd 및 elevate\.vbs를 확인해 주세요\.$/.exec(message)
  if (elevation) return tr(elevationHelperMessage, elevation[1])
  const policy = /^Windows 정책 또는 컴퓨터 기본 설정이 (\w+) 값을 관리하므로 기본 버전을 전환할 수 없습니다\.$/.exec(message)
  return policy ? tr(lockedSettingMessage, policy[1]) : tr(message)
}

export function localizeNodeError(error: NodeManagementError): NodeManagementError {
  if (getLocale() === 'ko') return error
  const prefix = incompleteZipMessage + ' '
  const message = error.code === 'zip-incomplete' && error.message.startsWith(prefix)
    ? tr(incompleteZipMessage) + ' ' + error.message.slice(prefix.length)
    : capabilityMessage(error.message) ?? ''
  return {...error, message}
}

export function localizeNodeState(state: NodeManagementState): NodeManagementState {
  if (getLocale() === 'ko') return state
  const error = (value: NodeManagementError | null) => value && localizeNodeError(value)
  const capabilities = state.capabilities && { ...state.capabilities }
  if (capabilities) for (const key of ['install', 'list', 'use'] as const) {
    const feature: NodeCapabilities[typeof key] = capabilities[key]
    capabilities[key] = { ...feature, reason: capabilityMessage(feature.reason) }
  }
  const selected = state.environments?.items.find(item => item.id === state.environments?.selectedId)
  // WSL log entries are the guest's terminal output. Native Windows and Mac
  // backends construct their summaries exclusively from WorkRail fields.
  const guestLog = selected?.kind === 'wsl2' || (state.platform === 'win32' && state.manager.kind === 'nodenv')
  return {
    ...state, capabilities, error: error(state.error),
    conflicts: state.conflicts.map(item => ({...item, message: tr(item.message)})),
    removal: state.removal && {...state.removal, reason: state.removal.reason && tr(state.removal.reason)},
    maintenance: state.maintenance && {...state.maintenance, error: state.maintenance.error && tr(state.maintenance.error)},
    operationResult: state.operationResult && {...state.operationResult, error: error(state.operationResult.error)},
    environments: state.environments && {...state.environments, error: error(state.environments.error)},
    catalog: {...state.catalog, error: error(state.catalog.error), releases: state.catalog.releases.map(release =>
      release.installReason ? {...release, installReason: capabilityMessage(release.installReason)} : release)},
    operationLog: guestLog ? state.operationLog : state.operationLog?.map(line => line.split(' · ').map(field => tr(field)).join(' · ')),
  }
}
