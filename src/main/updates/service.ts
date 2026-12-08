import type {UpdateNotifications} from '../notifications/updates'
import { SharingNetworkError } from '../sharing/transport'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, open, readFile, readdir, rename, rm, lstat, statfs } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { compareStableVersions, updateRole, updateTarget, UPDATE_TARGETS, type UpdateTarget, type UpdateState, type UpdatePublication, type UpdateStatus, type UpdateErrorCode } from '../../shared/updates'
import { parseUpdateManifest, hashUpdateFile } from './bundle'
import { UpdateHostMismatchError, type UpdateCatalog } from './catalog'
import { readUpdateStatus, downloadUpdateFile, type UpdateConnection } from './transport'
import type { InstallInput } from './installer'
import { validateSharingIdentity } from '../../domain/sharing'
import { failure } from '../errors'
export interface UpdateSharingContext {
 role: UpdateState['role']
 publisher?: UpdateState['publisher']
 /** Active delegated publisher certificate pin. The legacy host catalog has no scope. */
 catalogId?: string
 connected: boolean
 connection?: UpdateConnection
 revoked?: boolean
 trustPending?: boolean
 authorityUnavailable?: boolean
}
interface Ready {schemaVersion:1;publication:UpdatePublication;trust:string;directory:string}
interface Options {
 target?:UpdateTarget|null
 onSetPublisher?:(deviceId:string|null)=>Promise<void>
 notifications?:UpdateNotifications
 root:string;version:string;updaterCacheRoot?:string;catalog?:(scope?:string)=>Promise<UpdateCatalog>;chooseBundle?:()=>Promise<string|undefined>
 readStatus?:typeof readUpdateStatus;downloadFile?:typeof downloadUpdateFile
 install(input:InstallInput):Promise<'dirty'|'installed'>;changed?:(state:UpdateState)=>void;editingBlocked?:()=>boolean
}
const fingerprint=(c:UpdateConnection)=>createHash('sha256').update(JSON.stringify([c.address,c.trust.hostId,c.trust.pin,c.token])).digest('hex')
export async function atomicUpdateRecord(path:string,value:unknown):Promise<void>{
 const temporary=`${path}.${randomUUID()}.tmp`,file=await open(temporary,'wx',0o600)
 try{await file.writeFile(JSON.stringify(value));await file.sync()}finally{await file.close()}
 try{await rename(temporary,path)}finally{await rm(temporary,{force:true})}
}
export function parseUpdateStatus(value:unknown,hostId:string,target:UpdateTarget|null='win32-x64'):UpdateStatus{
 const s=value as UpdateStatus
 if(!s||s.protocolVersion!==1||s.hostId!==hostId||!Number.isSafeInteger(s.revision)||s.revision<0)throw new SharingNetworkError('INVALID_RESPONSE')
 let publication:UpdatePublication|null=null
 if(s.publication!==null){const p=s.publication
  if(!p||p.protocolVersion!==1||p.hostId!==hostId||p.revision!==s.revision||!/^[a-f0-9]{64}$/.test(p.releaseId)||!/^[a-f0-9-]{36}$/.test(p.publicationId))throw new SharingNetworkError('INVALID_RESPONSE')
  const manifest=parseUpdateManifest(p.manifest)
  if(updateTarget(manifest.platform,manifest.arch)!==target)throw new SharingNetworkError('INVALID_RESPONSE')
  publication={protocolVersion:1,hostId,revision:s.revision,publicationId:p.publicationId,releaseId:p.releaseId,manifest}
 }
 return {protocolVersion:1,hostId,revision:s.revision,publication}
}
export async function createUpdateService(o:Options){
 const target=o.target===undefined?'win32-x64':o.target
 const updaterCacheRoot=target==='win32-x64'?o.updaterCacheRoot:undefined
 await mkdir(o.root,{recursive:true,mode:0o700})
 if((await lstat(o.root)).isSymbolicLink())throw Error('Invalid member update directory')
 let context:UpdateSharingContext={role:'personal',connected:false},trust:string|undefined,publication:UpdatePublication|null=null,ready:Ready|undefined
 let phase:UpdateState['phase']='idle',error:UpdateErrorCode|null=null,connected=false,explicit=false,received=0,revision=0,generation=0,disposed=false,importing=false,installing=false
 let openRequest:string|null=null
 let completedReady:Ready|undefined,cleanupFailed=false
 let observed:Record<string,number>={}
 let catalog:UpdateCatalog|undefined,downloadTask:Promise<void>|undefined,checkTask:Promise<void>|undefined,forcedCheck:Promise<void>|undefined,installTask:Promise<void>|undefined
 let checkGeneration=-1
 let catalogEpoch=0,catalogTask:Promise<UpdateCatalog>|undefined
 let abort:AbortController|undefined,checkAbort:AbortController|undefined,io:Promise<unknown>=Promise.resolve()
 const listeners=new Set<(state:UpdateState)=>void>()
 const serialize=<T>(f:()=>Promise<T>):Promise<T>=>{const work=io.then(f);io=work.catch(()=>{});return work}
 const readyPath=join(o.root,'ready.json'),observedPath=join(o.root,'observed.json')
 async function observe(binding:string,value:number){
  if(value<=(observed[binding]??-1))return
  const floors={...observed,[binding]:value},record={schemaVersion:1,floors}
  try{
   if(Buffer.byteLength(JSON.stringify(record))>1024*1024)throw Error('Observation limit exceeded')
   await serialize(async()=>{await atomicUpdateRecord(observedPath,record);observed=floors})
  }catch{throw Object.assign(Error('Unable to persist update revision'),{code:'STORAGE_IO'})}
 }
 try{
  const info=await lstat(observedPath)
  if(!info.isFile()||info.isSymbolicLink()||info.size>1024*1024)throw Error('Invalid update observations')
  const saved=JSON.parse(await readFile(observedPath,'utf8'))
  if(saved?.schemaVersion!==1||!saved.floors||typeof saved.floors!=='object'||Array.isArray(saved.floors))throw Error('Invalid update observations')
  for(const [binding,value] of Object.entries(saved.floors)){
   if(!/^[a-f0-9]{64}$/.test(binding)||!Number.isSafeInteger(value)||Number(value)<0)throw Error('Invalid update observation')
  }
  observed={...saved.floors}
 }catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw Error('Update revision storage unavailable')}

 const persist=()=>{const value=ready?structuredClone(ready):undefined;return serialize(()=>value?atomicUpdateRecord(readyPath,value):rm(readyPath,{force:true}))}
 function hostState():NonNullable<UpdateState['host']>{
  const targets=UPDATE_TARGETS.map(target=>{
   const state=catalog?.status(context.catalogId,target)
   return {
    target,
    current:state?.current?.manifest.version??null,
    candidate:state?.candidate?.manifest.version??null,
    published:state?.publication?.manifest.version??null,
    candidateBytes:state?.candidate?.manifest.files.find(file=>file.id==='installer')?.size??0,
   }
  })
  const current=targets.find(target=>target.published)??targets.find(target=>target.current)
  const candidate=targets.find(target=>target.candidate)
  return {targets,importing,currentVersion:current?.current??null,candidateVersion:candidate?.candidate??null,
   candidateBytes:candidate?.candidateBytes??0,publishing:!!current?.published,canPublish:!!current||!!candidate}
 }
 function getState():UpdateState{
  const role=updateRole(context),receiver=role==='receiver'&&!context.trustPending&&!context.revoked
  const file=publication?.manifest.files.find(f=>f.id==='installer'),busy=phase==='downloading'||phase==='verifying'||installing
  const p=context.publisher
  const publisher=p?{deviceId:p.deviceId,name:p.name,address:p.address,port:p.port,canDesignate:p.canDesignate,isPublisher:p.isPublisher}:undefined
  return {openRequest,installedVersion:o.version,publisher,notificationError:o.notifications?.error()??false,revision,role:context.role,phase:context.authorityUnavailable?'error':phase,version:publication?.manifest.version??null,totalBytes:file?.size??0,receivedBytes:received,connected,requiresExplicitInstall:explicit,editingBlocked:o.editingBlocked?.()??false,
   canDownload:receiver&&!!publication&&connected&&!busy&&!ready,canCancel:receiver&&!!publication&&phase!=='installing'&&!o.editingBlocked?.()&&(!!ready||phase==='downloading'||phase==='verifying'),canRetry:receiver&&!!publication&&phase==='error'&&connected&&!ready,
   canInstall:receiver&&!!ready&&trust===ready.trust&&!installing&&!disposed&&!o.editingBlocked?.(),error:context.authorityUnavailable?'storage':error,
   host:role==='publisher'?hostState():null}
 }
 function changed(){revision++;const s=getState();try{o.changed?.(s)}catch{/* Observers do not change committed state. */}for(const listener of listeners)try{listener(s)}catch{/* Ignore detached views. */}}
 const current=(g:number)=>!disposed&&generation===g
 async function invalidate(code:UpdateErrorCode|null,keepPublication=false){const obsolete=ready;generation++;abort?.abort();checkAbort?.abort();ready=undefined;if(!keepPublication)publication=null;received=0;explicit=false;phase=code?'error':publication?'available':'idle';error=code;changed();await persist();if(obsolete)try{await rm(join(o.root,obsolete.directory),{recursive:true,force:true})}catch{error='storage';changed()}}
 async function verify(value:Ready){
  for(const f of value.publication.manifest.files){const hash=await hashUpdateFile(join(o.root,value.directory,f.name),f.size);if(hash.size!==f.size||hash.sha256!==f.sha256||hash.sha512!==f.sha512)throw Error('Staged integrity mismatch')}
 }
 try{
  const info=await lstat(readyPath);if(!info.isFile()||info.isSymbolicLink()||info.size>1024*1024)throw Error('Invalid ready record')
  const r=JSON.parse(await readFile(readyPath,'utf8')) as Ready
  if(r.schemaVersion!==1||!/^[a-f0-9-]{36}$/.test(r.directory)||!/^[a-f0-9]{64}$/.test(r.trust))throw Error('Invalid ready record')
  r.publication=parseUpdateStatus({protocolVersion:1,hostId:r.publication.hostId,revision:r.publication.revision,publication:r.publication},r.publication.hostId,target).publication!
  if(r.publication.revision<(observed[r.trust]??-1))throw new SharingNetworkError('INVALID_RESPONSE')
  await observe(r.trust,r.publication.revision)
  if(compareStableVersions(r.publication.manifest.version,o.version)>0){await verify(r);ready=r;publication=r.publication;phase='waiting';explicit=true}
  else completedReady=r
 }catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT'){phase='error';error=e instanceof SharingNetworkError?'integrity':'storage'}}
 try{const attempt=JSON.parse(await readFile(join(o.root,'attempt.json'),'utf8'));if(ready&&attempt.schemaVersion===1&&attempt.stage==='handoff'&&attempt.fromVersion===o.version&&attempt.targetVersion===ready.publication.manifest.version)error='install'}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT'){error='storage'}}
 // Only update-owned stage directories and temporary records are touched.
 for(const name of await readdir(o.root))if((/^[a-f0-9-]{36}$/.test(name)&&name!==ready?.directory&&name!==completedReady?.directory)||name.endsWith('.tmp'))await rm(join(o.root,name),{recursive:true,force:true})
 async function check(force=false):Promise<void>{
  if(disposed||phase==='installing'||updateRole(context)!=='receiver'||!context.connection||context.revoked||context.trustPending)return
  if(checkTask){
   if(!force&&checkGeneration===generation)return checkTask
   if(!forcedCheck)forcedCheck=checkTask.then(()=>{forcedCheck=undefined;return check()})
   return forcedCheck
  }
  const policyGeneration=o.notifications?.generation(),g=generation,c=context.connection,controller=new AbortController();checkAbort=controller;checkGeneration=g
  let requestGeneration=g
  const work=(async()=>{
   try{
    if(!target)throw new SharingNetworkError('UNSUPPORTED')
    const response=await (o.readStatus??readUpdateStatus)({...c,target,signal:controller.signal})
    let status:UpdateStatus
    try{status=parseUpdateStatus(response,c.trust.hostId,target)}catch{throw new SharingNetworkError('INVALID_RESPONSE')}
    if(!current(g))return
    if(status.revision<(observed[fingerprint(c)]??-1))throw new SharingNetworkError('INVALID_RESPONSE')
    const next=status.publication&&compareStableVersions(status.publication.manifest.version,o.version)>0?status.publication:null
    let invalidating:Promise<void>|undefined
    if(publication&&publication.publicationId!==next?.publicationId){
     // Fence/abort the old attempt before any filesystem await; an authenticated
     // withdrawal/replacement is already observed even if its durable write stalls.
     invalidating=invalidate(next?'replaced':'withdrawn');requestGeneration=g+1
    }else if(publication&&next&&JSON.stringify(publication)!==JSON.stringify(next))throw new SharingNetworkError('INVALID_RESPONSE')
    await Promise.all([invalidating,observe(fingerprint(c),status.revision)])
    if(!current(requestGeneration))return
    connected=true
    if(next&&!publication){publication=next;phase='available';error=null;received=0}
    if(!next&&!publication&&(phase!=='error'||error==='network'||error==='trust-changed')){phase='idle';error=null}
    void o.notifications?.observe({...status,publication:next},policyGeneration!)
    changed()
   }catch(e){if(!current(requestGeneration))return;connected=false
    const code=(e as {code?:string}).code
    if(['UNAUTHORIZED','REVOKED','TLS_UNTRUSTED'].includes(code??'')){context={...context,revoked:true};await invalidate('trust-changed')}
    else if(code==='STORAGE_IO'){await invalidate('storage')}
    else if(['INVALID_RESPONSE','UNSUPPORTED','PROTOCOL_MISMATCH'].includes(code??'')){await invalidate(code==='UNSUPPORTED'?'unsupported':'integrity')}
    else{if(!publication){phase='error';error='network'}changed()}
   }
  })().finally(()=>{if(checkTask===work)checkTask=undefined})
  checkTask=work;return work
 }
 function openCatalog():Promise<UpdateCatalog>{
  if(catalog)return Promise.resolve(catalog)
  if(catalogTask)return catalogTask
  if(!o.catalog)return Promise.reject(Error('Catalog unavailable'))
  const epoch=catalogEpoch
  const opening=o.catalog(context.catalogId).then(value=>{
   if(epoch===catalogEpoch&&!disposed)catalog=value
   return value
  }).finally(()=>{if(catalogTask===opening)catalogTask=undefined})
  catalogTask=opening
  return opening
 }
 async function setSharing(next:UpdateSharingContext){
  if(disposed)return
  if(next.authorityUnavailable)next={role:'personal',connected:false,trustPending:true,authorityUnavailable:true}
  const old=context,role=updateRole(next),wasPublisher=updateRole(old)==='publisher'
  const publishing=role==='publisher'
  const publisherChanged=wasPublisher!==publishing||old.catalogId!==next.catalogId||old.publisher?.deviceId!==next.publisher?.deviceId
  context=next
  if(publisherChanged){
   catalogEpoch++;catalog=undefined;catalogTask=undefined;importing=false
  }
  const epoch=catalogEpoch
  const previousTrust=trust
  const nextTrust=role==='receiver'&&next.connection&&!next.revoked&&!next.trustPending?fingerprint(next.connection):undefined
  trust=nextTrust
  if(next.trustPending&&!next.revoked){
   connected=false
   if(previousTrust!==undefined)await invalidate('trust-changed')
   else changed()
   return
  }
  const changedTrust=(previousTrust!==undefined&&previousTrust!==nextTrust)||(ready&&ready.trust!==nextTrust)||next.revoked
  if(publishing)connected=next.connected
  else if(!nextTrust||previousTrust!==nextTrust||(!next.publisher?.deviceId&&old.connected&&!next.connected))connected=false
  const invalidated=changedTrust?invalidate(publishing?null:'trust-changed'):undefined
  if(publishing&&publisherChanged){phase='idle';error=null}
  changed()
  if(nextTrust&&(previousTrust!==nextTrust||old.connected!==next.connected||old.revoked)){
   void check()
  }
  if(publishing&&o.catalog){
   try{await openCatalog()}catch{if(catalogEpoch===epoch){error='storage';phase='error'}}
   if(catalogEpoch===epoch&&!disposed)changed()
  }
  await invalidated
 }
 async function install(){
  if(installTask)return installTask
  const work=(async()=>{
   if(!getState().canInstall||installing)return
   await check()
   const value=ready,g=generation;if(!value||trust!==value.trust||disposed)return
   const controller=new AbortController();abort=controller
   installing=true;phase='verifying';changed()
   try{
    await verify(value);if(!current(g)||ready!==value)return
    const outcome=await o.install({directory:join(o.root,value.directory),publication:value.publication,signal:controller.signal,onInstalling:()=>{phase='installing';changed()},current:()=>current(g)&&ready===value&&trust===value.trust})
    if(!current(g)||ready!==value)return
    if(outcome==='dirty'){explicit=true;phase='waiting';await persist()}else phase='installing'
   }catch{if(current(g)){phase='waiting';explicit=true;error=o.editingBlocked?.()?'shutdown':'install';await persist()}}
   finally{installing=false;changed()}
  })().finally(()=>{if(installTask===work)installTask=undefined})
  installTask=work;return work
 }
 async function download(){
  if(downloadTask||installing||disposed||!getState().canDownload)return downloadTask
  const g=generation,selected=publication!,c=context.connection!,controller=new AbortController();abort=controller
  const dir=randomUUID(),directory=join(o.root,dir)
  const work=(async()=>{
   phase='downloading';error=null;received=0;explicit=false;changed()
   try{
    await check();if(!current(g)||publication!==selected)return
    const space=await statfs(o.root),installerBytes=selected.manifest.files.find(f=>f.id==='installer')!.size
    if(space.bavail*space.bsize<selected.manifest.files.reduce((sum,file)=>sum+file.size,0)+installerBytes*2+64*1024*1024)throw Object.assign(Error('Insufficient update space'),{code:'ENOSPC'})
    await mkdir(directory,{mode:0o700})
    for(const file of selected.manifest.files){
     await (o.downloadFile??downloadUpdateFile)({...c,target:target!,releaseId:selected.releaseId,file,destination:join(directory,file.name),signal:controller.signal,progress:bytes=>{if(current(g)&&file.id==='installer'){received=bytes;changed()}}})
     if(!current(g))return
    }
    phase='verifying';changed();await check();if(!current(g)||publication!==selected)return
    const value:Ready={schemaVersion:1,publication:selected,trust:trust!,directory:dir};await verify(value);if(!current(g))return
    ready=value;phase='waiting';await persist();if(!current(g)||ready!==value)return
    await install()
   }catch(e){if(current(g)){phase='error';const code=(e as {code?:string}).code;error=code==='INTEGRITY'?'integrity':['ENOSPC','EDQUOT','EACCES','EIO','EROFS'].includes(code??'')?'storage':'network';changed()}}
   finally{if(ready?.directory!==dir)await rm(directory,{recursive:true,force:true});changed()}
  })().finally(()=>{if(downloadTask===work)downloadTask=undefined})
  downloadTask=work;return work
 }
 async function publisherCommand(command:'import'|'publish'|'withdraw'){
  if(updateRole(context)!=='publisher'||context.revoked||disposed||installing||o.editingBlocked?.())throw failure('FORBIDDEN')
  if(command==='import'&&importing)return
  const epoch=catalogEpoch,scope=context.catalogId
  const authorized=()=>!disposed&&epoch===catalogEpoch&&updateRole(context)==='publisher'&&!context.revoked
  if(command==='import'){importing=true;changed()}
  try{
   const target=await openCatalog()
   if(!authorized())return
   if(command==='import'){
    const path=await o.chooseBundle?.()
    if(path&&authorized())await target.importBundle(path)
   }else if(command==='publish'){
    if(!context.connected)throw Error('Publisher stopped')
    await target.publish(scope)
   }else await target.withdraw()
   if(authorized())error=null
  }catch(e){
   if(authorized())error=e instanceof UpdateHostMismatchError?'host-mismatch':command==='import'?'invalid-bundle':'storage'
  }finally{
   if(authorized()){if(command==='import')importing=false;changed()}
  }
 }
 const timer=setInterval(()=>{void check()},300000);timer.unref()
 return {getState,check,setSharing,download,install,
  async setPublisher(deviceId:string|null){
   if(disposed||!context.publisher?.canDesignate||!o.onSetPublisher||o.editingBlocked?.())throw failure('FORBIDDEN')
   await o.onSetPublisher(deviceId===null?null:validateSharingIdentity(deviceId))
  },
  async requestOpen(){if(disposed)return;await check();if(disposed)return;openRequest=randomUUID();changed()},
  acknowledgeOpen(token:string){if(openRequest===token){openRequest=null;changed()}},
  async recordAttempt(input:InstallInput,cacheFiles:string[]){
   if(cacheFiles.some(p=>!updaterCacheRoot||dirname(p)!==join(updaterCacheRoot,'pending')))throw Error('Unexpected updater cache path')
   await atomicUpdateRecord(join(o.root,'attempt.json'),{schemaVersion:1,id:randomUUID(),fromVersion:o.version,targetVersion:input.publication.manifest.version,releaseId:input.publication.releaseId,sha256:input.publication.manifest.files.find(f=>f.id==='installer')!.sha256,stage:'handoff',cacheFiles})
  },
  async confirmHealthyStartup(){
   // The entire best-effort cleanup is contained: the ready-UI caller intentionally does not await it.
   try{
    if(completedReady&&completedReady.publication.manifest.version===o.version){
     await rm(join(o.root,completedReady.directory),{recursive:true,force:true})
     await persist()
     // Retain the in-memory retry obligation until the durable ready record was removed too.
     completedReady=undefined
    }
    let attemptText:string|undefined
    try{attemptText=await readFile(join(o.root,'attempt.json'),'utf8')}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e}
    if(attemptText!==undefined){
     const attempt=JSON.parse(attemptText)
     if(attempt.schemaVersion!==1)throw Error('Invalid install attempt')
     if(attempt.targetVersion===o.version){
      if(!Array.isArray(attempt.cacheFiles))throw Error('Invalid install attempt')
      for(const path of attempt.cacheFiles){
       if(typeof path!=='string'||!updaterCacheRoot||dirname(path)!==join(updaterCacheRoot,'pending'))throw Error('Invalid cache path')
       try{if((await hashUpdateFile(path)).sha256===attempt.sha256)await rm(path,{force:true})}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e}
      }
      await atomicUpdateRecord(join(o.root,'attempt.json'),{...attempt,stage:'healthy',cacheFiles:[]})
     }
    }
    if(cleanupFailed){cleanupFailed=false;if(error==='storage')error=null;changed()}
   }catch{cleanupFailed=true;error='storage';changed()}
  },
  subscribe(listener:(s:UpdateState)=>void){listeners.add(listener);return ()=>{listeners.delete(listener)}},
  importBundle:()=>publisherCommand('import'),publish:()=>publisherCommand('publish'),withdraw:()=>publisherCommand('withdraw'),
  // Cancel only the transfer; authoritative status/trust observations remain
  // free to replace this publication while the old files are being removed.
  async cancel(){if(phase==='installing'||o.editingBlocked?.())return;await invalidate(null,true)},
  async retry(){await check();await download()},
  async dispose(){if(disposed)return;disposed=true;generation++;abort?.abort();checkAbort?.abort();clearInterval(timer);await Promise.allSettled([downloadTask,checkTask,forcedCheck]);await io;listeners.clear()},
 }
}
export type UpdateService=Awaited<ReturnType<typeof createUpdateService>>
