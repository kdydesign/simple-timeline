import { useState } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import type { RailDevice } from '../../src/shared/device-rail'
import { DeviceEditor, MacroEditor } from '../../src/renderer/devicerail/DeviceEditors'

const device: RailDevice = {
  id: 'qa', name: 'QA-03', host: '2001:db8::3', port: 2222, location: '3층 서버실',
  description: '검증 장비', favorite: true, alertsEnabled: true,
  service: { kind: 'http', url: 'https://qa.example/status' },
  macros: [{ id: 'clock', name: '시간 확인', commands: 'date' }],
}

function DeviceLauncher({ savedDevice, save }: { savedDevice?: RailDevice; save: (value: RailDevice) => Promise<void> }) {
  const [open, setOpen] = useState(false)
  return <>
    <button onClick={() => setOpen(true)}>열기</button>
    {open && <DeviceEditor device={savedDevice} save={save} close={() => setOpen(false)}/>}
  </>
}

it('keeps registration focus and the draft on backdrop clicks, then returns focus to the opener on Escape', async () => {
  const user = userEvent.setup()
  const save = vi.fn()
  render(<DeviceLauncher save={save}/>)
  const opener = screen.getByRole('button', { name: '열기' })
  await user.click(opener)
  const form = screen.getByRole('dialog', { name: '장비 등록' })
  const name = within(form).getByLabelText('장비 이름')
  expect(name).toHaveFocus()
  await user.type(name, '등록 초안')
  await user.click(document.querySelector<HTMLElement>('.workrail-dialog-overlay')!)
  expect(form).toBeVisible()
  expect(name).toHaveValue('등록 초안')
  expect(name).toHaveFocus()
  await user.tab()
  expect(within(form).getByLabelText('SSH 주소')).toHaveFocus()
  await user.keyboard('{Escape}')
  await waitFor(() => expect(opener).toHaveFocus())
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(save).not.toHaveBeenCalled()
})

it('limits backdrop protection to registration', async () => {
  const user = userEvent.setup()
  const save = vi.fn()
  render(<DeviceLauncher savedDevice={device} save={save}/>)
  const opener = screen.getByRole('button', { name: '열기' })
  await user.click(opener)
  expect(screen.getByRole('dialog', { name: '장비 수정' })).toBeVisible()
  await user.click(document.querySelector<HTMLElement>('.workrail-dialog-overlay')!)
  await waitFor(() => expect(opener).toHaveFocus())
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(save).not.toHaveBeenCalled()
})

it('closes the service options before the dialog and saves the selected check independently of the SSH port', async () => {
  const user = userEvent.setup()
  const save = vi.fn().mockResolvedValue(undefined)
  render(<DeviceLauncher save={save}/>)
  await user.click(screen.getByRole('button', { name: '열기' }))
  const form = within(screen.getByRole('dialog', { name: '장비 등록' }))
  await user.click(form.getByRole('button', {name: '서비스 추가'}))
  await user.type(form.getByLabelText('서비스 이름'), 'API')
  const trigger = form.getByRole('combobox', { name: '검사 방식' })
  trigger.focus()
  await user.keyboard('{ArrowDown}')
  expect(screen.getByRole('listbox', { name: '검사 방식' })).toBeVisible()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('listbox')).toBeNull()
  await waitFor(() => expect(trigger).toHaveFocus())
  await user.click(trigger)
  await user.click(screen.getByRole('option', { name: 'HTTP(S) 상태 URL' }))
  expect(form.getByLabelText('상태 URL')).toBeRequired()
  await waitFor(() => expect(trigger).toHaveFocus())
  await user.keyboard('{ArrowDown}{End}{Enter}')
  expect(form.queryByLabelText('상태 URL')).toBeNull()
  expect(form.queryByLabelText('위치')).toBeNull()
  await user.type(form.getByLabelText('제품 포트'), '8443')
  await user.type(form.getByLabelText('장비 이름'), '새 서버')
  await user.type(form.getByLabelText('SSH 주소'), 'new.example')
  await user.click(form.getByRole('button', { name: '저장' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(save).toHaveBeenCalledWith(expect.objectContaining({
    port: 22, services: [expect.objectContaining({name: 'API', check: { kind: 'tcp', port: 8443 }, alertsEnabled: false})], location: '', alertsEnabled: false, favorite: false,
  }))
})

it('discards a cancelled favorite switch change and preserves hidden settings when only the name is edited', async () => {
  const user = userEvent.setup()
  const save = vi.fn().mockResolvedValue(undefined)
  render(<DeviceLauncher savedDevice={device} save={save}/>)
  const opener = screen.getByRole('button', { name: '열기' })
  await user.click(opener)
  const favorite = screen.getByRole('switch', { name: '즐겨찾기' })
  const star = favorite.closest('label')!.querySelector('svg')
  expect(favorite).toBeChecked()
  expect(star).toHaveAttribute('fill', 'var(--workrail-favorite)')
  favorite.focus()
  await user.keyboard('[Space]')
  expect(favorite).not.toBeChecked()
  expect(star).toHaveAttribute('fill', 'none')
  expect(screen.getByRole('switch', { name: 'SSH 이상 알림' })).toBeChecked()
  await user.click(screen.getByRole('button', { name: '취소' }))
  expect(save).not.toHaveBeenCalled()
  await user.click(opener)
  expect(screen.getByRole('switch', { name: '즐겨찾기' })).toBeChecked()
  expect(screen.queryByLabelText('위치')).toBeNull()
  const name = screen.getByLabelText('장비 이름')
  await user.clear(name)
  await user.type(name, 'QA-04')
  await user.click(screen.getByRole('button', { name: '저장' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(save).toHaveBeenCalledWith({ ...device, name: 'QA-04', service: {kind:'none'}, services: [expect.objectContaining({id:'legacy', name:'제품 서비스', check:device.service})] })
})

it.each([
  { title: '매크로 추가', host: 'qa.example', address: 'qa.example:2222', macro: undefined },
  { title: '매크로 수정', host: '2001:db8::3', address: '[2001:db8::3]:2222', macro: device.macros[0] },
])('shows the server and its SSH port before editing in $title and supports the close button', async ({ title, host, address, macro }) => {
  const user = userEvent.setup()
  const save = vi.fn(), close = vi.fn()
  render(<MacroEditor device={{ ...device, host }} macro={macro} save={save} close={close}/>)
  const form = within(screen.getByRole('dialog', { name: title }))
  const target = within(form.getByRole('region', { name: '대상 서버' }))
  expect(target.getByText('QA-03')).toBeVisible()
  expect(target.getByText(address)).toBeVisible()
  expect(form.getByLabelText('매크로 이름')).toHaveFocus()
  expect(form.getByLabelText('매크로 이름')).toHaveValue(macro?.name ?? '')
  expect(form.getByLabelText('셸 명령')).toHaveValue(macro?.commands ?? '')
  await user.click(form.getByRole('button', { name: title + ' 닫기' }))
  expect(close).toHaveBeenCalledOnce()
  expect(save).not.toHaveBeenCalled()
})

it('keeps a pending macro save open and retains the edited commands for retry after an error', async () => {
  const user = userEvent.setup()
  let rejectSave!: (reason: Error) => void
  const save = vi.fn<(value: RailDevice) => Promise<void>>()
    .mockImplementationOnce(() => new Promise((_, reject) => { rejectSave = reject }))
    .mockResolvedValue(undefined)
  const close = vi.fn()
  render(<MacroEditor device={device} macro={device.macros[0]} save={save} close={close}/>)
  const dialog = screen.getByRole('dialog', { name: '매크로 수정' })
  const form = within(dialog)
  const commands = form.getByLabelText('셸 명령')
  await user.clear(commands)
  await user.type(commands, 'date -u\npwd')
  await user.click(form.getByRole('button', { name: '저장' }))
  expect(form.getByRole('button', { name: '매크로 수정 닫기' })).toBeDisabled()
  expect(form.getByRole('button', { name: '취소' })).toBeDisabled()
  expect(commands).toBeDisabled()
  await user.keyboard('{Escape}')
  fireEvent.submit(dialog.querySelector('form')!)
  expect(save).toHaveBeenCalledTimes(1)
  expect(close).not.toHaveBeenCalled()
  await act(async () => rejectSave(new Error('저장 공간 부족')))
  const error = form.getByRole('alert')
  expect(error).toHaveTextContent('저장 공간 부족')
  expect(dialog.querySelector('.device-dialog-body')).not.toContainElement(error)
  expect(commands).toHaveValue('date -u\npwd')
  await user.click(form.getByRole('button', { name: '저장' }))
  await waitFor(() => expect(close).toHaveBeenCalledOnce())
  expect(save).toHaveBeenLastCalledWith({
    ...device, macros: [{ id: 'clock', name: '시간 확인', commands: 'date -u\npwd' }],
  })
})

it('marks each invalid device field, focuses the first, and preserves unrelated input', async () => {
  const user = userEvent.setup()
  const save = vi.fn()
  render(<DeviceEditor device={device} save={save} close={vi.fn()}/>)
  const name = screen.getByLabelText('장비 이름'), host = screen.getByLabelText('SSH 주소')
  const url = screen.getByLabelText('상태 URL')
  await user.clear(name)
  await user.clear(host)
  await user.type(host, 'ssh://not-a-host')
  await user.clear(url)
  await user.type(url, 'ftp://example.test')
  await user.click(screen.getByRole('button', {name:'저장'}))
  expect(name).toHaveFocus()
  expect(name).toHaveAttribute('aria-invalid','true')
  expect(host).toHaveAccessibleDescription(/호스트/)
  expect(url).toHaveAccessibleDescription(/HTTP\(S\)/)
  expect(save).not.toHaveBeenCalled()
  await user.type(name,'점검 서버')
  expect(name).not.toHaveAttribute('aria-invalid','true')
  expect(host).toHaveValue('ssh://not-a-host')
})

it.each([undefined, device.macros[0]])('keeps a macro draft through backdrop gestures and guard cancellation', async macro => {
  const user = userEvent.setup()
  const close = vi.fn()
  render(<MacroEditor device={device} macro={macro} save={vi.fn()} close={close}/>)
  const form = within(screen.getByRole('dialog'))
  const commands = form.getByLabelText('셸 명령')
  await user.type(commands, 'echo draft')
  const backdrop = document.querySelector<HTMLElement>('.workrail-dialog-overlay')!
  await user.pointer([{keys:'[MouseLeft>]', target:commands}, {target:backdrop}, {keys:'[/MouseLeft]'}])
  await user.click(backdrop)
  expect(close).not.toHaveBeenCalled()
  expect(screen.queryByRole('alertdialog')).toBeNull()

  commands.focus()
  await user.keyboard('{Escape}')
  let guard = within(screen.getByRole('alertdialog', {name:'변경사항을 버릴까요?'}))
  expect(guard.getByRole('button', {name:'편집 계속'})).toHaveFocus()
  await user.keyboard('{Escape}')
  await waitFor(() => expect(commands).toHaveFocus())
  expect(commands).toHaveValue((macro?.commands ?? '') + 'echo draft')
  await user.click(form.getByRole('button', {name:'취소'}))
  guard = within(screen.getByRole('alertdialog'))
  await user.click(guard.getByRole('button', {name:'편집 계속'}))
  expect(close).not.toHaveBeenCalled()

  fireEvent.change(form.getByLabelText('매크로 이름'), {target:{value:'수정'}})
  fireEvent.change(commands, {target:{value:macro?.commands ?? ''}})
  fireEvent.change(form.getByLabelText('매크로 이름'), {target:{value:macro?.name ?? ''}})
  await user.click(form.getByRole('button', {name:'취소'}))
  expect(close).toHaveBeenCalledOnce()
  expect(screen.queryByRole('alertdialog')).toBeNull()
})

it('validates named service rows, preserves identity and order, and saves independent alerts', async () => {
  const user = userEvent.setup()
  const save = vi.fn().mockResolvedValue(undefined)
  render(<DeviceEditor device={device} save={save} close={vi.fn()}/>)
  const form = within(screen.getByRole('dialog'))
  const first = within(form.getByRole('group', {name:'서비스 1'}))
  await user.clear(first.getByLabelText('서비스 이름'))
  await user.type(first.getByLabelText('서비스 이름'), 'API')
  await user.click(form.getByRole('button', {name:'서비스 추가'}))
  const second = within(form.getByRole('group', {name:'서비스 2'}))
  await user.click(form.getByRole('button', {name:'저장'}))
  expect(second.getByLabelText('서비스 이름')).toHaveFocus()
  expect(second.getByLabelText('서비스 이름')).toHaveAccessibleDescription(/이름을 입력/)
  await user.type(second.getByLabelText('서비스 이름'), ' API ')
  await user.type(second.getByLabelText('제품 포트'), '65536')
  await user.click(form.getByRole('button', {name:'저장'}))
  expect(second.getByLabelText('서비스 이름')).toHaveAccessibleDescription(/같은 이름/)
  expect(second.getByLabelText('제품 포트')).toHaveAccessibleDescription(/65535/)
  expect(save).not.toHaveBeenCalled()
  await user.clear(second.getByLabelText('서비스 이름'))
  await user.type(second.getByLabelText('서비스 이름'), '작업 큐')
  await user.clear(second.getByLabelText('제품 포트'))
  await user.type(second.getByLabelText('제품 포트'), '5001')
  await user.click(form.getByRole('button', {name:'서비스 추가'}))
  await user.click(form.getByRole('button', {name:'서비스 3 제거'}))
  await user.click(form.getByRole('button', {name:'저장'}))
  expect(save).toHaveBeenCalledWith(expect.objectContaining({alertsEnabled:true, services:[
    {id:'legacy', name:'API', check:device.service, alertsEnabled:true},
    {id:expect.any(String), name:'작업 큐', check:{kind:'tcp',port:5001}, alertsEnabled:false},
  ]}))
})
