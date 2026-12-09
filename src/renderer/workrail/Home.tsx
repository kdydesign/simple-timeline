import { formatLocaleDate, tr } from '../../shared/locale'
import { missingMacNodeManager } from '../../shared/node-management'
import { CalendarDays, FolderOpen } from 'lucide-react'
import { toOrdinal } from '../../domain/date'
import { useLayoutEffect, useMemo, useRef, type Ref, type ReactNode } from 'react'
import type { ApiError, TimelineSnapshot } from '../../shared/types'
import type { SharingState } from '../../shared/sharing'
import type { TimelinePhase } from '../state/useTimeline'
import type { NodeManagement } from './useNodeManagement'
import { nodeActiveVersionLabel, nodeCanRecheck, nodeCapabilityReason, nodeDefaultVersion, nodeEnvironmentLabel, nodeEnvironmentReady, nodeInspectionStale,
  nodeInstalledVersions, nodeInventoryKnown, nodeOperationMessages, nodeProgress, platformScope, unknownInventory } from './nodePresentation'
import { EnvironmentActions, ManagerBadge, type OpenEnvironment } from './NodeEnvironment'
import { NodeOperationOverlay, NodeOperationStatus, NodeTooltip, NodeVersionAction } from './NodeVersionControls'
import { HomeWidgetHeading, HomeWidgetFooter } from './HomeWidget'
import { SharingWidget } from './SharingWidget'
import { PostRailWidget, type HomePostRail, type PostRailResultTarget } from './PostRailWidget'
import './home.css'

const maxSchedules = 10
const maxNodeVersions = 5
type OpenNode = (target: 'overview' | 'installed') => void
function homeDate(date: string, options: Intl.DateTimeFormatOptions) {
  return formatLocaleDate(new Date(date + 'T00:00:00Z'), {...options, timeZone: 'UTC'})
}
const headingDate = {year:'numeric', month:'long', day:'numeric', weekday:'long'} as const
const scheduleDate = {month:'short', day:'numeric'} as const

export function Home({ fileWidgetRef, showPlan = true, showNode = true, date, snapshot, phase, timelineError, sharing, sharingError, node, onRefresh, onPlanrail, onNode, onEnvironment, onSettings, postrail, onPostRail, onPostRailResult, deviceWidget, version }: {
  fileWidgetRef?: Ref<HTMLDivElement>
  showPlan?: boolean
  showNode?: boolean
  date: string
  snapshot: TimelineSnapshot | null
  phase: TimelinePhase
  timelineError: ApiError | null
  sharing: SharingState | null
  sharingError: ApiError | null
  node: NodeManagement
  onRefresh: () => void
  onPlanrail: () => void
  onNode: OpenNode
  onEnvironment: OpenEnvironment
  deviceWidget?: ReactNode
  postrail?: HomePostRail
  onPostRail?: () => void
  onPostRailResult?: (target:PostRailResultTarget)=>void
  onSettings?: () => void
  version?: string
}) {
  const sharingWidget = useRef<HTMLElement>(null)
  const fileRow = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const status = sharingWidget.current
    const row = fileRow.current
    if (!status || !row) return
    const matchHeight = () => row.style.setProperty('--home-status-height', `${status.getBoundingClientRect().height}px`)
    matchHeight()
    const observer = new ResizeObserver(matchHeight)
    observer.observe(status, {box:'border-box'})
    return () => {
      observer.disconnect()
      row.style.removeProperty('--home-status-height')
    }
  }, [showPlan, fileWidgetRef])
  const revoked = sharing?.status === 'revoked'
  const projects = useMemo(() => new Map(snapshot?.projects.map(project => [project.id, project])), [snapshot])
  const today = useMemo(() => (snapshot?.schedules ?? [])
    .filter(schedule => schedule.startDate <= date && schedule.endDate >= date
      && (!revoked || (schedule.sharing !== 'member' && projects.get(schedule.projectId)?.sharing !== 'member')))
    .sort((a, b) => a.endDate.localeCompare(b.endDate) || a.startDate.localeCompare(b.startDate)
      || a.name.localeCompare(b.name, 'ko') || a.id.localeCompare(b.id)), [date, projects, revoked, snapshot])
  // During a change Main may temporarily return an empty inventory. Keep the
  // last confirmed readings visible until it has verified the outcome.
  const working = !!(node.state?.busy || node.mutation) && node.state?.error?.code !== 'operation-unknown'
  const previous = working ? node.operationBaseline : null
  const inventory = previous ? { ...node, state: previous, error: null } : node
  const { state } = inventory
  const todayOrdinal = toOrdinal(date)
  const sharingStale = sharing?.role === 'member' && sharing.status !== 'connected' && !revoked
  const scheduleStale = phase === 'stale' || phase === 'uncertain' || phase === 'blocked'
  const ready = nodeEnvironmentReady(inventory)
  const inventoryKnown = nodeInventoryKnown(inventory)
  const selected = nodeEnvironmentLabel(node)
  const envError = state?.environments?.error
  return (
    <main className="workrail-screen workrail-home" aria-label="Home">
      <div className="workrail-page-heading">
        <time dateTime={date}>{homeDate(date, headingDate)}</time>
      </div>
      <div className="workrail-home-grid">
        {showPlan && <section className="workrail-surface workrail-today" aria-labelledby="workrail-today-heading">
          <header className="workrail-card-heading">
            <h3 id="workrail-today-heading"><CalendarDays aria-hidden="true" size={18} />{tr("오늘의 일정")}</h3>
          </header>
          {phase === 'loading' && <p className="workrail-muted" aria-live="polite">{tr("일정을 조회하고 있습니다…")}</p>}
          {scheduleStale && (
            <div className="workrail-message">
              <p role="alert">{snapshot ? tr("마지막으로 조회한 일정입니다. ") : ''}{timelineError?.message ?? tr("일정을 확인하지 못했습니다.")}</p>
              <button type="button" className="workrail-control" onClick={onRefresh}>{tr("일정 다시 조회")}</button>
            </div>
          )}
          {sharingStale && <p className="workrail-note">{tr("마지막으로 동기화한 공유 일정을 표시합니다.")}</p>}
          {today.length > 0 && (
            <ul className="workrail-schedule-list" aria-labelledby="workrail-today-heading">
              {today.slice(0, maxSchedules).map(schedule => {
                const project = projects.get(schedule.projectId)
                const daysLeft = toOrdinal(schedule.endDate) - todayOrdinal
                return (
                  <li key={schedule.id}>
                    <div className="workrail-schedule-name">
                      <strong>{schedule.name}</strong>
                      <span>{project?.name}{project && ' · '}
                        <time dateTime={schedule.startDate}>{homeDate(schedule.startDate, scheduleDate)}</time>{schedule.startDate !== schedule.endDate && <> – <time dateTime={schedule.endDate}>{homeDate(schedule.endDate, scheduleDate)}</time></>}
                      </span>
                    </div>
                    <div className="workrail-schedule-badges">
                      {schedule.sharing || project?.sharing ? <span className="sharing-badge">{tr("공유")}</span> : <span className="workrail-tag">{tr("개인")}</span>}
                      <span className="workrail-tag workrail-schedule-due" data-due-today={daysLeft === 0 || undefined}>
                        {daysLeft === 0 ? tr("오늘 마감") : daysLeft === 1 ? tr("1일 남음") : tr("{0}일 남음", daysLeft)}
                      </span>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
          {phase === 'ready' && today.length === 0 && <p className="workrail-muted">{tr("오늘의 일정이 없습니다.")}</p>}
          {today.length > maxSchedules && <p className="workrail-muted">{tr("오늘 일정 {0}개 중 처음 {1}개를 표시합니다.", today.length, maxSchedules)}</p>}
          <button type="button" className="workrail-control workrail-primary workrail-home-plan-link" onClick={onPlanrail}>{tr("PlanRail에서 전체 일정 보기")}</button>
        </section>}
        {showNode && <section className="workrail-surface workrail-home-node" aria-labelledby="workrail-home-node-heading">
          <header className="workrail-card-heading">
            <h3 id="workrail-home-node-heading">{tr("내 개발 환경")}</h3>
            <ManagerFolderButton node={node} />
          </header>
          {node.folderError && <p className="workrail-note" role="alert">{node.folderError}</p>}
          {state?.supported === false ? <p className="workrail-muted">{tr(platformScope)}</p> : (
            <>
              <div className="workrail-active">
                <span>{ready ? selected + ' · ' + (previous ? tr("작업 전 확인한 Node") : nodeDefaultVersion(node) ? tr("기본 Node") : tr("현재 사용 중인 Node"))
                  : node.environment && !node.environment.running ? selected + tr(" · 종료됨") : selected}</span>
                <strong>{nodeActiveVersionLabel(inventory)}</strong>
              </div>
              <div className="workrail-home-environment-actions">
                {ready && state?.manager.status !== 'checking' && state?.checkedAt && !nodeInspectionStale(inventory) &&
                  <div className="workrail-manager-line">
                    <ManagerBadge node={inventory} />
                    {state.activeSource === 'standalone' && <span className="workrail-tag">{tr("기존 Node 설치")}</span>}
                  </div>}
                <EnvironmentActions node={node} onEnvironment={onEnvironment} />
              </div>
              {envError && <p className="workrail-note">{envError.message}</p>}
              {ready && state?.checkedAt && <div className="workrail-summary-line">
                <span>{tr("설치된 버전")}</span>
                <strong>{inventoryKnown ? tr("{0}개", state.installedVersions.length) : tr("확인할 수 없음")}</strong>
              </div>}
              {ready && !!state?.conflicts.length && <p className="workrail-note">{tr("Node 환경 충돌 {0}건을 확인해 주세요.", state.conflicts.length)}</p>}
            </>
          )}
          <button type="button" className="workrail-control workrail-primary workrail-home-node-link" onClick={() => onNode('overview')}>{tr("NodeRail 열기")}</button>
        </section>}
        <div className="workrail-home-summaries">
          {showPlan && <SharingWidget ref={sharingWidget} onOpen={onPlanrail} sharing={sharing} error={sharingError} onSettings={onSettings} version={version} />}
          {showNode && <HomeNodeWidget node={node} inventory={inventory} working={working} onNode={onNode} />}
          {postrail && onPostRail && <PostRailWidget postrail={postrail} onOpen={onPostRail} onResult={onPostRailResult} />}
          {deviceWidget}
        </div>
      </div>
      {fileWidgetRef && <div className="workrail-home-file-row" ref={fileRow}><div ref={fileWidgetRef} className="workrail-home-file-slot"/></div>}
    </main>
  )
}

function ManagerFolderButton({ node }: { node: NodeManagement }) {
  const { environment, state } = node
  const wsl = environment?.kind === 'wsl2'
  const name = (environment ? nodeEnvironmentLabel(node) + (environment.kind === 'macos' ? '' : wsl ? ' nodenv' : ' nvm') + ' ' : '') + tr("Node 버전 저장 폴더 열기")
  const reason = wsl && !environment.running ? tr("환경 시작 후 열 수 있습니다")
    : state?.supported === false ? tr(platformScope)
    : !environment ? tr("관리 환경을 먼저 선택해 주세요")
    : node.openingManager || node.recheckPending || node.catalogPending || node.busy ? tr("진행 중인 작업이 끝난 후 열 수 있습니다")
    : !nodeEnvironmentReady(node) || !state?.checkedAt || nodeInspectionStale(node) || (wsl && !environment.user)
      ? tr("환경을 확인한 후 열 수 있습니다")
    : state.manager.status !== 'ready' ? tr("설치된 관리자를 확인한 후 열 수 있습니다") : null
  return <NodeTooltip trigger={
    <span className="workrail-folder-target" role={reason ? 'group' : undefined} tabIndex={reason ? 0 : undefined}
      aria-label={reason ? name + ' · ' + reason : undefined}>
      <button type="button" className="workrail-control workrail-folder-button" disabled={!!reason}
        aria-label={name} aria-description={reason ?? undefined} onClick={() => void node.openManagerFolder()}>
        <FolderOpen aria-hidden="true" size={17} />
      </button>
    </span>
  }>{reason ? name + ' · ' + reason : name}</NodeTooltip>
}

function HomeNodeWidget({ node, inventory, working, onNode }: { node: NodeManagement; inventory: NodeManagement; working: boolean; onNode: OpenNode }) {
  const hasMessages = nodeOperationMessages(node).length > 0
  const showStatus = !!nodeProgress(node) || hasMessages
  return <section className="workrail-surface workrail-widget workrail-node-widget" aria-labelledby="workrail-node-widget-heading">
    <div className="workrail-node-widget-body" inert={working} aria-busy={working || undefined}>
      <HomeWidgetHeading tool="node" id="workrail-node-widget-heading">
        {inventory.state?.supported && <span className="workrail-muted">{nodeEnvironmentLabel(inventory)}</span>}
      </HomeWidgetHeading>
      {(working || !showStatus) && <HomeVersionList node={inventory} />}
      {!working && <NodeOperationStatus node={node} showLogs />}
      {!working && hasMessages && <div className="workrail-widget-recovery">
        <button type="button" className="workrail-control" disabled={!nodeCanRecheck(node) || node.recheckPending}
          onClick={() => void node.refresh()}>{tr("다시 확인")}</button>
        <button type="button" className="workrail-link" onClick={() => onNode('overview')}>{tr("NodeRail에서 자세히 보기")}</button>
      </div>}
      <HomeWidgetFooter tool="node" onOpen={() => onNode('installed')}>
        {nodeInventoryKnown(inventory) && tr("설치된 버전 {0}개", inventory.state!.installedVersions.length)}
      </HomeWidgetFooter>
    </div>
    {working && <NodeOperationOverlay node={node} />}
  </section>
}

function HomeVersionList({ node }: { node: NodeManagement }) {
  const { state } = node
  if (missingMacNodeManager(state)) return <p className="workrail-muted">{tr('NodeRail에서 nvm 설치 안내를 확인하세요.')}</p>
  if (!nodeEnvironmentReady(node)) {
    return <p className="workrail-muted">{state?.supported === false ? tr(platformScope) : node.environment && !node.environment.running
      ? tr("환경을 시작하면 설치된 버전을 확인할 수 있습니다.") : tr("관리 환경을 확인하면 설치된 버전을 표시합니다.")}</p>
  }
  if (!nodeInventoryKnown(node)) {
    return <p className="workrail-muted">{nodeCapabilityReason(state, 'list') ?? (state?.checkedAt ? tr(unknownInventory) : tr("설치된 버전을 확인하고 있습니다…"))}</p>
  }
  const versions = nodeInstalledVersions(node)
  if (!versions.length) return <p className="workrail-muted">{tr("설치된 버전이 없습니다.")}</p>
  const wsl = node.environment?.kind === 'wsl2'
  const useReason = nodeCapabilityReason(state, 'use')
  return <>
    <ul className="workrail-widget-versions" aria-label={tr("설치된 버전")}>
      {versions.slice(0, maxNodeVersions).map(version => <li key={version}>
        <strong>{version}</strong><NodeVersionAction node={node} version={version} />
      </li>)}
    </ul>
    {useReason && <p className="workrail-muted">{useReason}</p>}
    {node.environment?.kind === 'macos' && <p className="workrail-muted">{tr('프로젝트의 .nvmrc와 .node-version은 유지됩니다.')}</p>}
    {wsl && <p className="workrail-muted">{tr("프로젝트의 .node-version 설정은 유지됩니다.")}</p>}
  </>
}
