import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import { device, setup, snapshot } from './devicerail-fixture'

it('retains a same-name replacement through the discard prompt and releases it on discard', async () => {
  const user = userEvent.setup()
  const value = snapshot()
  value.devices[0] = {...device, macros:[{...device.macros[0], startup:{id:'saved-file', name:'setup.txt'}}]}
  const {api} = setup(value)
  const opener = await screen.findByRole('button', {name:'작업 경로 수정'})
  await user.click(opener)
  const form = within(screen.getByRole('dialog', {name:'매크로 수정'}))
  api.pickStartup.mockResolvedValueOnce('setup.txt')
  await user.click(form.getByRole('button', {name:'시작 파일 가져오기'}))
  await user.keyboard('{Escape}')
  await user.click(within(screen.getByRole('alertdialog')).getByRole('button', {name:'편집 계속'}))
  expect(form.getByText('setup.txt')).toBeVisible()
  expect(api.finishStartup).not.toHaveBeenCalled()

  await user.click(form.getByRole('button', {name:'매크로 수정 닫기'}))
  await user.click(within(screen.getByRole('alertdialog')).getByRole('button', {name:'변경사항 버리기'}))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(api.save).not.toHaveBeenCalled()
  expect(api.finishStartup).toHaveBeenCalledExactlyOnceWith(api.pickStartup.mock.calls[0][2])
  await waitFor(() => expect(opener).toHaveFocus())
})

it('closes a clean editor directly after cancelling the file picker', async () => {
  const user = userEvent.setup()
  const {api} = setup()
  await user.click(await screen.findByRole('button', {name:'작업 경로 수정'}))
  const form = within(screen.getByRole('dialog', {name:'매크로 수정'}))
  await user.click(form.getByRole('button', {name:'시작 파일 가져오기'}))
  expect(api.pickStartup).toHaveBeenCalledOnce()
  await user.click(form.getByRole('button', {name:'취소'}))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByRole('alertdialog')).toBeNull()
})
