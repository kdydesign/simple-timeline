import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { App } from '../../src/renderer/App'
import { defaultMenu, readMenu, writeMenu } from '../../src/renderer/workrail/menuPreferences'
import { hotfix } from '../fixtures/timeline'
import { memoryApi } from './fake-api'
import { device, deviceBridge } from './devicerail-fixture'
import { sharingFixture } from './sharing-fixture'

afterEach(() => {
  localStorage.removeItem('workrail.menu.v1')
  delete window.timelineReminders
  vi.restoreAllMocks()
})

const dock = () => within(screen.getByRole('navigation', {name: 'WorkRail 도구'}))
const buttonNames = () => dock().getAllByRole('button').map(button => button.textContent)
async function settings() {
  const open = screen.getByRole('button', {name: '설정'})
  await waitFor(() => expect(open).toBeEnabled())
  fireEvent.click(open)
  const dialog = within(await screen.findByRole('dialog', {name: '공통 설정'}))
  fireEvent.click(dialog.getByRole('tab', {name: '메뉴'}))
  return dialog
}

it('applies menu order and visibility together, retains hidden positions across restart, and keeps Home accessible', async () => {
  sharingFixture()
  const app = () => <App initialTool="node" api={memoryApi(hotfix).api}/>
  const view = render(app())
  expect(buttonNames()).toEqual(['Home', 'PlanRail', 'NodeRail', 'TermRail', 'PostRail', 'DeviceRail', 'FileRail'])
  let dialog = await settings()
  expect(dialog.queryByRole('switch', {name: 'Home 표시'})).toBeNull()
  const up = dialog.getByRole('button', {name: 'NodeRail 위로'})
  up.focus()
  await userEvent.keyboard('{Enter}')
  expect(dialog.getByRole('button', {name: 'NodeRail 아래로'})).toHaveFocus()
  for (const name of ['PlanRail', 'NodeRail', 'PostRail', 'DeviceRail']) fireEvent.click(dialog.getByRole('switch', {name: name + ' 표시'}))
  fireEvent.click(dialog.getByRole('button', {name: '설정 닫기'}))
  expect(dock().getByRole('button', {name: 'NodeRail'})).toHaveAttribute('aria-current', 'page')
  expect(readMenu()).toEqual(defaultMenu())
  dialog = await settings()
  fireEvent.click(dialog.getByRole('button', {name: 'NodeRail 위로'}))
  for (const toggle of dialog.getAllByRole('switch')) fireEvent.click(toggle)
  fireEvent.click(dialog.getByRole('button', {name: '적용'}))
  fireEvent.click(dialog.getByRole('button', {name: '설정 닫기'}))
  expect(buttonNames()).toEqual(['Home'])
  const home = screen.getByRole('main', {name:'Home'})
  expect([...home.querySelectorAll('section')]).toEqual([within(home).getByRole('region', {name: '영역 캡처'})])
  view.unmount()
  render(app())
  expect(dock().getByRole('button', {name:'Home'})).toHaveAttribute('aria-current','page')
  dialog = await settings()
  fireEvent.click(dialog.getByRole('button', {name:'모두 표시'}))
  fireEvent.click(dialog.getByRole('button', {name:'적용'}))
  expect(readMenu().order.slice(0,3)).toEqual(['home','node','planrail'])
  fireEvent.click(dialog.getByRole('switch', {name:'TermRail 표시'}))
  fireEvent.click(dialog.getByRole('button', {name:'기본 순서'}))
  fireEvent.click(dialog.getByRole('button', {name:'적용'}))
  expect(readMenu()).toEqual({...defaultMenu(), hidden:['termrail']})
})

it('consumes notification clicks on a hidden PlanRail without changing tools or opening approval settings', async () => {
  writeMenu({...defaultMenu(),hidden:['planrail']})
  const f = sharingFixture()
  const value = {failed:0, unknown:0, storageError:false, openRequest:{token:1,scheduleId:'1'}}
  const getState = async () => ({ok:true as const,data:value})
  const acknowledge = vi.fn(getState)
  window.timelineReminders = {getState,retry:getState,acknowledge,onChange:()=>()=>{}}
  render(<App initialTool="planrail" api={memoryApi(hotfix).api}/>)
  await waitFor(() => expect(acknowledge).toHaveBeenCalledWith(1))
  act(() => f.emit({settingsRequestToken:'approve', approvalRequestToken:'approve', changeNotifications:{
    enabled:true,baselining:false,supported:true,failed:0,unknown:0,storageError:false,openRequest:{token:'change',target:{kind:'list'}},
  }}))
  await waitFor(() => expect(f.api.acknowledgeChange).toHaveBeenCalledWith({token:'change'}))
  expect(f.api.acknowledgeSettings).toHaveBeenCalledWith({token:'approve'})
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(dock().getByRole('button', {name:'Home'})).toHaveAttribute('aria-current','page')
})

it('reports storage failure and keeps the previous menu until a subsequent apply succeeds', async () => {
  sharingFixture()
  render(<App api={memoryApi().api}/>)
  const dialog = await settings()
  fireEvent.click(dialog.getByRole('switch', {name:'FileRail 표시'}))
  vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => { throw new Error('disk full') })
  fireEvent.click(dialog.getByRole('button', {name:'적용'}))
  expect(dialog.getByRole('alert')).toHaveTextContent('메뉴 설정을 저장하지 못했습니다.')
  expect(readMenu()).toEqual(defaultMenu())
  fireEvent.click(dialog.getByRole('button', {name:'적용'}))
  expect(readMenu().hidden).toEqual(['filerail'])
})

it('recovers known optional tools once, preserves the Home anchor, and appends missing tools', () => {
  localStorage.setItem('workrail.menu.v1', JSON.stringify({order:['node','bad','home','node'],hidden:['unknown','home','termrail','termrail']}))
  expect(readMenu()).toEqual({order:['home','node','planrail','termrail','postrail','devicerail','filerail'],hidden:['termrail']})
})

it('removes new SSH entry points from favorite devices and device details while device monitoring stays available', async () => {
  writeMenu({...defaultMenu(), hidden:['termrail']})
  sharingFixture()
  deviceBridge()
  render(<App initialTool="home" api={memoryApi().api}/>)
  const widget = within(screen.getByRole('region', {name:'DeviceRail 즐겨찾기'}))
  const favorite = await widget.findByRole('button', {name:device.name})
  expect(widget.queryByRole('button', {name:/SSH 열기/})).toBeNull()
  fireEvent.click(favorite)
  const detail = within(await screen.findByRole('region', {name:'장비 상세'}))
  expect(detail.getByRole('heading', {name:device.name})).toBeVisible()
  expect(detail.queryByRole('button', {name:'SSH 열기'})).toBeNull()
  const dialog = await settings()
  fireEvent.click(dialog.getByRole('switch', {name:'TermRail 표시'}))
  fireEvent.click(dialog.getByRole('button', {name:'적용'}))
  fireEvent.click(dialog.getByRole('button', {name:'설정 닫기'}))
  expect(detail.getByRole('button', {name:'SSH 열기'})).toBeEnabled()
})
