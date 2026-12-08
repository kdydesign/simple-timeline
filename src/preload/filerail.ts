import {contextBridge, ipcRenderer} from 'electron'
import {fileRailChannel, fileRailConflictChannel, fileRailConflictClosedChannel, fileRailDisconnectedChannel, type FileRailApi} from '../shared/filerail'

type Command = Exclude<keyof FileRailApi, 'onConflict' | 'onConflictClosed' | 'onDisconnected'>
async function invoke<K extends Command>(command: K, ...args: Parameters<FileRailApi[K]>): Promise<Awaited<ReturnType<FileRailApi[K]>>> {
  const result = await ipcRenderer.invoke(fileRailChannel, command, ...args)
  if (!result.ok) throw new Error(result.message)
  return result.value
}
function subscribe<T>(channel: string, callback: (value: T) => void) {
  const listener = (_event: Electron.IpcRendererEvent, value: T) => callback(value)
  ipcRenderer.on(channel, listener)
  return () => { ipcRenderer.removeListener(channel, listener) }
}
contextBridge.exposeInMainWorld('fileRail', {
  profiles: () => invoke('profiles'),
  saveProfile: input => invoke('saveProfile', input),
  connect: (id, profile, password) => invoke('connect', id, profile, password),
  disconnect: id => invoke('disconnect', id),
  browse: (side, target) => invoke('browse', side, target),
  create: (location, name, kind) => invoke('create', location, name, kind),
  rename: (location, name, newName) => invoke('rename', location, name, newName),
  remove: (location, name, confirmed) => invoke('remove', location, name, confirmed),
  copy: (location, names) => invoke('copy', location, names),
  transfer: (source, names, destination) => invoke('transfer', source, names, destination),
  paste: destination => invoke('paste', destination),
  resolveConflict: (id, decision) => invoke('resolveConflict', id, decision),
  onConflict: callback => subscribe(fileRailConflictChannel, callback),
  onConflictClosed: callback => subscribe(fileRailConflictClosedChannel, callback),
  onDisconnected: callback => subscribe(fileRailDisconnectedChannel, callback),
} satisfies FileRailApi)
