import { randomUUID } from 'node:crypto'
import { constants, type ReadStream } from 'node:fs'
import { lstat, mkdir, mkdtemp, open, readFile, readdir, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { UPDATE_PROTOCOL_VERSION, UPDATE_TARGETS, type UpdateTarget, compareStableVersions, type UpdateCatalogState, type UpdateFile, type UpdateFileId, type UpdatePublication, type UpdateRelease, type UpdateStatus } from '../../shared/updates'
import { extractUpdateBundle, hashUpdateFile, parseUpdateManifest, validateBundleDirectory } from './bundle'

export interface UpdateCatalogOptions { root: string; hostId: string; hostVersion: string; hostSourceSha: string }
export interface UpdateFileLease { file: UpdateFile; stream: ReadStream; release(): void }
export class UpdateHostMismatchError extends Error {
  readonly code = 'HOST_MISMATCH'
  constructor() { super('Update must match installed host version and source') }
}
interface TargetCatalog {
  current: UpdateRelease | null
  candidate: UpdateRelease | null
  publication: UpdatePublication | null
  fingerprints: Record<string,string>
}
interface StoredCatalog {
  schemaVersion: 2
  revision: number
  publisherPin?: string
  targets: Record<UpdateTarget,TargetCatalog>
}
const emptyTarget = ():TargetCatalog => ({current:null,candidate:null,publication:null,fingerprints:{}})
const emptyCatalog = ():StoredCatalog => ({schemaVersion:2,revision:0,targets:{'win32-x64':emptyTarget(),'darwin-arm64':emptyTarget()}})
function targetOf(release:UpdateRelease):UpdateTarget {return release.manifest.platform==='darwin'?'darwin-arm64':'win32-x64'}
function directoryName(release:UpdateRelease):string {
  // Existing installations keep their original Windows package directory.
  return release.manifest.platform==='darwin' ? 'darwin-arm64-'+release.manifest.version : release.manifest.version
}
const clone = <T>(value: T): T => structuredClone(value)
/** One instance per app process. Electron's single-instance lock supplies the process boundary. */
export class UpdateCatalog {
  private data: StoredCatalog = emptyCatalog()
  private queue: Promise<unknown> = Promise.resolve()
  private leases = new Map<string, number>()
  private cleanupPending = false
  private constructor(private readonly options: UpdateCatalogOptions) {}
  static async open(options: UpdateCatalogOptions): Promise<UpdateCatalog> {
    compareStableVersions(options.hostVersion, options.hostVersion)
    if (!options.hostId || !/^[a-f0-9]{40}$/.test(options.hostSourceSha)) throw new Error('Invalid host identity')
    const catalog = new UpdateCatalog(options)
    await mkdir(options.root, { recursive: true, mode: 0o700 })
    if (!(await lstat(options.root)).isDirectory() || (await lstat(options.root)).isSymbolicLink()) throw new Error('Invalid update root')
    try {
      const path = join(options.root, 'catalog.json'), info = await lstat(path)
      if (!info.isFile() || info.size > 16 * 1024 ** 2) throw new Error('Invalid catalog file')
      catalog.data = catalog.parse(JSON.parse(await readFile(path, 'utf8')))
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('Update catalog corrupt; distribution stopped', { cause: error }) }
    let obsolete = false
    for (const lane of Object.values(catalog.data.targets)) {
      for (const release of [lane.current,lane.candidate]) {
        if (!release) continue
        const verified = await validateBundleDirectory(join(options.root,directoryName(release)))
        if (verified.releaseId !== release.releaseId || JSON.stringify(verified.manifest) !== JSON.stringify(release.manifest)) throw new Error('Registered update files changed; distribution stopped')
      }
      if (lane.publication && (!catalog.matchesHost(lane.publication) || lane.publication.hostId !== options.hostId)) obsolete = true
    }
    if (obsolete) await catalog.withdraw()
    await catalog.cleanup()
    return catalog
  }
  private parse(value: unknown): StoredCatalog {
    const data = value as {schemaVersion:number;revision:number;publisherPin?:string;targets?:Record<UpdateTarget,TargetCatalog>}
    if (!data || ![1,2].includes(data.schemaVersion) || !Number.isSafeInteger(data.revision) || data.revision < 0) throw new Error('Invalid catalog')
    if (data.publisherPin !== undefined && (typeof data.publisherPin !== 'string' || !/^[a-f0-9]{64}$/.test(data.publisherPin))) throw new Error('Invalid stored publisher pin')
    const parsed=emptyCatalog()
    parsed.revision=data.revision
    parsed.publisherPin=data.publisherPin
    for (const target of UPDATE_TARGETS) {
      if (data.schemaVersion===1 && target!=='win32-x64') continue
      const lane=data.schemaVersion===1 ? value as TargetCatalog : data.targets?.[target]
      if (!lane || !lane.fingerprints || typeof lane.fingerprints!=='object' || Array.isArray(lane.fingerprints)) throw new Error('Invalid catalog target')
      for (const [version,digest] of Object.entries(lane.fingerprints)) {
        compareStableVersions(version,version)
        if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error('Invalid immutable fingerprint')
      }
      const parseRelease = (raw:UpdateRelease|null):UpdateRelease|null => {
        if(raw===null) return null
        if(!raw || !/^[a-f0-9]{64}$/.test(raw.releaseId)) throw new Error('Invalid stored release')
        const release={releaseId:raw.releaseId,manifest:parseUpdateManifest(raw.manifest)}
        if(targetOf(release)!==target || lane.fingerprints[release.manifest.version]!==release.releaseId) throw new Error('Invalid stored fingerprint')
        return release
      }
      const current=parseRelease(lane.current), candidate=parseRelease(lane.candidate)
      let publication:UpdatePublication|null=null
      if(lane.publication!==null) {
        const p=lane.publication
        if(!p || p.protocolVersion!==1 || typeof p.hostId!=='string' || !/^[a-f0-9-]{36}$/.test(p.publicationId) || p.revision!==data.revision || !current || JSON.stringify(parseRelease(p))!==JSON.stringify(current)) throw new Error('Invalid publication')
        publication={...current,protocolVersion:1,hostId:p.hostId,publicationId:p.publicationId,revision:p.revision}
      }
      parsed.targets[target]={current,candidate,publication,fingerprints:{...lane.fingerprints}}
    }
    return parsed
  }
  status(publisherPin?:string,target:UpdateTarget='win32-x64'):UpdateCatalogState {
    const {current,candidate,publication}=this.data.targets[target]
    return clone({revision:this.data.revision,current,candidate,publication:this.data.publisherPin===publisherPin ? publication : null, cleanupPending:this.cleanupPending})
  }
  wireStatus(publisherPin?:string,target:UpdateTarget='win32-x64'):UpdateStatus {
    return {protocolVersion:UPDATE_PROTOCOL_VERSION,hostId:this.options.hostId,revision:this.data.revision,publication:this.status(publisherPin,target).publication}
  }
  private exclusive<T>(operation: () => Promise<T>): Promise<T> { const next = this.queue.then(operation); this.queue = next.catch(() => {}); return next }
  private matchesHost(release: UpdateRelease): boolean { return release.manifest.version === this.options.hostVersion && release.manifest.sourceSha === this.options.hostSourceSha }
  private async save(next: StoredCatalog): Promise<void> {
    const temp = join(this.options.root, `.catalog-${randomUUID()}.tmp`)
    try {
      const file = await open(temp, 'wx', 0o600)
      try { await file.writeFile(JSON.stringify(next)); await file.sync() } finally { await file.close() }
      await rename(temp, join(this.options.root, 'catalog.json'))
      this.data = next
    } finally { await rm(temp, { force: true }).catch(() => { this.cleanupPending = true }) }
  }
  importBundle(zipPath: string): Promise<UpdateCatalogState> {
    return this.exclusive(async () => {
      const temp = await mkdtemp(join(this.options.root, '.import-'))
      try {
        const release = await extractUpdateBundle(zipPath, temp), target=targetOf(release), lane=this.data.targets[target]
        const version = release.manifest.version, known = lane.fingerprints[version]
        if (known && known !== release.releaseId) throw new Error('Immutable version already has different bytes')
        const existing = [lane.current, lane.candidate].find(r => r?.releaseId === release.releaseId)
        if (existing) {
          if (existing.releaseId === lane.current?.releaseId && lane.candidate && lane.candidate.releaseId !== existing.releaseId) {
            const next = clone(this.data); next.targets[target].candidate = null
            await this.save(next); await this.cleanup()
          }
          return this.status(undefined,target)
        }
        const destination = join(this.options.root, directoryName(release))
        // Recover only an exact completed directory left by a crash before catalog commit.
        try { const orphan = await validateBundleDirectory(destination); if (orphan.releaseId !== release.releaseId) throw new Error('Immutable version directory differs') }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; await rename(temp, destination) }
        const next = clone(this.data); next.targets[target].candidate = release; next.targets[target].fingerprints[version] = release.releaseId
        try { await this.save(next) } catch (error) { await this.cleanup(); throw error }
        await this.cleanup()
        return this.status(undefined,target)
      } finally { await rm(temp, { recursive: true, force: true }).catch(() => { this.cleanupPending = true }) }
    })
  }
  publish(publisherPin?: string): Promise<UpdatePublication> {
    return this.exclusive(async () => {
      if (publisherPin !== undefined && !/^[a-f0-9]{64}$/.test(publisherPin)) throw new Error('Invalid publisher pin')
      const next = clone(this.data)
      next.revision++
      if (!Number.isSafeInteger(next.revision)) throw new Error('Update revision exhausted')
      let first:UpdatePublication|undefined
      for (const target of UPDATE_TARGETS) {
        const lane=next.targets[target],release=lane.candidate ?? lane.current
        lane.publication=null
        if (!release) continue
        // A retained package for the previous app version stays available for inspection.
        if (!this.matchesHost(release)) {
          if(lane.candidate) throw new UpdateHostMismatchError()
          continue
        }
        const verified=await validateBundleDirectory(join(this.options.root,directoryName(release)))
        if (verified.releaseId!==release.releaseId) throw new Error('Registered update files changed')
        lane.publication={...release,protocolVersion:1,hostId:this.options.hostId,revision:next.revision,publicationId:randomUUID()}
        lane.current=release
        lane.candidate=null
        first??=lane.publication
      }
      if(!first) {
        if(Object.values(next.targets).some(lane=>lane.current)) throw new UpdateHostMismatchError()
        throw new Error('No registered update')
      }
      next.publisherPin=publisherPin
      await this.save(next);await this.cleanup()
      return clone(first)
    })
  }
  withdraw(onlyIfPublished = false): Promise<UpdateCatalogState> {
    return this.exclusive(async () => {
      if (onlyIfPublished && !Object.values(this.data.targets).some(lane=>lane.publication)) return this.status()
      const next=clone(this.data);next.revision++;next.publisherPin=undefined
      if (!Number.isSafeInteger(next.revision)) throw new Error('Update revision exhausted')
      for(const lane of Object.values(next.targets)) lane.publication=null
      await this.save(next);return this.status()
    })
  }
  readFile(releaseId: string, fileId: UpdateFileId, publisherPin?: string): Promise<UpdateFileLease> {
    return this.exclusive(async () => {
      const publication = this.data.publisherPin===publisherPin && Object.values(this.data.targets).find(lane=>lane.publication?.releaseId===releaseId)?.publication
      if (!publication || publication.releaseId !== releaseId) throw new Error('Update is no longer published')
      const file = publication.manifest.files.find(f => f.id === fileId)
      if (!file) throw new Error('Unknown update file')
      const path = join(this.options.root, directoryName(publication), file.name), actual = await hashUpdateFile(path)
      if (actual.sha256 !== file.sha256 || actual.sha512 !== file.sha512 || actual.size !== file.size) throw new Error('Published update file changed')
      const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
      this.leases.set(releaseId, (this.leases.get(releaseId) ?? 0) + 1)
      const stream = handle.createReadStream(); let released = false
      const release = () => {
        if (released) return; released = true
        stream.destroy(); this.leases.set(releaseId, Math.max(0, (this.leases.get(releaseId) ?? 1) - 1))
        void this.exclusive(() => this.cleanup())
      }
      stream.once('close', release)
      return { file: clone(file), stream, release }
    })
  }
  private async cleanup(): Promise<void> {
    this.cleanupPending = false
    try {
      const keep = new Set(Object.values(this.data.targets).flatMap(lane=>[lane.current,lane.candidate].filter((r):r is UpdateRelease=>r!==null).map(directoryName)))
      for (const entry of await readdir(this.options.root, { withFileTypes: true })) {
        // Only owned bundle/staging names; member cache and user files are outside this cleanup.
        const version = /^(?:darwin-arm64-)?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(entry.name)
        const mac=entry.name.startsWith('darwin-arm64-')
        const fingerprint=this.data.targets[mac?'darwin-arm64':'win32-x64'].fingerprints[entry.name.replace(/^darwin-arm64-/,'')]
        if (version && (keep.has(entry.name) || (this.leases.get(fingerprint) ?? 0) > 0)) continue
        if ((version && entry.isDirectory()) || /^\.import-/.test(entry.name) || /^\.catalog-[a-f0-9-]+\.tmp$/.test(entry.name)) {
          try { await rm(join(this.options.root, entry.name), { recursive: true, force: true }) } catch { this.cleanupPending = true }
        }
      }
    } catch { this.cleanupPending = true }
  }
}
