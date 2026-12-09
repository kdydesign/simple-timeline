import { mkdtemp, mkdir, readFile, readdir, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, win32 } from 'node:path'
import type { SFTPWrapper } from 'ssh2'
import { SftpFileSystem } from '../../src/main/filerail/filesystem'
import { Readable } from 'node:stream'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { copyEntries, localTransferFileSystem as local, validateTransferName, type TransferDecision } from '../../src/main/filerail/transfer'

let root: string, src: string, dst: string
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'workrail-transfer-')))
  src = join(root, 'src'); dst = join(root, 'dst')
  await Promise.all([mkdir(src), mkdir(dst)])
})
afterEach(async () => { await rm(root, { recursive: true, force: true }) })
const unexpected = async (): Promise<never> => { throw Error('unexpected conflict') }

it('merges trees, preserves destination-only and empty directories, and resolves each collision', async () => {
  const target = join(dst, 'src')
  await mkdir(target)
  await mkdir(join(src, 'empty'))
  await writeFile(join(target, 'retain'), 'only here')
  for (const name of ['overwrite', 'rename', 'skip']) {
    await writeFile(join(src, name), 'new'); await writeFile(join(target, name), 'old')
  }
  await copyEntries(local, [src], local, dst, async (conflict): Promise<TransferDecision> => {
    expect(conflict.canOverwrite).toBe(true)
    switch (basename(conflict.destinationPath)) {
      case 'overwrite': return { action: 'overwrite' }
      case 'rename': return { action: 'rename', name: 'renamed.txt' }
      case 'skip': return { action: 'skip' }
      default: return unexpected()
    }
  })
  expect(await readdir(join(target, 'empty'))).toEqual([])
  for (const [name, expected] of Object.entries({retain:'only here',overwrite:'new',rename:'old','renamed.txt':'new',skip:'old'}))
    expect(await readFile(join(target, name), 'utf8')).toBe(expected)
})

it('keeps existing file bytes and removes partial staging files on source failure', async () => {
  const file = join(src, 'data'); await writeFile(file, 'source'); await writeFile(join(dst, 'data'), 'original')
  const failing = {...local, read: () => Readable.from((async function* () { yield 'partial'; throw Error('disconnected') })())}
  const progress = vi.fn()
  await expect(copyEntries(failing, [file], local, dst, async () => ({ action: 'overwrite' }), undefined, progress)).rejects.toThrow('disconnected')
  expect(progress).not.toHaveBeenCalledWith(expect.objectContaining({phase:'completed'}))
  expect(await readFile(join(dst, 'data'), 'utf8')).toBe('original')
  expect(await readdir(dst)).toEqual(['data'])
})

it('detects a file that appears during streaming and requests a conflict decision', async () => {
  const file = join(src, 'report'); await writeFile(file, 'source')
  const competing = {...local, read: () => Readable.from((async function* () {
    await writeFile(join(dst, 'report'), 'other copy'); yield 'source'
  })())}
  const progress = vi.fn()
  await copyEntries(competing, [file], local, dst, async () => ({action:'skip'}), undefined, progress)
  expect(progress).toHaveBeenCalledWith({phase:'waiting', name:'report', transferredBytes:6, totalBytes:6})
  expect(progress).not.toHaveBeenCalledWith(expect.objectContaining({phase:'completed'}))
  expect(progress).toHaveBeenLastCalledWith(expect.objectContaining({phase:'preparing'}))
  expect(await readFile(join(dst,'report'),'utf8')).toBe('other copy')
  expect(await readdir(dst)).toEqual(['report'])
})

it('rejects copying into descendants before creating any folders', async () => {
  const inner = join(src, 'inner'); await mkdir(inner)
  await expect(copyEntries(local, [src], local, inner, unexpected)).rejects.toThrow()
  expect(await readdir(inner)).toEqual([])
})

it('rejects escapes and avoids replacing a different kind of entry', async () => {
  const file = join(src, 'keep'); await writeFile(file, 'source'); await mkdir(join(dst,'keep'))
  await expect(copyEntries(local, [file], local, dst, async conflict => {
    expect(conflict.canOverwrite).toBe(false); return {action:'overwrite'}
  })).rejects.toThrow()
  await expect(copyEntries(local, [file], local, dst, async () => ({action:'rename',name:'../outside'}))).rejects.toThrow()
  expect(await readdir(join(dst,'keep'))).toEqual([])
  for (const name of ['a:b','NUL.txt','thing.','..\\escape','COM1','COM¹.foo','LPT1 .txt'])
    expect(() => validateTransferName(win32, name)).toThrow()
})

it('can keep a second copy beside the source and cancel a batch between entries', async () => {
  const file = join(src, 'file'); await writeFile(file, 'source')
  await copyEntries(local, [file], local, src, async conflict => {
    expect(conflict.canOverwrite).toBe(false); return {action:'rename', name:'file-copy'}
  })
  expect(await readFile(join(src, 'file-copy'), 'utf8')).toBe('source')
  const controller = new AbortController(); controller.abort()
  await expect(copyEntries(local, [file], local, dst, unexpected, controller.signal)).rejects.toThrow()
  expect(await readdir(dst)).toEqual([])
})

it('stops if a merged directory is redirected before copying its children', async () => {
  const original = join(dst, 'src'), outside = join(root, 'outside')
  await mkdir(original); await mkdir(outside); await writeFile(join(src,'report'), 'data')
  const racing = {...local, async stat(file: string) {
    const stat = await local.stat(file)
    if (file === original) {
      await rename(original, join(dst, 'previous'))
      await symlink(outside, original, 'junction')
    }
    return stat
  }}
  await expect(copyEntries(local, [src], racing, dst, unexpected)).rejects.toThrow('폴더 경로')
  expect(await readdir(outside)).toEqual([])
})

it('copies a finite snapshot when a network mount and a server tab expose the same tree', async () => {
  const nested = join(src,'nested'); await mkdir(nested); await writeFile(join(src,'note'),'hello')
  // Simulate the same storage exposed through two distinct transfer endpoints.
  const alias = {...local, identity:'network mount'}
  await copyEntries(alias, [src], local, nested, unexpected)
  expect(await readFile(join(nested, 'src', 'note'), 'utf8')).toBe('hello')
  expect(await readdir(join(nested, 'src', 'nested'))).toEqual([])
})

it('rejects deeply nested folders before the first destination write', async () => {
  await mkdir(join(src, ...Array<string>(257).fill('d')), {recursive:true})
  await expect(copyEntries(local, [src], local, dst, unexpected)).rejects.toThrow('나누어')
  expect(await readdir(dst)).toEqual([])
})

it('rejects oversized selections before reading individual sources', async () => {
  const selection = Array.from({length:100_001}, (_, i) => join(src, String(i)))
  await expect(copyEntries(local, selection, local, dst, unexpected)).rejects.toThrow('나누어')
  expect(await readdir(dst)).toEqual([])
})

it('stops reading a wide SFTP directory and closes its handle before copying', async () => {
  let pages = 0
  const close = vi.fn((_handle, done) => done())
  const source = new SftpFileSystem({
    opendir(_path: string, done: Function) { done(undefined, Buffer.from('dir')) },
    readdir(_handle: unknown, done: Function) {
      if (++pages > 101) throw Error('Directory enumeration continued beyond the budget')
      done(undefined, Array.from({length:1_000}, (_, n) => ({filename:`file-${pages}-${n}`})))
    },
    realpath(path: string, done: Function) { done(undefined, path) },
    lstat(path: string, done: Function) {
      if (path !== '/src') throw Error('Child metadata requested before checking directory size')
      done(undefined, {isDirectory: () => true})
    },
    close,
  } as unknown as SFTPWrapper, '/', 'server')
  await expect(copyEntries(source, ['/src'], local, dst, unexpected)).rejects.toThrow('나누어')
  expect(close).toHaveBeenCalledOnce()
  expect(await readdir(dst)).toEqual([])
})

it('reports acknowledged bytes while streaming and resets them for the next file', async () => {
  const first = join(src, 'first'), empty = join(src, 'empty')
  await writeFile(first, '한ab')
  await writeFile(empty, '')
  let resume!: () => void
  const paused = new Promise<void>(resolve => { resume = resolve })
  const source = {...local, read(file: string) {
    if (file !== first) return local.read(file)
    return Readable.from((async function* () {
      yield Buffer.from('한')
      await paused
      yield Buffer.from('ab')
    })())
  }}
  const progress = vi.fn()
  const copying = copyEntries(source, [first, empty], local, dst, unexpected, undefined, progress)
  try {
    await vi.waitFor(() => expect(progress).toHaveBeenCalledWith({
      phase:'transferring', name:'first', transferredBytes:3, totalBytes:5,
    }))
  } finally {
    resume()
    await copying
  }
  expect(progress).toHaveBeenCalledWith({phase:'completed', name:'first', transferredBytes:5, totalBytes:5})
  expect(progress).toHaveBeenLastCalledWith({phase:'completed', name:'empty', transferredBytes:0, totalBytes:0})
})
