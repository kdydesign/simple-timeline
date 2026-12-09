import {useEffect, useState} from 'react'
import {ArrowDownToLine, ArrowUpFromLine, Files} from 'lucide-react'
import type {FileRailApi, FileRailTransferProgress} from '../../shared/filerail'
import {tr} from '../../shared/locale'
import './transfer-progress.css'

function belongsToTab(event: FileRailTransferProgress, tabId: string) {
  if (event.workspaceId !== undefined) return event.workspaceId === tabId
  return (event.source.side === 'remote' && event.source.tabId === tabId) ||
    (event.destination.side === 'remote' && event.destination.tabId === tabId)
}

// Keep listening while the tab or Home widget is hidden, including while a name conflict waits.
export function useFileTransferProgress(api: Pick<FileRailApi, 'onTransferProgress'>, tabId?: string) {
  const [progress, setProgress] = useState<FileRailTransferProgress | null>(null)
  useEffect(() => {
    setProgress(null)
    if (!tabId) return
    return api.onTransferProgress(event => {
      setProgress(event && belongsToTab(event, tabId) ? event : null)
    })
  }, [api, tabId])
  return tabId && progress && belongsToTab(progress, tabId) ? progress : null
}

export function FileTransferProgress({progress, compact = false}: {
  progress: FileRailTransferProgress; compact?: boolean
}) {
  const {source, destination, phase, name, totalBytes, transferredBytes} = progress
  const upload = source.side === 'local' && destination.side === 'remote'
  const download = source.side === 'remote' && destination.side === 'local'
  const Icon = upload ? ArrowUpFromLine : download ? ArrowDownToLine : Files
  const direction = upload ? tr("업로드") : download ? tr("다운로드") : tr("파일 복사")
  const percent = phase === 'completed' ? 100 :
    phase === 'transferring' && totalBytes !== null && totalBytes > 0
      ? Math.min(100, Math.floor(100 * transferredBytes / totalBytes)) : undefined
  const detail = phase === 'waiting' ? tr("이름 충돌 · 선택 대기") :
    phase === 'preparing' ? tr("전송 준비 중") : percent === undefined ? tr("전송 중") : percent + '%'
  return <div className={'fr-progress' + (compact ? ' fr-progress-compact' : '')} data-phase={phase}>
    <div className="fr-progress-track" role="progressbar" aria-label={tr("파일 전송 진행률")}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
      aria-valuetext={[direction, name, detail].filter(Boolean).join(' · ')}>
      {percent !== undefined && <span style={{width: percent + '%'}}/>}
    </div>
    <span className="fr-progress-direction"><Icon aria-hidden="true"/>{direction}</span>
    <span className="fr-progress-name" title={name}>{name}</span>
    <span className="fr-progress-detail">{detail}</span>
  </div>
}
