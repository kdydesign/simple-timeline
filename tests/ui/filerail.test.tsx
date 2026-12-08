import {act, fireEvent, render, screen, waitFor, within} from '@testing-library/react'
import {afterEach, expect, it, vi} from 'vitest'
import FileRail from '../../src/renderer/filerail/FileRail'
import type {FileRailApi, FileRailSide, FileRailProfileInput, FileRailConflict} from '../../src/shared/filerail'

HTMLDialogElement.prototype.showModal ??= function () { this.open = true }
HTMLDialogElement.prototype.close ??= function () { this.open = false }
afterEach(() => vi.unstubAllGlobals())

function setup(missingStart = false, missingMetadata = false) {
  const profile = {id:'qa', name:'QA', host:'qa.test', port:22, username:'user'}
  const api = {
    profiles: vi.fn(async () => [profile]),
    saveProfile: vi.fn(async (input: FileRailProfileInput) => ({...input, id:'new'})),
    connect: vi.fn(async (_tabId:string, _profileId:string, _password:string) => {}), disconnect: vi.fn(async () => {}),
    browse: vi.fn(async (side: FileRailSide, target: {path:string} | {initial:true} | {home:true}) => {
      if (missingStart && 'initial' in target) throw new Error('Missing start folder')
      const home = side.side === 'local' ? '/local' : '/remote'
      const path = 'path' in target ? target.path : home
      return {path, parent:'/', home, root:'/', entries:[
        {path:path + '/docs', name:'docs', kind:'directory' as const, size:0, modifiedAt:0},
        {path:path + '/notes.txt', name:'notes.txt', kind:'file' as const, size:missingMetadata ? NaN : 42, modifiedAt:missingMetadata ? NaN : 0}
      ]}
    }),
    transfer: vi.fn(async () => {}), copy: vi.fn(async () => {}), paste: vi.fn(async () => {}), create: vi.fn(async () => {}),
    rename: vi.fn(async () => {}), remove: vi.fn(async () => {}),
    onDisconnected: vi.fn((_listen: (id:string) => void) => () => {}), onConflictClosed: vi.fn(() => () => {}),
    onConflict: vi.fn((_listen: (value: FileRailConflict) => void) => () => {}), resolveConflict: vi.fn(async () => {})
  } satisfies FileRailApi
  vi.stubGlobal('fileRail', api)
  render(<FileRail/>)
  return api
}
it('saves only profile fields and uses the supplied password for this connection', async () => {
  const api = setup()
  fireEvent.click(screen.getByRole('button',{name:'서버 추가'}))
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByLabelText('포트')).toHaveValue(22)
  expect(dialog.getByText('시작 폴더 지정').closest('details')).not.toHaveAttribute('open')
  for (const [field, value] of Object.entries({'서버 이름':'Device','호스트':'device.test','사용자 이름':'operator','비밀번호':'session-only'})) {
    fireEvent.change(dialog.getByLabelText(field, {exact:true}),{target:{value}})
  }
  fireEvent.click(dialog.getByRole('button',{name:'저장 후 연결'}))
  await waitFor(() => expect(api.connect).toHaveBeenCalledWith(expect.any(String),'new','session-only'))
  expect(api.saveProfile).toHaveBeenCalledWith({name:'Device',host:'device.test',username:'operator',port:22})
  expect(await screen.findByRole('tab',{name:'Device'})).toHaveAttribute('aria-selected','true')
  const left = within(screen.getByRole('region',{name:'내 컴퓨터'}))
  fireEvent.click(await left.findByRole('option',{name:/notes.txt/}))
  fireEvent.click(screen.getByRole('button',{name:'업로드'}))
  await waitFor(() => expect(api.transfer).toHaveBeenCalledWith({side:'local',path:'/local'},['notes.txt'],
    {side:'remote',tabId:expect.any(String),path:'/remote'}))
  expect(api.copy).not.toHaveBeenCalled()
})
it('copies the selected local file using the keyboard and confirms its full path before deletion', async () => {
  const api = setup()
  const entry = await screen.findByRole('option',{name:/notes.txt/})
  fireEvent.click(entry)
  fireEvent.keyDown(entry,{key:'c',ctrlKey:true})
  await waitFor(() => expect(api.copy).toHaveBeenCalledWith({side:'local',path:'/local'},['notes.txt']))
  fireEvent.keyDown(entry,{key:'Delete'})
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByText('/local/notes.txt')).toBeVisible()
  expect(api.remove).not.toHaveBeenCalled()
  fireEvent.click(dialog.getByRole('button',{name:'휴지통으로 이동'}))
  await waitFor(() => expect(api.remove).toHaveBeenCalledWith({side:'local',path:'/local'},'notes.txt',true))
})
it('targets the right-clicked row and offers paste on empty list space', async () => {
  const api = setup()
  const entry = await screen.findByRole('option',{name:/notes.txt/})
  fireEvent.contextMenu(entry)
  fireEvent.click(screen.getByRole('menuitem',{name:'이름 변경'}))
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByRole('textbox')).toHaveValue('notes.txt')
  fireEvent.click(dialog.getByRole('button',{name:'취소'}))
  fireEvent.contextMenu(screen.getByRole('listbox'))
  expect(screen.queryByRole('menuitem',{name:'삭제'})).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('menuitem',{name:'붙여넣기'}))
  await waitFor(() => expect(api.paste).toHaveBeenCalledWith({side:'local',path:'/local'}))
})

it('keeps the failed tab available and asks for a fresh password before reconnecting', async () => {
  const api = setup()
  api.connect.mockRejectedValueOnce(new Error('SFTP offline'))
  fireEvent.click(screen.getByRole('button',{name:'등록된 서버 선택'}))
  fireEvent.click(await screen.findByRole('button',{name:/QA.*user@qa.test/}))
  function login(password:string) {
    const dialog = within(screen.getByRole('dialog',{name:'서버 연결'}))
    expect(dialog.getByLabelText('비밀번호')).toHaveValue('')
    fireEvent.change(dialog.getByLabelText('비밀번호'),{target:{value:password}})
    fireEvent.click(dialog.getByRole('button',{name:'연결'}))
  }
  login('first')
  expect(await screen.findByText('SFTP offline')).toBeVisible()
  fireEvent.click(screen.getByRole('button',{name:'다시 연결'}))
  login('second')
  await screen.findByText('SFTP 연결됨 · QA')
  const tab = api.connect.mock.calls[0]
  expect(api.connect).toHaveBeenLastCalledWith(tab[0],'qa','second')
  expect(screen.getAllByRole('tab')).toHaveLength(1)
})
it('shows both conflict paths and restricts overwrite to compatible files', async () => {
  const api = setup()
  act(() => api.onConflict.mock.calls[0][0]({id:'conflict',name:'dist',destination:'/remote/dist',sourcePath:'/local/dist',canOverwrite:false}))
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByText('/remote/dist')).toBeVisible()
  expect(dialog.getByText('/local/dist')).toBeVisible()
  expect(dialog.queryByRole('button',{name:'덮어쓰기'})).not.toBeInTheDocument()
  fireEvent.click(dialog.getByRole('button',{name:'다른 이름으로 복사'}))
  fireEvent.change(dialog.getByLabelText('새 이름'),{target:{value:'dist-new'}})
  fireEvent.click(dialog.getByRole('button',{name:'복사'}))
  await waitFor(() => expect(api.resolveConflict).toHaveBeenCalledWith('conflict',{action:'rename',name:'dist-new'}))
})
it('opens the home directory after the configured starting folder disappears', async () => {
  const api = setup(true)
  expect(await screen.findByText('Missing start folder')).toBeVisible()
  const left = within(screen.getByRole('region',{name:'내 컴퓨터'}))
  fireEvent.click(left.getByRole('button',{name:'홈 폴더'}))
  expect(await left.findByRole('option',{name:/notes.txt/})).toBeVisible()
  expect(api.browse).toHaveBeenLastCalledWith({side:'local'},{home:true})
})

it('keeps files with unavailable timestamp and size selectable', async () => {
  setup(false,true)
  const file = await screen.findByRole('option',{name:/notes.txt/})
  expect(within(file).getAllByText('—')).toHaveLength(2)
  fireEvent.click(file)
  expect(screen.getByText('1개 선택 · —')).toBeVisible()
})
it('waits for the new destination listing before enabling an upload', async () => {
  const api = setup()
  fireEvent.click(screen.getByRole('button',{name:'등록된 서버 선택'}))
  fireEvent.click(await screen.findByRole('button',{name:/QA.*user@qa.test/}))
  fireEvent.change(screen.getByLabelText('비밀번호'),{target:{value:'password'}})
  fireEvent.click(screen.getByRole('button',{name:'연결'}))
  await screen.findByText('SFTP 연결됨 · QA')
  const right = within(screen.getByRole('region',{name:'QA'}))
  const folder = await right.findByRole('option',{name:/docs/})
  const listing = await api.browse.mock.results.at(-1)!.value
  let finish!: (result: typeof listing) => void
  api.browse.mockImplementationOnce(() => new Promise(resolve => {finish = resolve}))
  fireEvent.doubleClick(folder)
  const left = within(screen.getByRole('region',{name:'내 컴퓨터'}))
  fireEvent.click(left.getByRole('option',{name:/notes.txt/}))
  expect(screen.getByRole('button',{name:'업로드'})).toBeDisabled()
  finish({...listing,path:'/remote/docs',parent:'/remote',entries:[]})
  await waitFor(() => expect(screen.getByRole('button',{name:'업로드'})).toBeEnabled())
  fireEvent.click(screen.getByRole('button',{name:'업로드'}))
  await waitFor(() => expect(api.transfer).toHaveBeenCalledWith(expect.anything(),['notes.txt'],
    {side:'remote',path:'/remote/docs',tabId:expect.any(String)}))
})
