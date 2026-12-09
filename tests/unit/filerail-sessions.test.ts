import { writeFileSync } from 'node:fs'
import { SshHostKeys } from '../../src/main/termrail/ssh-host-keys'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { Server } from 'ssh2'
import { createTestSshHostKey } from '../fixtures/ssh-host-key'
import { randomBytes } from 'node:crypto'
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FileRailSessions } from '../../src/main/filerail/sessions'
import { copyEntries, localTransferFileSystem } from '../../src/main/filerail/transfer'
import { startFileRailServer } from '../fixtures/filerail-sftp'

let temp: string, remoteDir: string
let server: Awaited<ReturnType<typeof startFileRailServer>>
let sessions: FileRailSessions
let serverStopped = false
const approve = vi.fn(async () => true)
const dropped = vi.fn()
beforeEach(async () => {
  serverStopped = false
  temp = await mkdtemp(join(tmpdir(), 'filerail-session-'))
  remoteDir = join(temp, 'server')
  await mkdir(remoteDir)
  server = await startFileRailServer(remoteDir)
  sessions = new FileRailSessions(join(temp, 'pins.json'), dropped)
  approve.mockClear()
  dropped.mockClear()
})
afterEach(async () => {
  sessions.closeAll()
  if (!serverStopped) await server.stop()
  await rm(temp, {recursive: true, force: true})
})

it('checks unknown and changed keys before using a fresh password for each connection', async () => {
  await expect(sessions.connect('tab', server, server.password, async () => false)).rejects.toThrow('호스트 키')
  await expect(readFile(join(temp, 'pins.json'))).rejects.toMatchObject({code: 'ENOENT'})
  const one = await sessions.connect('tab', server, server.password, approve)
  expect(one.home).toBe('/')
  expect(approve).toHaveBeenCalledTimes(1)
  sessions.disconnect('tab')
  await expect(sessions.connect('tab', server, 'bad-password', approve)).rejects.toThrow('인증')
  const two = await sessions.connect('tab', server, server.password, approve)
  expect(two).not.toBe(one)
  expect(approve).toHaveBeenCalledTimes(1)
  sessions.disconnect('tab')
  expect(dropped).not.toHaveBeenCalled()
  const pinsPath = join(temp, 'pins.json')
  const pins = JSON.parse(await readFile(pinsPath, 'utf8'))
  const previousFingerprint = 'SHA256:' + 'A'.repeat(43)
  pins[0][1] = previousFingerprint
  await writeFile(pinsPath, JSON.stringify(pins))
  const refuse = vi.fn(async () => false)
  await expect(sessions.connect('tab', server, server.password, refuse)).rejects.toThrow('호스트 키')
  expect(refuse).toHaveBeenCalledWith(expect.objectContaining({previousFingerprint}))
  expect(JSON.parse(await readFile(pinsPath, 'utf8'))).toEqual(pins)
})

it('stops before password authentication if the approved pin changes during the handshake', async () => {
  const original = SshHostKeys.prototype.approve
  const rotation = vi.spyOn(SshHostKeys.prototype, 'approve').mockImplementation(function (this: SshHostKeys, fingerprint, previous) {
    original.call(this, fingerprint, previous)
    writeFileSync(join(temp, 'pins.json'), '[]')
  })
  try {
    await expect(sessions.connect('tab', server, 'bad-password', approve)).rejects.toThrow('호스트 키')
    expect(() => sessions.remote('tab')).toThrow()
  } finally {
    rotation.mockRestore()
  }
})

it('leaves another tab usable after one closes and ignores a late approval after cancellation', async () => {
  let decide!: (accepted: boolean) => void
  const confirm = vi.fn(() => new Promise<boolean>(resolve => { decide = resolve }))
  const connecting = sessions.connect('cancelled', server, server.password, confirm)
  await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1))
  sessions.disconnect('cancelled')
  decide(true)
  await expect(connecting).rejects.toThrow()
  await expect(readFile(join(temp, 'pins.json'))).rejects.toMatchObject({code: 'ENOENT'})
  const active = await sessions.connect('one', server, server.password, approve)
  await sessions.connect('two', server, server.password, approve)
  const closeOld = sessions.detach('two')
  expect(() => sessions.remote('two')).toThrow()
  const replacement = await sessions.connect('two', server, server.password, approve)
  closeOld()
  closeOld()
  expect(sessions.remote('two')).toBe(replacement)
  sessions.disconnect('two')
  expect(sessions.remote('one')).toBe(active)
  expect(() => sessions.remote('two')).toThrow()
  await expect(active.browse('/')).resolves.toMatchObject({path: '/', entries: []})
})

it('creates without truncation, renames, streams a directory both ways and merges files after explicit approval', async () => {
  const fs = await sessions.connect('tab', server, server.password, approve)
  const local = localTransferFileSystem
  const upload = join(temp, 'upload')
  const download = join(temp, 'download')
  await mkdir(join(upload, 'empty'), {recursive: true})
  await mkdir(download)
  const payload = randomBytes(160_000)
  await writeFile(join(upload, 'project.dat'), payload)
  await fs.create('/', 'upload', 'directory')
  await fs.create('/upload', 'original', 'file')
  await fs.rename('/upload', 'original', 'only-remote')
  await fs.create('/upload', 'project.dat', 'file')
  await writeFile(join(remoteDir, 'upload', 'project.dat'), 'previous')
  await expect(fs.create('/upload', 'project.dat', 'file')).rejects.toThrow()
  expect(await readFile(join(remoteDir, 'upload', 'project.dat'), 'utf8')).toBe('previous')
  const remoteFile = join(remoteDir, 'upload', 'project.dat')
  if (process.platform !== 'win32') await chmod(remoteFile, 0o751)
  const mode = (await stat(remoteFile)).mode & 0o777
  const conflict = vi.fn(async () => ({action: 'overwrite'} as const))
  await copyEntries(local, [upload], fs, '/', conflict)
  expect(conflict).toHaveBeenCalledTimes(1)
  expect((await stat(remoteFile)).mode & 0o777).toBe(mode)
  const listing = await fs.browse('/upload')
  expect(listing.entries.map(entry => entry.name)).toEqual(['empty', 'only-remote', 'project.dat'])
  await copyEntries(fs, ['/upload'], local, download, conflict)
  expect(await readdir(join(download, 'upload', 'empty'))).toEqual([])
  expect(await readFile(join(download, 'upload', 'project.dat'))).toEqual(payload)
  await fs.remove('/', 'upload')
  expect(await readdir(remoteDir)).toEqual([])
})

it('reports an unavailable SFTP subsystem and opens the same tab on retry', async () => {
  const disabled = new Server({hostKeys: [createTestSshHostKey()]}, connection => {
    connection.on('error', () => {}).on('authentication', auth => {
      if (auth.method === 'password' && auth.username === server.username && auth.password === server.password) auth.accept()
      else auth.reject(['password'])
    }).on('ready', () => connection.on('session', accept => accept().on('sftp', (_allow, deny) => deny())))
  })
  disabled.listen(0, '127.0.0.1')
  await once(disabled, 'listening')
  try {
    const profile = {...server, port: (disabled.address() as AddressInfo).port}
    await expect(sessions.connect('tab', profile, server.password, approve)).rejects.toThrow('SFTP')
    expect(() => sessions.remote('tab')).toThrow()
    await sessions.connect('tab', server, server.password, approve)
    expect(await sessions.remote('tab').list('/')).toEqual([])
    await server.stop()
    serverStopped = true
    await vi.waitFor(() => expect(dropped).toHaveBeenCalledWith('tab'))
    expect(() => sessions.remote('tab')).toThrow()
  } finally {
    const close = once(disabled, 'close')
    disabled.close()
    await close
  }
})
