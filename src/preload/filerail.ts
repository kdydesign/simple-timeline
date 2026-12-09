import {contextBridge, ipcRenderer, webUtils} from 'electron'
import {fileRailChannel, fileRailTransferEntryLimit, fileRailConflictChannel, fileRailConflictClosedChannel, fileRailDisconnectedChannel, fileRailProgressChannel, isFileRailIdentifier, type FileRailApi} from '../shared/filerail'

type Command = Exclude<keyof FileRailApi, 'onConflict' | 'onConflictClosed' | 'onDisconnected' | 'onTransferProgress' | 'dropFiles'>
async function invoke<K extends Command>(command: K, ...args: Parameters<FileRailApi[K]>): Promise<Awaited<ReturnType<FileRailApi[K]>>> {
  const result = await ipcRenderer.invoke(fileRailChannel, command, ...args)
  if (!result.ok) throw new Error(result.message)
  return result.value
}
function workspaceArgument(id?: string): [] | [string] {
  if (id === undefined) return []
  if (!isFileRailIdentifier(id)) throw new TypeError('Invalid FileRail workspaceId')
  return [id]
}
function subscribe<T>(channel: string, callback: (value: T) => void) {
  const listener = (_event: Electron.IpcRendererEvent, value: T) => callback(value)
  ipcRenderer.on(channel, listener)
  return () => { ipcRenderer.removeListener(channel, listener) }
}
contextBridge.exposeInMainWorld('fileRail', {
  profiles: () => invoke('profiles'),
  saveProfile: input => invoke('saveProfile', input),
  updateProfile: (id, input) => invoke('updateProfile', id, input),
  deleteProfile: id => invoke('deleteProfile', id),
  connect: (id, profile, password) => invoke('connect', id, profile, password),
  disconnect: id => invoke('disconnect', id),
  browse: (side, target) => invoke('browse', side, target),
  create: (location, name, kind) => invoke('create', location, name, kind),
  rename: (location, name, newName) => invoke('rename', location, name, newName),
  remove: (location, name, confirmed) => invoke('remove', location, name, confirmed),
  copy: (location, names) => invoke('copy', location, names),
  async transfer(source, names, destination, workspaceId) {
    return invoke('transfer', source, names, destination, ...workspaceArgument(workspaceId))
  },
  async dropFiles(destination, files, workspaceId) {
    // Only OS-backed File objects from the drop expose paths in the isolated world.
    if (!Array.isArray(files)) throw new TypeError('Invalid FileRail file selection')
    const paths: string[] = []
    if (files.length <= fileRailTransferEntryLimit) {
      for (let index = 0; index < files.length; index++) {
        const path = webUtils.getPathForFile(files[index])
        if (!path) {
          // Main reports invalid native selections in the active app language.
          paths.length = 0
          break
        }
        paths.push(path)
      }
    }
    const result = await ipcRenderer.invoke(fileRailChannel, 'dropFiles', destination, paths, ...workspaceArgument(workspaceId))
    if (!result.ok) throw new Error(result.message)
  },
  async paste(destination, workspaceId) { return invoke('paste', destination, ...workspaceArgument(workspaceId)) },
  resolveConflict: (id, decision) => invoke('resolveConflict', id, decision),
  onTransferProgress: callback => subscribe(fileRailProgressChannel, callback),
  onConflict: callback => subscribe(fileRailConflictChannel, callback),
  onConflictClosed: callback => subscribe(fileRailConflictClosedChannel, callback),
  onDisconnected: callback => subscribe(fileRailDisconnectedChannel, callback),
} satisfies FileRailApi)
