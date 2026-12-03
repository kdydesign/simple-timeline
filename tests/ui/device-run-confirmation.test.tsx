import { afterEach, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/dom'
import userEvent from '@testing-library/user-event'
import page from '../../src/renderer/run-confirmation.html?raw'

const model = {
  targetName: 'QA-03', macroName: '작업 경로 확인', targetAddress: '192.0.2.18:22',
  commands: 'private command', attachmentName: 'private attachment',
}

async function openConfirmation(getModel: () => Promise<typeof model | null> = async () => model) {
  const decide = vi.fn()
  vi.stubGlobal('deviceRunConfirmation', { getModel, decide })
  document.body.innerHTML = new DOMParser().parseFromString(page, 'text/html').body.innerHTML
  vi.resetModules()
  await import('../../src/renderer/run-confirmation')
  return { decide, user: userEvent.setup() }
}

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

it('shows the bound target and macro, opens on Cancel and keeps keyboard focus inside the layer', async () => {
  const { user, decide } = await openConfirmation()
  const dialog = screen.getByRole('alertdialog', { name: '매크로 실행' })
  expect(dialog).toHaveTextContent('QA-03에서 ‘작업 경로 확인’ 매크로를 실행할까요?')
  expect(dialog).toHaveTextContent('192.0.2.18:22')
  expect(dialog).not.toHaveTextContent('private')
  const cancel = within(dialog).getByRole('button', { name: '취소' })
  const run = within(dialog).getByRole('button', { name: '실행' })
  expect(cancel).toHaveFocus()
  await user.click(dialog.parentElement!)
  expect(cancel).toHaveFocus()
  await user.tab({ shift: true })
  expect(run).toHaveFocus()
  await user.tab()
  expect(cancel).toHaveFocus()
  expect(decide).not.toHaveBeenCalled()
  await user.keyboard('{Escape}')
  expect(decide.mock.calls).toEqual([['cancel']])
})

it.each([['취소', 'cancel'], ['실행', 'run']])('sends the %s decision only once', async (label, decision) => {
  const { user, decide } = await openConfirmation()
  await user.dblClick(screen.getByRole('button', { name: label }))
  await user.keyboard('{Escape}')
  expect(decide.mock.calls).toEqual([[decision]])
})

it('keeps the panel closed if the request was cancelled before its model arrived', async () => {
  let deliver!: (value: typeof model) => void
  const pending = new Promise<typeof model>(resolve => { deliver = resolve })
  const { user, decide } = await openConfirmation(() => pending)
  await user.keyboard('{Escape}')
  deliver(model)
  await pending
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(decide.mock.calls).toEqual([['cancel']])
})

it('cancels if main has withdrawn the model', async () => {
  const { decide } = await openConfirmation(async () => null)
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(decide.mock.calls).toEqual([['cancel']])
})
