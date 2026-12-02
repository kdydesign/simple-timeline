import { randomUUID, createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it } from 'vitest'
import { createHostIdentity } from '../../src/main/sharing/identity'
import { createProtectedSecrets } from '../../src/main/sharing/secrets'
import { createPublisherAuthority, type PublisherHostScope } from '../../src/main/updates/publisher-authority'

const profiles: string[] = []
afterEach(() => { for (const dir of profiles.splice(0)) rmSync(dir, { recursive: true, force: true }) })
function profile() {
  const dir = mkdtempSync(join(tmpdir(), 'workrail-authority-'))
  profiles.push(dir)
  return dir
}
const hash = (input: string) => createHash('sha256').update(input).digest('hex')
const vault = {
  isAsyncEncryptionAvailable: async () => true,
  getSelectedStorageBackend: () => 'test',
  encryptStringAsync: async (value: string) => Buffer.from(Buffer.from(value).toString('base64')),
  decryptStringAsync: async (value: Buffer) => ({ result: Buffer.from(value.toString(), 'base64').toString(), shouldReEncrypt: false }),
}
const authority = (dir: string) => createPublisherAuthority({profile: dir, secrets: async () => createProtectedSecrets(dir, vault)})
function team(): PublisherHostScope {
  return {
    hostId: randomUUID(), datasetId: randomUUID(), address: { address: '192.0.2.1', port: 47831 },
    devices: ['192.0.2.2','192.0.2.3'].map((ip, i) => ({id:randomUUID(),name:'device '+i,ip,installationId:randomUUID(),enrollment:hash('schedule enrollment '+i)})),
  }
}
describe('delegated update authority', () => {
  it('returns the sharing host default on untouched installations even without a vault', async () => {
    const dir = profile()
    const a = createPublisherAuthority({ profile: dir, secrets: async () => { throw Error('unavailable') } })
    const h = team()
    expect(await a.hostGrant(() => h)).toBeNull()
    expect(await a.grantFor(() => h, h.devices[1].id)).toBeNull()
    expect(await a.restore({hostId:h.hostId,datasetId:h.datasetId,installationId:h.devices[1].installationId,credentialRef:'ref'})).toBeNull()
    expect(readdirSync(dir)).toEqual([])
  })
  it('issues separate update credentials and only sends the designated installation its TLS private key', async () => {
    const dir = profile(), a = authority(dir), h = team()
    const [p,r] = h.devices
    const hostGrant = await a.select(() => h,p.id)
    const pub = await a.grantFor(() => h,p.id), rx = await a.grantFor(() => h,r.id)
    if (!hostGrant || pub?.kind !== 'publisher' || rx?.kind !== 'receiver') throw Error('missing grant')
    expect(rx.address).toEqual({address:p.ip,port:47831})
    expect(rx.localAddress).toBe(r.ip)
    expect(hostGrant.localAddress).toBe(h.address.address)
    expect(pub.identity.hostId).not.toBe(h.hostId)
    expect(rx.trust.pin).toBe(pub.identity.pin)
    expect(JSON.stringify(rx)).not.toContain('privateKey')
    expect(rx.token).not.toBe(hostGrant.token)
    expect(pub.acl).toEqual(expect.arrayContaining([
      {deviceId:r.id,installationId:r.installationId,ip:r.ip,tokenHash:hash(rx.token)},
      {deviceId:h.hostId,installationId:h.hostId,ip:h.address.address,tokenHash:hash(hostGrant.token)},
    ]))
    for (const secret of [rx.token,hostGrant.token,p.enrollment,r.enrollment]) expect(JSON.stringify(pub)).not.toContain(secret)
    const readOnlySecrets = createProtectedSecrets(dir,{...vault,encryptStringAsync:async()=>{throw Error('unexpected rewrite')}})
    const freshHost = createPublisherAuthority({profile:dir,secrets:async()=>readOnlySecrets})
    expect(await freshHost.hostGrant(() => h)).toEqual(hostGrant)
    expect(await freshHost.grantFor(() => h,r.id)).toEqual(rx)
    const memberDir = profile(), member = authority(memberDir)
    const scope = {hostId:h.hostId,datasetId:h.datasetId,installationId:p.installationId,credentialRef:'ref'}
    await member.accept(scope,pub)
    expect(await authority(memberDir).restore(scope)).toEqual(pub)
    for (const entry of readdirSync(join(memberDir,'sharing-secrets'))) {
      expect(readFileSync(join(memberDir,'sharing-secrets',entry), 'utf8')).not.toContain('PRIVATE KEY')
    }
    expect(await member.restore({...scope,credentialRef:'replacement'})).toBeNull()
    await expect(member.accept(scope,rx)).rejects.toThrow()
    await expect(member.accept(scope,{...pub,identity:{...pub.identity,privateKey:'invalid'}})).rejects.toThrow()
    await expect(member.accept(scope,{...pub,acl:[...pub.acl,pub.acl[0]]})).rejects.toThrow()
    await member.accept(scope,null)
    expect(await authority(memberDir).restore(scope)).toBeNull()
  })
  it('rotates receiver enrollment, removes revoked receivers and retires the assignment on publisher replacement', async () => {
    const dir = profile(), a = authority(dir), h = team(), [p,r] = h.devices
    await a.select(() => h,p.id)
    const first = await a.grantFor(() => h,r.id)
    r.enrollment=hash('new active approval')
    const next = await a.grantFor(() => h,r.id)
    if (first?.kind!=='receiver' || next?.kind!=='receiver') throw Error('missing receiver')
    expect(next.token).not.toBe(first.token)
    h.devices = [p]
    const pub = await a.grantFor(() => h,p.id)
    if (pub?.kind!=='publisher') throw Error('missing publisher')
    expect(pub.acl.some(e=>e.deviceId===r.id)).toBe(false)
    await expect(a.grantFor(() => h,r.id)).rejects.toThrow()
    p.installationId=randomUUID()
    expect(await a.hostGrant(() => h)).toBeNull()
    expect(await authority(dir).grantFor(() => h,p.id)).toBeNull()
    await a.select(() => h,p.id)
    const replacement = await a.grantFor(() => h,p.id)
    if (replacement?.kind!=='publisher') throw Error('missing replacement')
    expect(replacement.identity.pin).not.toBe(first.trust.pin)
    await a.select(() => h,null)
    expect(await a.hostGrant(() => h)).toBeNull()
    p.ip=h.address.address
    await expect(a.select(() => h,p.id)).rejects.toThrow()
  })
  it('rejects stored authority material that identifies the sharing host as the delegated certificate', async () => {
    const dir = profile(), a = authority(dir), h = team()
    await a.select(() => h,h.devices[0].id)
    const [ref] = readdirSync(join(dir,'sharing-secrets'))
    const protectedSecrets = createProtectedSecrets(dir,vault)
    const assignment = await protectedSecrets.read<Record<string,unknown>>(ref,()=>true)
    await protectedSecrets.write(ref,{...assignment,identity:await createHostIdentity(h.hostId)},()=>true)
    await expect(authority(dir).grantFor(() => h,h.devices[0].id)).rejects.toThrow()
  })
  it('keeps an existing assignment durable when revocation races an asynchronous vault write', async () => {
    const dir = profile(), h = team()
    await authority(dir).select(() => h,h.devices[0].id)
    let signalEntered!: () => void, resume!: () => void
    const entered = new Promise<void>(resolve => {signalEntered=resolve})
    const delayedWrite = new Promise<void>(resolve => {resume=resolve})
    const delayed = createProtectedSecrets(dir,{...vault,encryptStringAsync:async value=>{
      signalEntered()
      await delayedWrite
      return vault.encryptStringAsync(value)
    }})
    const a = createPublisherAuthority({profile:dir,secrets:async()=>delayed})
    const selecting = a.select(() => h,h.devices[1].id)
    await entered
    h.devices.pop()
    resume()
    await expect(selecting).rejects.toThrow()
    expect((await authority(dir).hostGrant(() => h))?.publisherDeviceId).toBe(h.devices[0].id)
  })
  it('reloads the committed assignment when the caller is cancelled after atomic replacement', async () => {
    const dir=profile(), h=team()
    const secrets=createProtectedSecrets(dir,vault)
    await authority(dir).select(()=>h,h.devices[0].id)
    let live=true
    const afterCommit={...secrets,write:async (...args:Parameters<typeof secrets.write>)=>{
      await secrets.write(...args)
      live=false
    }}
    const a=createPublisherAuthority({profile:dir,secrets:async()=>afterCommit})
    await expect(a.select(()=>h,h.devices[1].id,()=>live)).rejects.toThrow()
    expect((await a.hostGrant(()=>h))?.publisherDeviceId).toBe(h.devices[1].id)
  })

  it('reports the persisted host assignment before opening the vault or reconciling approvals', async () => {
    const dir=profile(), h=team()
    const probe=createPublisherAuthority({profile:dir,secrets:async()=>{throw Error('unavailable')}})
    expect(probe.hasHostAssignment()).toBe(false)
    await authority(dir).select(()=>h,h.devices[0].id)
    h.devices.shift()
    expect(probe.hasHostAssignment()).toBe(true)
    expect(await authority(dir).hostGrant(()=>h)).toBeNull()
    expect(probe.hasHostAssignment()).toBe(false)
  })
  it('retires cached publisher rights before attempting to persist a newly received receiver grant', async () => {
    const host=authority(profile()), h=team(), dir=profile(), [p,r]=h.devices
    const scope={hostId:h.hostId,datasetId:h.datasetId,installationId:p.installationId,credentialRef:'reference'}
    await host.select(()=>h,p.id)
    await authority(dir).accept(scope,await host.grantFor(()=>h,p.id))
    await host.select(()=>h,r.id)
    const changed=await host.grantFor(()=>h,p.id)
    let observedAtWrite:unknown, retired=false
    const secrets=createProtectedSecrets(dir,{...vault,encryptStringAsync:async()=>{
      // Simulate another process opening the profile after retirement and before replacement.
      expect(retired).toBe(true)
      observedAtWrite=await authority(dir).restore(scope)
      throw Error('vault unavailable')
    }})
    const member=createPublisherAuthority({profile:dir,secrets:async()=>secrets})
    const retiring=(next:unknown)=>{expect(next).toEqual(changed); retired=true}
    await expect(member.accept(scope,changed,()=>true,retiring)).rejects.toThrow('vault unavailable')
    expect(observedAtWrite===null).toBe(true)
    expect(await authority(dir).restore(scope)).toBeNull()
    await authority(dir).accept(scope,changed)
    expect(await authority(dir).restore(scope)).toEqual(changed)
  })

})
