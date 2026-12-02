import {it,expect,vi} from 'vitest'
import userEvent from '@testing-library/user-event'
import {render,screen,fireEvent,within,act,waitFor} from '@testing-library/react'
import {App} from '../../src/renderer/App'
import {memoryApi} from './fake-api'
import {hotfix} from '../fixtures/timeline'
import {TooltipProvider} from '../../src/renderer/components/ui/tooltip'
import {Titlebar} from '../../src/renderer/components/Titlebar'
import {personalState,sharingFixture} from './sharing-fixture'
const calendar={weekdays:[0,6],dates:[{date:'2026-11-26',name:'연차'}]}
it('recomputes working days after holiday updates without changing schedule input',async()=>{
 const f=sharingFixture({role:'host',personalHolidays:calendar,holidays:{calendar:{weekdays:[0,6],dates:[{date:'2026-11-25',name:'창립기념일'}]},status:'host',lastReceivedAt:null,message:''}})
 render(<App api={memoryApi(hotfix).api}/>);
 fireEvent.click(await screen.findByRole('button',{name:'일정 추가'}))
 fireEvent.change(screen.getByLabelText('시작일'),{target:{value:'2026-11-23'}})
 fireEvent.change(screen.getByLabelText('종료일'),{target:{value:'2026-11-29'}})
 expect(screen.getByText('워킹데이: 3일')).toBeInTheDocument()
 act(()=>f.emit({personalHolidays:{weekdays:[0,6],dates:[]}}))
 expect(screen.getByText('워킹데이: 4일')).toBeInTheDocument()
 expect(screen.getByLabelText('시작일')).toHaveValue('2026-11-23')
})
it('opens common settings and preserves separate common/personal drafts across tabs and polls',async()=>{
 const state={...personalState,role:'host' as const,personalHolidays:calendar,holidays:{calendar:{weekdays:[0,6],dates:[]},status:'host' as const,lastReceivedAt:null,message:''}}
 const f=sharingFixture(state)
 render(<App api={memoryApi().api}/>);
 fireEvent.click(await screen.findByRole('button',{name:'설정'}));
 await screen.findByRole('dialog',{name:'공통 설정'});
 expect(screen.queryByRole('button',{name:'역할 변경'})).toBeNull();
 fireEvent.click(screen.getByRole('tab',{name:'휴일 관리'}))
 expect(screen.getByRole('tab',{name:'휴일 관리'})).toHaveAttribute('aria-selected','true')
 const personal=screen.getByRole('region',{name:'휴일 관리 (개인)'}),common=screen.getByRole('region',{name:'휴일 관리 (공통)'})
 expect(within(personal).getByRole('heading',{name:'날짜별 휴일 (개인)'})).toBeInTheDocument()
 expect(within(personal).getByRole('button',{name:'연차 휴일 삭제'})).toHaveTextContent('삭제')
 fireEvent.change(within(personal).getByLabelText('휴일 이름'),{target:{value:'개인 초안'}})
 fireEvent.change(within(common).getByLabelText('휴일 이름'),{target:{value:'공통 초안'}})
 fireEvent.click(screen.getByRole('tab',{name:'업데이트 배포'}));fireEvent.click(screen.getByRole('tab',{name:'휴일 관리'}))
 act(()=>f.emit({personalHolidays:{...calendar}}));
 expect(within(personal).getByLabelText('휴일 이름')).toHaveValue('개인 초안')
 expect(within(common).getByLabelText('휴일 이름')).toHaveValue('공통 초안')
})
it('titlebar opens settings without executing a window lifecycle command',()=>{
 const open=vi.fn();render(<TooltipProvider><Titlebar {...{onSettings:open}}/></TooltipProvider>);
 fireEvent.click(screen.getByRole('button',{name:'설정'}));expect(open).toHaveBeenCalledOnce()
})
it('does not lock the workspace when settings state cannot be read',async()=>{
 const f=sharingFixture();f.api.getState=vi.fn().mockResolvedValue({ok:false,error:{code:'STORAGE_IO',message:'설정 읽기 실패'}})
 render(<App api={memoryApi(hotfix).api}/>);
 await screen.findByText('설정 읽기 실패');fireEvent.click(screen.getByRole('button',{name:'설정'}))
 expect(document.querySelector('.toolbar')?.closest('[inert]')).toBeNull()
 expect(screen.getByRole('button',{name:'프로젝트 추가'})).toBeEnabled()
 fireEvent.click(screen.getByRole('button',{name:'프로젝트 추가'}));expect(screen.getByLabelText('프로젝트 이름')).toBeInTheDocument()
})
it('opens approvals from a notification and returns to an interrupted holiday draft',async()=>{
 const f=sharingFixture({role:'host'});render(<App api={memoryApi(hotfix).api}/>)
 await screen.findByRole('button',{name:'프로젝트 추가'})
 fireEvent.click(screen.getByRole('button',{name:'설정'}))
 const common=await screen.findByRole('dialog',{name:'공통 설정'})
 fireEvent.click(within(common).getByRole('tab',{name:'휴일 관리'}))
 const personal=within(common).getByRole('region',{name:'휴일 관리 (개인)'})
 fireEvent.change(within(personal).getByLabelText('휴일 이름'),{target:{value:'승인 알림 사이 보존'}})
 act(()=>f.emit({settingsRequestToken:'approval-once',approvalRequestToken:'approval-once'}))
 const sharing=await screen.findByRole('dialog',{name:'PlanRail 공유 설정'})
 expect(within(sharing).getByRole('tab',{name:'참여자 · 승인'})).toHaveAttribute('aria-selected','true')
 await waitFor(()=>expect(within(sharing).getByRole('heading',{name:'연결 승인'})).toHaveFocus())
 fireEvent.click(within(sharing).getByRole('tab',{name:'일정 공유'}))
 fireEvent.click(within(sharing).getByRole('button',{name:'역할 변경'}))
 expect(within(sharing).getByText(/미저장 변경/)).toBeVisible()

 act(()=>f.emit({settingsRequestToken:null}))
 await userEvent.keyboard('{Escape}')
 expect(screen.getByRole('dialog',{name:'공통 설정'})).toBeVisible()
 expect(within(personal).getByLabelText('휴일 이름')).toHaveValue('승인 알림 사이 보존')
})
it('separates repeat and dated holidays into named regions and hides member common editing',async()=>{
 const state={...personalState,role:'member' as const,personalHolidays:calendar,holidays:{calendar,status:'current' as const,lastReceivedAt:null,message:''}}
 sharingFixture(state);render(<App api={memoryApi().api}/>)
 await screen.findByRole('button',{name:'프로젝트 추가'});fireEvent.click(screen.getByRole('button',{name:'설정'}))
 fireEvent.click(await screen.findByRole('tab',{name:'휴일 관리'}))
 for(const scope of ['공통','개인']){
  const region=screen.getByRole('region',{name:`휴일 관리 (${scope})`})
  expect(within(region).getByRole('group',{name:'반복 휴일'})).toBeInTheDocument()
  expect(within(region).getByRole('group',{name:`날짜별 휴일 (${scope})`})).toBeInTheDocument()
  expect(within(region).getByText('매주 반복되는 휴무 요일')).toBeInTheDocument()
  expect(within(region).getByText('특정 날짜 또는 기간에만 적용')).toBeInTheDocument()
 }
 const common=screen.getByRole('region',{name:'휴일 관리 (공통)'})
 expect(within(common).getByText('호스트 제공 · 조회 전용')).toBeInTheDocument()
 expect(within(common).queryByRole('button')).not.toBeInTheDocument()
})

it('opens the sharing tab from the Home settings shortcut', async () => {
 sharingFixture({role:'host'})
 render(<App initialTool="home" api={memoryApi(hotfix).api}/>)
 const widget=screen.getByRole('region',{name:'PlanRail 상태'})
 fireEvent.click(await within(widget).findByRole('button',{name:'공유 설정에서 관리'}))
 const dialog=await screen.findByRole('dialog',{name:'PlanRail 공유 설정'})
 expect(within(dialog).getByRole('tab',{name:'일정 공유'})).toHaveAttribute('aria-selected','true')
 expect(within(dialog).queryByRole('tab',{name:'업데이트 배포'})).toBeNull()
})
it('opens first-time sharing setup from the personal PlanRail footer and routes its help',async()=>{
 const {api}=sharingFixture()
 const command=vi.fn(async()=>({ok:true}))
 window.timelineWindow={command}
 render(<App api={memoryApi().api}/>)
 const footer=screen.getByRole('contentinfo',{name:'PlanRail 상태'})
 fireEvent.click(await within(footer).findByRole('button',{name:'공유 설정'}))
 const dialog=await screen.findByRole('dialog',{name:'PlanRail 공유 설정'})
 expect(within(dialog).getByRole('button',{name:'호스트로 공유'})).toBeEnabled()
 expect(within(dialog).getByRole('button',{name:'멤버로 연결'})).toBeEnabled()
 expect(api.configureHost).not.toHaveBeenCalled()
 fireEvent.keyDown(dialog,{key:'F1'})
 expect(command).toHaveBeenLastCalledWith('help','planrail')
})
