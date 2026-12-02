import {fireEvent,screen,waitFor,within} from '@testing-library/react'
import {expect,it} from 'vitest'
import {device,setup,snapshot} from './devicerail-fixture'

it('replaces an imported missing attachment, keeps the choice on picker cancellation and saves a file-only macro', async () => {
  const value = snapshot()
  value.devices[0] = {...device,macros:[{...device.macros[0],commands:'',requiresStartup:true}]}
  const {api} = setup(value)
  fireEvent.click(await screen.findByRole('button',{name:'작업 경로 수정'}))
  const form = within(screen.getByRole('dialog',{name:'매크로 수정'}))
  api.pickStartup.mockResolvedValueOnce('fixture-setup.txt').mockResolvedValueOnce(null)
  fireEvent.click(form.getByRole('button',{name:'시작 파일 다시 선택'}))
  expect(await form.findByText('fixture-setup.txt')).toBeVisible()
  fireEvent.click(form.getByRole('button',{name:'파일 교체'}))
  await waitFor(() => expect(form.getByRole('button',{name:'파일 교체'})).toBeEnabled())
  expect(form.getByText('fixture-setup.txt')).toBeVisible()
  expect(form.getByLabelText('셸 명령')).not.toBeRequired()
  expect(form.queryByRole('combobox', {name:'시작 파일 전송 방식'})).toBeNull()
  expect(form.getByText('sleep 1')).toBeVisible()
  expect(form.getByText('sleep1')).toBeVisible()
  fireEvent.click(form.getByRole('button',{name:'저장'}))
  const editorId = api.pickStartup.mock.calls[0][2]
  await waitFor(() => expect(api.save).toHaveBeenCalledWith(
    value.devices[0], {macroId:'info',editorId}))
  expect(api.runMacro).not.toHaveBeenCalled()
})

it('removes a saved attachment on save and keeps the ordinary command body', async () => {
  const value = snapshot()
  value.devices[0] = {...device,macros:[{...device.macros[0],startup:{id:crypto.randomUUID(),name:'old.txt'}}]}
  const {api} = setup(value)
  fireEvent.click(await screen.findByRole('button',{name:'작업 경로 수정'}))
  const form = within(screen.getByRole('dialog',{name:'매크로 수정'}))
  expect(form.getByText('old.txt')).toBeVisible()
  fireEvent.click(form.getByRole('button',{name:'첨부 제거'}))
  expect(form.queryByText('old.txt')).toBeNull()
  expect(form.getByLabelText('셸 명령')).toBeRequired()
  fireEvent.click(form.getByRole('button',{name:'저장'}))
  await waitFor(() => expect(api.save).toHaveBeenCalledWith(device))
})
