import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { createProtectedSecrets } from '../../src/main/sharing/secrets'
import { UpdateCatalog } from '../../src/main/updates/catalog'
import { createPublisherAuthority, type PublisherHostScope } from '../../src/main/updates/publisher-authority'
import { createPublisherRuntime } from '../../src/main/updates/publisher-runtime'
import type { UpdateSharingContext } from '../../src/main/updates/service'
import { readUpdateStatus } from '../../src/main/updates/transport'

const vault = {
  isAsyncEncryptionAvailable: async () => true, getSelectedStorageBackend: () => 'test',
  encryptStringAsync: async (value: string) => Buffer.from(value),
  decryptStringAsync: async (value: Buffer) => ({ result: value.toString(), shouldReEncrypt: false }),
}
async function port() {
  const server = createServer()
  await new Promise<void>(resolve => server.listen(0, '127.0.0.2', resolve))
  const address = server.address()
  await new Promise<void>(resolve => server.close(() => resolve()))
  if (!address || typeof address === 'string') throw Error('missing test address')
  return address.port
}

it('withdraws the default, restores the delegated listener and reconnects the host without schedule connectivity', async () => {
  const dir = await mkdtemp(join(tmpdir(),'workrail-publisher-runtime-'))
  const team: PublisherHostScope = {
    hostId:randomUUID(), datasetId:randomUUID(), address:{address:'127.0.0.1',port:await port()},
    devices:[{id:randomUUID(),name:'Developer',ip:'127.0.0.2',installationId:randomUUID(),enrollment:'a'.repeat(64)}],
  }
  const device=team.devices[0]
  const scope={hostId:team.hostId,datasetId:team.datasetId,installationId:device.installationId,credentialRef:'local-key'}
  let storageError=false, scheduleCertificateRejected=false
  let beforeStorage: (()=>Promise<void>) | undefined
  const authority=(pc:string)=>createPublisherAuthority({profile:join(dir,pc),secrets:async()=>{
    if (pc==='publisher') await beforeStorage?.()
    if (pc==='publisher' && storageError) throw Error('protected storage unavailable')
    return createProtectedSecrets(join(dir,pc),vault)
  }})
  const localCatalog=await UpdateCatalog.open({root:join(dir,'updates'),hostId:device.installationId,hostVersion:'1.7.0',hostSourceSha:'a'.repeat(40)})
  let hostContext:UpdateSharingContext={role:'personal',connected:false}, memberContext=hostContext
  let withdrawn=false
  const host=createPublisherRuntime({
    authority:authority('host'),catalog:async()=>localCatalog,apply:async c=>{hostContext=c},
    sharing:{getPublisherHostScope:()=>team,getPublisherMemberScope:()=>null,getUpdateContext:()=>({role:'host',connected:false}),getState:()=>team.address},
    withdrawLegacy:async()=>{expect(host.legacyAllowed()).toBe(false);withdrawn=true},
  })
  let active=true
  const member=()=>createPublisherRuntime({
    authority:authority('publisher'),catalog:async()=>localCatalog,apply:async c=>{memberContext=c},
    sharing:{getPublisherHostScope:()=>null,getPublisherMemberScope:()=>active?scope:null,
      getUpdateContext:()=>({role:active?'member':'personal',connected:false,trustPending:active,revoked:scheduleCertificateRejected}),getState:()=>team.address},
    withdrawLegacy:async()=>{throw Error('unexpected withdrawal')},
  })
  let publisher=member()
  try {
    await host.refresh()
    expect(host.legacyAllowed()).toBe(true)
    await host.select(device.id)
    expect(withdrawn).toBe(true)
    expect(hostContext.publisher).toMatchObject({isPublisher:false,canDesignate:true,name:'Developer'})
    expect(host.legacyAllowed()).toBe(false)
    const grant=await host.grantFor(device.id)
    await expect(publisher.accept(grant,()=>false)).rejects.toThrow()
    await publisher.accept(grant,()=>true)
    expect(memberContext).toMatchObject({connected:true,role:'member',publisher:{canDesignate:false,isPublisher:true}})
    await publisher.dispose()
    publisher=member()
    storageError=true
    await expect(publisher.refresh()).rejects.toThrow()
    expect(memberContext).toMatchObject({authorityUnavailable:true,role:'personal'})
    storageError=false
    await publisher.refresh()
    expect(await readUpdateStatus(hostContext.connection!)).toMatchObject({hostId:hostContext.connection!.trust.hostId,publication:null})
    scheduleCertificateRejected=true
    await publisher.refresh()
    expect(await readUpdateStatus(hostContext.connection!)).toMatchObject({publication:null})
    await publisher.suspend()
    await expect(readUpdateStatus(hostContext.connection!)).rejects.toThrow()
    await publisher.resume()
    expect(await readUpdateStatus(hostContext.connection!)).toMatchObject({publication:null})
    // The authenticated host moves to a new address. Its previous receiver token must cease to work.
    const oldConnection=hostContext.connection!
    team.address.address='127.0.0.3'
    const updated=await host.grantFor(device.id)
    storageError=true
    let writing!:()=>void, release!:()=>void
    const started=new Promise<void>(resolve=>{writing=resolve}), gate=new Promise<void>(resolve=>{release=resolve})
    beforeStorage=()=>{writing();return gate}
    const change=publisher.accept(updated,()=>true)
    try {
      await started
      await expect(readUpdateStatus(oldConnection)).rejects.toThrow()
    } finally {
      release()
      await expect(change).rejects.toThrow()
      beforeStorage=undefined
    }
    await expect(readUpdateStatus(oldConnection)).rejects.toThrow()
    await publisher.refresh().catch(()=>{})
    await expect(readUpdateStatus(oldConnection)).rejects.toThrow()
    storageError=false
    await publisher.accept(updated,()=>true)
    await host.refresh()
    expect(await readUpdateStatus(hostContext.connection!)).toMatchObject({publication:null})
    active=false
    await publisher.refresh()
    await expect(readUpdateStatus(hostContext.connection!)).rejects.toThrow()
    await host.select(null)
    expect(host.legacyAllowed()).toBe(true)
  } finally {
    await Promise.all([host.dispose(),publisher.dispose()])
    await rm(dir,{recursive:true,force:true})
  }
})

it('does not commit a selection if the team changes while the default publication is being withdrawn', async () => {
  const dir = await mkdtemp(join(tmpdir(),'workrail-publisher-race-'))
  const team: PublisherHostScope = {
    hostId:randomUUID(),datasetId:randomUUID(),address:{address:'127.0.0.1',port:19523},
    devices:[{id:randomUUID(),name:'Developer',ip:'127.0.0.2',installationId:randomUUID(),enrollment:'b'.repeat(64)}],
  }
  const authority=createPublisherAuthority({profile:dir,secrets:async()=>createProtectedSecrets(dir,vault)})
  const runtime=createPublisherRuntime({
    authority,catalog:async()=>{throw Error('unexpected catalog open')},apply:async()=>{},
    sharing:{getUpdateContext:()=>({role:'host',connected:true}),getPublisherHostScope:()=>team,getPublisherMemberScope:()=>null,getState:()=>team.address},
    withdrawLegacy:async()=>{team.datasetId=randomUUID()},
  })
  try {
    await runtime.refresh()
    await expect(runtime.select(team.devices[0].id)).rejects.toThrow()
    expect(await authority.hostGrant(()=>team)).toBeNull()
  } finally {
    await runtime.dispose()
    await rm(dir,{recursive:true,force:true})
  }
})

it('preserves host publication on failed designation storage and rolls back a failed withdrawal', async () => {
  const dir=await mkdtemp(join(tmpdir(),'workrail-publisher-transaction-'))
  const team:PublisherHostScope={
    hostId:randomUUID(),datasetId:randomUUID(),address:{address:'127.0.0.1',port:19523},
    devices:[{id:randomUUID(),name:'Developer',ip:'127.0.0.2',installationId:randomUUID(),enrollment:'b'.repeat(64)}],
  }
  let vaultUsable=false,withdrawals=0,presentations=0
  const authority=createPublisherAuthority({profile:dir,secrets:async()=>{
    if (!vaultUsable) throw Error('storage unavailable')
    return createProtectedSecrets(dir,vault)
  }})
  const runtime=createPublisherRuntime({
    authority,catalog:async()=>{throw Error('unexpected catalog open')},apply:async()=>{presentations++},
    sharing:{getUpdateContext:()=>({role:'host',connected:true}),getPublisherHostScope:()=>team,getPublisherMemberScope:()=>null,getState:()=>team.address},
    withdrawLegacy:async()=>{withdrawals++;throw Error('catalog busy')},
  })
  try {
    await Promise.all(Array.from({length:30},()=>runtime.refresh()))
    expect(presentations).toBe(1)
    await expect(runtime.select(team.devices[0].id)).rejects.toThrow()
    expect(withdrawals).toBe(0)
    expect(runtime.legacyAllowed()).toBe(true)
    vaultUsable=true
    await expect(runtime.select(team.devices[0].id)).rejects.toThrow()
    expect(withdrawals).toBe(1)
    expect(await authority.hostGrant(()=>team)).toBeNull()
    expect(runtime.legacyAllowed()).toBe(true)
  } finally {await runtime.dispose();await rm(dir,{recursive:true,force:true})}
})

it('finishes an interrupted transfer before retiring a stale designation and refuses access until its vault can be read', async () => {
  const dir=await mkdtemp(join(tmpdir(),'workrail-publisher-recovery-'))
  const team:PublisherHostScope={
    hostId:randomUUID(),datasetId:randomUUID(),address:{address:'127.0.0.1',port:19523},
    devices:[{id:randomUUID(),name:'Developer',ip:'127.0.0.2',installationId:randomUUID(),enrollment:'a'.repeat(64)}],
  }
  const secrets=async()=>createProtectedSecrets(dir,vault)
  const authority=createPublisherAuthority({profile:dir,secrets})
  await authority.select(()=>team,team.devices[0].id)
  team.devices=[]
  let canWithdraw=false, canDecrypt=false, oldPublication=true
  let context:UpdateSharingContext={role:'personal',connected:false}
  const recovered=createPublisherRuntime({
    authority:createPublisherAuthority({profile:dir,secrets:async()=>{
      if (!canDecrypt) throw Error('vault unavailable')
      return secrets()
    }}),
    catalog:async()=>{throw Error('unexpected catalog open')},apply:async c=>{context=c},
    sharing:{getUpdateContext:()=>({role:'host',connected:true}),getPublisherHostScope:()=>team,getPublisherMemberScope:()=>null,getState:()=>team.address},
    withdrawLegacy:async()=>{if (!canWithdraw) throw Error('catalog unavailable');oldPublication=false},
  })
  try {
    await expect(recovered.refresh()).rejects.toThrow()
    expect(recovered.legacyAllowed()).toBe(false)
    expect(oldPublication).toBe(true)
    canWithdraw=true
    await expect(recovered.refresh()).rejects.toThrow()
    expect(oldPublication).toBe(false)
    expect(recovered.legacyAllowed()).toBe(false)
    expect(context).toMatchObject({authorityUnavailable:true})
    canDecrypt=true
    await recovered.refresh()
    expect(recovered.legacyAllowed()).toBe(true)
  } finally {await recovered.dispose();await rm(dir,{recursive:true,force:true})}
})
