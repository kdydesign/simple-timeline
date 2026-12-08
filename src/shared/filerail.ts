export const fileRailChannel = 'filerail:command'
export const fileRailConflictChannel = 'filerail:conflict'
export const fileRailConflictClosedChannel = 'filerail:conflict-closed'
export const fileRailDisconnectedChannel = 'filerail:disconnected'

export interface FileRailProfileInput {
  name: string
  host: string
  port: number
  username: string
  localStart?: string
  remoteStart?: string
}
export interface FileRailProfile extends FileRailProfileInput {
  id: string
}
export type FileRailSide = { side: 'local' } | { side: 'remote'; tabId: string }
export type FileRailLocation = FileRailSide & { path: string }
export interface FileRailEntry {
  name: string
  path: string
  kind: 'file' | 'directory' | 'symlink' | 'other'
  size: number | null
  modifiedAt: number | null
}
export interface FileRailListing {
  path: string
  root: string
  parent: string
  home: string
  entries: FileRailEntry[]
}
export interface FileRailConflict {
  id: string
  name: string
  destination: string
  sourcePath: string
  canOverwrite: boolean
}
export type FileRailDecision =
  | { action: 'overwrite' }
  | { action: 'rename'; name: string }
  | { action: 'skip' }
export interface FileRailApi {
  profiles(): Promise<FileRailProfile[]>
  saveProfile(input: FileRailProfileInput): Promise<FileRailProfile>
  updateProfile(id: string, input: FileRailProfileInput): Promise<FileRailProfile>
  connect(tabId: string, profileId: string, password: string): Promise<void>
  disconnect(tabId: string): Promise<void>
  browse(side: FileRailSide, target: { path: string } | { address: string } | { home: true } | { initial: true; profileId?: string }): Promise<FileRailListing>
  create(location: FileRailLocation, name: string, kind: 'file' | 'directory'): Promise<void>
  rename(location: FileRailLocation, name: string, newName: string): Promise<void>
  remove(location: FileRailLocation, name: string, confirmed: true): Promise<void>
  copy(location: FileRailLocation, names: string[]): Promise<void>
  transfer(source: FileRailLocation, names: string[], destination: FileRailLocation): Promise<void>
  dropFiles(destination: FileRailLocation, files: File[]): Promise<void>
  paste(destination: FileRailLocation): Promise<void>
  onConflictClosed(callback: (id: string) => void): () => void
  onDisconnected(callback: (tabId: string) => void): () => void
  onConflict(callback: (conflict: FileRailConflict) => void): () => void
  resolveConflict(id: string, decision: FileRailDecision): Promise<void>
}
