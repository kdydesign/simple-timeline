import {randomUUID} from 'node:crypto'
import path from 'node:path'
import {clipboard, dialog, ipcMain, shell, type BrowserWindow, type IpcMainInvokeEvent} from 'electron'
import {fileRailChannel, fileRailConflictChannel, fileRailConflictClosedChannel, fileRailDisconnectedChannel, fileRailProgressChannel, type FileRailDecision, type FileRailProfileInput} from '../../shared/filerail'
import {tr} from '../../shared/locale'
import {FileClipboard} from './clipboard'
import {FileRailServiceError} from './errors'
import {LocalFileSystem} from './filesystem'
import {FileRailProfiles} from './profiles'
import {assertListedDirectory, browseAddress, DirectoryScope, entryName, identifier, invalid, record} from './scope'
import {FileRailSessions, type FileRailHostKey} from './sessions'
import {copyEntries, localTransferFileSystem, validateTransferName, type TransferConflict, type TransferProgress} from './transfer'

interface Selection {source: DirectoryScope; directory?: string; paths: string[]}
interface ClipboardSource {token: string; directory: string}

export function registerFileRailIpc(window: BrowserWindow, url: string, profile: string, blocked: () => boolean) {
  const profiles = new FileRailProfiles(path.join(profile, 'filerail-profiles.json'))
  const local = new LocalFileSystem(p => shell.trashItem(p))
  const tabs = new Map<string, DirectoryScope>()
  const prompts = new Map<string, AbortController>()
  let localScope = new DirectoryScope({side: 'local'})
  let files = new FileClipboard<ClipboardSource>(clipboard)
  let closing = false
  let transfer: {abort: AbortController; scopes: Set<DirectoryScope>; finished: Promise<void>} | undefined
  let conflict: {id: string; resolve(decision: FileRailDecision): void; canOverwrite: boolean; paths: typeof path.posix} | undefined
  const pending = new Set<Promise<unknown>>()

  function available() {
    return !closing && !blocked() && !window.isDestroyed() && !window.webContents.isDestroyed() && window.webContents.mainFrame.url === url
  }
  function clearTab(tabId: string) {
    const scope = tabs.get(tabId)
    if (scope && transfer?.scopes.has(scope)) transfer.abort.abort()
    prompts.get(tabId)?.abort()
    prompts.delete(tabId)
    tabs.delete(tabId)
  }
  // Let a cancelled transfer clean up staged files while its original connection is usable.
  function disconnect(tabId: string) {
    const scope = tabs.get(tabId)
    const task = scope && transfer?.scopes.has(scope) ? transfer : undefined
    clearTab(tabId)
    const close = sessions.detach(tabId)
    if (!task) return close()
    const timer = setTimeout(close, 3000)
    const cleanup = task.finished.finally(() => {clearTimeout(timer); close()})
    pending.add(cleanup)
    void cleanup.finally(() => pending.delete(cleanup))
    return cleanup
  }
  const sessions = new FileRailSessions(path.join(profile, 'filerail-known-hosts.json'), id => {
    clearTab(id)
    if (available()) window.webContents.send(fileRailDisconnectedChannel, id)
  })
  function scopeFor(value: unknown) {
    const side = record(value)
    if (side.side === 'local') return localScope
    const scope = side.side === 'remote' && tabs.get(identifier(side.tabId))
    if (!scope) throw invalid()
    return scope
  }
  function filesystem(scope: DirectoryScope) {
    return scope.side.side === 'local' ? local : sessions.remote(scope.side.tabId)
  }
  function transferFs(scope: DirectoryScope) {
    return scope.side.side === 'local' ? localTransferFileSystem : sessions.remote(scope.side.tabId)
  }
  async function approve(scope: DirectoryScope, key: FileRailHostKey) {
    if (scope.side.side !== 'remote' || tabs.get(scope.side.tabId) !== scope || !available()) return false
    const tabId = scope.side.tabId
    const controller = new AbortController()
    prompts.set(tabId, controller)
    try {
      const host = key.host.includes(':') ? '[' + key.host + ']' : key.host
      const details = [tr('서버 주소') + '\n' + host + ':' + key.port]
      if (key.previousFingerprint) details.push(tr('이전 지문') + '\n' + key.previousFingerprint)
      details.push(tr('현재 지문') + '\n' + key.fingerprint, tr('서버 관리자가 제공한 지문과 일치하는지 확인하세요.'))
      const choice = await dialog.showMessageBox(window, {
        type: key.previousFingerprint ? 'warning' : 'question', title: tr('SSH 호스트 키 확인'),
        message: key.previousFingerprint ? tr('서버의 호스트 키가 변경되었습니다.') : tr('호스트 키 확인'),
        detail: details.join('\n\n'), buttons: [tr('취소'), tr('지문 승인')], defaultId: 0, cancelId: 0, noLink: true, signal: controller.signal,
      })
      return choice.response === 1 && !controller.signal.aborted && tabs.get(tabId) === scope && available()
    } finally {
      if (prompts.get(tabId) === controller) prompts.delete(tabId)
    }
  }
  async function askConflict(info: TransferConflict, signal: AbortSignal, source: DirectoryScope, destination: DirectoryScope): Promise<FileRailDecision> {
    if (signal.aborted || !available()) throw invalid()
    const id = randomUUID()
    const paths = destination.side.side === 'local' ? path : path.posix
    let cancel: (() => void) | undefined
    try {
      return await new Promise<FileRailDecision>((resolve, reject) => {
        cancel = () => reject(invalid())
        signal.addEventListener('abort', cancel, {once: true})
        conflict = {id, resolve, canOverwrite: info.canOverwrite, paths}
        window.webContents.send(fileRailConflictChannel, {
          id, name: paths.basename(info.destinationPath), sourceSide: source.side.side, destinationSide: destination.side.side,
          sourceServer: source.server, destinationServer: destination.server,
          sourcePath: info.sourcePath, destination: info.destinationPath, canOverwrite: info.canOverwrite,
        })
      })
    } finally {
      if (cancel) signal.removeEventListener('abort', cancel)
      if (conflict?.id === id) {
        conflict = undefined
        if (available()) window.webContents.send(fileRailConflictClosedChannel, id)
      }
    }
  }
  function selectedPaths(scope: DirectoryScope, directory: string, names: unknown) {
    if (!Array.isArray(names) || !names.length) throw invalid()
    return names.map(name => scope.child(directory, name))
  }
  async function readSelection(): Promise<Selection> {
    const copied = await files.read()
    if (!copied.paths.length) throw new FileRailServiceError(tr("복사할 파일이나 폴더를 다시 선택하세요."))
    if (copied.external) return {source: localScope, paths: copied.paths}
    const source = [localScope, ...tabs.values()].find(s => s.token === copied.source.token)
    if (!source) throw new FileRailServiceError(tr("복사할 파일이나 폴더를 다시 선택하세요."))
    return {source, directory: copied.source.directory, paths: copied.paths}
  }
  async function transferTo(destination: DirectoryScope, directory: string, selection?: Selection, workspaceId?: unknown) {
    const display = workspaceId === undefined ? {} : {workspaceId: identifier(workspaceId)}
    if (transfer) throw new FileRailServiceError(tr("진행 중인 파일 전송을 마친 뒤 다시 시도하세요."))
    let finish!: () => void
    const finished = new Promise<void>(resolve => {finish = resolve})
    const task = {abort: new AbortController(), scopes: new Set([destination]), finished}
    transfer = task
    let showingProgress = false
    function clearProgress() {
      if (showingProgress && available()) window.webContents.send(fileRailProgressChannel, null)
      showingProgress = false
    }
    task.abort.signal.addEventListener('abort', clearProgress, {once:true})
    try {
      const {source, paths, directory: parent} = selection ?? await readSelection()
      if (task.abort.signal.aborted || !available()) throw invalid()
      task.scopes.add(source)
      function report(value: TransferProgress) {
        if (task.abort.signal.aborted || !available()) return
        showingProgress = true
        window.webContents.send(fileRailProgressChannel, {...value, ...display, source:source.side, destination:destination.side})
      }
      report({phase:'preparing', name:'', transferredBytes:0, totalBytes:null})
      const from = transferFs(source)
      const to = transferFs(destination)
      await assertListedDirectory(to, directory)
      if (parent) await assertListedDirectory(from, parent)
      return await copyEntries(from, paths, to, directory, info => askConflict(info, task.abort.signal, source, destination), task.abort.signal, report)
    } finally {
      task.abort.signal.removeEventListener('abort', clearProgress)
      clearProgress()
      if (transfer === task) transfer = undefined
      finish()
    }
  }
  async function dispatch(event: IpcMainInvokeEvent, method: unknown, args: unknown[]) {
    if (!available() || event.sender !== window.webContents || !event.senderFrame || event.senderFrame !== window.webContents.mainFrame || event.senderFrame.url !== url) throw invalid()
    const [a, b, c, d] = args
    if (method === 'profiles' && !args.length) return profiles.list()
    if (method === 'deleteProfile' && args.length === 1) return profiles.delete(identifier(a))
    if ((method === 'saveProfile' && args.length === 1) || (method === 'updateProfile' && args.length === 2)) {
      const v = record(method === 'saveProfile' ? a : b)
      if (Object.keys(v).some(k => !['name','host','port','username','localStart','remoteStart'].includes(k))) throw invalid()
      const input = v as unknown as FileRailProfileInput
      return method === 'saveProfile' ? profiles.save(input) : profiles.update(identifier(a), input)
    }
    if (method === 'disconnect' && args.length === 1) {
      const tabId = identifier(a)
      return disconnect(tabId)
    }
    if (method === 'connect' && args.length === 3) {
      const tabId = identifier(a)
      const saved = profiles.get(identifier(b))
      if (typeof c !== 'string') throw invalid()
      void disconnect(tabId)
      const {name, host, port, username} = saved
      const scope = new DirectoryScope({side: 'remote', tabId}, saved.remoteStart, {name, host, port, username})
      tabs.set(tabId, scope)
      try {
        await sessions.connect(tabId, saved, c, key => approve(scope, key))
      } catch (error) {
        if (tabs.get(tabId) === scope) clearTab(tabId)
        throw error
      }
      return
    }
    if (method === 'resolveConflict' && args.length === 2) {
      const v = record(b)
      if (!conflict || conflict.id !== a) throw invalid()
      if (v.action === 'rename') {
        const name = entryName(v.name)
        validateTransferName(conflict.paths, name)
        return conflict.resolve({action: v.action, name})
      }
      if (v.action === 'skip' || (v.action === 'overwrite' && conflict.canOverwrite)) return conflict.resolve({action: v.action})
      throw invalid()
    }
    const scope = scopeFor(a)
    const fs = filesystem(scope)
    if (method === 'browse' && args.length === 2) {
      const target = record(b)
      let directory: string
      if (Object.hasOwn(target, 'address')) {
        if (Object.keys(target).length !== 1) throw invalid()
        directory = browseAddress(scope.side.side === 'local' ? path : path.posix, target.address)
      } else if (target.home === true) {
        directory = fs.home
      } else if (target.initial === true) {
        const localProfile = scope.side.side === 'local' && target.profileId !== undefined
          ? profiles.get(identifier(target.profileId)) : undefined
        directory = (scope.side.side === 'remote' ? scope.remoteStart : localProfile?.localStart) ?? fs.home
      } else {
        directory = scope.navigationPath(target.path)
      }
      const listing = await fs.browse(directory).catch((error: unknown) => {
        const code = (error as {code?: string | number} | undefined)?.code
        if (['ENOENT', 'ENOTDIR', 2].includes(code ?? '')) {
          throw new FileRailServiceError(tr("폴더를 찾을 수 없습니다. 경로를 확인하세요."))
        }
        if (['EACCES', 'EPERM', 3].includes(code ?? '')) {
          throw new FileRailServiceError(tr("폴더를 열 권한이 없습니다."))
        }
        throw error
      })
      scope.recordListing(listing)
      return listing
    }
    const directory = scope.listedDirectory(record(a).path)
    if (method === 'create' && args.length === 3 && (c === 'file' || c === 'directory')) return fs.create(directory, entryName(b), c)
    if (method === 'rename' && args.length === 3) {
      scope.child(directory, b)
      return fs.rename(directory, entryName(b), entryName(c))
    }
    if (method === 'remove' && args.length === 3 && c === true) {
      scope.child(directory, b)
      return fs.remove(directory, entryName(b))
    }
    if (method === 'copy' && args.length === 2) {
      return files.copy({token: scope.token, directory}, selectedPaths(scope, directory, b))
    }
    if (method === 'dropFiles' && (args.length === 2 || args.length === 3)) {
      if (scope.side.side !== 'remote' || !Array.isArray(b) || !b.length ||
        b.some(item => typeof item !== 'string' || item.includes('\0') || !path.isAbsolute(item))) throw invalid()
      return transferTo(scope, directory, {source: localScope, paths: b}, c)
    }
    if (method === 'paste' && (args.length === 1 || args.length === 2)) return transferTo(scope, directory, undefined, b)
    if (method === 'transfer' && (args.length === 3 || args.length === 4)) {
      const destination = scopeFor(c)
      return transferTo(destination, destination.transferDirectory(record(c).path), {
        source: scope, directory, paths: selectedPaths(scope, directory, b),
      }, d)
    }
    throw invalid()
  }

  ipcMain.handle(fileRailChannel, async (event, method: unknown, ...args: unknown[]) => {
    const work = dispatch(event, method, args)
    pending.add(work)
    try {
      return {ok: true, value: await work}
    } catch (error) {
      return {ok: false, message: error instanceof FileRailServiceError ? error.message : tr("파일 작업을 완료하지 못했습니다. 경로와 접근 권한을 확인하세요.")}
    } finally {
      pending.delete(work)
    }
  })
  function resetDocument() {
    transfer?.abort.abort()
    for (const tabId of tabs.keys()) void disconnect(tabId)
    sessions.closeAll()
    files = new FileClipboard<ClipboardSource>(clipboard)
    localScope = new DirectoryScope({side: 'local'})
  }
  return {
    resetDocument,
    async shutdown() {
      closing = true
      resetDocument()
      await Promise.allSettled(pending)
    },
    dispose() { ipcMain.removeHandler(fileRailChannel) },
  }
}
