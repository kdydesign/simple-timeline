import {expect,it,vi} from 'vitest'
import {act,render,screen,waitFor,fireEvent,within} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {HelpApp} from '../../src/renderer/help/HelpApp'
import type {HelpApi,HelpReadingState} from '../../src/shared/help'
it('limits the contents to the selected menu and opens a global search result from the keyboard',async()=>{
 const u=userEvent.setup()
 render(<HelpApp api={{command:async()=>({ok:true,reading:{section:'termrail',topicId:'ssh-terminal',query:'',scrollTop:0}})}}/>)
 await screen.findByRole('heading',{name:'SSH 서버 연결과 터미널 배치'})
 const toc=within(screen.getByRole('navigation',{name:'도움말 목차'}))
 const menus=within(screen.getByRole('navigation',{name:'도움말 메뉴'}))
 expect(menus.getAllByRole('button').map(b=>b.textContent)).toEqual(['공통','Home','PlanRail','NodeRail','TermRail','PostRail','DeviceRail','FileRail'])
 expect(menus.getByRole('button',{name:'TermRail',pressed:true})).toBeVisible()
 expect(toc.getByRole('button',{name:'서버에 시작 파일 등록하기'})).toBeVisible()
 expect(toc.queryByRole('button',{name:'도움말 검색과 화면 확대'})).toBeNull()
 await u.type(screen.getByRole('searchbox'),'도움말 검색')
 const result=toc.getByRole('button',{name:/도움말 검색과 화면 확대/})
 expect(result).toHaveTextContent('공통')
 result.focus()
 await u.keyboard('{Enter}')
 expect(menus.getByRole('button',{name:'공통',pressed:true})).toBeVisible()
 expect(screen.getByRole('searchbox')).toHaveValue('')
 expect(toc.getByRole('button',{name:'도움말 검색과 화면 확대',current:'page'})).toBeVisible()
 expect(screen.getByRole('main')).toHaveFocus()
 expect(within(screen.getByRole('main')).getByText('공통',{exact:true})).toBeVisible()
})
it('continues an existing settings reading in the common guide',async()=>{
 const reading:HelpReadingState={section:'settings',topicId:'window-tray',query:'트레이',scrollTop:65}
 render(<HelpApp api={{command:async()=>({ok:true,reading})}}/>)
 await screen.findByRole('heading',{name:'창·트레이 메뉴와 자동 실행'})
 const main=screen.getByRole('main')
 expect(within(main).getByText('공통',{exact:true})).toBeVisible()
 expect(screen.getByRole('searchbox')).toHaveValue('트레이')
 expect(main.scrollTop).toBe(65)
})
it('restores the last article and body position on internal menu switches while the contents are collapsed',async()=>{
 const u=userEvent.setup()
 render(<HelpApp api={api()}/>)
 await screen.findByRole('heading',{name:'공유 시작하기'})
 const main=screen.getByRole('main')
 main.scrollTop=140
 const menus=within(screen.getByRole('navigation',{name:'도움말 메뉴'}))
 await u.click(screen.getByRole('button',{name:'목차 접기'}))
 const node=menus.getByRole('button',{name:'NodeRail'})
 node.focus()
 await u.keyboard('{Enter}')
 expect(within(main).getByRole('heading',{name:'Node 버전 설치와 전환'})).toBeVisible()
 await u.click(within(main).getByRole('button',{name:'WorkRail 홈과 도구 전환'}))
 expect(menus.getByRole('button',{name:'Home',pressed:true})).toBeVisible()
 expect(screen.queryByRole('searchbox')).toBeNull()
 await u.click(menus.getByRole('button',{name:'PlanRail'}))
 expect(within(main).getByRole('heading',{name:'공유 시작하기'})).toBeVisible()
 expect(main.scrollTop).toBe(140)
 await u.click(screen.getByRole('button',{name:'목차 펼치기'}))
 const toc=within(screen.getByRole('navigation',{name:'도움말 목차'}))
 expect(toc.getByRole('button',{name:'공유 시작하기',current:'page'})).toBeVisible()
 expect(toc.getByRole('heading',{name:'호스트 사용법'})).toBeVisible()
})
function api(topicId='host-start'){
 const command=vi.fn(async(command:string)=>command==='state'?{ok:true,version:'0.8.1',reading:{topicId,query:'',scrollTop:0}}:{ok:true})
 return {command} as unknown as HelpApi&{command:ReturnType<typeof vi.fn>}
}
it('opens role topic, searches body and keeps session reading state without app capabilities',async()=>{
 const bridge=api(),u=userEvent.setup();render(<HelpApp api={bridge}/>);
 expect(await screen.findByRole('heading',{name:'공유 시작하기'})).toBeVisible()
 await u.type(screen.getByRole('searchbox'),'지문');expect(screen.getByRole('button',{name:/호스트 연결하기/})).toBeVisible()
 await u.click(screen.getByRole('button',{name:/호스트 연결하기/}));expect(screen.getByRole('heading',{name:'호스트 연결하기'})).toBeVisible()
 await waitFor(()=>expect(bridge.command).toHaveBeenCalledWith('remember',expect.objectContaining({topicId:'member-connect',query:''}),0))
 await u.clear(screen.getByRole('searchbox'));await u.type(screen.getByRole('searchbox'),'없는검색어123');expect(screen.getByText('검색 결과가 없습니다. 다른 검색어를 입력하세요.')).toBeVisible()
 await u.click(screen.getByRole('button',{name:'검색 지우기'}));expect(screen.getByRole('searchbox')).toHaveValue('')
})
it('opens image viewer, clamps zoom and restores image button focus on Escape',async()=>{
 const u=userEvent.setup();render(<HelpApp api={api('host-participants')}/>);
 const button=await screen.findByRole('button',{name:/화면 확대:/});await u.click(button)
 expect(screen.getByRole('dialog',{name:'이미지 확대'})).toBeVisible()
 for(let i=0;i<12;i++)await u.click(screen.getByRole('button',{name:'확대'}))
 expect(screen.getByText('300%')).toBeVisible()
 await u.keyboard('{Escape}');expect(screen.queryByRole('dialog',{name:'이미지 확대'})).toBeNull();await waitFor(()=>expect(button).toHaveFocus())
 fireEvent.error(screen.getByRole('img',{name:/참여자/}));expect(screen.getByText(/이미지를 불러오지 못했습니다/)).toBeVisible()
})
it('reports bridge failure with retry and supports compact table of contents',async()=>{
 const bridge=api();bridge.command.mockResolvedValueOnce({ok:false});const u=userEvent.setup();render(<HelpApp api={bridge}/>);
 expect(await screen.findByRole('alert')).toHaveTextContent('도움말을 준비하지 못했습니다')
 await u.click(screen.getByRole('button',{name:'다시 시도'}));await screen.findByRole('heading',{name:'공유 시작하기'})
 await u.click(screen.getByRole('button',{name:'목차 접기'}));expect(screen.queryByRole('navigation',{name:'도움말 목차'})).toBeNull()
 await u.click(screen.getByRole('button',{name:'목차 펼치기'}));expect(screen.getByRole('navigation',{name:'도움말 목차'})).toBeVisible()
})
it('keeps visible and remembered scroll consistent when selecting the current article again',async()=>{
 const bridge=api(),u=userEvent.setup();render(<HelpApp api={bridge}/>);await screen.findByRole('heading',{name:'공유 시작하기'})
 const main=screen.getByRole('main');main.scrollTop=140;fireEvent.scroll(main)
 await u.click(screen.getByRole('navigation',{name:'도움말 목차'}).querySelector('button[aria-current]')!)
 expect(main.scrollTop).toBe(0)
 expect(bridge.command).toHaveBeenLastCalledWith('remember',expect.objectContaining({topicId:'host-start',scrollTop:0}),0)
})
it('ignores a failed prewarm response after a newer explicit open succeeds',async()=>{
 let rejectOld!:(reason:Error)=>void,opened!:()=>void;
 const bridge:HelpApi={onOpen:fn=>{opened=fn;return()=>{}},command:vi.fn().mockImplementationOnce(()=>new Promise((_resolve,reject)=>{rejectOld=reject})).mockResolvedValue({ok:true,openId:2,version:'0.8.4',reading:{topicId:'gantt-navigation',query:'',scrollTop:0}})};
 render(<HelpApp api={bridge}/>);await waitFor(()=>expect(opened).toBeDefined());opened();await screen.findByRole('heading',{name:'간트 이동과 확대·축소'});
 rejectOld(Error('late prewarm failure'));await waitFor(()=>expect(screen.queryByRole('alert')).toBeNull());
 await new Promise(resolve=>setTimeout(resolve,50));expect(screen.getByRole('heading',{name:'간트 이동과 확대·축소'})).toBeVisible();
});

it.each(['zoom', 'broken'] as const)('resets the %s image state when reopening at a different illustrated article', async mode => {
  let section: HelpReadingState['section'] = 'settings'
  let opened!: () => void
  const api: HelpApi = {
    command: async () => ({ ok: true, reading: { section, topicId: section === 'settings' ? 'settings' : 'member-sync', query: '', scrollTop: 0 } }),
    onOpen: callback => { opened = callback; return () => {} },
  }
  render(<HelpApp api={api} />)
  const button = await screen.findByRole('button', { name: /화면 확대:/ })
  if (mode === 'zoom') {
    await userEvent.click(button)
    expect(screen.getByRole('dialog', { name: '이미지 확대' })).toBeVisible()
  } else {
    fireEvent.error(within(button).getByRole('img'))
    expect(screen.getByText(/이미지를 불러오지 못했습니다/)).toBeVisible()
  }
  section = 'planrail'
  await act(async () => opened())
  expect(screen.queryByRole('dialog', { name: '이미지 확대' })).toBeNull()
  expect(screen.getByRole('button', { name: /화면 확대:/ })).toBeVisible()
  expect(screen.getByText(/PlanRail 하단.*마지막 정상 확인/)).toBeVisible()
})

it.each([undefined,'home'] as const)('restores the owning menu and scroll for a former cross-menu reading saved under %s',async section=>{
 const oldReading={...(section&&{section}),topicId:'node-operation-log',query:'',scrollTop:127}
 const bridge=vi.fn(async()=>({ok:true,openId:6,reading:oldReading}))
 render(<HelpApp api={{command:bridge} as unknown as HelpApi}/>)
 await screen.findByRole('heading',{name:'작업 로그와 실패 진단'})
 const menus=within(screen.getByRole('navigation',{name:'도움말 메뉴'}))
 const toc=within(screen.getByRole('navigation',{name:'도움말 목차'}))
 expect(menus.getByRole('button',{name:'NodeRail',pressed:true})).toBeVisible()
 expect(toc.getByRole('button',{name:'작업 로그와 실패 진단',current:'page'})).toBeVisible()
 expect(screen.getByRole('main').scrollTop).toBe(127)
 expect(bridge).toHaveBeenCalledWith('navigate',{section:'noderail',topicId:'node-operation-log',query:'',scrollTop:127},6)
 await userEvent.click(menus.getByRole('button',{name:'Home'}))
 expect(screen.getByRole('heading',{name:'WorkRail 홈과 도구 전환'})).toBeVisible()
})
