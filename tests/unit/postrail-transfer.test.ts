import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {afterEach, beforeEach, expect, it, vi} from 'vitest'
import {PostRailRunner} from '../../src/main/postrail/runner'
import {PostRailStore} from '../../src/main/postrail/store'
import {encodeLibrary, previewLibrary, selectLibrary, type PortableLibrary} from '../../src/main/postrail/transfer'

let folder:string
let store:PostRailStore
beforeEach(()=>{
  folder=mkdtempSync(join(tmpdir(),'workrail-transfer-'))
  store=new PostRailStore(folder,{isEncryptionAvailable:()=>false,decryptString:()=>''})
})
afterEach(()=>{
  store.close()
  rmSync(folder,{recursive:true,force:true})
})
function source():PortableLibrary {
  const binaryFile={id:'selected',name:'sample.bin'}
  return {
    groups:[{id:'collection',name:'QA'}],environmentId:'qa',
    environments:[{id:'qa',name:'QA',variables:{password:'test-password',apiKey:'test-api-key'},apiOrigin:'',loginUrl:'https://api.test/login',
      loginHeaders:{'X-API-Key':'${apiKey}'},loginBody:'{"password":"${password}"}',tokenPath:'token',tokenPrefix:'Bearer ',tokenHeader:'Authorization',
      defaultUseAuth:false,skipCertificateVerification:true}],
    requests:[{id:'check',groupId:'collection',name:'QA',method:'POST',url:'https://api.test/send',body:'{}',headers:{Authorization:'test-auth'},
      useAuth:false,authMode:'inherit',favorite:true,nextIndex:'13',timeoutMs:5000,savedRepeatCount:'3',bodyMode:'multipart',binaryFile,
      repeatVariables:[{name:'index',next:'13'},{name:'sampleName',next:'-2'}],
      parts:[{kind:'file',name:'sample',enabled:true,value:'',mime:'',file:binaryFile}],
      attachments:[{...binaryFile,path:join(folder,binaryFile.name)}]}],
  }
}

it('restores attachment bindings, explicit auth policy, favorites and named counters before the next send',async ()=>{
  const data=source()
  const preview=previewLibrary(encodeLibrary(data),store.readTransfer())
  expect(preview.preview.errors).toEqual([])
  store.importLibrary(current=>selectLibrary(preview,[],current))
  expect(store.readTransfer()).toMatchObject(data)
  const request=store.read().requests[0]
  expect(request).not.toHaveProperty('attachments')
  expect(()=>store.openFile(request.id,request.binaryFile!)).toThrow('다시 선택')
  const path=join(folder,'replacement.bin')
  writeFileSync(path,'test bytes')
  const file=store.selectFile(request.id,path)
  store.mutate({type:'request.save',request:{...request,binaryFile:file,parts:request.parts!.map(part=>({...part,file}))}})
  expect(await (await store.openFile(request.id,file)()).text()).toBe('test bytes')
  const imported=store.readTransfer().requests[0]
  expect(imported.attachments).toEqual([{...file,path}])
  expect(imported.repeatVariables).toEqual(data.requests[0].repeatVariables)
})

it('rolls back newly inserted groups, environments and files when applying a later row fails',()=>{
  const data=source()
  const duplicate={...data.requests[0],id:'oops'}
  data.requests.push(duplicate)
  const preview=previewLibrary(encodeLibrary(data),store.readTransfer())
  expect(preview.preview.errors).toEqual([])
  const db=new DatabaseSync(join(folder,'postrail.sqlite'))
  try {
    db.exec("CREATE TRIGGER reject_import BEFORE INSERT ON requests WHEN NEW.id='oops' BEGIN SELECT RAISE(ABORT, 'fixture'); END")
    const before=store.readTransfer()
    expect(()=>store.importLibrary(current=>selectLibrary(preview,[],current))).toThrow('fixture')
    expect(store.readTransfer()).toEqual(before)
    expect(db.prepare('SELECT COUNT(*) AS n FROM request_files').get()?.n).toBe(0)
  } finally {db.close()}
})

it('rejects dangling attachment grants, relative paths, invalid counters and repeated IDs before application',()=>{
  for (const corrupt of [
    (data:PortableLibrary)=>{data.requests[0].attachments=[]},
    (data:PortableLibrary)=>{data.requests[0].attachments[0].path='sample.bin'},
    (data:PortableLibrary)=>{data.requests[0].attachments[0].name='other.bin'},
    (data:PortableLibrary)=>{data.requests[0].nextIndex='16'},
    (data:PortableLibrary)=>{data.requests.push(data.requests[0])},
  ]) {
    const data=source()
    corrupt(data)
    const preview=previewLibrary(encodeLibrary(data),store.readTransfer())
    expect(preview.preview.errors).toHaveLength(1)
    expect(()=>store.importLibrary(current=>selectLibrary(preview,[],current))).toThrow()
    expect(store.read().groups).toEqual([])
  }
})

it('rechecks the imported attachment before reserving the next multipart iteration',async()=>{
  const data=source()
  const attachment=data.requests[0].attachments[0]
  writeFileSync(attachment.path,'fixture')
  data.requests[0].parts!.push({kind:'text',name:'sampleName',value:'${sampleName}',mime:'',enabled:true})
  const preview=previewLibrary(encodeLibrary(data),store.readTransfer())
  store.importLibrary(current=>selectLibrary(preview,[],current))
  const transport=vi.fn(async()=>{
    if (transport.mock.calls.length===1) {
      rmSync(attachment.path)
      mkdirSync(attachment.path)
    }
    return new Response('ok')
  })
  const runner=new PostRailRunner(store,()=>transport)
  try {
    runner.start({request:store.read().requests[0],environmentId:'qa',count:'2'})
    await vi.waitFor(()=>expect(['failed','completed']).toContain(runner.state().phase))
    expect(transport).toHaveBeenCalledTimes(1)
    expect(runner.state().message).toContain('파일을 다시 선택')
    expect(store.read().requests[0].repeatVariables).toContainEqual({name:'sampleName',next:'-1'})
  } finally {await runner.shutdown()}
})
