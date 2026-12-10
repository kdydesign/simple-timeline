import {act, fireEvent, render, screen, waitFor, within} from '@testing-library/react'
import {afterEach, expect, it, vi} from 'vitest'
import FileRail from '../../src/renderer/filerail/FileRail'
import type {FileRailApi, FileRailSide, FileRailProfileInput, FileRailConflict} from '../../src/shared/filerail'

HTMLDialogElement.prototype.showModal ??= function () { this.open = true }
HTMLDialogElement.prototype.close ??= function () { this.open = false }
afterEach(() => vi.unstubAllGlobals())

function openServerList() {
  fireEvent.click(screen.getByRole('tab',{name:'서버 목록'}))
}

function setup(missingStart = false, missingMetadata = false, emptyProfiles = false, host = 'qa.test') {
  const profile = {id:'qa', name:'QA', host, port:22, username:'user', localStart:'/qa-local', remoteStart:'/qa-remote'}
  const api = {
    profiles: vi.fn(async () => emptyProfiles ? [] : [profile]),
    saveProfile: vi.fn(async (input: FileRailProfileInput) => ({...input, id:'new'})),
    updateProfile: vi.fn(async (id:string, input:FileRailProfileInput) => ({...input, id})),
    deleteProfile: vi.fn(async (_id:string) => {}),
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
    dropFiles: vi.fn(async () => {}),
    onTransferProgress: vi.fn(() => () => {}),
    onDisconnected: vi.fn((_listen: (id:string) => void) => () => {}), onConflictClosed: vi.fn(() => () => {}),
    onConflict: vi.fn((_listen: (value: FileRailConflict) => void) => () => {}), resolveConflict: vi.fn(async () => {})
  } satisfies FileRailApi
  vi.stubGlobal('fileRail', api)
  render(<FileRail/>)
  return api
}
it('saves only profile fields and uses the supplied password for this connection', async () => {
  const api = setup()
  await screen.findByText('qa.test:22')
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
    {side:'remote',tabId:expect.any(String),path:'/remote'},expect.any(String)))
  expect(api.copy).not.toHaveBeenCalled()
})
it('opens registration from the empty server pane and lists the saved server without connecting', async () => {
  const api = setup(false, false, true)
  const right = within(screen.getByRole('region',{name:'서버'}))
  expect(await right.findByText('등록된 서버가 없습니다.')).toBeVisible()
  expect(screen.getAllByRole('button',{name:'서버 추가'})).toHaveLength(2)
  const add = right.getByRole('button',{name:'서버 추가'})
  add.focus()
  fireEvent.click(add)
  const dialog = within(screen.getByRole('dialog',{name:'서버 추가'}))
  for (const [field, value] of Object.entries({'서버 이름':'New','호스트':'::1','사용자 이름':'operator'})) {
    fireEvent.change(dialog.getByLabelText(field,{exact:true}), {target:{value}})
  }
  fireEvent.click(dialog.getByRole('button',{name:'저장'}))
  expect(await right.findByText('[::1]:22')).toBeVisible()
  expect(right.getByText('New')).toBeVisible()
  expect(right.getByRole('button',{name:'연결'})).toHaveFocus()
  expect(screen.queryByRole('menu')).toBeNull()
  expect(api.connect).not.toHaveBeenCalled()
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
  await waitFor(() => expect(api.paste).toHaveBeenCalledWith({side:'local',path:'/local'},'local'))
})

it('keeps the failed tab available and asks for a fresh password before reconnecting', async () => {
  const api = setup(false, false, false, '2001:db8::2')
  api.connect.mockRejectedValueOnce(new Error('SFTP offline'))
  const right = within(screen.getByRole('region',{name:'서버'}))
  const row = within(await right.findByRole('listitem'))
  expect(row.getByText('QA')).toBeVisible()
  expect(row.getByText('[2001:db8::2]:22')).toBeVisible()
  fireEvent.click(row.getByRole('button',{name:'연결'}))
  function login(password:string) {
    const dialog = within(screen.getByRole('dialog',{name:'서버 연결'}))
    expect(dialog.getByLabelText('비밀번호')).toHaveAccessibleDescription('QA user@[2001:db8::2]:22')
    expect(dialog.getByLabelText('비밀번호')).toHaveValue('')
    fireEvent.change(dialog.getByLabelText('비밀번호'),{target:{value:password}})
    fireEvent.click(dialog.getByRole('button',{name:'연결'}))
  }
  login('first')
  expect(await screen.findByText('SFTP offline')).toBeVisible()
  expect(screen.getByText('user@[2001:db8::2]:22')).toBeVisible()
  fireEvent.click(screen.getByRole('button',{name:'다시 연결'}))
  login('second')
  await screen.findByText('SFTP 연결됨 · QA')
  const tab = api.connect.mock.calls[0]
  expect(api.connect).toHaveBeenLastCalledWith(tab[0],'qa','second')
  expect(screen.getAllByRole('tab')).toHaveLength(2)
})
it('shows both conflict paths and restricts overwrite to compatible files', async () => {
  const api = setup()
  act(() => api.onConflict.mock.calls[0][0]({id:'conflict',name:'dist',sourceSide:'local',destinationSide:'remote',
    destination:'/remote/dist',sourcePath:'/local/dist',canOverwrite:false}))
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
  fireEvent.click(await screen.findByRole('button',{name:'연결'}))
  fireEvent.change(screen.getByLabelText('비밀번호'),{target:{value:'password'}})
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'연결'}))
  await screen.findByText('SFTP 연결됨 · QA')
  const right = within(screen.getByRole('region',{name:'QA'}))
  const folder = await right.findByRole('option',{name:/docs/})
  const listing: Awaited<ReturnType<typeof api.browse>> = await api.browse.mock.results.at(-1)!.value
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
    {side:'remote',path:'/remote/docs',tabId:expect.any(String)},expect.any(String)))
})

function dragData() {
  const values = new Map<string,string>()
  return {
    get types() { return [...values.keys()] },
    setData: (type:string, value:string) => values.set(type,value),
    getData: (type:string) => values.get(type) ?? ''
  }
}

async function connectedPanes() {
  const api = setup()
  fireEvent.click(await screen.findByRole('button',{name:'연결'}))
  fireEvent.change(screen.getByLabelText('비밀번호'),{target:{value:'session-password'}})
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'연결'}))
  const local = within(await screen.findByRole('region',{name:'내 컴퓨터'}))
  const remote = within(await screen.findByRole('region',{name:'QA'}))
  await remote.findByRole('option',{name:/notes.txt/})
  return {api,local,remote}
}

it('pins the dragged selection and the folder under the drop until upload is confirmed', async () => {
  const {api,local,remote} = await connectedPanes()
  const folder = local.getByRole('option',{name:/docs/})
  const file = local.getByRole('option',{name:/notes.txt/})
  fireEvent.click(folder)
  fireEvent.click(file,{ctrlKey:true})
  const dataTransfer = dragData()
  fireEvent.dragStart(file,{dataTransfer})
  fireEvent.click(file)
  fireEvent.dragOver(remote.getByRole('listbox'),{dataTransfer})
  fireEvent.drop(remote.getByRole('option',{name:/docs/}),{dataTransfer})
  const dialog = within(screen.getByRole('dialog',{name:'업로드 확인'}))
  for (const text of ['2개 항목','/local/docs','/local/notes.txt','/remote/docs']) expect(dialog.getByText(text)).toBeVisible()
  expect(api.transfer).not.toHaveBeenCalled()
  fireEvent.click(dialog.getByRole('button',{name:'업로드'}))
  await waitFor(() => expect(api.transfer).toHaveBeenCalledExactlyOnceWith({side:'local',path:'/local'},['docs','notes.txt'],
    {side:'remote',tabId:expect.any(String),path:'/remote/docs'},expect.any(String)))
  expect(api.copy).not.toHaveBeenCalled()
})

it('uses the current folder on a blank-space download and dismisses a canceled drop without transferring', async () => {
  const {api,local,remote} = await connectedPanes()
  const dataTransfer = dragData()
  const file = remote.getByRole('option',{name:/notes.txt/})
  function download() {
    fireEvent.dragStart(file,{dataTransfer})
    fireEvent.dragOver(local.getByRole('option',{name:/docs/}),{dataTransfer})
    fireEvent.drop(local.getByRole('listbox'),{dataTransfer})
    return within(screen.getByRole('dialog',{name:'다운로드 확인'}))
  }
  const first = download()
  expect(first.getByText('/local')).toBeVisible()
  fireEvent.click(first.getByRole('button',{name:'취소'}))
  expect(api.transfer).not.toHaveBeenCalled()
  fireEvent.click(download().getByRole('button',{name:'다운로드'}))
  await waitFor(() => expect(api.transfer).toHaveBeenCalledExactlyOnceWith(
    {side:'remote',tabId:expect.any(String),path:'/remote'},['notes.txt'],{side:'local',path:'/local'},expect.any(String)))
})

it('ignores OS payloads, same-side drops and stale transfers after dragend', async () => {
  const {api,local,remote} = await connectedPanes()
  const dataTransfer = dragData()
  dataTransfer.setData('text/uri-list','file:///tmp/foreign')
  const file = local.getByRole('option',{name:/notes.txt/})
  const target = remote.getByRole('listbox')
  fireEvent.drop(target,{dataTransfer})
  fireEvent.dragStart(file,{dataTransfer})
  fireEvent.drop(local.getByRole('listbox'),{dataTransfer})
  fireEvent.dragStart(file,{dataTransfer})
  fireEvent.drop(remote.getByRole('option',{name:/notes.txt/}),{dataTransfer})
  fireEvent.dragStart(file,{dataTransfer})
  fireEvent.dragEnd(file,{dataTransfer})
  fireEvent.drop(target,{dataTransfer})
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(api.transfer).not.toHaveBeenCalled()
  expect(api.paste).not.toHaveBeenCalled()
})

it('edits saved connection settings without interrupting the open tab and uses them for the next login', async () => {
  const api = setup()
  fireEvent.click(await screen.findByRole('button',{name:'연결'}))
  fireEvent.change(screen.getByLabelText('비밀번호'),{target:{value:'first'}})
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'연결'}))
  await screen.findByText('SFTP 연결됨 · QA')
  expect(screen.getByRole('tab',{name:'QA'})).toHaveFocus()
  openServerList()
  fireEvent.click(await screen.findByRole('button',{name:'QA 수정'}))
  const form = within(screen.getByRole('dialog',{name:'서버 수정'}))
  const fields = {'서버 이름':'QA','호스트':'qa.test','포트':22,'사용자 이름':'user','내 컴퓨터 시작 폴더':'/qa-local','서버 시작 폴더':'/qa-remote'}
  for (const [name,value] of Object.entries(fields)) expect(form.getByLabelText(name,{exact:true})).toHaveValue(value)
  expect(form.queryByLabelText('비밀번호')).toBeNull()
  for (const [name,value] of Object.entries({'서버 이름':'Staging','호스트':'stage.test','포트':'2222','사용자 이름':'operator','내 컴퓨터 시작 폴더':'','서버 시작 폴더':'/next'})) {
    fireEvent.change(form.getByLabelText(name,{exact:true}),{target:{value}})
  }
  fireEvent.click(form.getByRole('button',{name:'저장'}))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(api.updateProfile).toHaveBeenCalledExactlyOnceWith('qa', {
    name:'Staging', host:'stage.test', port:2222, username:'operator', remoteStart:'/next',
  })
  expect(api.disconnect).not.toHaveBeenCalled()
  expect(api.connect).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('tab',{name:'서버 목록'})).toHaveAttribute('aria-selected','true')
  expect(screen.getByRole('button',{name:'Staging 수정'})).toBeVisible()
  expect(screen.getByText('stage.test:2222')).toBeVisible()
  fireEvent.click(screen.getByRole('tab',{name:'Staging'}))
  const id = api.connect.mock.calls[0][0]
  act(() => api.onDisconnected.mock.calls[0][0](id))
  fireEvent.click(screen.getByRole('button',{name:'다시 연결'}))
  const login = within(screen.getByRole('dialog',{name:'서버 연결'}))
  expect(login.getByLabelText('비밀번호')).toHaveAccessibleDescription('Staging operator@stage.test:2222')
  expect(login.getByLabelText('비밀번호')).toHaveValue('')
  fireEvent.change(login.getByLabelText('비밀번호'),{target:{value:'second'}})
  fireEvent.click(login.getByRole('button',{name:'연결'}))
  await screen.findByText('SFTP 연결됨 · Staging')
  expect(api.connect).toHaveBeenLastCalledWith(id,'qa','second')
  expect(screen.getAllByRole('tab')).toHaveLength(2)
})

it('switches only the right pane through the tab keyboard controls during an upload', async () => {
  const {api,local,remote} = await connectedPanes()
  const serverTab = screen.getByRole('tab',{name:'QA'})
  const listTab = screen.getByRole('tab',{name:'서버 목록'})
  fireEvent.doubleClick(local.getByRole('option',{name:/docs/}))
  await local.findByDisplayValue('/local/docs')
  fireEvent.click(local.getByRole('option',{name:/notes.txt/}))
  let finish!: () => void
  api.transfer.mockImplementationOnce(() => new Promise<void>(resolve => {finish = resolve}))
  fireEvent.click(screen.getByRole('button',{name:'업로드'}))
  fireEvent.keyDown(serverTab,{key:'Home'})
  expect(listTab).toHaveFocus()
  expect(screen.getByRole('tabpanel',{name:'서버 목록'})).toBeVisible()
  expect(local.getByDisplayValue('/local/docs')).toBeVisible()
  expect(local.getByRole('option',{name:/notes.txt/})).toHaveAttribute('aria-selected','true')
  expect(screen.queryByRole('region',{name:'QA'})).toBeNull()
  await act(async () => {finish()})
  await waitFor(() => expect(screen.queryByText('작업 중…')).toBeNull())
  expect(screen.getByRole('button',{name:'업로드'})).toBeDisabled()
  fireEvent.keyDown(listTab,{key:'ArrowRight'})
  expect(serverTab).toHaveFocus()
  expect(remote.getByRole('option',{name:/notes.txt/})).toBeVisible()
  expect(api.connect).toHaveBeenCalledTimes(1)
  expect(api.disconnect).not.toHaveBeenCalled()
  expect(api.transfer).toHaveBeenCalledTimes(1)
})

it('confirms the saved server, preserves a failed deletion and removes only its registration on retry', async () => {
  const {api} = await connectedPanes()
  openServerList()
  const remove = screen.getByRole('button',{name:'QA 삭제'})
  remove.focus()
  fireEvent.click(remove)
  const confirm = () => within(screen.getByRole('dialog',{name:'서버 삭제'}))
  expect(confirm().getByText('QA')).toBeVisible()
  expect(confirm().getByText('user@qa.test:22')).toBeVisible()
  fireEvent.click(confirm().getByRole('button',{name:'취소'}))
  expect(remove).toHaveFocus()
  expect(api.deleteProfile).not.toHaveBeenCalled()
  api.deleteProfile.mockRejectedValueOnce(new Error('Storage busy'))
  fireEvent.click(remove)
  fireEvent.click(confirm().getByRole('button',{name:'삭제'}))
  expect(await confirm().findByRole('alert')).toHaveTextContent('Storage busy')
  expect(remove).toBeInTheDocument()
  let finish!: () => void
  api.deleteProfile.mockImplementationOnce(() => new Promise<void>(resolve => {finish = resolve}))
  fireEvent.click(confirm().getByRole('button',{name:'삭제'}))
  expect(confirm().getByRole('button',{name:'삭제'})).toBeDisabled()
  expect(remove).toBeInTheDocument()
  await act(async () => {finish()})
  const list = within(screen.getByRole('region',{name:'서버'}))
  expect(await list.findByText('등록된 서버가 없습니다.')).toBeVisible()
  expect(list.getByRole('button',{name:'서버 추가'})).toHaveFocus()
  expect(api.deleteProfile).toHaveBeenLastCalledWith('qa')
  fireEvent.click(screen.getByRole('tab',{name:'QA'}))
  expect(screen.getByRole('region',{name:'QA'})).toBeVisible()
  expect(screen.getByText('SFTP 연결됨 · QA')).toBeVisible()
  expect(api.disconnect).not.toHaveBeenCalled()
  const tabId = api.connect.mock.calls[0][0]
  act(() => api.onDisconnected.mock.calls[0][0](tabId))
  expect(screen.queryByRole('button',{name:'다시 연결'})).toBeNull()
  expect(screen.getByText('서버가 목록에서 삭제되었습니다.')).toBeVisible()
})

it('counts only confirmed remote deletions and retries from the failed item', async () => {
  const {api,remote} = await connectedPanes()
  const folder = remote.getByRole('option', {name:/docs/})
  fireEvent.click(folder)
  fireEvent.click(remote.getByRole('option', {name:/notes.txt/}), {ctrlKey:true})
  fireEvent.keyDown(folder, {key:'Delete'})
  const dialog = within(screen.getByRole('dialog', {name:'서버에서 영구 삭제'}))
  let finishFirst!: () => void
  let failSecond!: (error: Error) => void
  let finishRetry!: () => void
  api.remove
    .mockImplementationOnce(() => new Promise(resolve => {finishFirst = resolve}))
    .mockImplementationOnce(() => new Promise((_resolve, reject) => {failSecond = reject}))
    .mockImplementationOnce(() => new Promise(resolve => {finishRetry = resolve}))
  fireEvent.click(dialog.getByRole('button', {name:'서버에서 영구 삭제'}))
  expect(dialog.getByRole('status')).toHaveTextContent('삭제 완료 0/2개')
  expect(dialog.getByRole('status')).toHaveTextContent('삭제 중 · docs')
  expect(dialog.getByRole('progressbar')).not.toHaveAttribute('value')
  expect(dialog.getByRole('progressbar')).not.toHaveAttribute('aria-valuenow')
  await act(async () => finishFirst())
  expect(dialog.getByRole('status')).toHaveTextContent('삭제 완료 1/2개')
  expect(dialog.getByRole('status')).toHaveTextContent('삭제 중 · notes.txt')
  const listing: Awaited<ReturnType<typeof api.browse>> = await api.browse.mock.results.at(-1)!.value
  api.browse.mockResolvedValueOnce({...listing, entries:listing.entries.filter(entry => entry.name === 'notes.txt')})
  await act(async () => failSecond(new Error('access denied')))
  expect(dialog.getByRole('alert')).toHaveTextContent('access denied')
  expect(dialog.getByRole('status')).toHaveTextContent('삭제 완료 1/2개')
  expect(dialog.queryByRole('progressbar')).toBeNull()
  expect(dialog.queryByText('/remote/docs')).toBeNull()
  expect(remote.queryByRole('option', {name:/docs/})).toBeNull()
  fireEvent.click(dialog.getByRole('button', {name:'다시 시도'}))
  expect(dialog.queryByRole('alert')).toBeNull()
  expect(dialog.getByRole('status')).toHaveTextContent('삭제 완료 1/2개')
  expect(dialog.getByRole('status')).toHaveTextContent('삭제 중 · notes.txt')
  let finishRefresh!: () => void
  api.browse.mockImplementationOnce(() => new Promise(resolve => {finishRefresh = () => resolve({...listing, entries:[]})}))
  await act(async () => finishRetry())
  expect(dialog.getByRole('status')).toHaveTextContent('삭제 완료 2/2개')
  expect(dialog.queryByRole('progressbar')).toBeNull()
  await act(async () => finishRefresh())
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(remote.queryByRole('option', {name:/notes.txt/})).toBeNull()
  const location = {side:'remote', path:'/remote', tabId:api.connect.mock.calls[0][0]}
  expect(api.remove.mock.calls).toEqual([[location,'docs',true],[location,'notes.txt',true],[location,'notes.txt',true]])
})
