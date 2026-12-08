import {mkdir, mkdtemp, readFile, realpath, rm, writeFile} from 'node:fs/promises'
import {homedir, tmpdir} from 'node:os'
import path from 'node:path'
import type {BrowserWindow} from 'electron'
import {afterEach, expect, it, vi} from 'vitest'
import {LocalFileSystem} from '../../src/main/filerail/filesystem'
import {registerFileRailIpc} from '../../src/main/filerail/ipc'
import {fileRailConflictChannel} from '../../src/shared/filerail'

const main = vi.hoisted(() => ({handle: vi.fn(), removeHandler: vi.fn()}))
class Item {
  readonly types: string[]
  constructor(private readonly values: Record<string,string>) { this.types = Object.keys(values) }
  async getType(type: string) { return new Blob([this.values[type]]) }
}
const system = vi.hoisted(() => ({trashItem: vi.fn(), items: [] as Electron.ClipboardItem[]}))
vi.mock('electron', () => ({ipcMain: main, shell: system, dialog: {}, get ClipboardItem() { return Item }, clipboard: {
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
  const {invoke, side, localStart, location, browse} = await setup()
  const destination = path.join(localStart, 'target')
  await mkdir(destination)
  for (const name of ['selected','copied']) await writeFile(path.join(localStart, name), name)
  await browse()
  await invoke('browse', side, {path:destination})
  await invoke('copy', location, ['copied'])
  const clipboard = system.items
  expect((await invoke('transfer', location, ['selected'], {...side,path:destination})).ok).toBe(true)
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
  await vi.waitFor(() => expect(sender.send).toHaveBeenCalledWith(fileRailConflictChannel, expect.objectContaining({canOverwrite: true})))
  const id = sender.send.mock.calls[0][1].id
  expect((await invoke('resolveConflict', 'stale', {action:'overwrite'})).ok).toBe(false)
  registration.resetDocument()
  expect((await paste).ok).toBe(false)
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
