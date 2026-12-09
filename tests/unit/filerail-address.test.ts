import {mkdir, mkdtemp, realpath, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import type {BrowserWindow} from 'electron'
import {expect, it, vi} from 'vitest'
import {registerFileRailIpc} from '../../src/main/filerail/ipc'
import {browseAddress} from '../../src/main/filerail/scope'
import {getLocale, setLocale, tr} from '../../src/shared/locale'
import messages from '../../src/shared/locales/filerail-address'

const ipc = vi.hoisted(() => ({handle: vi.fn(), removeHandler: vi.fn()}))
vi.mock('electron', () => ({ipcMain: ipc, clipboard:{}, shell:{}, dialog:{}}))

it('validates a typed path for the local or server filesystem', () => {
  for (const target of ['C:\\Users\\a b', 'D:/', '\\\\fileserver\\shared\\팀']) {
    expect(browseAddress(path.win32, target)).toBe(target)
  }
  for (const target of ['folder', 'C:relative', '\\unqualified', '\\\\fileserver', '\\\\.\\pipe\\demo', '\\\\?\\GLOBALROOT']) {
    expect(() => browseAddress(path.win32, target)).toThrow()
  }
  for (const target of ['/Users/jane doe', '/srv/work\\in-progress', '/']) {
    expect(browseAddress(path.posix,target)).toBe(target)
  }
  for (const target of [null, 'C:\\Windows', 'relative', '/bad\0name']) {
    expect(() => browseAddress(path.posix, target)).toThrow()
  }
})

it('grants a typed address a listing only after a successful browse; writes still check listed parents and children', async () => {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'filerail-address-')))
  const dest = path.join(root, 'new location')
  await mkdir(dest)
  const frame = {url:'file:///workrail/index.html'}
  const sender = {mainFrame:frame, isDestroyed:() => false}
  const window = {webContents:sender, isDestroyed:() => false}
  const registration = registerFileRailIpc(window as unknown as BrowserWindow, frame.url, root, () => false)
  const handler = ipc.handle.mock.lastCall![1]
  const side = {side:'local'}
  const location = {...side,path:dest}
  const invoke = (...args: unknown[]) => handler({sender,senderFrame:frame}, ...args)
  try {
    expect((await invoke('browse', side, {path:dest})).ok).toBe(false)
    expect((await invoke('browse', side, {address:dest,home:true})).ok).toBe(false)
    expect((await invoke('create', location, 'note', 'file')).ok).toBe(false)
    expect((await invoke('browse', side, {address:dest})).value.path).toBe(dest)
    expect((await invoke('create', location, 'note', 'file')).ok).toBe(true)
    expect((await invoke('rename', location, 'note', 'new-note')).ok).toBe(false)
    expect((await invoke('create', {...side,path:root}, 'unlisted', 'file')).ok).toBe(false)
    const missing = path.join(root, 'missing')
    expect(await invoke('browse', side, {address:missing})).toEqual({ok:false,message:tr("폴더를 찾을 수 없습니다. 경로를 확인하세요.")})
    await mkdir(missing)
    expect((await invoke('create', {...side,path:missing}, 'note', 'file')).ok).toBe(false)
    const file = path.join(root, 'regular-file')
    await writeFile(file, 'data')
    expect((await invoke('browse', side, {address:file})).ok).toBe(false)
    expect(await invoke('browse', side, {address:'relative'})).toEqual({ok:false,message:tr("폴더의 절대 경로를 입력하세요.")})
    expect((await invoke('browse', {side:'remote',tabId:'disconnected'}, {address:'/'})).ok).toBe(false)
  } finally {
    await registration.shutdown()
    await rm(root,{force:true,recursive:true})
  }
})

it('resolves every address label and error in all four interface languages', () => {
  const previous = getLocale()
  try {
    for (const [source, translated] of Object.entries(messages)) {
      for (const [index, locale] of (['ko','en','ja','zh-CN'] as const).entries()) {
        setLocale(locale)
        expect(tr(source)).toBe(index ? translated[index-1] : source)
      }
    }
  } finally {setLocale(previous)}
})

it('checks Windows folder names after drive and UNC roots while preserving valid POSIX names', () => {
  for (const name of ['bad*name', 'bad?name', 'bad|name', 'bad:name', 'bad"name', 'bad<name', 'bad>name',
    'bad\u0002name', 'trailing.', 'trailing ', 'NUL.txt', 'COM¹', 'CONOUT$']) {
    expect(() => browseAddress(path.win32, 'C:\\work\\' + name + '\\next')).toThrow()
    expect(() => browseAddress(path.win32, '\\\\host\\share\\' + name)).toThrow()
    expect(browseAddress(path.posix, '/srv/' + name)).toBe('/srv/' + name)
  }
  expect(() => browseAddress(path.win32, '\\\\host\\bad|share')).toThrow()
  for (const target of ['C:/build/../v2.1', '\\\\qa-host\\release$\\.\\文書']) {
    expect(browseAddress(path.win32, target)).toBe(target)
  }
})
