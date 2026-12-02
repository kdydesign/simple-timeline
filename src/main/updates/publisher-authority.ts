import { createHash, createPrivateKey, randomBytes, randomUUID, X509Certificate } from 'node:crypto'
import { rmSync, statSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { normalizeIPv4, validatePort, validateSharingIdentity } from '../../domain/sharing'
import type { SharingAddress } from '../../shared/sharing'
import { failure } from '../errors'
import { certificatePin, createHostIdentity, hostServerName, type HostIdentity } from '../sharing/identity'
import { electronSecrets, protectedSecretPath, type ProtectedSecrets } from '../sharing/secrets'
import type { HostTrust } from '../sharing/transport'

export interface PublisherApprovedDevice {
  id: string
  name: string
  ip: string
  installationId: string
  /** Active, installation-bound schedule credential hash. Never leaves the host. */
  enrollment: string
}
export interface PublisherHostScope {
  hostId: string
  datasetId: string
  address: SharingAddress
  devices: PublisherApprovedDevice[]
}
export interface PublisherMemberScope {
  hostId: string
  datasetId: string
  installationId: string
  credentialRef: string
}
interface GrantTarget {
  hostId: string
  datasetId: string
  installationId: string
  publisherDeviceId: string
  publisherName: string
  address: SharingAddress
}
export interface PublisherAclEntry {
  deviceId: string
  installationId: string
  ip: string
  tokenHash: string
}
export interface PublisherGrant extends GrantTarget {
  kind: 'publisher'
  identity: HostIdentity
  acl: PublisherAclEntry[]
}
export interface ReceiverGrant extends GrantTarget {
  kind: 'receiver'
  trust: HostTrust
  localAddress: string
  token: string
}
export type PublisherWireGrant = PublisherGrant | ReceiverGrant | null
interface ReceiverRecord {
  deviceId: string
  installationId: string
  ip: string
  enrollment: string | null
  token: string
}
interface Assignment {
  hostId: string
  datasetId: string
  publisher: PublisherApprovedDevice
  identity: HostIdentity
  receivers: ReceiverRecord[]
}
interface MemberRecord { credentialRef: string; grant: NonNullable<PublisherWireGrant> }
type Current = () => boolean
const always = () => true
const check = (current: Current) => { if (!current()) throw failure('FORBIDDEN') }
const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const token = () => randomBytes(32).toString('hex')
const invalid = (): never => { throw failure('STORAGE_IO') }

function record(raw: unknown, keys: string[]): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) ||
      Object.keys(raw).length !== keys.length || !keys.every(k => Object.hasOwn(raw,k))) invalid()
  return raw as Record<string, unknown>
}
function secret(value: unknown): string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value) ? value : invalid()
}
function name(value: unknown): string {
  return typeof value === 'string' && value.trim() ? value : invalid()
}
function address(raw: unknown): SharingAddress {
  const r = record(raw,['address','port'])
  return { address: normalizeIPv4(r.address), port: validatePort(r.port) }
}
const trustKeys = ['hostId','serverName','certificate','pin']
function parseTrust(value: Record<string, unknown>): HostTrust {
  const hostId = validateSharingIdentity(value.hostId), serverName = hostServerName(hostId)
  const certificate = name(value.certificate), pin = secret(value.pin)
  if (value.serverName !== serverName || certificatePin(certificate) !== pin ||
      !new X509Certificate(certificate).checkHost(serverName)) invalid()
  return {hostId,serverName,certificate,pin}
}
function parseIdentity(raw: unknown): HostIdentity {
  const r = record(raw,[...trustKeys,'privateKey']), trust = parseTrust(r)
  const privateKey = name(r.privateKey)
  if (!new X509Certificate(trust.certificate).checkPrivateKey(createPrivateKey(privateKey))) invalid()
  return { ...trust, privateKey }
}
function parseDevice(raw: unknown): PublisherApprovedDevice {
  const d = record(raw,['id','name','ip','installationId','enrollment'])
  return {id:validateSharingIdentity(d.id),name:name(d.name),ip:normalizeIPv4(d.ip),
    installationId:validateSharingIdentity(d.installationId),enrollment:secret(d.enrollment)}
}
function unique(values: string[]) { if (new Set(values).size !== values.length) invalid() }
function parseAssignment(raw: unknown): Assignment {
  const r = record(raw,['hostId','datasetId','publisher','identity','receivers'])
  if (!Array.isArray(r.receivers)) return invalid()
  const receivers = r.receivers.map((v: unknown) => {
    const x = record(v,['deviceId','installationId','ip','enrollment','token'])
    return {deviceId:validateSharingIdentity(x.deviceId),installationId:validateSharingIdentity(x.installationId),
      ip:normalizeIPv4(x.ip),enrollment:x.enrollment===null ? null : secret(x.enrollment),token:secret(x.token)}
  })
  unique(receivers.map(x => x.deviceId))
  unique(receivers.map(x => x.token))
  const hostId = validateSharingIdentity(r.hostId)
  const identity = parseIdentity(r.identity)
  if (identity.hostId===hostId) invalid()
  return {hostId,datasetId:validateSharingIdentity(r.datasetId),publisher:parseDevice(r.publisher),identity,receivers}
}
function parseGrant(raw: unknown): NonNullable<PublisherWireGrant> {
  const publisher = raw && typeof raw==='object' && 'kind' in raw && raw.kind==='publisher'
  const r = record(raw,['kind','hostId','datasetId','installationId','publisherDeviceId','publisherName','address',
    ...(publisher ? ['identity','acl'] : ['trust','localAddress','token'])])
  const target = {hostId:validateSharingIdentity(r.hostId),datasetId:validateSharingIdentity(r.datasetId),
    installationId:validateSharingIdentity(r.installationId),publisherDeviceId:validateSharingIdentity(r.publisherDeviceId),
    publisherName:name(r.publisherName),address:address(r.address)}
  if (r.kind==='receiver') {
    const trust = parseTrust(record(r.trust,trustKeys))
    if (trust.hostId===target.hostId) invalid()
    return {...target,kind:'receiver',trust,localAddress:normalizeIPv4(r.localAddress),token:secret(r.token)}
  }
  if (!publisher || !Array.isArray(r.acl)) return invalid()
  const identity = parseIdentity(r.identity)
  if (identity.hostId===target.hostId) invalid()
  const acl = r.acl.map((item: unknown) => {
    const e = record(item,['deviceId','installationId','ip','tokenHash'])
    return {deviceId:validateSharingIdentity(e.deviceId),installationId:validateSharingIdentity(e.installationId),
      ip:normalizeIPv4(e.ip),tokenHash:secret(e.tokenHash)}
  })
  unique(acl.map(e=>e.deviceId))
  unique(acl.map(e=>e.tokenHash))
  if (acl.some(e=>e.deviceId===target.publisherDeviceId || e.ip===target.address.address) ||
      !acl.some(e=>e.deviceId===target.hostId && e.installationId===target.hostId)) invalid()
  return {...target,kind:'publisher',identity,acl}
}
function sameTeam(a: {hostId:string;datasetId:string}, b: {hostId:string;datasetId:string}) {
  return a.hostId===b.hostId && a.datasetId===b.datasetId
}
function matchesScope(grant: NonNullable<PublisherWireGrant>, scope: PublisherMemberScope) {
  return sameTeam(grant,scope) && grant.installationId===scope.installationId
}
function parseMember(raw: unknown): MemberRecord {
  const m = record(raw,['credentialRef','grant'])
  return {credentialRef:name(m.credentialRef),grant:parseGrant(m.grant)}
}

function protectedSlot<T>(profile: string, label: string, secrets: () => Promise<ProtectedSecrets>, parse: (raw:unknown)=>T) {
  // The two singleton slots have stable references. Absence means host-default on existing installations.
  const ref = hash('WorkRail delegated updates v1 '+label).slice(0,32)
  const path = protectedSecretPath(profile,ref)
  let cached: T | null | undefined
  const exists = () => !!statSync(path,{throwIfNoEntry:false})
  return {
    exists,
    matches: (value:T) => isDeepStrictEqual(value,cached),
    async read(current: Current) {
      check(current)
      if (cached===undefined) {
        if (!exists()) cached=null
        else {
          const value = parse(await (await secrets()).read(ref,current))
          check(current)
          cached=value
        }
      }
      return cached
    },
    async write(value: T, current: Current) {
      // A cancellation can arrive after the vault has atomically replaced the file.
      // Reload the durable result on the next access if this operation cannot publish it.
      cached=undefined
      await (await secrets()).write(ref,value,current)
      check(current)
      cached=value
    },
    clear() { rmSync(path,{force:true}); cached=null },
  }
}
function serialized() {
  let pending: Promise<unknown> = Promise.resolve()
  return <T>(operation:()=>Promise<T>) => {
    const next = pending.then(operation)
    pending = next.catch(()=>{})
    return next
  }
}
function receiversFor(h: PublisherHostScope, p: PublisherApprovedDevice, stored: ReceiverRecord[]) {
  const devices = [
    {deviceId:h.hostId,installationId:h.hostId,enrollment:null,ip:h.address.address},
    ...h.devices.filter(d=>d.id!==p.id).map(d=>({deviceId:d.id,installationId:d.installationId,enrollment:d.enrollment,ip:d.ip})),
  ]
  unique(devices.map(d=>d.deviceId))
  unique([p.ip,...devices.map(d=>d.ip)])
  const existing = new Map(stored.map(r=>[r.deviceId,r]))
  return devices.map(d=>{
    const old=existing.get(d.deviceId)
    const reuse=old && old.installationId===d.installationId && old.enrollment===d.enrollment && old.ip===d.ip
    return {...d, token:reuse ? old.token : token()}
  })
}
function issue(assignment: Assignment, host: PublisherHostScope, deviceId: string): PublisherGrant | ReceiverGrant {
  const {publisher,identity,receivers} = assignment
  const target = {hostId:host.hostId,datasetId:host.datasetId,publisherDeviceId:publisher.id,publisherName:publisher.name,
    address:{address:publisher.ip,port:host.address.port}}
  if (deviceId===publisher.id) {
    const acl = receivers.map(({deviceId,installationId,ip,token})=>({deviceId,installationId,ip,tokenHash:hash(token)}))
    return {...target,kind:'publisher',installationId:publisher.installationId,identity:{...identity},acl}
  }
  const r = receivers.find(entry=>entry.deviceId===deviceId)
  if (!r) throw failure('FORBIDDEN')
  const {hostId,certificate,serverName,pin} = identity
  return {...target,kind:'receiver',installationId:r.installationId,trust:{hostId,certificate,serverName,pin},localAddress:r.ip,token:r.token}
}

export function createPublisherAuthority(options: {profile:string;secrets?:()=>Promise<ProtectedSecrets>}) {
  const secrets=options.secrets ?? (()=>electronSecrets(options.profile))
  const hostSlot=protectedSlot(options.profile,'authority',secrets,parseAssignment)
  const memberSlot=protectedSlot(options.profile,'recipient',secrets,parseMember)
  const hostQueue=serialized(), memberQueue=serialized()
  let memberEpoch=0
  async function updateHost(getHost:()=>PublisherHostScope,current:Current,choose?: string|null) {
    check(current)
    const h=getHost()
    const snapshot=JSON.stringify(h)
    const active=()=>current() && JSON.stringify(getHost())===snapshot
    if (choose===null) {
      hostSlot.clear()
      return {h,assignment:null}
    }
    const assignment=await hostSlot.read(active)
    check(active)
    const id = choose ?? assignment?.publisher.id
    if (id===undefined) return {h,assignment:null}
    validateSharingIdentity(id)
    const publisher=h.devices.find(d=>d.id===id)
    const existing=assignment && sameTeam(assignment,h) && assignment.publisher.id===id &&
      publisher?.installationId===assignment.publisher.installationId && publisher.enrollment===assignment.publisher.enrollment
      ? assignment : null
    if (!publisher || publisher.ip===h.address.address || (choose===undefined && !existing)) {
      if (choose!==undefined) throw failure('FORBIDDEN')
      hostSlot.clear()
      return {h,assignment:null}
    }
    parseDevice(publisher)
    address(h.address)
    validateSharingIdentity(h.hostId)
    validateSharingIdentity(h.datasetId)
    const identity=existing?.identity ?? await createHostIdentity(randomUUID())
    const receivers=receiversFor(h,publisher,existing?.receivers ?? [])
    const next={hostId:h.hostId,datasetId:h.datasetId,publisher:{...publisher},identity,receivers}
    check(active)
    if (!isDeepStrictEqual(next,assignment)) await hostSlot.write(next,active)
    check(active)
    return {h,assignment:next}
  }
  async function localHostGrant(getHost:()=>PublisherHostScope,current:Current,choose?:string|null): Promise<ReceiverGrant|null> {
    const {h,assignment}=await updateHost(getHost,current,choose)
    if (!assignment) return null
    const grant=issue(assignment,h,h.hostId)
    if (grant.kind!=='receiver') return invalid()
    return grant
  }
  return {
    hasHostAssignment:hostSlot.exists,
    select:(host:()=>PublisherHostScope,deviceId:string|null,current=always)=>hostQueue(()=>localHostGrant(host,current,deviceId)),
    hostGrant:(host:()=>PublisherHostScope,current=always)=>hostQueue(()=>localHostGrant(host,current)),
    grantFor:(host:()=>PublisherHostScope,deviceId:string,current=always)=>hostQueue(async()=>{
      const {h,assignment}=await updateHost(host,current)
      check(current)
      if (!h.devices.some(d=>d.id===deviceId)) throw failure('FORBIDDEN')
      return assignment ? issue(assignment,h,deviceId) : null
    }),
    restore(scope:PublisherMemberScope,current=always):Promise<PublisherWireGrant> {
      const epoch=memberEpoch, active=()=>epoch===memberEpoch && current()
      return memberQueue(async()=>{
        const saved=await memberSlot.read(active)
        check(active)
        return saved && saved.credentialRef===scope.credentialRef && matchesScope(saved.grant,scope) ? structuredClone(saved.grant) : null
      })
    },
    accept(scope:PublisherMemberScope,wire:unknown,current=always,retiring?:(next:PublisherWireGrant)=>void):Promise<PublisherWireGrant> {
      const epoch=memberEpoch, active=()=>epoch===memberEpoch && current()
      return memberQueue(async()=>{
        check(active)
        const retire=(next:PublisherWireGrant)=>{
          try { retiring?.(structuredClone(next)) } finally { memberSlot.clear() }
        }
        if (wire===null) {retire(null);return null}
        const grant=parseGrant(wire)
        if (!matchesScope(grant,scope)) throw failure('FORBIDDEN')
        const next={credentialRef:name(scope.credentialRef),grant}
        if (!memberSlot.matches(next)) {
          // Retire superseded privileges before the first vault await. A crash or
          // encryption failure must never restore the older publisher or ACL.
          retire(grant)
          await memberSlot.write(next,active)
        }
        check(active)
        return structuredClone(grant)
      })
    },
    clearMember() { ++memberEpoch; memberSlot.clear() },
  }
}
