import {mkdir, mkdtemp, readFile, realpath, rm, writeFile} from 'node:fs/promises'
import {homedir, tmpdir} from 'node:os'
import path from 'node:path'
import type {BrowserWindow} from 'electron'
import {afterEach, expect, it, vi} from 'vitest'
import {LocalFileSystem, SftpFileSystem} from '../../src/main/filerail/filesystem'
import {FileRailSessions} from '../../src/main/filerail/sessions'
import {startFileRailServer} from '../fixtures/filerail-sftp'
import {registerFileRailIpc} from '../../src/main/filerail/ipc'
import {fileRailConflictChannel, fileRailProgressChannel} from '../../src/shared/filerail'

const main = vi.hoisted(() => ({handle: vi.fn(), removeHandler: vi.fn()}))
class Item {
  readonly types: string[]
  constructor(private readonly values: Record<string,string>) { this.types = Object.keys(values) }
  async getType(type: string) { return new Blob([this.values[type]]) }
}
const system = vi.hoisted(() => ({trashItem: vi.fn(), items: [] as Electron.ClipboardItem[]}))
vi.mock('electron', () => ({ipcMain: main, shell: system, dialog: {showMessageBox: async () => ({response:1})}, get ClipboardItem() { return Item }, clipboard: {
  write: async (items: Electron.ClipboardItem[]) => {system.items = items},
  read: async () => system.items,
}}))

const dirs: string[] = []
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, {recursive: true, force: true})
  vi.clearAllMocks()
})

async function setup() {
  const temp = await realpath(await mkdtemp(path.join(tmpdir(), 'filerail-ipc-')))
  dirs.push(temp)
  const localStart = path.join(temp, 'files')
  await mkdir(localStart)
  const url = 'file:///workrail/index.html'
  const frame = {url}
  const sender = {mainFrame: frame, isDestroyed: () => false, send: vi.fn()}
  const window = {webContents: sender, isDestroyed: () => false}
  const registration = registerFileRailIpc(window as unknown as BrowserWindow, url, temp, () => false)
  const handler = main.handle.mock.lastCall![1]
  const invoke = (...args: unknown[]) => handler({sender, senderFrame: frame}, ...args)
  const side = {side: 'local'}
  const location = {...side, path: localStart}
  const profile = (await invoke('saveProfile', {name:'Test', host:'localhost', port:22, username:'test', localStart})).value
  const browse = () => invoke('browse', side, {initial: true, profileId: profile.id})
  return {handler, invoke, frame, sender, side, location, temp, localStart, registration, browse}
}

it('accepts only the current main document and names from a browsed directory', async () => {
  const {handler, invoke, frame, sender, side, location, localStart, temp, registration, browse} = await setup()
  expect((await handler({sender, senderFrame:{...frame}}, 'profiles')).ok).toBe(false)
  expect((await handler({sender:{...sender}, senderFrame:frame}, 'profiles')).ok).toBe(false)
  frame.url = 'file:///workrail/help.html'
  expect((await invoke('profiles')).ok).toBe(false)
  frame.url = 'file:///workrail/index.html'
  expect((await invoke('create', location, 'new', 'file')).ok).toBe(false)
  expect((await browse()).value.path).toBe(localStart)
  expect((await invoke('browse', side, {path:path.join(temp, 'unlisted')})).ok).toBe(false)
  expect((await invoke('create', location, '../outside', 'file')).ok).toBe(false)
  expect((await invoke('create', location, 'new', 'file')).ok).toBe(true)
  expect((await invoke('remove', location, 'new', true)).ok).toBe(false)
  await browse()
  expect((await invoke('remove', location, 'new', false)).ok).toBe(false)
  expect(system.trashItem).not.toHaveBeenCalled()
  expect((await invoke('remove', location, 'new', true)).ok).toBe(true)
  expect(system.trashItem).toHaveBeenCalledWith(path.join(localStart, 'new'))
  registration.resetDocument()
  expect((await invoke('create', location, 'other', 'file')).ok).toBe(false)
  await registration.shutdown()
  expect((await invoke('profiles')).ok).toBe(false)
})

it('transfers the toolbar selection without reading or changing the native clipboard', async () => {
  const {invoke, sender, side, localStart, location, browse} = await setup()
  const destination = path.join(localStart, 'target')
  await mkdir(destination)
  for (const name of ['selected','copied']) await writeFile(path.join(localStart, name), name)
  await browse()
  await invoke('browse', side, {path:destination})
  await invoke('copy', location, ['copied'])
  const clipboard = system.items
  expect((await invoke('transfer', location, ['selected'], {...side,path:destination})).ok).toBe(true)
  const progress = () => sender.send.mock.calls.filter(([channel]) => channel === fileRailProgressChannel).map(([, value]) => value)
  expect(progress()[0]).toEqual({source:side, destination:side, phase:'preparing', name:'', transferredBytes:0, totalBytes:null})
  expect(progress().at(-2)).toEqual({source:side, destination:side, phase:'completed', name:'selected', transferredBytes:8, totalBytes:8})
  expect(progress().at(-1)).toBeNull()
  expect(system.items).toBe(clipboard)
  expect(await readFile(path.join(destination, 'selected'), 'utf8')).toBe('selected')
  await expect(readFile(path.join(destination, 'copied'))).rejects.toThrow()
  expect((await invoke('paste', {...side,path:destination})).ok).toBe(true)
  expect(await readFile(path.join(destination, 'copied'), 'utf8')).toBe('copied')
})

it('can go home when a saved starting folder is no longer accessible', async () => {
  const {invoke, browse, side, localStart} = await setup()
  await rm(localStart,{recursive:true})
  expect((await browse()).ok).toBe(false)
  const home = homedir()
  const readHome = vi.spyOn(LocalFileSystem.prototype,'browse').mockResolvedValue({
    path: home, root: path.parse(home).root, parent: path.dirname(home), home, entries: [],
  })
  try {
    expect((await invoke('browse', side, {home:true})).value.path).toBe(home)
    expect(readHome).toHaveBeenCalledWith(home)
  } finally {
    readHome.mockRestore()
  }
})

it('ties a pending overwrite to its conflict and aborts it when the document is replaced', async () => {
  const {invoke, sender, side, localStart, location, registration, browse} = await setup()
  const targetDir = path.join(localStart, 'target')
  await mkdir(targetDir)
  await writeFile(path.join(localStart, 'test'), 'source')
  await writeFile(path.join(targetDir, 'test'), 'saved')
  await browse()
  await invoke('browse', side, {path:targetDir})
  expect((await invoke('copy', location, ['test'])).ok).toBe(true)
  const paste = invoke('paste', {...side, path:targetDir})
  await vi.waitFor(() => expect(sender.send).toHaveBeenCalledWith(fileRailConflictChannel, expect.objectContaining({
    canOverwrite:true, sourceSide:'local', destinationSide:'local', name:'test',
    sourcePath:path.join(localStart, 'test'), destination:path.join(targetDir, 'test'),
  })))
  expect(sender.send).toHaveBeenCalledWith(fileRailProgressChannel, {source:side, destination:side, name:'test',
    phase:'waiting', transferredBytes:0, totalBytes:6})
  const id = sender.send.mock.calls.find(([channel]) => channel === fileRailConflictChannel)![1].id
  expect((await invoke('resolveConflict', 'stale', {action:'overwrite'})).ok).toBe(false)
  registration.resetDocument()
  expect((await paste).ok).toBe(false)
  expect(sender.send).toHaveBeenCalledWith(fileRailProgressChannel, null)
  expect((await invoke('resolveConflict', id, {action:'overwrite'})).ok).toBe(false)
  expect(await readFile(path.join(targetDir, 'test'), 'utf8')).toBe('saved')
  await registration.shutdown()
})

it('rejects a paste after the browsed source or destination folder is redirected', async () => {
  const {invoke, side, localStart, registration, browse} = await setup()
  const {rename, symlink, readdir} = await import('node:fs/promises')
  const source = path.join(localStart, 'source')
  const target = path.join(localStart, 'target')
  const replacement = path.join(localStart, 'replacement')
  await Promise.all([mkdir(source), mkdir(target), mkdir(replacement)])
  await writeFile(path.join(source, 'selected'), 'original')
  await writeFile(path.join(replacement, 'selected'), 'different')
  await browse()
  for (const folder of [source, target]) await invoke('browse', side, {path:folder})
  await invoke('copy', {...side,path:source}, ['selected'])

  const saved = path.join(localStart, 'saved')
  await rename(source, saved)
  await symlink(replacement, source, 'junction')
  expect((await invoke('paste', {...side,path:target})).ok).toBe(false)
  expect(await readdir(target)).toEqual([])
  await rm(source)
  await rename(saved, source)

  await rename(target, saved)
  await symlink(replacement, target, 'junction')
  // Use an empty replacement folder so a misdirected paste cannot wait on a name collision.
  await rm(path.join(replacement, 'selected'))
  expect((await invoke('paste', {...side,path:target})).ok).toBe(false)
  expect(await readdir(replacement)).toEqual([])
  await registration.shutdown()
})

it('updates an existing profile in place and rejects missing IDs and secret fields', async () => {
  const {invoke, temp, localStart} = await setup()
  const [first] = (await invoke('profiles')).value
  const second = (await invoke('saveProfile',{name:'Two',host:'localhost',port:2200,username:'guest'})).value
  const edit = {name:'Updated', host:'stage.test', port:2222, username:'owner', remoteStart:'/start'}
  expect(first.localStart).toBe(localStart)
  expect((await invoke('updateProfile','missing',edit)).ok).toBe(false)
  expect((await invoke('updateProfile',first.id,{...edit,password:'session-only'})).ok).toBe(false)
  expect((await invoke('updateProfile',first.id,{...edit,port:0})).ok).toBe(false)
  expect((await invoke('profiles')).value).toEqual([first,second])
  const saved = {id:first.id,...edit}
  expect(await invoke('updateProfile',first.id,edit)).toEqual({ok:true,value:saved})
  expect((await invoke('profiles')).value).toEqual([saved,second])
  expect(JSON.parse(await readFile(path.join(temp,'filerail-profiles.json'),'utf8'))).toEqual([saved,second])
})

it('deletes only the selected profile and keeps files, host keys and the open session available', async () => {
  const {invoke, temp, localStart, registration} = await setup()
  const [other] = (await invoke('profiles')).value
  await writeFile(path.join(localStart, 'keep.txt'), 'saved')
  const server = await startFileRailServer(localStart)
  try {
    const {host, port, username, password} = server
    const {value:profile} = await invoke('saveProfile', {name:'Fixture', host, port, username, localStart})
    expect((await invoke('connect', 'tab', profile.id, password)).ok).toBe(true)
    const pinsFile = path.join(temp, 'filerail-known-hosts.json')
    const pins = await readFile(pinsFile, 'utf8')
    for (const invalid of [null, '', '../profile', 'missing']) {
      expect((await invoke('deleteProfile', invalid)).ok).toBe(false)
    }
    expect((await invoke('deleteProfile', profile.id, other.id)).ok).toBe(false)
    expect((await invoke('profiles')).value).toEqual([other, profile])
    expect((await invoke('deleteProfile', profile.id)).ok).toBe(true)
    expect(JSON.parse(await readFile(path.join(temp, 'filerail-profiles.json'), 'utf8'))).toEqual([other])
    expect((await invoke('deleteProfile', profile.id)).ok).toBe(false)
    expect((await invoke('connect', 'tab', profile.id, password)).ok).toBe(false)
    const listing = await invoke('browse', {side:'remote', tabId:'tab'}, {home:true})
    expect(listing.value.entries).toContainEqual(expect.objectContaining({name:'keep.txt'}))
    expect(await readFile(path.join(localStart, 'keep.txt'), 'utf8')).toBe('saved')
    expect(await readFile(pinsFile, 'utf8')).toBe(pins)
  } finally {
    await registration.shutdown()
    await server.stop()
  }
})

it('binds the server and initial folder to each connection when a profile is edited', async () => {
  const {invoke} = await setup()
  const [{id}] = (await invoke('profiles')).value
  const original = {name:'QA',host:'first.test',port:22,username:'first',remoteStart:'/before'}
  const edited = {name:'Stage',host:'second.test',port:2200,username:'second',remoteStart:'/after'}
  const remote = Object.create(SftpFileSystem.prototype) as SftpFileSystem
  const browse = vi.spyOn(remote,'browse').mockImplementation(async directory => ({
    path:directory, parent:'/', root:'/', home:'/home', entries:[],
  }))
  const connect = vi.spyOn(FileRailSessions.prototype,'connect').mockResolvedValue(remote)
  const filesystem = vi.spyOn(FileRailSessions.prototype,'remote').mockReturnValue(remote)
  const side = {side:'remote',tabId:'tab'}
  try {
    await invoke('updateProfile',id,original)
    expect((await invoke('connect','tab',id,'first-password')).ok).toBe(true)
    await invoke('updateProfile',id,edited)
    expect((await invoke('browse',side,{initial:true})).ok).toBe(true)
    expect(browse).toHaveBeenLastCalledWith('/before')
    expect(connect).toHaveBeenCalledExactlyOnceWith('tab',{id,...original},'first-password',expect.any(Function))
    expect((await invoke('connect','tab',id,'second-password')).ok).toBe(true)
    expect(connect).toHaveBeenLastCalledWith('tab',{id,...edited},'second-password',expect.any(Function))
    expect((await invoke('browse',side,{initial:true})).ok).toBe(true)
    expect(browse).toHaveBeenLastCalledWith('/after')
  } finally {
    filesystem.mockRestore()
    connect.mockRestore()
    browse.mockRestore()
  }
})


it('accepts a displayed child folder for transfer without granting unlisted destinations', async () => {
  const {invoke, side, localStart, location, browse} = await setup()
  const child = path.join(localStart, 'inbox')
  await mkdir(child)
  await writeFile(path.join(localStart, 'one.txt'), 'drop')
  await browse()
  const send = (target:string) => invoke('transfer',location,['one.txt'],{...side,path:target})
  expect((await send(child)).ok).toBe(true)
  expect(await readFile(path.join(child,'one.txt'),'utf8')).toBe('drop')
  await mkdir(path.join(child,'unseen'))
  expect((await send(path.join(child,'unseen'))).ok).toBe(false)
  expect((await send(path.join(localStart,'one.txt'))).ok).toBe(false)
})

it('reports a cross-tab paste to its initiating workspace without authorizing paths in that workspace', async () => {
  const {invoke, sender, temp, localStart, location, registration, browse} = await setup()
  const serverRoot = path.join(temp, 'server')
  await mkdir(serverRoot)
  await writeFile(path.join(serverRoot, 'from-a'), 'content')
  const server = await startFileRailServer(serverRoot)
  const secondServer = await startFileRailServer(serverRoot)
  const source = {side:'remote', tabId:'tab-a'}
  const other = {side:'remote', tabId:'tab-b'}
  try {
    const {host, port, username, password} = server
    const sourceServer = {name:'Source fixture', host, port, username}
    const destinationServer = {name:'Destination fixture', host:secondServer.host, port:secondServer.port, username:secondServer.username}
    const {value: first} = await invoke('saveProfile', sourceServer)
    const {value: second} = await invoke('saveProfile', destinationServer)
    expect((await invoke('connect', source.tabId, first.id, password)).ok).toBe(true)
    expect((await invoke('connect', other.tabId, second.id, secondServer.password)).ok).toBe(true)
    expect((await invoke('browse', source, {home:true})).ok).toBe(true)
    expect((await invoke('copy', {...source, path:'/'}, ['from-a'])).ok).toBe(true)
    expect((await browse()).ok).toBe(true)
    // Tab A listed the server root. Its ID in the display context cannot authorize that path for B.
    expect((await invoke('paste', {...other, path:'/'}, source.tabId)).ok).toBe(false)
    for (const invalid of [42, '../tab-b', 'x'.repeat(129)]) {
      expect((await invoke('paste', location, invalid)).ok).toBe(false)
    }
    expect((await invoke('paste', location, other.tabId)).ok).toBe(true)
    expect(await readFile(path.join(localStart, 'from-a'), 'utf8')).toBe('content')
    expect(sender.send).toHaveBeenCalledWith(fileRailProgressChannel, {phase:'completed', workspaceId:other.tabId,
      source, destination:{side:'local'}, name:'from-a', transferredBytes:7, totalBytes:7})

    expect((await invoke('updateProfile', first.id, {...sourceServer, name:'Updated fixture', host:'updated.test'})).ok).toBe(true)
    expect((await invoke('deleteProfile', second.id)).ok).toBe(true)
    expect((await invoke('browse', other, {home:true})).ok).toBe(true)
    const paste = invoke('paste', {...other, path:'/'}, other.tabId)
    await vi.waitFor(() => expect(sender.send).toHaveBeenCalledWith(fileRailConflictChannel, expect.objectContaining({
      sourceSide:'remote', destinationSide:'remote', sourceServer, destinationServer,
      sourcePath:'/from-a', destination:'/from-a',
    })))
    const [, conflict] = sender.send.mock.calls.find(([channel]) => channel === fileRailConflictChannel)!
    expect((await invoke('resolveConflict', conflict.id, {action:'skip'})).ok).toBe(true)
    expect((await paste).ok).toBe(true)
  } finally {
    await registration.shutdown()
    await server.stop()
    await secondServer.stop()
  }
})
