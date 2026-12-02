import type { SharingState } from '../../shared/sharing'
import { failure } from '../errors'
import type { UpdateCatalog } from './catalog'
import type { createPublisherAuthority, PublisherAclEntry, PublisherHostScope, PublisherMemberScope, PublisherWireGrant } from './publisher-authority'
import { createPublisherServer } from './publisher-server'
import type { UpdateSharingContext } from './service'

interface Options {
  authority: ReturnType<typeof createPublisherAuthority>
  sharing: {
    getPublisherHostScope(): PublisherHostScope | null
    getPublisherMemberScope(): PublisherMemberScope | null
    getUpdateContext(): UpdateSharingContext
    getState(): Pick<SharingState,'address'|'port'>
  }
  catalog(scope?: string): Promise<UpdateCatalog>
  apply(context: UpdateSharingContext): Promise<unknown>
  withdrawLegacy(): Promise<void>
}
function sourceKey(grant:PublisherWireGrant) {
  if (!grant) return undefined
  const credential=grant.kind==='publisher' ? [grant.identity.pin] : [grant.trust.pin,grant.token,grant.localAddress]
  return JSON.stringify([grant.kind,grant.address,...credential])
}
export function createPublisherRuntime({authority,sharing,catalog,apply,withdrawLegacy}: Options) {
  let legacy = false, suspended = false, disposed = false, generation = 0
  let queue: Promise<unknown> = Promise.resolve()
  let pendingRefresh: Promise<void> | undefined
  let blockedMember: string | undefined
  let defaultWithdrawn = false
  let appliedSource: string | undefined
  let listener: {server:ReturnType<typeof createPublisherServer>;key:string;scope:string;acl:PublisherAclEntry[]} | undefined
  const live = () => !suspended && !disposed
  const run = <T>(fn:()=>Promise<T>):Promise<T> => {
    const work = queue.then(fn)
    queue = work.catch(()=>{})
    return work
  }
  function hostScope() {
    const scope=sharing.getPublisherHostScope()
    if (!scope) throw failure('FORBIDDEN')
    return scope
  }
  // Recover a process exit between committing a designation and withdrawing its previous publication.
  // Authority reads can retire a stale designation, so perform this before the first authority read.
  async function finishTransfer() {
    if (!defaultWithdrawn && authority.hasHostAssignment()) {
      legacy=false
      await withdrawLegacy()
      defaultWithdrawn=true
    }
  }
  function currentMember(scope:PublisherMemberScope) {
    const state=sharing.getUpdateContext(), current=sharing.getPublisherMemberScope()
    return state.role==='member' && JSON.stringify(scope)===JSON.stringify(current)
  }
  function stopListener() {
    const previous=listener
    listener=undefined
    previous?.server.setAcl([])
    return previous?.server.stop() ?? Promise.resolve()
  }
  async function present(grant:PublisherWireGrant, current:()=>boolean, member?:PublisherMemberScope) {
    if (!current()) return
    const base=sharing.getUpdateContext()
    const key=sourceKey(grant)
    if (listener && key!==listener.key) await stopListener()
    if (!current()) return
    appliedSource=key
    if (!grant) {
      if (base.role==='personal') { legacy=false; await apply(base); return }
      const host=base.role==='host', canDesignate=host && !!sharing.getPublisherHostScope()
      legacy=canDesignate && !base.revoked
      const {address,port}=sharing.getState()
      await apply({...base,publisher:{deviceId:null,name:'공유 호스트',address:address??'',port,canDesignate,isPublisher:host}})
      return
    }
    legacy=false
    const publisher={deviceId:grant.publisherDeviceId,name:grant.publisherName,...grant.address,canDesignate:base.role==='host',isPublisher:grant.kind==='publisher'}
    if (grant.kind==='receiver') {
      const {address,trust,token,localAddress}=grant
      await apply({role:base.role,connected:true,publisher,connection:{address,trust,token,localAddress}})
      return
    }
    if (!member || !key) throw failure('FORBIDDEN')
    if (listener) {
      listener.acl=grant.acl
      listener.server.setAcl(grant.acl)
    }
    else {
      try {
        const target=await catalog(grant.identity.pin)
        if (!current()) return
        const server=createPublisherServer({identity:grant.identity,catalog:target,acl:grant.acl})
        listener={server,key,scope:JSON.stringify(member),acl:grant.acl}
        await server.start(grant.address.address,grant.address.port)
      } catch (error) {
        await stopListener()
        if (current()) await apply({role:base.role,connected:false,publisher,catalogId:grant.identity.pin})
        throw error
      }
    }
    if (!current()) {await stopListener();return}
    await apply({role:base.role,connected:true,publisher,catalogId:grant.identity.pin})
  }
  async function unavailable(current:()=>boolean) {
    if (!current()) return
    legacy=false
    await stopListener()
    if (current()) await apply({role:'personal',connected:false,trustPending:true,authorityUnavailable:true})
  }
  async function reconcile(epoch:number) {
    const current=()=>live() && epoch===generation
    if (!current()) return
    const base=sharing.getUpdateContext()
    const host=base.role==='host' ? sharing.getPublisherHostScope() : null
    const member=base.role==='member' ? sharing.getPublisherMemberScope() : null
    const hostSnapshot=host && JSON.stringify(host)
    const same=()=>current() && (host ? JSON.stringify(sharing.getPublisherHostScope())===hostSnapshot
      : member ? currentMember(member) : sharing.getUpdateContext().role===base.role)
    let grant:PublisherWireGrant=null
    try {
      if (host) {
        await finishTransfer()
        grant=await authority.hostGrant(hostScope,same)
        if (!grant) defaultWithdrawn=false
      }
      else if (member) {
        if (JSON.stringify(member)===blockedMember) throw failure('STORAGE_IO')
        grant=await authority.restore(member,same)
      }
      else if (base.revoked) authority.clearMember()
    } catch (error) {
      await unavailable(same)
      throw error
    }
    await present(grant,same,member??undefined)
  }
  function refresh() {
    if (!live()) return Promise.resolve()
    const base=sharing.getUpdateContext()
    if (base.role!=='host' || base.revoked) legacy=false
    if (listener && (base.role!=='member' || JSON.stringify(sharing.getPublisherMemberScope())!==listener.scope)) {
      void stopListener()
    }
    // Schedule snapshots and presence changes may arrive together. Keep at most one refresh queued.
    pendingRefresh??=run(async()=>{
      pendingRefresh=undefined
      await reconcile(generation)
    })
    return pendingRefresh
  }
  return {
    refresh,
    legacyAllowed:()=>live()&&legacy,
    select(id:string|null) {
      const host=sharing.getPublisherHostScope(), snapshot=JSON.stringify(host), epoch=generation
      const current=()=>live() && epoch===generation && JSON.stringify(sharing.getPublisherHostScope())===snapshot
      return run(async()=>{
        if (!host || !current()) throw failure('FORBIDDEN')
        if (id!==null && !host.devices.some(d=>d.id===id && d.ip!==host.address.address)) throw failure('FORBIDDEN')
        await finishTransfer()
        const previous=await authority.hostGrant(hostScope,current)
        if (!current()) throw failure('FORBIDDEN')
        try {
          if (id!==null && !previous) {
            legacy=false
            await apply({role:'personal',connected:false,trustPending:true})
          }
          const grant=await authority.select(hostScope,id,current)
          if (grant && !previous) {
            try {
              await withdrawLegacy()
              defaultWithdrawn=true
            } catch (error) {
              if (current()) await authority.select(hostScope,null,current)
              throw error
            }
          }
          if (!current()) throw failure('FORBIDDEN')
          if (!grant) defaultWithdrawn=false
          await present(grant,current)
        } catch (error) {
          if (current()) await reconcile(epoch)
          throw error
        }
      })
    },
    grantFor(deviceId:string) {
      const epoch=generation
      const current=()=>live()&&epoch===generation
      return run(async()=>{
        if (!current()) throw failure('FORBIDDEN')
        hostScope()
        await finishTransfer()
        return authority.grantFor(hostScope,deviceId,current)
      })
    },
    accept(grant:unknown, received:()=>boolean) {
      const member=sharing.getPublisherMemberScope(), epoch=generation
      const current=()=>live() && epoch===generation && received() && !!member && currentMember(member)
      return run(async()=>{
        if (!member || !current()) throw failure('FORBIDDEN')
        let saved:PublisherWireGrant, restriction:Promise<unknown>|undefined
        const retiring=(next:PublisherWireGrant)=>{
          if (listener) {
            // While the vault is writing, a changed grant may only remove access.
            const retained=next?.kind==='publisher' && sourceKey(next)===listener.key
              ? listener.acl.filter(old=>next.acl.some(e=>e.deviceId===old.deviceId && e.installationId===old.installationId && e.ip===old.ip && e.tokenHash===old.tokenHash))
              : []
            listener.server.setAcl(retained)
          }
          if (sourceKey(next)!==appliedSource) {
            restriction=apply({role:'personal',connected:false,trustPending:true})
            void restriction.catch(()=>{}) // Awaited after the vault operation.
          }
        }
        try {
          saved=await authority.accept(member,grant,current,retiring)
          await restriction
        } catch (error) {
          if (current()) {
            blockedMember=JSON.stringify(member)
            await unavailable(current)
          }
          throw error
        }
        blockedMember=undefined
        const stillEnrolled=()=>live() && epoch===generation && currentMember(member)
        await present(saved,stillEnrolled,member)
      })
    },
    suspend() {
      suspended=true
      generation++
      legacy=false
      return stopListener()
    },
    resume() {
      if (disposed) return Promise.resolve()
      suspended=false
      return refresh()
    },
    async dispose() {
      disposed=true
      generation++
      legacy=false
      await Promise.all([stopListener(),queue])
    },
  }
}
