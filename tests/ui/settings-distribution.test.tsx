import {fireEvent,render,screen,within} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {expect,it,vi} from 'vitest'
import {UpdateDistribution} from '../../src/renderer/components/UpdateDistribution'
import {personalState} from './sharing-fixture'
import type {UpdateState} from '../../src/shared/updates'
import type {UpdatesView} from '../../src/renderer/state/useUpdates'
const state={revision:1,role:'host',phase:'idle',version:null,totalBytes:0,receivedBytes:0,connected:false,editingBlocked:false,requiresExplicitInstall:false,canDownload:false,canCancel:false,canRetry:false,canInstall:false,error:null,host:{importing:false,currentVersion:'1.0.0',candidateVersion:'1.0.1',candidateBytes:1024,publishing:false,canPublish:true}} as const
const defaultPublisher={deviceId:null,name:'팀장 PC',address:'192.0.2.10',port:47831,isPublisher:true,canDesignate:true}
const dev={id:'dev',name:'개발 PC',ip:'192.0.2.21',approved:true,revoked:false}
function view(state:UpdateState):UpdatesView { return {state,error:null,busy:false,run:vi.fn(),acknowledgeOpen:vi.fn()} }
it('identifies the WorkRail LAN artifact as the ZIP to import',()=>{
 const updates:UpdatesView={state,error:null,busy:false,run:vi.fn(),acknowledgeOpen:vi.fn()}
 render(<UpdateDistribution updates={updates}/>)
 expect(screen.getByText(/WorkRail-LAN-UPDATE ZIP/)).toBeInTheDocument()
})
it('summarizes active, retained and candidate releases without hiding errors or enabling offline publication',()=>{
 const updates:UpdatesView={state,error:null,busy:false,run:vi.fn(),acknowledgeOpen:vi.fn()}
 const {rerender}=render(<UpdateDistribution updates={updates}/>)
 const summary=screen.getByLabelText('업데이트 배포 현황')
 expect(within(summary).getByText('현재 배포').nextElementSibling).toHaveTextContent('없음')
 expect(within(summary).getByText('보관 파일').nextElementSibling).toHaveTextContent('1.0.0')
 expect(within(summary).getByText('배포 후보').nextElementSibling).toHaveTextContent('1.0.1')
 expect(screen.getByRole('button',{name:'배포 시작'})).toBeDisabled()
 fireEvent.click(screen.getByRole('button',{name:'업데이트 ZIP 가져오기'}))
 expect(updates.run).toHaveBeenCalledWith('importBundle')
 rerender(<UpdateDistribution updates={{...updates,state:{...state,connected:true,error:'invalid-bundle'}}} disabled/>)
 expect(screen.getByRole('alert')).toBeInTheDocument()
 expect(screen.getByRole('button',{name:'업데이트 ZIP 가져오기'})).toBeDisabled()
 expect(screen.getByRole('button',{name:'배포 시작'})).toBeDisabled()
})

it('previews approved PCs without changing the applied publisher before saving',async()=>{
 const updates=view({...state,publisher:defaultPublisher})
 const sharing={...personalState,address:defaultPublisher.address,devices:[
  {...dev,id:'qa',name:'QA PC',ip:'192.0.2.32'},dev,{...dev,id:'pending',name:'대기 PC',approved:false},{...dev,id:'old',name:'철회 PC',revoked:true}
 ]}
 render(<UpdateDistribution updates={updates} sharing={sharing}/>)
 const applied=screen.getByLabelText('현재 배포 PC')
 expect(applied).toHaveTextContent('192.0.2.10:47831')
 expect(screen.getByRole('button',{name:'업데이트 ZIP 가져오기'})).toBeEnabled()
 fireEvent.click(screen.getByLabelText('다른 PC 지정'))
 await userEvent.click(screen.getByRole('combobox',{name:'배포할 PC'}))
 const options=screen.getByRole('listbox')
 expect(within(options).getByRole('option',{name:'개발 PC'})).toBeInTheDocument()
 expect(within(options).queryByRole('option',{name:'대기 PC'})).toBeNull()
 expect(within(options).queryByRole('option',{name:'철회 PC'})).toBeNull()
 await userEvent.click(within(options).getByRole('option',{name:'개발 PC'}))
 expect(screen.getByText('192.0.2.21:47831')).toBeVisible()
 expect(applied).toHaveTextContent('팀장 PC')
 expect(updates.run).not.toHaveBeenCalled()
 fireEvent.click(screen.getByRole('button',{name:'배포 PC 저장'}))
 expect(updates.run).toHaveBeenCalledWith('setPublisher','dev')
})
it('lets the designating host receive from the saved PC and switch back to the shared host',()=>{
 const updates=view({...state,connected:true,host:null,publisher:{...defaultPublisher,deviceId:dev.id,name:dev.name,address:dev.ip,isPublisher:false}})
 render(<UpdateDistribution updates={updates} sharing={{...personalState,address:'192.0.2.10',devices:[dev]}}/>)
 expect(screen.getByLabelText('현재 배포 PC')).toHaveTextContent('개발 PC')
 expect(screen.queryByRole('button',{name:'업데이트 ZIP 가져오기'})).toBeNull()
 fireEvent.click(screen.getByRole('button',{name:'업데이트 확인'}))
 expect(updates.run).toHaveBeenCalledWith('check')
 fireEvent.click(screen.getByLabelText('공유 호스트 사용'))
 fireEvent.click(screen.getByRole('button',{name:'배포 PC 저장'}))
 expect(updates.run).toHaveBeenCalledWith('setPublisher',null)
})
it('lets the assigned member publish with PlanRail disconnected and gives other PCs read-only source details',()=>{
 const publisher={...defaultPublisher,deviceId:dev.id,name:dev.name,address:dev.ip,canDesignate:false}
 const updates=view({...state,role:'member',connected:true,publisher})
 const sharing={...personalState,role:'member' as const,status:'disconnected' as const}
 const {rerender}=render(<UpdateDistribution updates={updates} sharing={sharing}/>)
 expect(screen.getByRole('button',{name:'배포 시작'})).toBeEnabled()
 expect(screen.queryByLabelText('다른 PC 지정')).toBeNull()
 rerender(<UpdateDistribution updates={view({...state,role:'member',host:null,publisher:{...publisher,isPublisher:false}})} sharing={sharing}/>)
 expect(screen.getByLabelText('현재 배포 PC')).toHaveTextContent('192.0.2.21')
 expect(screen.getByRole('button',{name:'업데이트 확인'})).toBeEnabled()
 expect(screen.queryByRole('button',{name:'배포 시작'})).toBeNull()
})

it('marks a staged designation as unsaved until cancelled or confirmed by the service',()=>{
 const updates=view({...state,publisher:defaultPublisher})
 const sharing={...personalState,devices:[dev]}
 const guard=vi.fn()
 const {rerender}=render(<UpdateDistribution updates={updates} sharing={sharing} onDirty={guard}/>)
 fireEvent.click(screen.getByLabelText('다른 PC 지정'))
 expect(guard).toHaveBeenLastCalledWith(true)
 fireEvent.click(screen.getByRole('button',{name:'변경 취소'}))
 expect(guard).toHaveBeenLastCalledWith(false)
 fireEvent.click(screen.getByLabelText('다른 PC 지정'))
 fireEvent.click(screen.getByRole('button',{name:'배포 PC 저장'}))
 expect(guard).toHaveBeenLastCalledWith(true)
 rerender(<UpdateDistribution updates={view({...state,publisher:{...defaultPublisher,deviceId:dev.id,name:dev.name,address:dev.ip,isPublisher:false}})} sharing={sharing} onDirty={guard}/>)
 expect(guard).toHaveBeenLastCalledWith(false)
})
it('shows the active or retained version and candidate size for each operating system',()=>{
 const updates=view({...state,host:{...state.host,targets:[
  {target:'win32-x64',current:'1.9.0',published:'1.9.0',candidate:null,candidateBytes:0},
  {target:'darwin-arm64',current:'1.8.9',published:null,candidate:'1.9.0',candidateBytes:2*1024*1024},
 ]}})
 render(<UpdateDistribution updates={updates}/>)
 const summary=screen.getByLabelText('업데이트 배포 현황')
 const win=within(summary).getByText('Windows x64').nextElementSibling!
 const mac=within(summary).getByText('macOS arm64').nextElementSibling!
 expect(win).toHaveTextContent('1.9.0')
 expect(mac).toHaveTextContent('1.8.9')
 expect(mac).toHaveTextContent('1.9.0')
 expect(mac).toHaveTextContent('2.0 MB')
})
