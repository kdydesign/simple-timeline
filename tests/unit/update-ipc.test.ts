import { expect, it } from 'vitest'
import { createRendererInstallGuard } from '../../src/main/updates/installer'
import { dispatchUpdateCommand } from '../../src/main/updates/ipc-core'
it('rejects other senders, arbitrary arguments, and wrong-role commands',async()=>{
 let downloaded=0
 const service={getState:()=>({role:'host'}),download:async()=>{downloaded++}} as any
 expect(await dispatchUpdateCommand(service,['download'],false)).toMatchObject({ok:false})
 expect(await dispatchUpdateCommand(service,['download'],true)).toMatchObject({ok:false})
 expect(await dispatchUpdateCommand(service,['importBundle','C:/arbitrary.exe'],true)).toMatchObject({ok:false})
 expect(downloaded).toBe(0)
})
it('renderer guard requires matching nonce and fails closed on missing or dirty acknowledgment',async()=>{
 const sent:any[]=[];const guard=createRendererInstallGuard(v=>sent.push(v),20)
 const request=guard.freeze();expect(guard.acknowledge('wrong',true)).toBe(false);expect(await request).toBe(false)
 const second=guard.freeze();expect(guard.acknowledge(sent.at(-1).requestId,false)).toBe(true);expect(await second).toBe(false)
 guard.release();expect(sent.at(-1).action).toBe('release')
})
it('main dispatcher rejects new mutations while install barrier is frozen',async()=>{
 const {appMutationBarrier,dispatch}=await import('../../src/main/ipc-core')
 await appMutationBarrier.freeze()
 try{expect(dispatch({state:'ready',repository:{createProject:()=>{throw Error('should not execute')}}} as any,'createProject',[{name:'P',color:'#2563EB',participants:[]}],true)).toMatchObject({ok:false,error:{code:'FORBIDDEN'}})}finally{appMutationBarrier.release()}
})

it('uses update permissions for receiver and publisher commands independently from the schedule role',async()=>{
 let imported=false,checked=false
 const service={getState:()=>({role:'member',publisher:{isPublisher:true,canDesignate:false}}),importBundle:async()=>{imported=true},check:async()=>{checked=true}} as any
 expect(await dispatchUpdateCommand(service,['importBundle'],true)).toMatchObject({ok:true})
 expect(await dispatchUpdateCommand(service,['check'],true)).toMatchObject({ok:false})
 service.getState=()=>({role:'host',publisher:{isPublisher:false,canDesignate:true}})
 expect(await dispatchUpdateCommand(service,['importBundle'],true)).toMatchObject({ok:false})
 expect(await dispatchUpdateCommand(service,['check'],true)).toMatchObject({ok:true})
 expect({imported,checked}).toEqual({imported:true,checked:true})
})
it('permits designation by authorized IPC only and validates the device selector',async()=>{
 const selected:Array<string|null>=[]
 let canDesignate=true
 const service={getState:()=>({role:'host',publisher:{canDesignate,isPublisher:false}}),setPublisher:async(id:string|null)=>{selected.push(id)}} as any
 const id='11111111-1111-4111-8111-111111111111'
 for(const args of [['setPublisher'],['setPublisher',''],['setPublisher','192.168.0.4'],['setPublisher',{}],['setPublisher',id,4]]){
  expect(await dispatchUpdateCommand(service,args,true)).toMatchObject({ok:false})
 }
 expect(await dispatchUpdateCommand(service,['setPublisher',id],false)).toMatchObject({ok:false})
 expect(await dispatchUpdateCommand(service,['setPublisher',id],true)).toMatchObject({ok:true})
 expect(await dispatchUpdateCommand(service,['setPublisher',null],true)).toMatchObject({ok:true})
 canDesignate=false
 expect(await dispatchUpdateCommand(service,['setPublisher',id],true)).toMatchObject({ok:false})
 expect(selected).toEqual([id,null])
})
