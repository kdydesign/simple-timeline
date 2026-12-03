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
  const pick = form.getByRole('button',{name:'시작 파일 가져오기'})
  expect(pick).toHaveAccessibleDescription(/다시 선택/)
  expect(form.getByText('선택한 파일 없음')).toBeVisible()
  const example = form.getByText(/# workrail-user:/)
  expect(example.textContent).toBe('# workrail-user: <아이디>\n# workrail-password: <비밀번호>\n키워드1\nsleep 2\n키워드2')
  fireEvent.click(pick)
  expect(await form.findByText('fixture-setup.txt')).toBeVisible()
  fireEvent.click(pick)
  await waitFor(() => expect(pick).toBeEnabled())
  expect(form.getByText('fixture-setup.txt')).toBeVisible()
  expect(form.getByLabelText('셸 명령')).not.toBeRequired()
  expect(form.queryByRole('combobox', {name:'시작 파일 전송 방식'})).toBeNull()
  expect(form.getByText('fixture-setup.txt')).toHaveAttribute('title','fixture-setup.txt')
  expect(form.getByText(/원본 파일을 수정했다면 다시 가져와/)).toBeVisible()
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
  fireEvent.click(form.getByRole('button',{name:'시작 파일 제거'}))
  expect(form.queryByText('old.txt')).toBeNull()
  expect(form.getByLabelText('셸 명령')).toBeRequired()
  fireEvent.click(form.getByRole('button',{name:'저장'}))
  await waitFor(() => expect(api.save).toHaveBeenCalledWith(device))
})
