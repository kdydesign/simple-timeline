import {useState, useCallback} from 'react'
import {createPortal} from 'react-dom'
import {HomeWidgetEditContext, type HomeWidgetEdit} from '../../src/renderer/workrail/HomeWidgetHeader'
import {HomeWidgetHeading} from '../../src/renderer/workrail/HomeWidget'
import {fireEvent, render, screen, within} from '@testing-library/react'
import {afterEach, expect, it, vi} from 'vitest'
import {layoutKey, readLayout} from '../../src/renderer/workrail/homeLayout'
import {Home} from '../../src/renderer/workrail/Home'
import {useNodeManagement} from '../../src/renderer/workrail/useNodeManagement'
import {TooltipProvider} from '../../src/renderer/components/ui/tooltip'

const noop = () => {}
function Dashboard({showPlan = true, host}: {showPlan?: boolean; host?: (element: HTMLDivElement | null) => void}) {
  const node = useNodeManagement(false)
  const [slot, setSlot] = useState<HTMLDivElement | null>(null)
  const [edit, setEdit] = useState<HomeWidgetEdit | null>(null)
  const attach = useCallback((element:HTMLDivElement | null) => {setSlot(element); host?.(element)}, [host])
  return <TooltipProvider><Home date="2026-12-10" snapshot={null} phase="ready" timelineError={null}
    sharing={null} sharingError={null} node={node} showPlan={showPlan} fileWidgetRef={host ? attach : undefined} onFileEditChange={setEdit}
    onRefresh={noop} onPlanrail={noop} onEnvironment={noop} onNode={noop}/>
    {slot && createPortal(<HomeWidgetEditContext value={edit}>
      <HomeWidgetHeading tool="filerail" id="file-title"/>
    </HomeWidgetEditContext>, slot)}
  </TooltipProvider>
}
const button = (name: string) => screen.getByRole('button', {name})
const titles = () => screen.getAllByRole('region').map(region => region.querySelector('h3')?.textContent)
afterEach(() => localStorage.clear())

it('places the move and remove controls on the title row and keeps header actions outside the drag target', () => {
  render(<Dashboard/>)
  const header = screen.getByRole('heading', {name:'내 개발 환경'}).closest('header')!
  expect(header.querySelector('[draggable="true"]')).toBeNull()
  expect(screen.queryByRole('button', {name:'내 개발 환경 이동'})).toBeNull()
  fireEvent.click(button('위젯 편집'))
  const move = within(header).getByRole('button', {name:'내 개발 환경 이동'})
  const remove = within(header).getByRole('button', {name:'내 개발 환경 제거'})
  const title = within(header).getByRole('heading', {name:'내 개발 환경'})
  const dragTarget = title.closest('[draggable="true"]')
  expect(dragTarget).toContainElement(move)
  expect(move.nextElementSibling).toBe(title)
  expect(header.lastElementChild).toBe(remove)
  expect(dragTarget).not.toContainElement(within(header).getByRole('button', {name:/버전 저장 폴더 열기/}))
  expect(dragTarget).not.toContainElement(remove)
  fireEvent.click(button('편집 완료'))
  expect(header.querySelector('[draggable="true"]')).toBeNull()
  expect(move).not.toBeInTheDocument()
  expect(remove).not.toBeInTheDocument()
})

it('keeps edited order and hidden widgets across Home visits and restores the default', () => {
  const view = render(<Dashboard/>)
  fireEvent.click(button('위젯 편집'))
  fireEvent.keyDown(button('PlanRail 상태 이동'), {key:'ArrowLeft'})
  fireEvent.click(button('내 개발 환경 제거'))
  fireEvent.click(button('편집 완료'))
  expect(titles()).toEqual(['오늘의 일정','PlanRail 상태','Node 작업','영역 캡처'])
  view.rerender(<></>)
  view.rerender(<Dashboard/>)
  expect(titles()).toEqual(['오늘의 일정','PlanRail 상태','Node 작업','영역 캡처'])
  fireEvent.click(button('위젯 편집'))
  fireEvent.click(screen.getByRole('combobox', {name:'위젯 추가'}))
  fireEvent.click(screen.getByRole('option', {name:'내 개발 환경'}))
  expect(titles()).toEqual(['오늘의 일정','PlanRail 상태','내 개발 환경','Node 작업','영역 캡처'])
  fireEvent.click(button('기본 배치 복원'))
  expect(titles()).toEqual(['오늘의 일정','내 개발 환경','PlanRail 상태','Node 작업','영역 캡처'])
})

it('excludes disabled menus from the editor and restores the previous choice after enabling the menu', () => {
  const view = render(<Dashboard/>)
  fireEvent.click(button('위젯 편집'))
  fireEvent.click(button('오늘의 일정 제거'))
  view.rerender(<Dashboard showPlan={false}/>)
  expect(screen.getByRole('combobox', {name:'위젯 추가'})).toBeDisabled()
  view.rerender(<Dashboard/>)
  expect(screen.queryByRole('region', {name:'오늘의 일정'})).toBeNull()
  expect(screen.getByRole('region', {name:'PlanRail 상태'})).toBeVisible()
})

it('persists keyboard resizing independently on both axes and restores automatic sizes', () => {
  const view = render(<Dashboard/>)
  fireEvent.click(button('위젯 편집'))
  const resize = button('오늘의 일정 크기 조절')
  fireEvent.keyDown(resize, {key:'ArrowLeft'})
  fireEvent.keyDown(resize, {key:'ArrowDown'})
  const tile = screen.getByRole('region', {name:'오늘의 일정'}).parentElement!
  expect(tile.style.getPropertyValue('--tile-width')).toBe('0.6')
  expect(tile.style.height).toBe('96px')
  view.rerender(<></>)
  view.rerender(<Dashboard/>)
  const restored = screen.getByRole('region', {name:'오늘의 일정'}).parentElement!
  expect(restored.style.getPropertyValue('--tile-width')).toBe('0.6')
  expect(restored.style.height).toBe('96px')
  fireEvent.click(button('위젯 편집'))
  fireEvent.click(button('기본 배치 복원'))
  expect(restored.style.height).toBe('')
})

it('keeps focus on a moved handle for successive keyboard moves', () => {
  render(<Dashboard/>)
  fireEvent.click(button('위젯 편집'))
  const move = button('오늘의 일정 이동')
  move.focus()
  fireEvent.keyDown(move, {key:'ArrowRight'})
  expect(move).toHaveFocus()
  fireEvent.keyDown(move, {key:'ArrowRight'})
  expect(titles()).toEqual(['내 개발 환경','PlanRail 상태','오늘의 일정','Node 작업','영역 캡처'])
})

it('reports a failed storage write and retains the last saved layout', () => {
  render(<Dashboard/>)
  fireEvent.click(button('위젯 편집'))
  const write = vi.spyOn(Storage.prototype,'setItem').mockImplementationOnce(() => {throw new Error('quota')})
  try {
    fireEvent.click(button('오늘의 일정 제거'))
    expect(screen.getByText('위젯 배치를 저장하지 못했습니다.')).toHaveAttribute('role', 'alert')
    expect(screen.getByRole('region', {name:'오늘의 일정'})).toBeVisible()
    fireEvent.click(button('오늘의 일정 제거'))
    expect(screen.queryByRole('region', {name:'오늘의 일정'})).toBeNull()
    expect(screen.queryByText('위젯 배치를 저장하지 못했습니다.')).toBeNull()
  } finally { write.mockRestore() }
})

it('retains the FileRail portal host across edit, reorder and resize and detaches it on removal', () => {
  const host = vi.fn()
  render(<Dashboard host={host}/>)
  const slot = host.mock.calls[0][0]
  fireEvent.click(button('위젯 편집'))
  fireEvent.keyDown(button('FileRail 서버 이동'), {key:'ArrowLeft'})
  fireEvent.keyDown(button('FileRail 서버 크기 조절'), {key:'ArrowRight'})
  fireEvent.keyDown(button('FileRail 서버 크기 조절'), {key:'ArrowDown'})
  expect(slot).toBeInTheDocument()
  expect(host.mock.calls).toEqual([[slot]])
  fireEvent.click(button('FileRail 서버 제거'))
  expect(host.mock.calls.map(([element]) => element)).toEqual([slot, null])
})

it('uses default widgets when a saved layout is malformed', () => {
  localStorage.setItem('workrail.home.layout.v1', '{"order":{},"sizes":null,"hidden":["unknown"]}')
  render(<Dashboard/>)
  expect(titles()).toEqual(['오늘의 일정','내 개발 환경','PlanRail 상태','Node 작업','영역 캡처'])
})


it('inserts capture before a hidden FileRail once while preserving a saved 2.1 layout', () => {
  const saved = {order:['device','file','today','node','environment','sharing','post'],
    sizes:{file:{width:77,height:432}, today:{width:55}}, hidden:['file','sharing']}
  localStorage.setItem(layoutKey, JSON.stringify(saved))
  const migrated = readLayout()
  expect(migrated).toEqual({...saved, order:['device','capture','file','today','node','environment','sharing','post']})
  localStorage.setItem(layoutKey, JSON.stringify(migrated))
  expect(readLayout()).toEqual(migrated)
  render(<Dashboard host={noop}/>)
  expect(screen.getByRole('region', {name:'영역 캡처'})).toBeVisible()
  expect(screen.queryByRole('region', {name:'FileRail 서버'})).toBeNull()
})
