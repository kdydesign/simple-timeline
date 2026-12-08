import { afterEach, expect, it } from 'vitest'
import { emptyNodeState } from '../../src/main/node-management/environments'
import { localizeNodeState } from '../../src/shared/node-diagnostics'
import { setLocale, tr } from '../../src/shared/locale'
import type { NodeManagementState } from '../../src/shared/node-management'

afterEach(() => setLocale('ko'))

it('translates application diagnostics and preserves WSL paths, identities and terminal output verbatim', () => {
  const source = 'Node 관리자 설치 필요'
  const target: NodeManagementState = {
    ...emptyNodeState('win32', true),
    manager: { kind: 'nodenv', status: 'error', version: null, path: source },
    conflicts: [{ code: 'path-priority', path: source, message: source }],
    error: { code: 'inspection-failed', message: source },
    operationLog: [source, 'tool stdout'],
    operationLogPath: source,
    environments: { status: 'ready', selectedId: 'wsl:test', items: [{ id: 'wsl:test', kind: 'wsl2', label: source, user: source, running: true }], error: null },
  }
  setLocale('en')
  const displayed = localizeNodeState(target)
  expect(displayed.error?.message).toBe('Node version manager required')
  expect(displayed.conflicts[0]).toMatchObject({path: source, message: tr(source)})
  expect(displayed.manager.path).toBe(source)
  expect(displayed.environments).toEqual(target.environments)
  expect(displayed.operationLog).toEqual(target.operationLog)
  expect(displayed.operationLogPath).toBe(source)
  expect(target.error?.message).toBe(source)
})

it('translates Windows ZIP stages without changing the partial-install path or OS error code', () => {
  const prefix = '같은 버전의 불완전한 설치 폴더가 있습니다. 관리자 폴더에서 해당 버전을 확인해 주세요.'
  const folder = 'C:\\설정\\저장 폴더 생성\\v22.0.0'
  const state: NodeManagementState = {...emptyNodeState('win32', true),
    error: {code: 'zip-incomplete', message: prefix + ' ' + folder},
    operationLog: ['install · 22.0.0 · zip-permission · 저장 루트 · 저장 폴더 생성 · EPERM']}
  for (const locale of ['en', 'ja', 'zh-CN'] as const) {
    setLocale(locale)
    const displayed = localizeNodeState(state)
    expect(displayed.error?.message).toBe(tr(prefix) + ' ' + folder)
    expect(displayed.operationLog?.[0]).toContain(tr('저장 폴더 생성') + ' · EPERM')
    expect(displayed.operationLog?.[0]).not.toContain('저장 폴더 생성')
  }
})
