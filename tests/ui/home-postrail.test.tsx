import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { PrLibrary, PrRequest } from '../../src/shared/postrail'
import type { PrRunState } from '../../src/shared/postrail-run'
import { TooltipProvider } from '../../src/renderer/components/ui/tooltip'
import { Home } from '../../src/renderer/workrail/Home'
import { PostRailWidget } from '../../src/renderer/workrail/PostRailWidget'
import { useNodeManagement } from '../../src/renderer/workrail/useNodeManagement'

HTMLDialogElement.prototype.showModal ??= function () { this.open = true }
HTMLDialogElement.prototype.close ??= function () { this.open = false }

const noop = () => {}
function request(id: string, groupId: string | null, method: PrRequest['method'] = 'GET'): PrRequest {
  return { id, name: id, groupId, method, url: 'https://example.test/' + id, body: '{"id":"${index}"}',
    headers: {}, useAuth: false, favorite: true, nextIndex: '9007199254740993', timeoutMs: null }
}
const post = {...request('등록', 'samples', 'POST'), savedRepeatCount:'3'}
const library: PrLibrary = {
  groups: [{ id: 'samples', name: '샘플' }, { id: 'devices', name: '장비' }],
  requests: [request('분류 전', null), request('조회', 'devices'), post, request('삭제', 'samples', 'DELETE'),
    request('상태', 'devices'), request('로그', 'devices')],
  environments: [{ id: 'qa', name: '검수 환경', variables: {}, apiOrigin: '', loginUrl: 'https://qa.example.test/login', loginHeaders: {},
    loginBody: '', tokenPath: 'token', tokenHeader: 'Authorization', tokenPrefix: 'Bearer ' }],
  environmentId: 'qa',
}
const run: PrRunState = { phase: 'running', runId: 'run1', requestId: 'old', requestName: '이전 요청', environmentId: 'old',
  environmentName: '개발 환경', total: '8', completed: '3', failed: '1', uncertain: '1', message: '', authenticatedEnvironmentIds: ['qa'] }
function Dashboard({ saved = library, currentRun = null, error = '', submitting = false, available = true, start = async () => 'run1', open = noop, openResult = noop }: {
  saved?: PrLibrary; currentRun?: PrRunState | null; error?: string; submitting?: boolean; available?: boolean
  start?: (request: PrRequest, environmentId: string, count: string) => Promise<string|null>; open?: () => void; openResult?:(target:{runId:string;requestId:string;iteration:string})=>void
}) {
  const node = useNodeManagement(false)
  return <TooltipProvider><Home date="2026-11-19" snapshot={null} phase="ready" timelineError={null} sharing={null}
    sharingError={null} node={node} onRefresh={noop} onPlanrail={noop} onNode={noop} onEnvironment={noop}
    postrail={{library: saved, run: currentRun, error, start, submitting, available}} onPostRail={open} onPostRailResult={openResult} /></TooltipProvider>
}
const widget = () => within(screen.getByRole('region', { name: 'PostRail 즐겨찾기' }))

it('shows the first five saved favorites in group order and promotes the next when a star is removed', () => {
  const open = vi.fn()
  const view = render(<Dashboard open={open} />)
  const names = () => widget().getAllByRole('button', {name: /즉시 실행$/}).map(button => button.getAttribute('aria-label'))
  expect(names()).toEqual(['등록 즉시 실행', '삭제 즉시 실행', '조회 즉시 실행', '상태 즉시 실행', '로그 즉시 실행'])
  expect(widget().getByText('즐겨찾기 6개')).toBeVisible()
  view.rerender(<Dashboard saved={{...library, requests: library.requests.map(r => r.id === post.id ? {...r, favorite: false} : r)}} />)
  expect(names()).toEqual(['삭제 즉시 실행', '조회 즉시 실행', '상태 즉시 실행', '로그 즉시 실행', '분류 전 즉시 실행'])
  view.rerender(<Dashboard saved={{...library, requests: []}} open={open} />)
  expect(widget().getByText(/☆/)).toBeVisible()
  const openLink = widget().getByRole('button', {name: 'PostRail 열기'})
  expect(openLink.querySelector('svg.lucide-chevron-right')).toHaveAttribute('aria-hidden', 'true')
  fireEvent.click(openLink)
  expect(open).toHaveBeenCalledOnce()
})

it('sends the saved definition once in the displayed environment, and requires an explicit POST repeat count', async () => {
  const start = vi.fn(async () => 'run1')
  render(<Dashboard start={start} />)
  const heading = widget().getByRole('heading', {name:'PostRail 즐겨찾기'}).closest('header')!
  expect(within(heading).getByText('사용 중인 환경')).toBeVisible()
  expect(within(heading).getByText('검수 환경')).toBeVisible()
  await act(async () => {fireEvent.click(widget().getByRole('button', { name: '등록 즉시 실행' }))})
  expect(start).toHaveBeenCalledWith(post, 'qa', '1')
  const repeat = widget().getByRole('checkbox', {name:'등록 반복 보내기'})
  const count = widget().getByRole('textbox', {name:'등록 반복 횟수'})
  expect(repeat).not.toBeChecked()
  expect(count).toBeDisabled()
  expect(count).toHaveValue('3')
  fireEvent.click(repeat)
  fireEvent.change(count,{target:{value:'0'}})
  expect(widget().getByRole('button',{name:'등록 반복 실행'})).toBeDisabled()
  fireEvent.change(count,{target:{value:'101'}})
  await act(async () => {fireEvent.click(widget().getByRole('button',{name:'등록 반복 실행'}))})
  expect(start).toHaveBeenLastCalledWith(post,'qa','101')
  expect(widget().queryByRole('dialog')).toBeNull()

})

it('uses shared authentication and busy status without redisplaying another visit’s result', () => {
  const view = render(<Dashboard currentRun={run} />)
  expect(widget().getByText('인증됨')).toBeVisible()
  expect(widget().getByRole('button', {name: '등록 즉시 실행'})).toBeDisabled()
  expect(widget().getByRole('checkbox', {name: '등록 반복 보내기'})).toBeDisabled()
  expect(widget().queryByRole('status',{name:'최근 실행'})).toBeNull()
  view.rerender(<Dashboard currentRun={{...run, phase: 'stopped', authenticatedEnvironmentIds: []}} error="변수 deviceUrl을 입력하세요." />)
  expect(widget().getByText('로그인 필요')).toBeVisible()
  expect(widget().getByRole('alert')).toHaveTextContent('변수 deviceUrl을 입력하세요.')
  expect(widget().queryByRole('status',{name:'최근 실행'})).toBeNull()
  expect(widget().getByRole('button', {name: '등록 즉시 실행'})).toBeEnabled()
})

it('disables both actions while a send awaits confirmation, and avoids an empty count before the library loads', () => {
  const view = render(<Dashboard submitting />)
  expect(widget().getByRole('button', {name: '등록 즉시 실행'})).toBeDisabled()
  expect(widget().getByRole('checkbox', {name: '등록 반복 보내기'})).toBeDisabled()
  view.rerender(<Dashboard available={false} saved={{groups: [], requests: [], environments: [], environmentId: null}} error="저장소를 열 수 없습니다." />)
  expect(widget().queryByText('즐겨찾기 0개')).toBeNull()
  expect(widget().queryByText(/☆/)).toBeNull()
  expect(widget().getByRole('alert')).toHaveTextContent('저장소를 열 수 없습니다.')
})

it('shows repeat controls only for explicitly saved POST repeats',()=>{
  render(<Dashboard saved={{...library,requests:[{...post,savedRepeatCount:undefined},request('조회',null)]}}/>)
  expect(widget().queryByRole('checkbox')).toBeNull()
})

it('shows the active favorite and opens its last processed iteration on completion',async()=>{
  const openResult=vi.fn()
  const active={...run,requestId:post.id,requestName:post.name}
  const view=render(<Dashboard openResult={openResult}/>)
  await act(async()=>{fireEvent.click(widget().getByRole('button',{name:'등록 즉시 실행'}))})
  view.rerender(<Dashboard currentRun={active} openResult={openResult}/>)
  expect(widget().getByRole('status',{name:'최근 실행'})).toHaveTextContent(/3\s*\/\s*8/)
  expect(widget().getByRole('button',{name:'등록 실행 중'})).toHaveAttribute('aria-busy','true')
  expect(widget().queryByRole('button',{name:'결과 보기'})).toBeNull()
  view.rerender(<Dashboard currentRun={{...active,phase:'stopped'}} openResult={openResult}/>)
  const summary = widget().getByRole('status', {name:'최근 실행'})
  expect(summary).toHaveTextContent(/실패 1.*결과 확인 필요 1/)
  expect(within(summary).getByText('결과')).toBeVisible()
  expect(within(summary).getByText('개발 환경')).toBeVisible()
  expect(summary).not.toContainElement(widget().getByRole('button',{name:'결과 보기'}))
  fireEvent.click(widget().getByRole('button',{name:'결과 보기'}))
  expect(widget().queryByRole('status',{name:'최근 실행'})).toBeNull()
  expect(openResult).toHaveBeenCalledWith({requestId:post.id,runId:'run1',iteration:'3'})
})

it('keeps late run acknowledgements from restoring a result after leaving Home', async () => {
  let acknowledge!: (id:string) => void
  const pending = new Promise<string>(resolve => {acknowledge = resolve})
  const dashboard = render(<Dashboard start={() => pending}/>)
  fireEvent.click(widget().getByRole('button',{name:'등록 즉시 실행'}))
  dashboard.rerender(<></>)
  dashboard.rerender(<Dashboard currentRun={null}/>)
  await act(async () => acknowledge(run.runId))
  dashboard.rerender(<Dashboard currentRun={{...run,phase:'completed'}}/>)
  expect(widget().queryByRole('status',{name:'최근 실행'})).toBeNull()
})

it('keeps a completed one-iteration repeat associated with its result when another send is canceled', async () => {
  const start = vi.fn().mockResolvedValueOnce('repeat-1').mockResolvedValueOnce(null)
  const openResult = vi.fn()
  const view = render(<Dashboard start={start} openResult={openResult}/>)
  fireEvent.click(widget().getByLabelText('등록 반복 보내기'))
  fireEvent.change(widget().getByLabelText('등록 반복 횟수'),{target:{value:'1'}})
  await act(async () => {fireEvent.click(widget().getByRole('button',{name:'등록 반복 실행'}))})
  const finished = {...run,runId:'repeat-1',requestId:post.id,requestName:post.name,total:'1',completed:'1',phase:'completed' as const}
  view.rerender(<Dashboard currentRun={finished} start={start} openResult={openResult}/>)
  await act(async () => {fireEvent.click(widget().getByRole('button',{name:'조회 즉시 실행'}))})
  fireEvent.click(widget().getByRole('button',{name:'결과 보기'}))
  expect(openResult).toHaveBeenCalledWith({runId:'repeat-1',requestId:post.id,iteration:'1',repeat:true})
})

it('directs a blocked favorite to the request body and the affected attachment field',async()=>{
  const onOpen=vi.fn()
  const start=vi.fn(async()=>null)
  const sendError=(requestId:string,environmentId:string|null)=>({
    requestId,environmentId:environmentId ?? '',message:'form-data 2행: 파일을 다시 선택하세요.',preflight:true,
  })
  render(<TooltipProvider><PostRailWidget onOpen={onOpen} postrail={{
    library,run:null,error:'',start,sendError,submitting:false,available:true,
  }}/></TooltipProvider>)
  expect(widget().queryByRole('alert')).toBeNull()
  await act(async()=>{fireEvent.click(widget().getByRole('button',{name:'등록 즉시 실행'}))})
  expect(start).toHaveBeenCalledWith(post,'qa','1')
  expect(widget().getByRole('alert')).toHaveTextContent('form-data 2행')
  expect(widget().getByRole('alert')).toHaveTextContent('PostRail에서 이 요청을 열고 본문 탭에서 파일을 다시 선택하세요.')
  fireEvent.click(widget().getByRole('button',{name:'PostRail 열기'}))
  expect(onOpen).toHaveBeenCalledOnce()
})

it('keeps the Home result when a request finishes while its widget is removed in the editor', async () => {
  const openResult = vi.fn()
  const view = render(<Dashboard openResult={openResult}/>)
  await act(async () => {fireEvent.click(widget().getByRole('button', {name:'등록 즉시 실행'}))})
  const active = {...run, requestId:post.id, requestName:post.name}
  view.rerender(<Dashboard currentRun={active} openResult={openResult}/>)
  fireEvent.click(screen.getByRole('button', {name:'위젯 편집'}))
  fireEvent.click(screen.getByRole('button', {name:'PostRail 즐겨찾기 제거'}))
  expect(screen.queryByRole('region', {name:'PostRail 즐겨찾기'})).toBeNull()
  view.rerender(<Dashboard currentRun={{...active, phase:'completed'}} openResult={openResult}/>)
  fireEvent.click(screen.getByRole('combobox', {name:'위젯 추가'}))
  fireEvent.click(screen.getByRole('option', {name:'PostRail 즐겨찾기'}))
  fireEvent.click(widget().getByRole('button', {name:'결과 보기'}))
  expect(openResult).toHaveBeenCalledWith({requestId:post.id, runId:'run1', iteration:'3'})
})
