import { tr } from '../../shared/locale'
import {Download, Upload} from 'lucide-react'
import {useEffect, useRef, useState} from 'react'
import type {DeviceImportPreview, DeviceImportReplacement} from '../../shared/device-transfer'
import {DeviceDialog} from './DeviceDialog'
import {endpoint} from './DeviceMacros'
import {deviceError, type DeviceRailController} from './useDeviceRail'

export function DeviceTransfer({rail, reportError}:{rail:DeviceRailController; reportError:(error:string)=>void}) {
  const api = window.deviceRail
  const [exporting,setExporting] = useState(false)
  const [preview,setPreview] = useState<DeviceImportPreview | null>(null)
  const [picking,setPicking] = useState(false)
  const [checked,setChecked] = useState<string[]>([])
  const [replacements,setReplacements] = useState<DeviceImportReplacement[]>([])
  const mounted = useRef(false)
  const pending = useRef<string | null>(null)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (pending.current && api) void api.cancelDeviceImport(pending.current).catch(() => {})
    }
  },[api])
  function toggle(id:string) {
    setChecked(current => current.includes(id) ? current.filter(item => item !== id) : [...current,id])
  }
  async function pick() {
    if (!api || picking) return
    setPicking(true)
    setReplacements([])
    reportError('')
    try {
      const next = await api.previewDeviceImport()
      if (!mounted.current) {
        if (next) await api.cancelDeviceImport(next.token)
        return
      }
      pending.current = next?.token ?? null
      setPreview(next)
    } catch (cause) { if (mounted.current) reportError(deviceError(cause)) }
    finally { if (mounted.current) setPicking(false) }
  }
  function closeImport() {
    if (pending.current && api) void api.cancelDeviceImport(pending.current).catch(cause => reportError(deviceError(cause)))
    pending.current = null
    setPreview(null)
  }
  const additions = preview?.rows.filter(row => !row.matches.length).length ?? 0
  return <>
    <button type="button" className="workrail-control" disabled={!rail.ready || picking} onClick={() => void pick()}>
      <Upload size={14} aria-hidden="true"/>{tr("JSON 가져오기")}</button>
    <button type="button" className="workrail-control" disabled={!rail.snapshot.devices.length || picking}
      onClick={() => {reportError(''); setChecked([]); setExporting(true)}}>
      <Download size={14} aria-hidden="true"/>{tr("JSON 내보내기")}</button>
    {exporting && api && <DeviceDialog title={tr("장비 JSON 내보내기")} confirm={tr("내보내기")} disabled={!checked.length}
      onClose={() => setExporting(false)} onSubmit={() => api.exportDevices(checked)}>
      <p>{tr("내보낼 장비를 선택하세요. 이 파일을 가져올 PC에는 WorkRail 1.8.0 이상이 필요합니다.")}</p>
      <p>{tr("매크로 본문은 그대로 파일에 포함됩니다. 본문에 민감한 정보가 있는지 확인하세요.")}</p>
      <div className="device-transfer-list">{rail.snapshot.devices.map(device =>
        <label key={device.id}><input type="checkbox" checked={checked.includes(device.id)} onChange={() => toggle(device.id)}/>
          <span>{device.name} · {endpoint(device.host,device.port)}</span>
        </label>)}</div>
    </DeviceDialog>}
    {preview && api && <DeviceDialog title={tr("장비 JSON 가져오기")} confirm={tr("가져오기")}
      disabled={!!preview.errors.length || (!additions && !replacements.length)} onClose={closeImport}
      onSubmit={async () => {
        await api.applyDeviceImport(preview.token,replacements)
        pending.current = null
        await rail.reload()
      }}>
      <p>{tr("추가 {0}대 · 중복 {1}대 · 오류 {2}건", additions, preview.rows.length - additions, preview.errors.length)}</p>
      {preview.rows.length > additions && <p>{tr("중복 장비는 기본으로 건너뜁니다. 교체할 장비를 선택하세요.")}</p>}
      {!!preview.errors.length && <div role="alert" className="device-error">{preview.errors.map((error,index) => <p key={index}>{error}</p>)}</div>}
      <div className="device-transfer-list">{preview.rows.map((row,index) => <section key={index}>
        <p><strong>{row.name}</strong> · {endpoint(row.host,row.port)} {tr("· 서비스 {0}개 · 매크로 {1}개", row.serviceCount, row.macroCount)}</p>
        <p>{tr("SSH 알림")} {row.sshAlertsEnabled ? tr("켜짐") : tr("꺼짐")} {tr("· 서비스 알림")} {row.enabledServices.length ? row.enabledServices.join(', ') : tr("꺼짐")}</p>
        {row.matches.length ? row.matches.map(match => {
          const selected = replacements.find(choice => choice.deviceId === match.id)
          return <div key={match.id}>
            <label><input type="checkbox" checked={selected?.row === index}
              disabled={!!selected && selected.row !== index} onChange={() => setReplacements(current =>
                selected ? current.filter(choice => choice.deviceId !== match.id) : [...current,{row:index,deviceId:match.id}])}/>
              <span>{tr("‘{0}’ 장비 설정과 매크로 교체", match.name)}</span></label>
            {!!match.removedMacros.length && <p>{tr("교체 시 제거 ·")} {match.removedMacros.join(', ')}</p>}
            <p>{tr("교체 시 서비스 {0}개 → {1}개", match.serviceCount, row.serviceCount)}{match.sshAlertsEnabled !== row.sshAlertsEnabled && (tr(" · SSH 알림 {0}", match.sshAlertsEnabled ? tr("켜짐 → 꺼짐") : tr("꺼짐 → 켜짐")))}</p>
            {!!match.serviceAlertChanges.length && <p>{tr("서비스 알림 변경 ·")} {match.serviceAlertChanges.map(change =>
              `${change.name} ${change.alertsEnabled ? tr("켜짐") : tr("꺼짐")}`).join(', ')}</p>}
          </div>
        }) : <p>{tr("새 장비로 추가")}</p>}
      </section>)}</div>
    </DeviceDialog>}
  </>
}
