import { missingMacNodeManager } from '../../shared/node-management'
import { tr } from '../../shared/locale'
import { Component, createRef, memo, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { RefreshCw, Search } from 'lucide-react'
import type { NodeRelease } from '../../shared/node-management'
import type { NodeManagement } from './useNodeManagement'
import { nodeActiveVersionLabel, nodeCanRecheck, nodeCapabilityReason, nodeDefaultVersion, nodeEnvironmentReady, nodeInspectionStale,
  nodeInstalledVersions, nodeInventoryKnown, catalogVersionStatus, platformScope, unknownInventory } from './nodePresentation'
import { EnvironmentActions, EnvironmentName, ManagerBadge, type OpenEnvironment } from './NodeEnvironment'
import { NodeOperationOverlay, NodeOperationStatus, NodeTooltip, NodeVersionAction, NodeVersionStatus } from './NodeVersionControls'

import {NodeGuidance} from './NodeRecovery'
import { ToolIcon } from './ToolIcon'
import { sortNodeCatalog, type NodeCatalogColumn, type NodeCatalogRow, type NodeCatalogSort } from './nodeCatalogSort'

const sortColumns: { id: NodeCatalogColumn; label: string }[] = [
  { id: 'version', get label() { return tr("Node 버전") } }, { id: 'category', get label() { return tr("분류") } },
  { id: 'npm', label: 'npm' }, { id: 'status', get label() { return tr("상태") } },
]
const filters = [
  { id: 'all', get label() { return tr("전체") } },
  { id: 'lts', label: 'LTS' },
  { id: 'installed', get label() { return tr("설치됨") } },
] as const
const pageSize = 30

export const NodeScreen = memo(function NodeScreen({ node, onEnvironment, installedHeading }: {
  active?: boolean
  node: NodeManagement; onEnvironment: OpenEnvironment; installedHeading?: RefObject<HTMLHeadingElement | null>
}) {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<typeof filters[number]['id']>('all')
  const [limit, setLimit] = useState(pageSize)
  const [sort, setSort] = useState<NodeCatalogSort>({ column: 'version', direction: 'descending' })
  const currentHeading = useRef<HTMLHeadingElement>(null)
  const tableScroll = useRef<HTMLDivElement>(null)
  function resetPage() {
    setLimit(pageSize)
    if (tableScroll.current) tableScroll.current.scrollTop = 0
  }
  function changeSort(column: NodeCatalogColumn) {
    setSort(previous => ({ column, direction: previous.column === column
      ? previous.direction === 'ascending' ? 'descending' : 'ascending'
      : column === 'version' || column === 'npm' ? 'descending' : 'ascending' }))
    resetPage()
  }
  const { busy, catalogPending, refresh, refreshCatalog } = node
  const operation = node.state?.busy ?? node.mutation
  const working = (operation?.kind === 'install' || operation?.kind === 'use') && node.state?.error?.code !== 'operation-unknown'
  const inventory = working && node.operationBaseline ? { ...node, state: node.operationBaseline, error: null } : node
  const { state } = inventory
  const unsupported = state?.supported === false
  const ready = nodeEnvironmentReady(inventory)
  const stale = nodeInspectionStale(inventory)
  const inventoryKnown = nodeInventoryKnown(inventory)
  const installed = nodeInstalledVersions(inventory)
  const catalog = state?.catalog
  const catalogLoading = catalogPending || catalog?.status === 'loading'
  const groupReasons = [
    [tr("목록 조회"), nodeCapabilityReason(state, 'list')],
    [tr("설치"), nodeCapabilityReason(state, 'install')],
    [tr("버전 전환"), nodeCapabilityReason(state, 'use')],
  ].filter(([, reason]) => reason)
  const currentLabel = nodeDefaultVersion(inventory) ? tr("기본 버전") : tr("현재 사용 버전")
  const releaseMap = useMemo(() => new Map(catalog?.releases.map(release => [release.version, release])), [catalog?.releases])
  const rows = useMemo(() => {
    const query = search.trim().toLowerCase().replace(/^v(?=\d)/, '')
    const matches = (version: string, release?: NodeRelease) =>
      version.includes(query) || !!release?.lts?.toLowerCase().includes(query)
    const filteredVersions = filter === 'installed'
      ? (state?.installedVersions ?? []).filter(version => matches(version, releaseMap.get(version)))
      : (catalog?.releases ?? []).filter(release =>
        (filter !== 'lts' || (release.ltsKnown !== false && !!release.lts)) && matches(release.version, release)).map(release => release.version)
    return sortNodeCatalog(filteredVersions.map(version => {
      const release = releaseMap.get(version)
      return { version, npm: release?.npm ?? null, lts: release?.ltsKnown === false ? undefined : release?.lts,
        status: catalogVersionStatus(state, inventoryKnown, version) } satisfies NodeCatalogRow
    }), sort)
  }, [catalog?.releases, releaseMap, state, inventoryKnown, filter, search, sort])
  const noInventory = inventoryKnown ? tr("설치된 버전이 없습니다.") : tr(unknownInventory)

  return (
    <main className="workrail-screen workrail-node" aria-label="NodeRail">
      <span className="sr-only" role="status" aria-label={tr("환경 검사 상태")}>
        {node.recheckPending ? tr("환경 다시 검사 중") : ''}
      </span>
      {unsupported && <p className="workrail-surface workrail-node-empty">{tr(platformScope)}</p>}
      {!unsupported && (
        <section className="workrail-surface workrail-node-current" aria-labelledby="workrail-current-heading" aria-busy={node.recheckPending}>
          {node.recheckPending && <div className="workrail-panel-progress" aria-hidden="true" />}
          <ToolIcon tool="node" size={25} />
          <div className="workrail-active">
            <div className="workrail-current-heading">
              <h3 id="workrail-current-heading" tabIndex={-1} ref={currentHeading}>{currentLabel}</h3>
              <div className="workrail-current-badges">
                <span className="workrail-tag"><EnvironmentName node={node} /></span>
                {ready && !stale && (state?.manager.status === 'ready' || state?.manager.status === 'missing') && <ManagerBadge node={inventory} />}
                {node.environment && state?.environments?.status === 'ready' && <button type="button" role="link"
                  className="workrail-release-link" title={tr('{0} 최신 릴리스를 기본 브라우저에서 열기',
                    state?.manager.kind ?? (node.environment.kind === 'wsl2' ? 'nodenv' : node.environment.kind === 'macos' ? node.environment.label : 'nvm-windows'))}
                  disabled={busy || node.recheckPending || !!node.openingManager}
                  onClick={() => void node.openManagerRelease()}>{tr("최신 릴리스")} <span aria-hidden="true">↗</span></button>}
                {ready && !stale && state?.activeSource === 'standalone' && <span className="workrail-tag">{tr("기존 Node 설치")}</span>}
              </div>
            </div>
            {node.releaseError && <p className="workrail-message" role="alert">{node.releaseError}</p>}
            <strong>{nodeActiveVersionLabel(inventory)}</strong>
          </div>
          <div className="workrail-current-actions">
            <EnvironmentActions node={node} onEnvironment={onEnvironment} />
            {state?.environments?.status !== 'error' && <button type="button" className="workrail-control" onClick={() => void refresh()}
              disabled={!nodeCanRecheck(node) || !state && !node.error}><RefreshCw aria-hidden="true" size={15} />{tr("환경 다시 검사")}</button>}
          </div>
        </section>
      )}
      {state?.environments?.error && <p className="workrail-message" role="alert">{state.environments.error.message}</p>}
      {!working && <NodeOperationStatus node={node} showLogs />}
      {(ready || missingMacNodeManager(state)) && <NodeGuidance node={node} />}
      {ready && groupReasons.length > 0 && <ul className="workrail-capability-notes">
        {groupReasons.map(([label, reason]) => <li key={label}><strong>{label}</strong> {reason}</li>)}
      </ul>}
      <NodeListArea working={working} node={node} currentHeading={currentHeading}>
        {ready && <>
          <section className="workrail-node-catalog" aria-labelledby="workrail-catalog-heading">
            <div className="workrail-catalog-toolbar">
            <h3 id="workrail-catalog-heading" tabIndex={-1}>{tr("공식 배포 목록")}</h3>
            <div className="workrail-node-tools">
              <label className="workrail-version-search">
                <Search size={16} aria-hidden="true" />
                <input type="search" aria-label={tr("버전 검색")} placeholder={tr("버전 검색")} value={search}
                  onChange={event => { setSearch(event.target.value); resetPage() }} />
              </label>
              <div className="workrail-node-filters" role="group" aria-label={tr("버전 필터")}>
                {filters.map(item => <button type="button" className="workrail-control" key={item.id} aria-pressed={filter === item.id}
                  onClick={() => { setFilter(item.id); resetPage() }}>{item.label}</button>)}
              </div>
              <button type="button" className="workrail-control" aria-label={tr("공식 배포 목록 새로고침")}
                onClick={() => void refreshCatalog()} disabled={busy || catalogLoading}>
                <RefreshCw aria-hidden="true" size={15} />
              </button>
            </div>
            </div>
            <div className="workrail-surface workrail-node-table" aria-busy={catalogLoading}>
              {catalogLoading && <div className="workrail-panel-progress" aria-hidden="true" />}
              <span className="sr-only" role="status" aria-label={tr("목록 조회 상태")}>{catalogLoading ? tr("공식 배포 목록 조회 중") : catalog?.status === 'error' ? tr("공식 배포 목록 조회 실패") : catalog?.status === 'ready' ? tr("공식 배포 목록 조회 완료") : ''}</span>
              {catalog?.error && <div className="workrail-message">
                <p role="alert">{catalog.error.message}</p>
                {catalog.releases.length > 0 && <p>{tr("마지막으로 조회한 목록을 표시합니다.")}</p>}
              </div>}
              <div className="workrail-node-table-scroll" ref={tableScroll}>
                <table aria-label={tr("공식 배포 버전")} aria-busy={catalogLoading}>
                  <thead><tr>{sortColumns.map(column => {
                    const sortButton = <button type="button" className="workrail-sort" aria-label={tr('{0} 정렬', column.label)} onClick={() => changeSort(column.id)}>
                      <span>{column.label}</span><span aria-hidden="true" className="workrail-sort-direction">{sort.column === column.id ? sort.direction === 'ascending' ? '▲' : '▼' : '↕'}</span>
                    </button>
                    return <th key={column.id} scope="col" aria-sort={sort.column === column.id ? sort.direction : undefined}>
                      {column.id === 'category' ? <NodeTooltip trigger={sortButton}>{tr("LTS는 장기 지원 계열이며 Krypton은 코드명입니다. 분류만으로 현재 보안 지원 여부를 알 수 없습니다.")}</NodeTooltip> : sortButton}
                    </th>
                  })}<th scope="col">{tr("작업")}</th></tr></thead>
                  <tbody>{rows.slice(0, limit).map(row => (
                    <tr key={row.version} data-current={row.status === 'active' || undefined}>
                      <th scope="row">{row.version}</th>
                      <td>{row.lts === undefined ? tr("확인 불가") : row.lts ? <span className="workrail-tag">LTS · {row.lts}</span> : tr("비 LTS")}</td>
                      <td>{row.npm ?? '—'}</td>
                      <td><NodeVersionStatus node={inventory} version={row.version} /></td>
                      <td><NodeVersionAction node={inventory} version={row.version} release={releaseMap.get(row.version)} /></td>
                    </tr>
                  ))}</tbody>
                </table>
                {rows.length > limit && <button type="button" className="workrail-control workrail-more"
                  onClick={() => setLimit(value => value + pageSize)}>{tr("버전 더 보기")}</button>}
                {rows.length === 0 && !(catalogLoading && filter !== 'installed') && <div className="workrail-node-empty" aria-live="polite">
                  {filter === 'installed'
                    ? inventoryKnown && installed.length ? tr("검색에 맞는 버전이 없습니다.") : noInventory
                    : catalog?.status === 'ready' ? tr("조건에 맞는 배포 버전이 없습니다.")
                    : catalog?.status === 'error' ? tr("공식 배포 목록을 확인하지 못했습니다.") : tr("공식 배포 목록을 새로고침해 주세요.")}
                </div>}
              </div>
            </div>
          </section>
          <section className="workrail-surface workrail-node-installed" aria-labelledby="workrail-installed-heading">
            <h3 id="workrail-installed-heading" ref={installedHeading} tabIndex={-1}>{tr("설치된 버전")}</h3>
            <div className="workrail-installed-scroll">
              {installed.length > 0 ? (
                <>
                  {!inventoryKnown && <p className="workrail-note">{tr(unknownInventory)} {tr("마지막으로 확인한 목록을 표시합니다.")}</p>}
                  <ul>{installed.map(version => (
                    <li key={version}>
                      <strong>{version}</strong>
                      <NodeVersionAction node={inventory} version={version} />
                    </li>
                  ))}</ul>
                </>
              ) : <p className="workrail-muted">{noInventory}</p>}
              <p className="workrail-note">{node.environment?.kind === 'macos'
                ? tr('사용을 누르면 새 터미널의 기본 Node 버전이 바뀝니다. 프로젝트의 .nvmrc와 .node-version은 유지됩니다.')
                : node.environment?.kind === 'wsl2'
                ? tr("선택한 WSL 기본 사용자의 Node 버전을 바꿉니다. 프로젝트 .node-version과 열린 셸의 환경 설정은 유지됩니다.")
                : nodeDefaultVersion(inventory)
                  ? tr("Windows의 사용자 기본 버전을 바꿉니다. 프로젝트에서 정한 버전은 그대로 적용될 수 있습니다.")
                  : tr("버전을 바꾸면 Windows PATH에서 nvm-windows 경로를 사용하는 이후 Node 실행에 적용됩니다. 설치 후 PATH가 변경되면 터미널을 다시 열어 주세요.")}</p>
            </div>
          </section>
        </>}
      </NodeListArea>
    </main>
  )
}, (previous, next) => previous.active === false && next.active === false)

interface NodeListAreaProps {
  node: NodeManagement
  working: boolean
  children: ReactNode
  currentHeading: RefObject<HTMLHeadingElement | null>
}

// Read focus before React disables a version button or removes the overlay.
// Chromium can otherwise move focus to the document during the DOM update.
class NodeListArea extends Component<NodeListAreaProps> {
  private grid = createRef<HTMLDivElement>()
  private overlay = createRef<HTMLDivElement>()
  private trigger: HTMLElement | null = null
  private heading: HTMLElement | null = null

  getSnapshotBeforeUpdate(previous: NodeListAreaProps) {
    if (!previous.working && !this.props.working) return null
    const active = document.activeElement
    const area = previous.working ? this.overlay.current : this.grid.current
    return active instanceof HTMLElement && area?.contains(active) ? active : null
  }

  componentDidUpdate(previous: NodeListAreaProps, _state: unknown, focused: HTMLElement | null) {
    if (this.props.working) {
      if (!previous.working) {
        this.trigger = focused
        this.heading = focused?.closest('section')?.querySelector('h3') ?? null
      }
      if (focused && (!previous.working || !focused.isConnected || focused.matches(':disabled'))) {
        this.overlay.current?.focus({ preventScroll: true })
      }
    } else if (previous.working) {
      if (focused) {
        const target = [this.trigger, this.heading, this.grid.current?.querySelector('h3'), this.props.currentHeading.current]
          .find(element => element?.isConnected && !element.matches(':disabled') && !element.closest('[inert]'))
        target?.focus({ preventScroll: true })
      }
      this.trigger = null
      this.heading = null
    }
  }

  render() {
    const { node, working, children } = this.props
    if (!working && !children) return null
    return <div className="workrail-node-lists">
      <div ref={this.grid} className="workrail-node-grid" inert={working} aria-busy={working || undefined}>
        {children}
      </div>
      {working && <NodeOperationOverlay node={node} overlayRef={this.overlay} />}
    </div>
  }
}
