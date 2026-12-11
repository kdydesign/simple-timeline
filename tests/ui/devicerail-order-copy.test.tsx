import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { device, setup, snapshot } from './devicerail-fixture'

it('drags only from the grip, shows where the row will land and preserves the selected device', async () => {
  const value = snapshot()
  value.devices[1].favorite = true
  const { api } = setup(value)
  const list = within(await screen.findByRole('table', { name: '등록 장비' }))
  const row = list.getByRole('row', { name: /검증 API/ })
  const target = list.getByRole('row', { name: /대기 장비/ })
  const grip = within(row).getByRole('button', { name: '검증 API 순서 변경' })
  expect(Array.from(row.querySelectorAll('[draggable="true"]'))).toEqual([grip])
  const dataTransfer = { setData: vi.fn() }
  fireEvent.dragStart(within(row).getByRole('button', { name: '검증 API' }), { dataTransfer })
  fireEvent.drop(target, { dataTransfer })
  expect(api.moveDevice).not.toHaveBeenCalled()

  fireEvent.dragStart(grip, { dataTransfer })
  fireEvent.dragOver(target, { dataTransfer })
  expect(target).toHaveAttribute('data-drop', 'after')
  fireEvent.drop(target, { dataTransfer })
  await waitFor(() => expect(list.getAllByRole('row').slice(1)).toEqual([target, row]))
  expect(api.moveDevice.mock.calls).toEqual([['qa', 'second']])
  expect(target).not.toHaveAttribute('data-drop')
  expect(screen.getByRole('heading', { name: device.name })).toBeVisible()
  const home = within(screen.getByRole('region', { name: 'DeviceRail 즐겨찾기' }))
  expect(home.getAllByRole('listitem').map(item => item.querySelector('button')?.textContent)).toEqual(['대기 장비', device.name])

  fireEvent.dragStart(grip, { dataTransfer })
  fireEvent.dragOver(target, { dataTransfer })
  expect(target).toHaveAttribute('data-drop', 'before')
  fireEvent.dragEnd(grip)
  fireEvent.drop(target, { dataTransfer })
  expect(target).not.toHaveAttribute('data-drop')
  expect(api.moveDevice).toHaveBeenCalledTimes(1)
})

it('moves by arrow key, retains keyboard focus and reports a failed move without changing the order', async () => {
  const { api } = setup()
  const list = within(await screen.findByRole('table', { name: '등록 장비' }))
  const grip = list.getByRole('button', { name: '검증 API 순서 변경' })
  const row = grip.closest('tr')
  const user = userEvent.setup()
  grip.focus()
  await user.keyboard('{ArrowUp}')
  expect(api.moveDevice).not.toHaveBeenCalled()
  api.moveDevice.mockRejectedValueOnce(new Error('저장 공간 부족'))
  await user.keyboard('{ArrowDown}')
  expect(await screen.findByRole('alert')).toHaveTextContent('저장 공간 부족')
  expect(list.getAllByRole('row')[1]).toBe(row)
  expect(grip).toHaveFocus()

  await user.keyboard('{ArrowDown}')
  await waitFor(() => expect(list.getAllByRole('row')[2]).toBe(row))
  expect(screen.getByText('검증 API 장비를 2번째로 옮겼습니다.')).toBeInTheDocument()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(grip).toHaveFocus()
  await user.keyboard('{ArrowDown}{ArrowUp}')
  await waitFor(() => expect(list.getAllByRole('row')[1]).toBe(row))
  expect(api.moveDevice).toHaveBeenCalledTimes(3)
})

it('creates an independent editable registration with service alerts and macros, requiring new startup files', async () => {
  const value = snapshot()
  const source = value.devices[0] = { ...device, alertsEnabled: true,
    services: [{id: 'status', name: '수신', check: {kind: 'tcp', port: 2500}, alertsEnabled: true}],
    macros: [...device.macros, {id: 'bound', name: '시작', commands: '', startup: {id: 'private', name: 'start.sh'}},
      {id: 'missing', name: '배포', commands: 'pwd', requiresStartup: true}],
  }
  value.macroState.qa = { account: 'saved-user', runs: [] }
  const original = structuredClone(source)
  const { api } = setup(value)
  const list = within(await screen.findByRole('table', { name: '등록 장비' }))
  const copy = list.getByRole('button', { name: '검증 API 복사' })
  const user = userEvent.setup()
  await user.click(list.getByRole('button', { name: '대기 장비' }))
  await user.click(copy)
  let dialog = within(screen.getByRole('dialog', { name: '장비 등록' }))
  expect(dialog.getByLabelText('장비 이름')).toHaveValue('검증 API 복사본')
  expect(dialog.getByLabelText('SSH 주소')).toHaveValue(source.host)
  expect(dialog.getByLabelText('SSH 포트')).toHaveValue(String(source.port))
  expect(dialog.getByLabelText('설명')).toHaveValue(source.description)
  expect(dialog.getByRole('switch', { name: '즐겨찾기' })).not.toBeChecked()
  expect(dialog.getByRole('switch', { name: 'SSH 이상 알림' })).toBeChecked()
  expect(dialog.getByRole('switch', { name: '이 서비스 이상 알림' })).toBeChecked()
  expect(dialog.getByLabelText('서비스 이름')).toHaveValue('수신')
  expect(dialog.getByLabelText('제품 포트')).toHaveValue('2500')
  await user.click(dialog.getByRole('button', { name: '취소' }))
  expect(copy).toHaveFocus()
  expect(api.save).not.toHaveBeenCalled()
  expect(screen.getByRole('heading', { name: '대기 장비' })).toBeVisible()

  await user.click(copy)
  dialog = within(screen.getByRole('dialog', { name: '장비 등록' }))
  fireEvent.change(dialog.getByLabelText('SSH 주소'), {target: {value: ''}})
  await user.click(dialog.getByRole('button', { name: '저장' }))
  expect(dialog.getByLabelText('SSH 주소')).toHaveAttribute('aria-invalid', 'true')
  expect(api.save).not.toHaveBeenCalled()
  fireEvent.change(dialog.getByLabelText('SSH 주소'), {target: {value: 'copy.example'}})
  fireEvent.change(dialog.getByLabelText('장비 이름'), {target: {value: '새 서버'}})
  await user.click(dialog.getByRole('button', { name: '저장' }))
  expect(await screen.findByRole('heading', { name: '새 서버' })).toBeVisible()
  const [saved] = api.save.mock.calls[0]
  expect(saved).toMatchObject({id: '', host: 'copy.example', name: '새 서버', location: source.location,
    favorite: false, alertsEnabled: true, services: [{name: '수신', check: {kind: 'tcp', port: 2500}, alertsEnabled: true}]})
  expect(saved.services![0].id).not.toBe('status')
  expect(saved.macros.map(({id, ...macro}) => macro)).toEqual([
    {name: '작업 경로', commands: 'pwd'}, {name: '시작', commands: '', requiresStartup: true},
    {name: '배포', commands: 'pwd', requiresStartup: true},
  ])
  const ids = [...source.macros, ...saved.macros].map(macro => macro.id)
  expect(new Set(ids).size).toBe(ids.length)
  expect(value.devices[0]).toEqual(original)
  expect(value.devices[2].id).not.toBe(source.id)
  expect(api.pickStartup).not.toHaveBeenCalled()
})
