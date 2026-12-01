import {expect,it,vi} from 'vitest'
import {fireEvent,render,screen,waitFor,within} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {ReleaseNotesApp} from '../../src/renderer/release-notes/ReleaseNotesApp'
it('groups changes and usage by the affected menu, retaining the installed version marker',async()=>{
 const command=vi.fn(async()=>({ok:true,version:'1.6.0',reading:{version:'1.6.0',scrollTop:0}})),u=userEvent.setup()
 render(<ReleaseNotesApp api={{command}}/>)
 await screen.findByRole('heading',{name:'WorkRail 1.6.0'})
 const body=within(screen.getByRole('main'))
 expect(body.getAllByRole('heading',{level:2}).map(h=>h.textContent)).toEqual(['Home','TermRail','PostRail'])
 const home=body.getByRole('region',{name:'Home'})
 expect(home).toHaveTextContent('오류 수정')
 expect(home).toHaveTextContent('회차별 결과')
 const post=body.getByRole('region',{name:'PostRail'})
 expect(post).toHaveTextContent('기능 추가')
 expect(post).toHaveTextContent('닫기·저장 버튼')
 expect(post).toHaveTextContent('사용 안내')
 expect(post).toHaveTextContent('SSL 인증서 검증')
 expect(post).not.toHaveTextContent('회차별 결과')
 await u.click(screen.getByRole('button',{name:'0.8.3'}))
 expect(body.getByRole('heading',{name:'Planrail 0.8.3'})).toBeVisible()
 expect(body.getAllByRole('heading',{level:2}).map(h=>h.textContent)).toEqual(['공통','PlanRail'])
 expect(body.getByRole('region',{name:'공통'})).toHaveTextContent('자동 실행')
 expect(screen.getByRole('button',{name:'1.6.0'})).toHaveTextContent('현재 설치 버전')
 await waitFor(()=>expect(command).toHaveBeenCalledWith('remember',{version:'0.8.3',scrollTop:0}))
})
it('shows retry on failed state and closes only the release notes window',async()=>{
 const command=vi.fn().mockResolvedValueOnce({ok:false}).mockResolvedValue({ok:true,version:'0.8.5',reading:{version:'0.8.5',scrollTop:0}}),u=userEvent.setup()
 render(<ReleaseNotesApp api={{command}}/>);expect(await screen.findByRole('alert')).toHaveTextContent('릴리즈노트');await u.click(screen.getByRole('button',{name:'다시 시도'}));await screen.findByRole('heading',{name:'Planrail 0.8.5'});await u.click(screen.getByRole('button',{name:'릴리즈노트 닫기'}));expect(command).toHaveBeenCalledWith('close')
})

it('saves the current scroll offset when close precedes the next scroll event',async()=>{
 const command=vi.fn().mockResolvedValue({ok:true,version:'0.8.5',reading:{version:'0.8.3',scrollTop:40}})
 render(<ReleaseNotesApp api={{command}}/>)
 await screen.findByRole('heading',{name:'Planrail 0.8.3'})
 screen.getByRole('main').scrollTop=125
 fireEvent.click(screen.getByRole('button',{name:'릴리즈노트 닫기'}))
 await waitFor(()=>expect(command).toHaveBeenCalledWith('close'))
 expect(command.mock.calls.slice(-2)).toEqual([['remember',{version:'0.8.3',scrollTop:125}],['close']])
})
