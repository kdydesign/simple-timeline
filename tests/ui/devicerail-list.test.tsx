import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import { device, observation, setup, snapshot } from './devicerail-fixture'

it('toggles a row favorite by keyboard without changing the selected server and only marks enabled alerts', async () => {
  const value = snapshot()
  value.devices[0] = { ...device, alertsEnabled: true }
  const { api } = setup(value)
  const user = userEvent.setup()
  const list = within(await screen.findByRole('table', { name: '등록 장비' }))
  const detail = within(screen.getByRole('region', { name: '장비 상세' }))
  const home = within(screen.getByRole('region', { name: 'DeviceRail 즐겨찾기' }))
  expect(screen.getByRole('heading', { name: '서버 목록' })).toBeVisible()
  const selected = within(list.getByRole('row', { name: /검증 API/ }))
  expect(selected.getByRole('img', { name: 'SSH 이상 알림 켜짐' })).toBeVisible()
  expect(detail.getByRole('img', { name: 'SSH 이상 알림 켜짐' })).toBeVisible()
  const other = within(list.getByRole('row', { name: /대기 장비/ }))
  expect(other.queryByRole('img', { name: 'SSH 이상 알림 켜짐' })).toBeNull()
  const add = other.getByRole('button', { name: '대기 장비 즐겨찾기 추가', pressed: false })
  expect(other.getAllByRole('button')).toEqual([
    other.getByRole('button', { name: '대기 장비 순서 변경' }), add, other.getByRole('button', { name: '대기 장비' }),
    other.getByRole('button', { name: '대기 장비 수정' }), other.getByRole('button', { name: '대기 장비 복사' }),
    other.getByRole('button', { name: '대기 장비 삭제' }),
  ])
  expect(add).toHaveAttribute('title', '대기 장비 즐겨찾기 추가')
  add.focus()
  await user.keyboard('{Enter}')
  expect(await home.findByRole('button', { name: '대기 장비' })).toBeVisible()
  expect(detail.getByRole('heading', { name: device.name })).toBeVisible()
  const remove = other.getByRole('button', { name: '대기 장비 즐겨찾기 해제', pressed: true })
  expect(remove).toHaveFocus()
  await user.keyboard('[Space]')
  await waitFor(() => expect(home.queryByRole('button', { name: '대기 장비' })).toBeNull())
  expect(detail.getByRole('heading', { name: device.name })).toBeVisible()
  expect(api.setFavorite.mock.calls).toEqual([['second', true], ['second', false]])
})

it('shares a pending favorite between the row and detail, accepts a different server and preserves the saved state on error', async () => {
  const { api } = setup()
  const list = within(await screen.findByRole('table', { name: '등록 장비' }))
  const detail = within(screen.getByRole('region', { name: '장비 상세' }))
  const home = within(screen.getByRole('region', { name: 'DeviceRail 즐겨찾기' }))
  let reject!: (cause: Error) => void
  api.setFavorite.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail }))
  const selected = list.getByRole('button', { name: '검증 API 즐겨찾기 해제', pressed: true })
  fireEvent.click(selected)
  fireEvent.click(detail.getByRole('button', { name: '검증 API 즐겨찾기 해제', pressed: true }))
  fireEvent.click(selected)
  fireEvent.click(list.getByRole('button', { name: '대기 장비 즐겨찾기 추가' }))
  expect(await home.findByRole('button', { name: '대기 장비' })).toBeVisible()
  expect(api.setFavorite.mock.calls).toEqual([['qa', false], ['second', true]])
  reject(new Error('저장 공간 부족'))
  const page = within(screen.getByRole('main', { name: 'DeviceRail' }))
  expect(await page.findByRole('alert')).toHaveTextContent('저장 공간 부족')
  expect(selected).toHaveAttribute('aria-pressed', 'true')
  expect(home.getByRole('button', { name: device.name })).toBeVisible()
  expect(detail.getByRole('heading', { name: device.name })).toBeVisible()
  fireEvent.click(detail.getByRole('button', { name: '검증 API 즐겨찾기 해제' }))
  await waitFor(() => expect(home.queryByRole('button', { name: device.name })).toBeNull())
  expect(selected).toHaveAttribute('aria-pressed', 'false')
})

it('opens device and macro editors only after a pending favorite is committed on the same server', async () => {
  const { api } = setup()
  const list = within(await screen.findByRole('table', { name: '등록 장비' }))
  const detail = within(screen.getByRole('region', { name: '장비 상세' }))
  const setFavorite = api.setFavorite.getMockImplementation()!
  let complete!: () => void
  api.setFavorite.mockImplementationOnce(async (id, favorite) => {
    await new Promise<void>(resolve => { complete = resolve })
    return setFavorite(id, favorite)
  })
  fireEvent.click(list.getByRole('button', { name: '검증 API 즐겨찾기 해제' }))
  for (const name of ['검증 API 수정', '검증 API 삭제']) {
    expect(list.getByRole('button', { name })).toBeDisabled()
  }
  for (const name of ['장비 수정', '장비 삭제', '매크로 추가', '작업 경로 수정', '작업 경로 삭제']) {
    expect(detail.getByRole('button', { name })).toBeDisabled()
  }
  expect(detail.getByRole('button', { name: 'SSH 열기' })).toBeEnabled()
  expect(detail.getByRole('button', { name: '검증 API 작업 경로 실행' })).toBeEnabled()
  fireEvent.click(list.getByRole('button', { name: '대기 장비 수정' }))
  const other = within(screen.getByRole('dialog', { name: '장비 수정' }))
  expect(other.getByLabelText('장비 이름')).toHaveValue('대기 장비')
  fireEvent.click(other.getByRole('button', { name: '취소' }))

  complete()
  await list.findByRole('button', { name: '검증 API 즐겨찾기 추가', pressed: false })
  fireEvent.click(detail.getByRole('button', { name: '장비 수정' }))
  const edit = within(screen.getByRole('dialog', { name: '장비 수정' }))
  expect(edit.getByRole('switch', { name: '즐겨찾기' })).not.toBeChecked()
  fireEvent.change(edit.getByLabelText('장비 이름'), { target: { value: 'QA-03' } })
  fireEvent.click(edit.getByRole('button', { name: '저장' }))
  expect(await list.findByRole('button', { name: 'QA-03 즐겨찾기 추가', pressed: false })).toBeVisible()
})

it('merges a delayed favorite and an edit on different servers when both snapshot reads fail', async () => {
  const {api} = setup()
  const list = within(await screen.findByRole('table', {name:'등록 장비'}))
  const setFavorite = api.setFavorite.getMockImplementation()!
  let release!: () => void
  api.setFavorite.mockImplementationOnce(async (id, favorite) => {
    const committed = await setFavorite(id, favorite)
    await new Promise<void>(resolve => { release = resolve })
    return committed
  })
  api.snapshot.mockRejectedValue(new Error('조회 실패'))
  fireEvent.click(list.getByRole('button', {name:'대기 장비 즐겨찾기 추가'}))
  fireEvent.click(list.getByRole('button', {name:'검증 API 수정'}))
  const dialog = within(screen.getByRole('dialog'))
  fireEvent.change(dialog.getByLabelText('장비 이름'), {target:{value:'QA-04'}})
  fireEvent.click(dialog.getByRole('button', {name:'저장'}))
  await list.findByRole('button', {name:'QA-04'})
  await act(async () => release())
  const home = within(screen.getByRole('region', {name:'DeviceRail 즐겨찾기'}))
  const favorites = within(home.getByRole('list'))
  expect(favorites.getAllByRole('listitem').map(row => row.querySelector('button')?.textContent)).toEqual(['QA-04','대기 장비'])
  expect(list.getByRole('button', {name:'대기 장비 즐겨찾기 해제', pressed:true})).toBeVisible()
})

it('keeps the committed favorite available to editors when periodic snapshot reads overlap the save', async () => {
  const value = snapshot()
  const { api, changed } = setup(value)
  const list = within(await screen.findByRole('table', { name: '등록 장비' }))
  const replies: (() => void)[] = []
  api.snapshot.mockImplementation(() => {
    const atRequest = structuredClone(value)
    return new Promise(resolve => replies.push(() => resolve(atRequest)))
  })
  changed()
  fireEvent.click(list.getByRole('button', { name: '검증 API 즐겨찾기 해제' }))
  await waitFor(() => expect(replies).toHaveLength(2))
  changed()
  await act(async () => replies[1]())
  expect(list.getByRole('button', { name: '검증 API 즐겨찾기 추가', pressed: false })).toBeVisible()
  fireEvent.click(list.getByRole('button', { name: '검증 API 수정' }))
  const edit = within(screen.getByRole('dialog', { name: '장비 수정' }))
  expect(edit.getByRole('switch', { name: '즐겨찾기' })).not.toBeChecked()
  fireEvent.click(edit.getByRole('button', { name: '취소' }))
  await act(async () => replies[0]())
  expect(list.getByRole('button', { name: '검증 API 즐겨찾기 추가', pressed: false })).toBeVisible()
  await act(async () => replies[2]())
})

it('retains a confirmed favorite for the editor and Home if the snapshot read after the write fails', async () => {
  const { api } = setup()
  const list = within(await screen.findByRole('table', { name: '등록 장비' }))
  const page = within(screen.getByRole('main', { name: 'DeviceRail' }))
  const home = within(screen.getByRole('region', { name: 'DeviceRail 즐겨찾기' }))
  api.snapshot.mockRejectedValueOnce(new Error('상태를 읽을 수 없습니다.'))
  fireEvent.click(list.getByRole('button', { name: '검증 API 즐겨찾기 해제' }))
  expect(await page.findByRole('alert')).toHaveTextContent('상태를 읽을 수 없습니다.')
  expect(list.getByRole('button', { name: '검증 API 즐겨찾기 추가', pressed: false })).toBeVisible()
  expect(home.queryByRole('button', { name: device.name })).toBeNull()
  fireEvent.click(list.getByRole('button', { name: '검증 API 수정' }))
  expect(screen.getByRole('switch', { name: '즐겨찾기' })).not.toBeChecked()
})

it('keeps newer server settings when toggling a favorite from a stale list, even if the following read fails', async () => {
  const value = snapshot()
  value.macroState.qa = { runs: [{
    id:'old', deviceId:'qa', deviceName:device.name, host:device.host, port:22, macroId:'info', macroName:'이전 기록',
    phase:'succeeded', startedAt:1000, finishedAt:2000, stdout:'이전 서버 출력', stderr:'', truncated:false,
  }] }
  const { api } = setup(value)
  const page = within(screen.getByRole('main', { name: 'DeviceRail' }))
  const list = within(await page.findByRole('table', { name: '등록 장비' }))
  const star = list.getByRole('button', { name: '검증 API 즐겨찾기 해제' })
  const edited = { ...device, name: 'QA-04', host: 'new.example', alertsEnabled: true,
    macros: [{ id: 'new', name: '날짜', commands: 'date' }] }
  await api.save(edited)
  value.health.qa = {ssh:observation('unknown', null), service:observation('unknown', null)}
  value.macroState.qa = {runs:[]}
  fireEvent.click(page.getByText('이전 기록', {selector:'summary span'}))
  expect(page.getByText('이전 서버 출력')).toBeVisible()
  api.snapshot.mockRejectedValueOnce(new Error('상태 읽기 실패'))
  fireEvent.click(star)
  expect(await page.findByRole('alert')).toHaveTextContent('상태 읽기 실패')
  expect(value.devices[0]).toEqual({ ...edited, favorite: false })
  expect(list.getByRole('button', { name: 'QA-04 즐겨찾기 추가' })).toBeVisible()
  expect(page.getByRole('button', { name: 'QA-04 날짜 실행' })).toBeVisible()
  expect(within(page.getByRole('region', {name:'SSH 검사 결과'})).getByText('미확인')).toBeVisible()
  expect(page.queryByRole('region', {name:'매크로 실행 기록'})).toBeNull()
})

it('edits and deletes the clicked row without selecting it and returns focus after cancelling', async () => {
  const { api } = setup()
  const list = within(await screen.findByRole('table', { name: '등록 장비' }))
  const user = userEvent.setup()
  await user.click(list.getByRole('button', { name: '대기 장비 수정' }))
  const edit = within(screen.getByRole('dialog', { name: '장비 수정' }))
  expect(edit.getByLabelText('장비 이름')).toHaveValue('대기 장비')
  fireEvent.change(edit.getByLabelText('장비 이름'), { target: { value: 'DEV-API' } })
  await user.click(edit.getByRole('button', { name: '저장' }))
  expect(await list.findByRole('button', { name: 'DEV-API' })).toBeVisible()
  expect(screen.getByRole('heading', { name: device.name })).toBeVisible()
  const rowDelete = list.getByRole('button', { name: 'DEV-API 삭제' })
  await user.click(rowDelete)
  const confirm = within(screen.getByRole('dialog', { name: '장비 삭제' }))
  expect(confirm.getByText(/DEV-API/)).toBeVisible()
  await user.click(confirm.getByRole('button', { name: '취소' }))
  expect(rowDelete).toHaveFocus()
  expect(screen.getByRole('heading', { name: device.name })).toBeVisible()
  expect(api.remove).not.toHaveBeenCalled()

  await user.click(rowDelete)
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '삭제' }))
  await waitFor(() => expect(list.queryByRole('button', { name: 'DEV-API' })).toBeNull())
  expect(screen.getByRole('heading', { name: device.name })).toBeVisible()
  expect(api.remove.mock.calls).toEqual([['second']])
})

it('falls back to the first remaining server and then to the empty list when deleting the selected server', async () => {
  const { api } = setup()
  const list = within(await screen.findByRole('table', { name: '등록 장비' }))
  const user = userEvent.setup()
  const second = within(list.getByRole('row', { name: /대기 장비/ }))
  await user.click(second.getByText('서비스 미등록'))
  expect(screen.getByRole('heading', { name: '대기 장비' })).toBeVisible()
  await user.click(second.getByRole('button', { name: '대기 장비 삭제' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '삭제' }))
  expect(await screen.findByRole('heading', { name: device.name })).toBeVisible()
  const detail = within(screen.getByRole('region', { name: '장비 상세' }))
  await user.click(detail.getByRole('button', { name: '장비 삭제' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '삭제' }))
  expect(await screen.findByText(/등록한 장비가 없습니다/)).toBeVisible()
  expect(api.remove.mock.calls).toEqual([['second'], ['qa']])
})

it('keeps each observation with its own target, last check and last success, including while checking', async () => {
  const value = snapshot()
  const now = Date.now()
  const sshChecked = now - 125_000
  const serviceChecked = now - 3_000
  const serviceSucceeded = now - 60_000
  value.devices[0] = { ...device, host: '2001:db8::23', port: 2222 }
  value.devices[1] = { ...value.devices[1], host: '2001:db8::24', service: { kind: 'tcp', port: 9000 } }
  value.health.qa = {
    ssh: observation('ok', sshChecked),
    service: { ...observation('failed', serviceChecked), lastSuccessAt: serviceSucceeded, checking: true, message: 'HTTP 503' },
  }
  const { ssh: openSsh } = setup(value)
  const detail = within(await screen.findByRole('region', { name: '장비 상세' }))
  const ssh = within(detail.getByRole('region', { name: 'SSH 검사 결과' }))
  const service = within(detail.getByRole('region', { name: '제품 서비스 검사 결과' }))
  expect(ssh.getByText('가능')).toBeVisible()
  expect(ssh.getByText('오래됨')).toBeVisible()
  expect(ssh.getByText('[2001:db8::23]:2222')).toBeVisible()
  expect(ssh.queryByText(/검사 중/)).toBeNull()
  expect(ssh.getAllByRole('time').map(time => time.getAttribute('datetime'))).toEqual(
    [new Date(sshChecked).toISOString(), new Date(sshChecked).toISOString()],
  )
  expect(service.getByText('HTTP 503')).toBeVisible()
  expect(service.getByText('https://qa.example/status')).toBeVisible()
  expect(service.getByText(/검사 중/)).toBeVisible()
  expect(service.queryByText('오래됨')).toBeNull()
  expect(service.getAllByRole('time').map(time => time.getAttribute('datetime'))).toEqual(
    [new Date(serviceChecked).toISOString(), new Date(serviceSucceeded).toISOString()],
  )
  expect(detail.getByText('검증실')).toBeVisible()
  fireEvent.click(detail.getByRole('button', { name: 'SSH 열기' }))
  expect(openSsh).toHaveBeenCalledWith(value.devices[0])
  const list = within(screen.getByRole('table', { name: '등록 장비' }))
  fireEvent.click(list.getByRole('button', { name: '대기 장비' }))
  const tcp = within(screen.getByRole('region', { name: '제품 서비스 검사 결과' }))
  expect(tcp.getByText('미확인')).toBeVisible()
  expect(tcp.getByText(/\[2001:db8::24\]:9000/)).toBeVisible()
  expect(tcp.queryByRole('time')).toBeNull()
})

it('places server observations and macro actions in separate panels for the selected device', async () => {
  setup()
  const detail = within(await screen.findByRole('region', {name:'장비 상세'}))
  const info = detail.getByRole('region', {name:'서버 정보'})
  const macros = detail.getByRole('region', {name:'장비 매크로'})
  expect(within(info).getByRole('heading', {name:device.name})).toBeVisible()
  expect(within(info).getByRole('region', {name:'SSH 검사 결과'})).toBeVisible()
  expect(within(macros).getByRole('button', {name:'검증 API 작업 경로 실행'})).toBeEnabled()
  expect(info).not.toContainElement(macros)
})
