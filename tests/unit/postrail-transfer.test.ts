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

it('restores file hints, explicit auth policy, favorites and named counters without granting local file access',async ()=>{
  const data=source()
  writeFileSync(data.requests[0].attachments[0].path!,'local fixture')
  const preview=previewLibrary(encodeLibrary(data,{mode:'backup'}),store.readTransfer())
  expect(preview.preview.errors).toEqual([])
  store.importLibrary(current=>selectLibrary(preview,[],current))
  expect(store.readTransfer()).toMatchObject(data)
  const request=store.read().requests[0]
  expect(request).not.toHaveProperty('attachments')
  expect(()=>store.openFile(request.id,request.binaryFile!)).toThrow('다시 선택')
  store.mutate({type:'request.save',request:{...request,name:'edited'}})
  const copy=store.mutate({type:'request.duplicate',id:request.id,groupId:null}).requests.at(-1)!
  expect(()=>store.openFile(copy.id,copy.binaryFile!)).toThrow('다시 선택')
  const path=join(folder,'replacement.bin')
  writeFileSync(path,'test bytes')
  const file=store.selectFile(request.id,path)
  store.mutate({type:'request.save',request:{...request,binaryFile:file,parts:request.parts!.map(part=>({...part,file}))}})
  expect(await (await store.openFile(request.id,file)()).text()).toBe('test bytes')
  const imported=store.readTransfer().requests[0]
  expect(imported.attachments).toEqual([{...file,path}])
  expect(imported.repeatVariables).toEqual(data.requests[0].repeatVariables)

  store.close()
  store=new PostRailStore(folder,{isEncryptionAvailable:()=>false,decryptString:()=>''})
  const sent:string[]=[]
  const runner=new PostRailRunner(store,()=>async(_url,init)=>{
    sent.push(await new Response(init.body).text())
    return new Response('ok')
  })
  try {
    const saved=store.read().requests[0]
    for (let run=0;run<2;run++) {
      runner.start({request:{...saved,bodyMode:'binary'},environmentId:'qa',count:'1'})
      await vi.waitFor(()=>expect(runner.state().phase).toBe('completed'))
    }
    expect(sent).toEqual(['test bytes','test bytes'])
  } finally {await runner.shutdown()}
})

it('rolls back newly inserted groups, environments and files when applying a later row fails',()=>{
  const data=source()
  const duplicate={...data.requests[0],id:'oops'}
  data.requests.push(duplicate)
  const preview=previewLibrary(encodeLibrary(data,{mode:'backup'}),store.readTransfer())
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
    const preview=previewLibrary(encodeLibrary(data,{mode:'backup'}),store.readTransfer())
    expect(preview.preview.errors).toHaveLength(1)
    expect(()=>store.importLibrary(current=>selectLibrary(preview,[],current))).toThrow()
    expect(store.read().groups).toEqual([])
  }
})

it('rechecks the imported attachment before reserving the next multipart iteration',async()=>{
  const data=source()
  const path=data.requests[0].attachments[0].path!
  writeFileSync(path,'fixture')
  data.requests[0].parts!.push({kind:'text',name:'sampleName',value:'${sampleName}',mime:'',enabled:true})
  const preview=previewLibrary(encodeLibrary(data,{mode:'backup'}),store.readTransfer())
  store.importLibrary(current=>selectLibrary(preview,[],current))
  const transport=vi.fn(async()=>{
    if (transport.mock.calls.length===1) {
      rmSync(path)
      mkdirSync(path)
    }
    return new Response('ok')
  })
  const runner=new PostRailRunner(store,()=>transport)
  try {
    const imported=store.read().requests[0]
    for (const bodyMode of ['binary','multipart'] as const) {
      expect(()=>runner.start({request:{...imported,bodyMode},environmentId:'qa',count:'2'})).toThrow('파일을 다시 선택')
    }
    expect(transport).not.toHaveBeenCalled()
    expect(store.read().requests[0].repeatVariables).toEqual(imported.repeatVariables)
    const file=store.selectFile(imported.id,path)
    store.mutate({type:'request.save',request:{...imported,binaryFile:file,parts:imported.parts!.map(part=>part.kind==='file' ? {...part,file} : part)}})
    runner.start({request:store.read().requests[0],environmentId:'qa',count:'2'})
    await vi.waitFor(()=>expect(['failed','completed']).toContain(runner.state().phase))
    expect(transport).toHaveBeenCalledTimes(1)
    expect(runner.state().message).toContain('파일을 다시 선택')
    expect(store.read().requests[0].repeatVariables).toContainEqual({name:'sampleName',next:'-1'})
  } finally {await runner.shutdown()}
})


it('shares usable templates and only explicitly selected local values for each environment',()=>{
  const data = source()
  const env = data.environments[0]
  env.variables.BASE_URL = 'https://private.test'
  env.loginUrl = '${BASE_URL}/login'
  env.apiOrigin = '${BASE_URL}'
  env.loginBody = '{"password":"${password}","account":{"id":"private-login"}}'
  env.loginHeaders['X-Login'] = 'private-login-header'
  env.loginHeaders['Content-Type'] = 'application/json; charset=UTF-8'
  env.loginHeaders['X-Pair'] = '${apiKey}:${password}'
  data.environments.push({...env,id:'other',variables:{...env.variables,apiKey:'other-private-key'}})
  const request = data.requests[0]
  request.headers = {Authorization:'test-auth','X-API-Key':'Bearer ${apiKey}'}
  request.headerRows = [{name:'Authorization',value:'private-disabled-header',enabled:false}]
  request.url += '?api_key=private-query&query=${sampleName}'
  request.queryRows = [{name:'api_key',value:'private-query',raw:'api_key=private-query',enabled:true}]
  request.body = '{"credentials":{"password":"private-body"},"sample":"${sampleName}"}'
  const original = structuredClone(data)
  const team = encodeLibrary(data,{mode:'team',includeVariables:[{environmentId:'qa',name:'apiKey'}]})
  const json = JSON.parse(team)
  expect(team).toContain('test-api-key')
  for (const secret of ['test-password','https://private.test','other-private-key','private-login','private-query','test-auth','private-disabled-header','private-body',folder]) {
    expect(team).not.toContain(secret)
  }
  expect(json.requests[0].headers['X-API-Key']).toBe('Bearer ${apiKey}')
  expect(json.environments[0].variables).toEqual({password:'',apiKey:'test-api-key',BASE_URL:''})
  expect(json.environments[0].loginHeaders).toMatchObject({'Content-Type':'application/json; charset=UTF-8','X-Pair':'${apiKey}:${password}'})
  expect(JSON.parse(json.environments[0].loginBody).password).toBe('${password}')
  expect(JSON.parse(json.requests[0].body).sample).toBe('${sampleName}')
  expect(json.requests[0].attachments).toEqual([{id:'selected',name:'sample.bin'}])
  const plan = previewLibrary(team,store.readTransfer())
  expect(plan.preview.errors).toEqual([])
  store.importLibrary(current=>selectLibrary(plan,[],current))
  expect(store.read().environments[0].loginUrl).toBe('${BASE_URL}/login')
  expect(data).toEqual(original)
})

it('previews omitted variables and leaves them blank on a matching environment update',()=>{
  const data = source()
  const local = structuredClone(data)
  local.environments[0].variables = {apiKey:'local-key',password:'local-password'}
  data.environments[0].variables.apiKey = ''
  const plan = previewLibrary(encodeLibrary(data,{mode:'team',includeVariables:[{environmentId:'qa',name:'apiKey'}]}),local)
  const updated = selectLibrary(plan,[{kind:'environment',id:'qa'}],local)
  expect(plan.preview.rows.find(row=>row.id==='qa')?.omittedVariables).toEqual(['password'])
  expect(updated.environments[0].variables).toEqual({apiKey:'',password:''})
})


it('preserves numeric precision and repeat placeholders while removing literals under credential keys',()=>{
  const data = source()
  const body = '{"id":18014398509481983,"n":${index},"password":"hidden-duplicate","password":"${password}"}'
  data.requests[0].body = body
  const shared = JSON.parse(encodeLibrary(data)).requests[0].body
  expect(shared).toBe(body.replace('hidden-duplicate',''))
})

it('redacts custom login header names throughout shared requests and retains literal values in full backups',()=>{
  const data = source()
  const env = data.environments[0]
  env.loginHeaders = {'X-Login':'login-literal',Accept:'application/json'}
  const request = data.requests[0]
  request.headers = {'x-login':'request-header-literal',Accept:'application/json'}
  request.headerRows = [{enabled:false,name:'X-LOGIN',value:'disabled-literal'}]
  request.url += '?X-Login=url-literal'
  request.queryRows = [{name:'x-login',enabled:false,value:'query-literal',raw:'x-login=query-literal'}]
  request.queryRows.push({name:'q',enabled:true,value:'public',raw:'x-login=stale-literal'})
  request.body = '{"x-login":"body-literal"}'
  request.rawBody = '{"X-LOGIN":"raw-literal"}'
  request.pathValues = {'X-Login':'path-literal'}
  request.parts = [{name:'X-Login',enabled:true,value:'part-literal',kind:'text',mime:''}]
  request.formRows = [{name:'X-Login',enabled:true,value:'form-literal'}]
  const team = JSON.parse(encodeLibrary(data))
  expect(JSON.stringify(team)).not.toContain('-literal')
  expect(team.requests[0].headers.Accept).toBe('application/json')
  const backup = JSON.parse(encodeLibrary(data,{mode:'backup'}))
  expect(backup.requests).toEqual(data.requests)
  expect(backup.environments[0].loginHeaders).toEqual(env.loginHeaders)
})
