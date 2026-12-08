import {act, fireEvent, render, screen, waitFor, within} from '@testing-library/react'
import {afterEach, expect, it, vi} from 'vitest'
import type {FileRailApi, FileRailSide} from '../../src/shared/filerail'
import {TooltipProvider} from '../../src/renderer/components/ui/tooltip'
import HomeFileRail from '../../src/renderer/filerail/HomeFileRail'

HTMLDialogElement.prototype.showModal ??= function () { this.open = true }
HTMLDialogElement.prototype.close ??= function () { this.open = false }
afterEach(() => {vi.unstubAllGlobals()})

function setup() {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const profile = {id:'qa', name:'QA', username:'user', host:'qa.test', port:22}
  const api = {
    profiles:vi.fn(async () => [profile]), connect:vi.fn(async (_id:string, _profile:string, _pw:string) => {}),
    disconnect:vi.fn(async (_id:string) => {}), onDisconnected:vi.fn((_fn:(id:string) => void) => () => {}),
    saveProfile:vi.fn(), updateProfile:vi.fn(), onConflict:vi.fn(), onConflictClosed:vi.fn(), resolveConflict:vi.fn(),
    transfer:vi.fn(), paste:vi.fn(), copy:vi.fn(), dropFiles:vi.fn(async () => {}), remove:vi.fn(), rename:vi.fn(), create:vi.fn(),
    browse:vi.fn(async (_side:FileRailSide) => ({path:'/release', parent:'/', home:'/', root:'/',
      entries:[{kind:'file' as const, path:'/release/notes.txt', name:'notes.txt', size:4, modifiedAt:1}]})),
  } satisfies FileRailApi
  vi.stubGlobal('fileRail', api)
  const widget = (visible:boolean) => <TooltipProvider><HomeFileRail host={visible ? host : null}/></TooltipProvider>
  const view = render(widget(true))
  return {api, profile, show:(visible:boolean) => view.rerender(widget(visible))}
}
async function selectServer() {
  await screen.findByRole('option', {name:'QA'})
  fireEvent.change(screen.getByRole('combobox'), {target:{value:'qa'}})
}
function login(password:string) {
  const dialog = within(screen.getByRole('dialog', {name:'서버 연결'}))
  expect(dialog.getByLabelText('비밀번호')).toHaveValue('')
  fireEvent.change(dialog.getByLabelText('비밀번호'), {target:{value:password}})
  fireEvent.click(dialog.getByRole('button', {name:'연결'}))
}

it('keeps a Home upload and remote session alive while the widget is hidden', async () => {
  const {api,show} = setup()
  await selectServer()
  login('once')
  const row = await screen.findByRole('option', {name:/notes.txt/})
  expect(screen.queryByRole('button',{name:'업로드'})).toBeNull()
  expect(api.browse.mock.calls.every(([side]) => side.side === 'remote')).toBe(true)
  let finish!: () => void
  api.dropFiles.mockImplementationOnce(() => new Promise(resolve => {finish = resolve}))
  const file = new File(['data'], 'local.txt')
  fireEvent.drop(row, {dataTransfer:{files:[file],types:['Files']}})
  const id = api.connect.mock.calls[0][0]
  expect(api.dropFiles).toHaveBeenCalledWith({side:'remote',tabId:id,path:'/release'},[file])
  show(false)
  expect(screen.queryByRole('combobox')).toBeNull()
  expect(api.disconnect).not.toHaveBeenCalled()
  await act(async () => finish())
  show(true)
  expect(await screen.findByRole('option', {name:/notes.txt/})).toBeVisible()
  expect(api.connect).toHaveBeenCalledTimes(1)
  expect(api.browse).toHaveBeenLastCalledWith({side:'remote',tabId:id},{path:'/release'})
})

it('reconnects with the updated saved profile and a fresh password', async () => {
  const {api,profile,show} = setup()
  api.connect.mockRejectedValueOnce(new Error('Connection failed'))
  await selectServer()
  login('first')
  expect(await screen.findByRole('alert')).toHaveTextContent('Connection failed')
  show(false)
  api.profiles.mockResolvedValueOnce([{...profile,host:'new.test'}])
  show(true)
  await waitFor(() => expect(api.profiles).toHaveBeenCalledTimes(2))
  fireEvent.click(screen.getByRole('button',{name:'다시 연결'}))
  expect(screen.getByText('QA · user@new.test:22')).toBeVisible()
  login('second')
  await screen.findByRole('option',{name:/notes.txt/})
  expect(api.connect).toHaveBeenLastCalledWith(expect.any(String),'qa','second')
  const id = api.connect.mock.calls[1][0]
  act(() => api.onDisconnected.mock.calls[0][0](id))
  expect(screen.getByRole('alert')).toHaveTextContent('SFTP 연결이 끊어졌습니다.')
  expect(screen.queryByRole('listbox')).toBeNull()
})
