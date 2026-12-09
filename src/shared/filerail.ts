export const fileRailTransferEntryLimit = 100_000
export const fileRailChannel = 'filerail:command'
export const fileRailConflictChannel = 'filerail:conflict'
export const fileRailConflictClosedChannel = 'filerail:conflict-closed'
export const fileRailProgressChannel = 'filerail:transfer-progress'
export const fileRailDisconnectedChannel = 'filerail:disconnected'

export function isFileRailIdentifier(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value)
}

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
export interface FileRailTransferProgress {
  /** Identifies the workspace that started this operation, independently of either filesystem. */
  workspaceId?: string
  source: FileRailSide
  destination: FileRailSide
  phase: 'preparing' | 'transferring' | 'waiting' | 'completed'
  name: string
  transferredBytes: number
  totalBytes: number | null
}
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
export type FileRailServerIdentity = Pick<FileRailProfile, 'name' | 'host' | 'port' | 'username'>
export interface FileRailConflict {
  id: string
  name: string
  sourceSide: FileRailSide['side']
  destinationSide: FileRailSide['side']
  sourceServer?: FileRailServerIdentity
  destinationServer?: FileRailServerIdentity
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
  deleteProfile(id: string): Promise<void>
  connect(tabId: string, profileId: string, password: string): Promise<void>
  disconnect(tabId: string): Promise<void>
  browse(side: FileRailSide, target: { path: string } | { address: string } | { home: true } | { initial: true; profileId?: string }): Promise<FileRailListing>
  create(location: FileRailLocation, name: string, kind: 'file' | 'directory'): Promise<void>
  rename(location: FileRailLocation, name: string, newName: string): Promise<void>
  remove(location: FileRailLocation, name: string, confirmed: true): Promise<void>
  copy(location: FileRailLocation, names: string[]): Promise<void>
  transfer(source: FileRailLocation, names: string[], destination: FileRailLocation, workspaceId?: string): Promise<void>
  dropFiles(destination: FileRailLocation, files: File[], workspaceId?: string): Promise<void>
  paste(destination: FileRailLocation, workspaceId?: string): Promise<void>
  onTransferProgress(callback: (progress: FileRailTransferProgress | null) => void): () => void
  onConflictClosed(callback: (id: string) => void): () => void
  onDisconnected(callback: (tabId: string) => void): () => void
  onConflict(callback: (conflict: FileRailConflict) => void): () => void
  resolveConflict(id: string, decision: FileRailDecision): Promise<void>
}
