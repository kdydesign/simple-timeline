import { tr } from '../../shared/locale'
import {useLayoutEffect,useState} from 'react'
import type {SharingState} from '../../shared/sharing'
import {updateRole,type UpdatePublisher} from '../../shared/updates'
import type {UpdatesView} from '../state/useUpdates'
import {Button} from './ui/button'
import {Select} from './Select'
import {updateBytes,updateErrors} from './UpdatePopover'
import './update-distribution.css'

interface DistributionProps {
  updates: UpdatesView
  sharing?: SharingState
  disabled?: boolean
  onDirty?: (dirty:boolean)=>void
}

function PublisherPicker({publisher, sharing, disabled, save, onDirty}:{
  publisher: UpdatePublisher
  sharing?: SharingState
  disabled: boolean
  onDirty?: DistributionProps['onDirty']
  save: (deviceId:string|null)=>void
}) {
  // null follows the shared host, while an empty string is a pending device choice.
  const [selection,setSelection]=useState<string|null>(publisher.deviceId)
  const devices=sharing?.devices.filter(device=>device.approved&&!device.revoked)??[]
  const candidate=devices.find(device=>device.id===selection)
  const usingHost=selection===null
  const address=usingHost ? sharing?.address || (publisher.deviceId===null ? publisher.address : '') : candidate?.ip
  const changed=selection!==publisher.deviceId
  useLayoutEffect(()=>{
    onDirty?.(changed)
    return ()=>onDirty?.(false)
  },[changed,onDirty])
  return <fieldset className="publisher-picker" disabled={disabled}>
    <legend>{tr("배포 PC 지정")}</legend>
    <div className="publisher-options">
      <label><input type="radio" name="publisher-source" checked={usingHost} onChange={()=>setSelection(null)}/>{tr("공유 호스트 사용")}</label>
      <label><input type="radio" name="publisher-source" checked={!usingHost} onChange={()=>setSelection(publisher.deviceId??devices[0]?.id??'')}/>{tr("다른 PC 지정")}</label>
    </div>
    {!usingHost&&<div className="publisher-device"><span>{tr("배포할 PC")}</span>
      {devices.length ? <Select label={tr("배포할 PC")} compact escapeClipping value={selection} disabled={disabled}
        options={devices.map(device=>({value:device.id,label:device.name}))} onChange={setSelection}/>
        : <span>{tr("승인된 PC 없음")}</span>}
    </div>}
    {address&&<p className="publisher-preview">{tr("배포 주소")} <code>{address}:{sharing?.port??publisher.port}</code></p>}
    <div className="update-actions">
      <Button type="button" disabled={!changed} onClick={()=>setSelection(publisher.deviceId)}>{tr("변경 취소")}</Button>
      <Button type="button" disabled={!changed||(!usingHost&&!candidate)} onClick={()=>save(selection)}>{tr("배포 PC 저장")}</Button>
    </div>
  </fieldset>
}

export function UpdateDistribution({updates,sharing,disabled=false,onDirty}:DistributionProps) {
  const state=updates.state
  const publisher=state?.publisher
  const role=state&&updateRole(state)
  const catalog=role==='publisher' ? state?.host : null
  const locked=disabled||updates.busy||!!catalog?.importing
  return <section className="update-distribution">
    <h3>{tr("팀의 배포 PC")}</h3>
    {updates.error&&<p role="alert">{updates.error}</p>}
    {state?.error&&<p role="alert">{updateErrors[state.error]}</p>}
    {!state&&!updates.error&&<p role="status">{tr("업데이트 상태 확인 중")}</p>}
    {publisher&&<dl className="update-distribution-summary" aria-label={tr("현재 배포 PC")}>
      <div><dt>{tr("현재 배포 PC")}</dt><dd>{publisher.name}</dd></div>
      <div><dt>{tr("적용된 주소")}</dt><dd>{publisher.address ? `${publisher.address}:${publisher.port}` : tr("미설정")}</dd></div>
    </dl>}
    {publisher?.canDesignate&&<PublisherPicker key={publisher.deviceId??'shared-host'} publisher={publisher}
      sharing={sharing} disabled={locked} onDirty={onDirty} save={deviceId=>void updates.run('setPublisher',deviceId)}/>}
    {state&&catalog&&<>
      <h3>{tr("업데이트 패키지")}</h3>
      <p className="help">{tr("이 PC에 설치된 버전의 WorkRail-LAN-UPDATE ZIP을 가져온 뒤 배포를 시작하세요.")}</p>
      <dl className="update-distribution-summary" aria-label={tr("업데이트 배포 현황")}>
        {catalog.targets?.length ? catalog.targets.map(lane=><div key={lane.target}>
          <dt>{lane.target==='win32-x64'?'Windows x64':'macOS arm64'}</dt>
          <dd>
            {lane.published && <div>{lane.published} · {tr("배포 중")}</div>}
            {!lane.published && lane.current && <div>{lane.current}{tr(" · 배포 중지됨")}</div>}
            {lane.candidate && <div>{lane.candidate} · {tr("배포 후보")} · {updateBytes(lane.candidateBytes)}</div>}
            {!lane.current && !lane.candidate && tr("없음")}
          </dd>
        </div>) : <>
        <div><dt>{tr("현재 배포")}</dt><dd>{catalog.publishing?catalog.currentVersion:tr("없음")}</dd></div>
        <div><dt>{tr("보관 파일")}</dt><dd>{catalog.currentVersion??tr("없음")}{!catalog.publishing&&catalog.currentVersion?tr(" · 배포 중지됨"):''}</dd></div>
        <div><dt>{tr("배포 후보")}</dt><dd>{catalog.candidateVersion?`${catalog.candidateVersion} · ${updateBytes(catalog.candidateBytes)}`:tr("없음")}</dd></div>
        </>}
        <div><dt>{tr("상태")}</dt><dd role="status">{catalog.importing?tr("ZIP 검사·가져오기 중"):!state.connected?tr("배포 주소를 열면 배포를 시작할 수 있습니다."):catalog.publishing?tr("배포 중"):catalog.canPublish?tr("배포 시작 가능"):tr("배포 파일을 가져오세요.")}</dd></div>
      </dl>
      <div className="update-actions"><Button disabled={locked} onClick={()=>void updates.run('importBundle')}>{tr("업데이트 ZIP 가져오기")}</Button>
        <Button disabled={locked||!catalog.canPublish||!state.connected} onClick={()=>void updates.run('publish')}>{tr("배포 시작")}</Button>
        <Button disabled={locked||!catalog.publishing} onClick={()=>void updates.run('withdraw')}>{tr("배포 중지")}</Button></div>
    </>}
    {state&&role==='receiver'&&<>
      <dl className="update-distribution-summary" aria-label={tr("업데이트 수신 현황")}>
        {state.installedVersion&&<div><dt>{tr("설치된 버전")}</dt><dd>{state.installedVersion}</dd></div>}
        <div><dt>{tr("업데이트 상태")}</dt><dd role="status">{!state.connected?tr("배포 PC에 연결할 수 없음"):state.version?tr("{0} 사용 가능", state.version):tr("현재 최신 버전입니다.")}</dd></div>
      </dl>
      <div className="update-actions"><Button disabled={locked} onClick={()=>void updates.run('check')}>{tr("업데이트 확인")}</Button></div>
    </>}
    {role==='personal'&&<p className="help">{tr("PlanRail 공유 설정에서 팀에 연결하면 업데이트 배포 PC를 확인할 수 있습니다.")}</p>}
  </section>
}
