import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, parse } from 'node:path'
import type { SFTPWrapper } from 'ssh2'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LocalFileSystem, SftpFileSystem } from '../../src/main/filerail/filesystem'
import { FileRailProfiles } from '../../src/main/filerail/profiles'

let temp: string
beforeEach(async () => { temp = await realpath(await mkdtemp(join(tmpdir(), 'filerail-fs-'))) })
afterEach(async () => { await rm(temp, {force: true, recursive: true}) })

it('reopens registered profiles with just the specified fields and preserves a damaged store', async () => {
  const file = join(temp, 'profiles.json')
  const profiles = new FileRailProfiles(file)
  const input = {name: ' Device ', host: '127.0.0.1', port: 22, username: 'guest', password: 'test-only'}
  const first = profiles.save(input)
  const second = profiles.save({...input, localStart: temp, remoteStart: '/home'})
  expect(new FileRailProfiles(file).list()).toEqual([first, second])
  expect(profiles.get(first.id)).toEqual({id: first.id, name: 'Device', host: '127.0.0.1', port: 22, username: 'guest'})
  expect(await readFile(file, 'utf8')).not.toContain(input.password)
  expect(() => profiles.save({...input, port: 0})).toThrow()
  expect(() => profiles.save({...input, remoteStart: 'relative'})).toThrow()
  await writeFile(file, '{broken')
  expect(() => profiles.save(input)).toThrow()
  expect(await readFile(file, 'utf8')).toBe('{broken')
})

it('lists, creates exclusively, renames and sends the selected local item to the trash', async () => {
  const trash = vi.fn(async () => {})
  const fs = new LocalFileSystem(trash)
  await fs.create(temp, 'empty', 'directory')
  await fs.create(temp, 'data', 'file')
  expect((await fs.browse(temp)).entries.map(row => [row.name, row.kind, row.size]).at(-1)).toEqual(['data', 'file', 0])
  await writeFile(join(temp, 'data'), 'keep me')
  await expect(fs.create(temp, 'data', 'file')).rejects.toThrow()
  await expect(fs.rename(temp, 'data', 'empty')).rejects.toThrow()
  expect(await readFile(join(temp, 'data'), 'utf8')).toBe('keep me')
  await fs.rename(temp, 'data', 'renamed')
  const listing = await fs.browse(temp)
  expect(listing).toMatchObject({path: temp, root: parse(temp).root, home: fs.home})
  expect(listing.entries.map(row => row.name)).toEqual(['empty', 'renamed'])
  await fs.remove(temp, 'renamed')
  expect(trash).toHaveBeenCalledWith(join(temp, 'renamed'))
  await expect(fs.remove(temp, '..')).rejects.toThrow()
  expect(trash).toHaveBeenCalledTimes(1)
})

it('restores the original when an SFTP v3 server rejects publication after moving the original', async () => {
  const files = new Map([['/original', 'old'], ['/stage', 'new']])
  const adapter = new SftpFileSystem({
    lstat(_path: string, cb: Function) {
      cb(undefined, {isDirectory: () => false, isFile: () => true})
    },
    ext_openssh_rename() { throw new Error('Server does not support this extended request') },
    rename(from: string, to: string, cb: Function) {
      if (from === '/stage') return cb(new Error('publish failed'))
      files.set(to, files.get(from)!)
      files.delete(from)
      cb()
    },
  } as unknown as SFTPWrapper, '/', 'test')
  await expect(adapter.publish('/stage', '/original', true)).rejects.toThrow('publish failed')
  expect([...files].sort()).toEqual([['/original', 'old'], ['/stage', 'new']])
})

it('validates every remote child name before recursive deletion', async () => {
  const unlink = vi.fn()
  const adapter = new SftpFileSystem({
    lstat(_path: string, cb: Function) { cb(undefined, {isDirectory: () => true}) },
    realpath(path: string, cb: Function) { cb(undefined, path) },
    readdir(_path: string, cb: Function) { cb(undefined, [{filename: '../outside'}]) },
    unlink,
  } as unknown as SFTPWrapper, '/', 'test')
  await expect(adapter.remove('/', 'parent')).rejects.toThrow()
  expect(unlink).not.toHaveBeenCalled()
})

it('stops recursive deletion when a listed parent has been replaced with a symlink', async () => {
  const unlink = vi.fn()
  const adapter = new SftpFileSystem({
    lstat(_path: string, cb: Function) { cb(undefined, {isDirectory: () => false, isFile: () => true}) },
    realpath(_path: string, cb: Function) { cb(undefined, '/another-location') },
    unlink,
  } as unknown as SFTPWrapper, '/', 'test')
  await expect(adapter.remove('/listed', 'file')).rejects.toThrow()
  expect(unlink).not.toHaveBeenCalled()
})

it('lists folders even when READDIR omits attributes and leaves missing metadata unknown', async () => {
  const noAttrs = {isDirectory: () => false, isFile: () => false, isSymbolicLink: () => false}
  const adapter = new SftpFileSystem({
    realpath(folder: string, cb: Function) { cb(undefined, folder) },
    readdir(_folder: string, cb: Function) { cb(undefined, [{filename:'empty', attrs:noAttrs}]) },
    lstat(_target: string, cb: Function) { cb(undefined, {...noAttrs, isDirectory: () => true}) },
  } as unknown as SFTPWrapper, '/', 'test')
  expect((await adapter.browse('/')).entries).toEqual([
    {name:'empty', path:'/empty', kind:'directory', size:null, modifiedAt:null},
  ])
})

it('keeps both local files when concurrent rename requests choose the same name', async () => {
  const fs = new LocalFileSystem(async () => {})
  await Promise.all(['one', 'two'].map(name => writeFile(join(temp, name), name)))
  const results = await Promise.allSettled(['one', 'two'].map(name => fs.rename(temp, name, 'result')))
  expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
  const winner = await readFile(join(temp, 'result'), 'utf8')
  const remaining = winner === 'one' ? 'two' : 'one'
  expect(await readFile(join(temp, remaining), 'utf8')).toBe(remaining)
})

it('closes a transfer listing that repeatedly returns empty SFTP pages without EOF', async () => {
  let pages = 0
  const close = vi.fn((_handle, done) => done())
  const adapter = new SftpFileSystem({
    opendir(_path: string, done: Function) { done(undefined, Buffer.from('dir')) },
    readdir(_handle: Buffer, done: Function) {
      if (++pages > 8) throw Error('No progress')
      done(undefined, [])
    },
    close,
  } as unknown as SFTPWrapper, '/', 'test')
  await expect(adapter.scanNames('/', () => {})).rejects.toThrow('폴더')
  expect(close).toHaveBeenCalledOnce()
})
