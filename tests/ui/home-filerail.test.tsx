import {act, fireEvent, render, screen, waitFor, within} from '@testing-library/react'
import {afterEach, expect, it, vi} from 'vitest'
import type {FileRailApi, FileRailSide, FileRailTransferProgress} from '../../src/shared/filerail'
import {TooltipProvider} from '../../src/renderer/components/ui/tooltip'
import HomeFileRail from '../../src/renderer/filerail/HomeFileRail'

HTMLDialogElement.prototype.showModal ??= function () { this.open = true }
HTMLDialogElement.prototype.close ??= function () { this.open = false }
afterEach(() => {vi.unstubAllGlobals()})

function setup() {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const profile = {id:'qa', name:'QA', username:'user', host:'qa.test', port:22}
  const progressListeners = new Set<(event:FileRailTransferProgress | null) => void>()
  const api = {
    profiles:vi.fn(async () => [profile]), connect:vi.fn(async (_id:string, _profile:string, _pw:string) => {}),
    onTransferProgress:(listener:(event:FileRailTransferProgress | null) => void) => {
      progressListeners.add(listener)
      return () => {progressListeners.delete(listener)}
    },
    disconnect:vi.fn(async (_id:string) => {}), onDisconnected:vi.fn((_fn:(id:string) => void) => () => {}),
    saveProfile:vi.fn(), updateProfile:vi.fn(), deleteProfile:vi.fn(), onConflict:vi.fn(), onConflictClosed:vi.fn(), resolveConflict:vi.fn(),
    transfer:vi.fn(), paste:vi.fn(), copy:vi.fn(), dropFiles:vi.fn(async () => {}), remove:vi.fn(), rename:vi.fn(), create:vi.fn(),
    browse:vi.fn(async (_side:FileRailSide) => ({path:'/release', parent:'/', home:'/', root:'/',
      entries:[{kind:'file' as const, path:'/release/notes.txt', name:'notes.txt', size:4, modifiedAt:1}]})),
  } satisfies FileRailApi
  vi.stubGlobal('fileRail', api)
  const widget = (visible:boolean) => <TooltipProvider><HomeFileRail host={visible ? host : null}/></TooltipProvider>
  const view = render(widget(true))
  return {api, profile, emitProgress:(event:FileRailTransferProgress | null) => progressListeners.forEach(listener => listener(event)),
    show:(visible:boolean) => view.rerender(widget(visible))}
}
async function selectServer() {
  const picker = screen.getByRole('combobox', {name:'등록된 서버 선택'})
  await waitFor(() => expect(picker).toBeEnabled())
  fireEvent.keyDown(picker, {key:'ArrowDown'})
  const menu = screen.getByRole('listbox', {name:'등록된 서버 선택'})
  expect(picker.closest('.workrail-file-widget')).not.toContainElement(menu)
  fireEvent.click(within(menu).getByRole('option', {name:'QA'}))
}
function login(password:string) {
  const dialog = within(screen.getByRole('dialog', {name:'서버 연결'}))
  expect(dialog.getByLabelText('비밀번호')).toHaveValue('')
  fireEvent.change(dialog.getByLabelText('비밀번호'), {target:{value:password}})
  fireEvent.click(dialog.getByRole('button', {name:'연결'}))
}

it('keeps a Home upload and remote session alive while the widget is hidden', async () => {
  const {api,show,emitProgress} = setup()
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
  expect(api.dropFiles).toHaveBeenCalledWith({side:'remote',tabId:id,path:'/release'},[file],id)
  show(false)
  expect(screen.queryByRole('combobox')).toBeNull()
  expect(api.disconnect).not.toHaveBeenCalled()
  act(() => emitProgress({workspaceId:id, source:{side:'local'}, destination:{side:'remote',tabId:id},
    transferredBytes:2, totalBytes:4, phase:'transferring', name:'local.txt'}))
  show(true)
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50')
  show(false)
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
  expect(screen.getByLabelText('비밀번호')).toHaveAccessibleDescription(/QA.*user@new\.test:22/)
  login('second')
  await screen.findByRole('option',{name:/notes.txt/})
  expect(api.connect).toHaveBeenLastCalledWith(expect.any(String),'qa','second')
  const id = api.connect.mock.calls[1][0]
  act(() => api.onDisconnected.mock.calls[0][0](id))
  expect(screen.getByRole('alert')).toHaveTextContent('SFTP 연결이 끊어졌습니다.')
  expect(screen.queryByRole('listbox')).toBeNull()
})

it.each(['manual', 'remote'])('keeps the active name after profile deletion until a %s disconnect', async reason => {
  const {api,show} = setup()
  await selectServer()
  login('once')
  await screen.findByRole('option', {name:/notes.txt/})
  show(false)
  api.profiles.mockResolvedValue([])
  show(true)
  const select = screen.getByRole('combobox')
  await waitFor(() => expect(select).toBeDisabled())
  expect(select).toHaveTextContent('QA')
  expect(screen.getByRole('listbox')).toBeVisible()
  expect(api.disconnect).not.toHaveBeenCalled()
  if (reason === 'manual') fireEvent.click(screen.getByRole('button', {name:'연결 해제'}))
  else act(() => api.onDisconnected.mock.calls[0][0](api.connect.mock.calls[0][0]))
  await waitFor(() => expect(select).toHaveTextContent('등록된 서버가 없습니다.'))
  expect(screen.queryByRole('button', {name:'다시 연결'})).toBeNull()
})

it('pastes into the current folder from the tree and list, leaving other controls and Delete alone', async () => {
  const {api} = setup()
  await selectServer()
  const paste = {key:'v', ctrlKey:true}
  expect(fireEvent.keyDown(screen.getByLabelText('비밀번호'), paste)).toBe(true)
  login('once')
  const row = await screen.findByRole('option', {name:/notes.txt/})
  const destination = {side:'remote', tabId:api.connect.mock.calls[0][0], path:'/release'}
  expect(fireEvent.keyDown(screen.getByRole('combobox'), paste)).toBe(true)
  expect(api.paste).not.toHaveBeenCalled()
  api.paste.mockRejectedValueOnce(new Error('복사할 파일이나 폴더를 다시 선택하세요.'))
  fireEvent.keyDown(row, paste)
  expect(api.paste).toHaveBeenCalledWith(destination, destination.tabId)
  expect(await screen.findByRole('alert')).toHaveTextContent('복사할 파일이나 폴더를 다시 선택하세요.')
  const folder = within(screen.getByRole('navigation', {name:'폴더 트리'})).getByRole('button', {name:'release'})
  await act(async () => {fireEvent.keyDown(folder, {key:'v', metaKey:true})})
  expect(api.paste).toHaveBeenCalledTimes(2)
  expect(api.paste).toHaveBeenLastCalledWith(destination, destination.tabId)
  fireEvent.click(row)
  fireEvent.keyDown(row, {key:'Delete'})
  expect(screen.getByRole('dialog', {name:'서버에서 영구 삭제'})).toBeVisible()
})

it('disconnects only the Home session when the batch settles while hidden, skipping the final browse', async () => {
  const {api,show} = setup()
  await selectServer()
  login('once')
  const row = await screen.findByRole('option', {name:/notes.txt/})
  let failBatch!: (reason:Error) => void
  api.dropFiles.mockImplementationOnce(() => new Promise((_, reject) => {failBatch = reject}))
  const drop = {dataTransfer:{files:[new File(['a'], 'a'),new File(['b'], 'b')], types:['Files']}}
  fireEvent.drop(row, drop)
  const disconnect = screen.getByRole('button', {name:'연결 해제'})
  fireEvent.click(disconnect)
  expect(disconnect).toBeDisabled()
  expect(screen.getByRole('combobox')).toBeDisabled()
  fireEvent.drop(row, drop)
  fireEvent.keyDown(row, {key:'v', ctrlKey:true})
  expect(api.dropFiles).toHaveBeenCalledTimes(1)
  expect(api.paste).not.toHaveBeenCalled()
  show(false)
  expect(api.disconnect).not.toHaveBeenCalled()
  const browses = api.browse.mock.calls.length
  await act(async () => failBatch(new Error('transfer failed')))
  expect(api.browse).toHaveBeenCalledTimes(browses)
  expect(api.disconnect.mock.calls).toEqual([[api.connect.mock.calls[0][0]]])
  show(true)
  expect(screen.getByRole('region', {name:'FileRail 서버'})).toBeVisible()
  expect(screen.getByRole('combobox')).toHaveTextContent(/서버 선택|등록된 서버가 없습니다/)
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(screen.getByRole('alert')).toHaveTextContent('transfer failed')
})

it('disconnects immediately during a refresh after a completed batch', async () => {
  const {api} = setup()
  await selectServer()
  login('once')
  const row = await screen.findByRole('option', {name:/notes.txt/})
  const listing = await api.browse.mock.results[0].value
  let finishRefresh!: () => void
  api.browse.mockImplementationOnce(() => new Promise(resolve => {finishRefresh = () => resolve(listing)}))
  await act(async () => {fireEvent.keyDown(row, {key:'v', ctrlKey:true})})
  fireEvent.click(screen.getByRole('button', {name:'연결 해제'}))
  expect(api.disconnect.mock.calls).toEqual([[api.connect.mock.calls[0][0]]])
  await waitFor(() => expect(screen.getByRole('combobox')).toHaveTextContent(/서버 선택|등록된 서버가 없습니다/))
  expect(screen.getByRole('combobox')).toBeEnabled()
  await act(async () => finishRefresh())
  expect(screen.queryByRole('listbox')).toBeNull()
})

it('retains the Home session after a disconnect error and can reconnect after a successful retry', async () => {
  const {api} = setup()
  await selectServer()
  login('first')
  await screen.findByRole('option', {name:/notes.txt/})
  api.disconnect.mockRejectedValueOnce(new Error('close failed'))
  fireEvent.click(screen.getByRole('button', {name:'연결 해제'}))
  expect(await screen.findByRole('alert')).toHaveTextContent('close failed')
  fireEvent.click(screen.getByRole('button', {name:'연결 해제'}))
  await waitFor(() => expect(screen.getByRole('combobox')).toHaveTextContent(/서버 선택|등록된 서버가 없습니다/))
  expect(screen.queryByRole('listbox')).toBeNull()
  await selectServer()
  login('second')
  expect(await screen.findByRole('option', {name:/notes.txt/})).toBeVisible()
  expect(api.connect.mock.calls[1][0]).not.toBe(api.connect.mock.calls[0][0])
  expect(api.disconnect.mock.calls).toEqual([[api.connect.mock.calls[0][0]], [api.connect.mock.calls[0][0]]])
})

it('restores the pending deletion and its retry target when Home is shown again', async () => {
  const {api,show} = setup()
  await selectServer()
  login('once')
  const row = await screen.findByRole('option', {name:/notes.txt/})
  fireEvent.click(row)
  fireEvent.keyDown(row, {key:'Delete'})
  const dialog = () => within(screen.getByRole('dialog', {name:'서버에서 영구 삭제'}))
  let fail!: (error: Error) => void
  api.remove.mockImplementationOnce(() => new Promise((_resolve, reject) => {fail = reject}))
  fireEvent.click(dialog().getByRole('button', {name:'서버에서 영구 삭제'}))
  expect(dialog().getByRole('status')).toHaveTextContent('삭제 완료 0/1개')
  expect(dialog().getByRole('status')).toHaveTextContent('삭제 중 · notes.txt')
  show(false)
  show(true)
  expect(dialog().getByRole('progressbar')).toBeVisible()
  show(false)
  await act(async () => fail(new Error('permission denied')))
  show(true)
  expect(dialog().getByRole('alert')).toHaveTextContent('permission denied')
  expect(dialog().getByRole('status')).toHaveTextContent('삭제 완료 0/1개')
  const listing = await api.browse.mock.results[0].value
  await waitFor(() => expect(screen.getByRole('listbox')).toHaveAttribute('aria-busy','false'))
  let finishRefresh!: () => void
  api.browse.mockImplementationOnce(() => new Promise(resolve => {finishRefresh = () => resolve({...listing, entries:[]})}))
  await act(async () => fireEvent.click(dialog().getByRole('button', {name:'다시 시도'})))
  expect(dialog().getByRole('status')).toHaveTextContent('삭제 완료 1/1개')
  expect(dialog().queryByRole('progressbar')).toBeNull()
  await act(async () => finishRefresh())
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByRole('option', {name:/notes.txt/})).toBeNull()
})
