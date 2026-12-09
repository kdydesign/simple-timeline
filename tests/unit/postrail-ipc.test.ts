import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import type {BrowserWindow, IpcMainInvokeEvent} from 'electron'
import {registerPostRailIpc} from '../../src/main/postrail/ipc'
import type {PrLibrary, PrRequest} from '../../src/shared/postrail'
import type {PrRunState} from '../../src/shared/postrail-run'

const electron = vi.hoisted(() => ({
  ipcMain:{handle:vi.fn(), removeHandler:vi.fn()},
  safeStorage:{isEncryptionAvailable:()=>false},
  session:{fromPartition:vi.fn()},
  dialog:{showMessageBox:vi.fn(),showOpenDialog:vi.fn(),showSaveDialog:vi.fn()},
}))
vi.mock('electron', () => electron)
const frame = {url:'file:///app/index.html'}
const sender = {mainFrame:frame, isDestroyed:()=>false, send:vi.fn()}
const window = {webContents:sender, isDestroyed:()=>false} as unknown as BrowserWindow
const event = {sender, senderFrame:frame} as unknown as IpcMainInvokeEvent
const request: PrRequest = {
  id:'', name:'조회', groupId:null, method:'GET', url:'http://site.test/samples', headers:{},
  body:'', useAuth:false, timeoutMs:null, favorite:false, nextIndex:'1',
}
let dir: string
let blocked: boolean
let service: ReturnType<typeof registerPostRailIpc>
let handle: (e: Partial<IpcMainInvokeEvent>, method: string, ...args: unknown[]) => Promise<unknown>
const invoke = (method: string, ...args: unknown[]) => handle(event, method, ...args)

describe('PostRail IPC', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    blocked = false
    dir = mkdtempSync(join(tmpdir(), 'workrail-postrail-ipc-'))
    service = registerPostRailIpc(window, frame.url, dir, () => blocked)
    handle = electron.ipcMain.handle.mock.lastCall![1]
  })
  afterEach(async () => {
    await service.shutdown()
    service.dispose()
    rmSync(dir, {recursive:true, force:true})
  })
  async function setup() {
    const library = await invoke('mutate', {type:'env.save', environment:{
      id:'', name:'개발', skipCertificateVerification:false, variables:{}, apiOrigin:'', loginUrl:'', loginHeaders:{},
      loginBody:'', tokenPath:'token', tokenHeader:'Authorization', tokenPrefix:'Bearer ',
    }}) as PrLibrary
    const saved = await invoke('mutate', {type:'request.save', request}) as PrLibrary
    return {request:saved.requests[0], environmentId:library.environmentId!, count:'1'}
  }

  // The full round trip makes multiple durable SQLite commits as well as native file reads and writes.
  it('moves saved library definitions through native JSON dialogs and compares counters before updating duplicates', {timeout: process.platform === 'win32' ? 15000 : 5000}, async () => {
    const {request:saved,environmentId} = await setup()
    const env = (await invoke('read') as PrLibrary).environments[0]
    await invoke('mutate',{type:'env.save', environment:{...env,variables:{password:'fixture-secret'}}})
    const group = (await invoke('mutate',{type:'group.save',name:'QA'}) as PrLibrary).groups[0]
    const path = join(dir,'fixture.bin')
    writeFileSync(path,'fixture bytes outside JSON')
    electron.dialog.showOpenDialog.mockResolvedValue({canceled:false,filePaths:[path]})
    const binaryFile = await invoke('chooseFile',saved.id)
    await invoke('mutate',{type:'request.save', request:{...saved,groupId:group.id,method:'POST',bodyMode:'binary',binaryFile,savedRepeatCount:'2'}})
    const transfer = join(dir,'postrail.json')
    electron.dialog.showSaveDialog.mockResolvedValue({canceled:false,filePath:transfer})
    await invoke('exportLibrary')
    expect(readFileSync(transfer,'utf8')).not.toContain('fixture-secret')
    await invoke('exportLibrary',{mode:'backup'})
    const json = readFileSync(transfer,'utf8')
    expect(json).toContain('fixture-secret')
    expect(json).toContain(JSON.stringify(path))
    expect(json).not.toContain('fixture bytes outside JSON')
    await invoke('mutate',{type:'group.delete',id:group.id})
    await invoke('mutate',{type:'group.save',name:'QA'})
    await invoke('mutate',{type:'request.delete',id:saved.id})
    await invoke('mutate',{type:'env.delete',id:environmentId})
    electron.dialog.showOpenDialog.mockResolvedValue({canceled:false,filePaths:[transfer]})
    const canceled = await invoke('previewImport') as {token:string}
    await invoke('cancelImport',canceled.token)
    await expect(invoke('applyImport',canceled.token,[])).rejects.toThrow()
    expect((await invoke('read') as PrLibrary).requests).toHaveLength(0)

    const preview = await invoke('previewImport') as {token:string}
    await invoke('applyImport',preview.token,[])
    const restored = await invoke('read') as PrLibrary
    expect(restored.groups.filter(g=>g.name==='QA')).toHaveLength(2)
    expect(restored.environmentId).toBe(environmentId)
    expect(restored.environments[0].variables.password).toBe('fixture-secret')
    expect(restored.requests[0]).toMatchObject({id:saved.id,groupId:group.id,binaryFile,savedRepeatCount:'2'})
    const doc = JSON.parse(json)
    doc.requests[0].nextIndex = '13'
    const index = doc.requests[0].repeatVariables?.find((row:{name:string})=>row.name==='index')
    if (index) index.next = '13'
    writeFileSync(transfer,JSON.stringify(doc))
    type Preview = {token:string,rows:{kind:string,id:string,existing:boolean,localNext?:unknown,fileNext?:unknown}[]}
    const again = await invoke('previewImport') as Preview
    expect(again.rows.find(r=>r.id===saved.id)).toMatchObject({existing:true,localNext:[{name:'index',next:'1'}],fileNext:[{name:'index',next:'13'}]})
    await invoke('applyImport',again.token,[])
    expect((await invoke('read') as PrLibrary).requests[0].nextIndex).toBe('1')
    const stale = await invoke('previewImport') as Preview
    await invoke('mutate',{type:'request.metadata',id:saved.id,name:'changed'})
    await expect(invoke('applyImport',stale.token,[{kind:'request',id:saved.id}])).rejects.toThrow()
    const latest = await invoke('previewImport') as Preview
    await invoke('applyImport',latest.token,[{kind:'request',id:saved.id}])
    expect((await invoke('read') as PrLibrary).requests).toMatchObject([{id:saved.id,name:saved.name,nextIndex:'13'}])
    doc.requests[0].groupId = 'missing-group'
    writeFileSync(transfer,JSON.stringify(doc))
    const invalid = await invoke('previewImport') as {token:string,errors:string[]}
    expect(invalid.errors.length).toBeGreaterThan(0)
    await expect(invoke('applyImport',invalid.token,[])).rejects.toThrow()
  })

  it('binds an imported request approval to the resolved origin, local variable names and environment', async () => {
    const input = await setup()
    const base = (await invoke('read') as PrLibrary).environments[0]
    const environment = {...base,variables:{host:'https://service.test', payload:'private-payload', other:'private-other', disabled:'private-disabled'}}
    await invoke('mutate',{type:'env.save',environment})
    const request:PrRequest = {...input.request,method:'POST',url:'${host}/:row',pathValues:{row:'${payload}'},
      headerRows:[{enabled:false,name:'Unused',value:'${disabled}'}],body:'{"data":"${payload}-${index}"}'}
    const path = join(dir,'requests.json')
    writeFileSync(path,JSON.stringify({format:'PostRail',version:1,groups:[],environments:[],environmentId:null,
      requests:[{...request,attachments:[]}]}))
    electron.dialog.showOpenDialog.mockResolvedValue({canceled:false,filePaths:[path]})
    const importRequest = async () => {
      const preview = await invoke('previewImport') as {token:string}
      await invoke('applyImport',preview.token,[{kind:'request',id:request.id}])
    }
    await importRequest()
    const transport = vi.fn(async () => new Response('ok'))
    electron.session.fromPartition.mockReturnValue({fetch:transport})
    const send = (draft=request, environmentId=base.id) => invoke('start',{...input,request:draft,environmentId})
    electron.dialog.showMessageBox.mockResolvedValue({response:0})
    expect(await send()).toBeNull()
    const detail = electron.dialog.showMessageBox.mock.lastCall![1].detail
    expect(detail).toContain('https://service.test')
    expect(detail).toContain('host')
    expect(detail).toContain('payload')
    expect(detail).not.toMatch(/private-|disabled|index|other/)
    expect(transport).not.toHaveBeenCalled()
    expect((await invoke('read') as PrLibrary).requests[0].nextIndex).toBe('1')
    electron.dialog.showMessageBox.mockResolvedValue({response:1})
    await send()
    await vi.waitFor(async()=>expect(await invoke('state')).toMatchObject({phase:'completed'}))
    await send()
    await vi.waitFor(async()=>expect(await invoke('state')).toMatchObject({phase:'completed'}))
    expect(transport).toHaveBeenCalledTimes(2)
    expect(electron.dialog.showMessageBox).toHaveBeenCalledTimes(2)
    await service.shutdown()
    service.dispose()
    service = registerPostRailIpc(window,frame.url,dir,()=>blocked)
    handle = electron.ipcMain.handle.mock.lastCall![1]
    await send()
    await vi.waitFor(async()=>expect(await invoke('state')).toMatchObject({phase:'completed'}))
    expect(electron.dialog.showMessageBox).toHaveBeenCalledTimes(2)
    electron.dialog.showMessageBox.mockResolvedValue({response:0})
    expect(await send({...request,body:'{"new":"${other}"}'})).toBeNull()
    expect(await send({...request,url:'https://different.test/${payload}'})).toBeNull()
    const other = (await invoke('mutate',{type:'env.save',environment:{...environment,id:'',name:'QA'}}) as PrLibrary).environmentId!
    expect(await send(request,other)).toBeNull()
    const duplicated = await invoke('mutate',{type:'request.duplicate',id:request.id,groupId:null}) as PrLibrary
    expect(await send(duplicated.requests[1])).toBeNull()
    await importRequest()
    expect(await send()).toBeNull()
    await invoke('mutate',{type:'request.delete',id:request.id})
    const pasted = await invoke('mutate',{type:'request.save',copyFilesFrom:request.id,
      request:{...request,id:'',name:'pasted snapshot'}}) as PrLibrary
    expect(await send(pasted.requests.find(item=>item.name==='pasted snapshot')!)).toBeNull()
    expect(transport).toHaveBeenCalledTimes(3)
  })

  it('rejects other frames and blocked changes before opening a network session', async () => {
    blocked = true
    await expect(handle({}, 'read')).rejects.toThrow()
    await expect(handle({...event, senderFrame:null}, 'read')).rejects.toThrow()
    await expect(invoke('start', {})).rejects.toThrow()
    expect(electron.session.fromPartition).not.toHaveBeenCalled()
  })

  it('requires native approval of the actual HTTP address, even if the renderer supplies approval flags', async () => {
    const input = await setup()
    electron.dialog.showMessageBox.mockResolvedValue({response:0})
    expect(await invoke('start', {...input, allowPlaintext:true, approvedHttpTargets:[{role:'request',url:request.url}]})).toBeNull()
    expect(electron.dialog.showMessageBox).toHaveBeenCalledWith(window, expect.objectContaining({
      buttons:['취소','보내기'], cancelId:0, defaultId:0, detail:expect.stringContaining(request.url),
    }))
    expect(electron.session.fromPartition).not.toHaveBeenCalled()
    const transport = vi.fn(async () => new Response('ok'))
    electron.session.fromPartition.mockReturnValue({fetch:transport})
    electron.dialog.showMessageBox.mockResolvedValue({response:1})
    const started = await invoke('start', input) as PrRunState
    await vi.waitFor(async () => expect(await invoke('state')).toMatchObject({phase:'completed'}))
    const [partition, options] = electron.session.fromPartition.mock.lastCall!
    expect(partition).not.toMatch(/^persist:/)
    expect(options).toEqual({cache:false})
    expect(transport).toHaveBeenCalledWith(request.url, expect.objectContaining({
      credentials:'omit', redirect:'manual', bypassCustomProtocolHandlers:true,
    }))
    expect(await invoke('detail', '1', started.runId)).toMatchObject({body:'ok'})
    expect(await invoke('detail', '1', 'previous-run')).toBeNull()
    expect(await invoke('page', '0', 'previous-run')).toEqual([])
    expect(sender.send.mock.calls.every(call => call.length === 2 && ['run','library'].includes(call[1]))).toBe(true)
  })

  it('requires fresh native consent when a cached token expires while confirming the same HTTP address', async () => {
    const input=await setup()
    const env=(await invoke('read') as PrLibrary).environments[0]
    const url='http://site.test/session?sample=${item}'
    await invoke('mutate',{type:'env.save',environment:{...env,loginUrl:url,apiOrigin:'http://site.test',variables:{item:'fixture-hidden'}}})
    const draft={...input,request:{...input.request,url,useAuth:true}}
    const methods:string[]=[]
    electron.session.fromPartition.mockReturnValue({fetch:async (_url:string,init:RequestInit)=>{
      methods.push(init.method!)
      return new Response(init.method==='POST' ? '{"token":"session-ticket","expires_in":1000}' : 'ok')
    }})
    electron.dialog.showMessageBox.mockResolvedValueOnce({response:1})
    await invoke('start',draft)
    await vi.waitFor(async()=>expect(await invoke('state')).toMatchObject({phase:'completed'}))
    expect(methods).toEqual(['POST','GET'])
    const initialPrompt=electron.dialog.showMessageBox.mock.lastCall![1].detail
    expect(initialPrompt).toContain('로그인')
    expect(initialPrompt).toContain('http://site.test')
    expect(initialPrompt).not.toContain('fixture-hidden')
    let accept!: (choice:{response:number})=>void
    electron.dialog.showMessageBox.mockImplementationOnce(()=>new Promise(resolve=>{accept=resolve}))
    const pending=invoke('start',draft)
    const clock=vi.spyOn(Date,'now').mockReturnValue(Date.now()+2_000_000)
    try {
      accept({response:1})
      await expect(pending).rejects.toThrow(/다시 확인/)
      expect(methods).toEqual(['POST','GET'])
    } finally {clock.mockRestore()}
  })

  it('records one safe error per failed send including native confirmation, and stays quiet on cancellation', async () => {
    const input = await setup()
    const attemptId = '00000000-0000-4000-8000-000000000001'
    electron.dialog.showMessageBox.mockRejectedValueOnce(Error('PRIVATE_PATH_OR_QUERY'))
    await expect(invoke('start',{...input,attemptId})).rejects.toThrow('확인 창')
    await invoke('invalidDraft',input.request.id,input.environmentId,'dispatch',input.request.method,'',attemptId)
    expect(await invoke('state')).toMatchObject({sendErrors:[{requestId:input.request.id, environmentId:input.environmentId,
      preflight:true, message:expect.stringContaining('확인 창')}]})
    await expect(invoke('start',{...input,request:{...input.request,url:'broken'}})).rejects.toThrow()
    electron.dialog.showMessageBox.mockResolvedValueOnce({response:0})
    expect(await invoke('start',input)).toBeNull()
    const lines = await invoke('console',0)
    expect(lines).toHaveLength(2)
    expect(JSON.stringify(lines)).not.toContain('PRIVATE_PATH_OR_QUERY')
    const lostAttempt = '00000000-0000-4000-8000-000000000002'
    await invoke('invalidDraft',input.request.id,input.environmentId,'dispatch',input.request.method,'',lostAttempt)
    await invoke('invalidDraft',input.request.id,input.environmentId,'dispatch',input.request.method,'',lostAttempt)
    expect(await invoke('console',2)).toEqual([expect.objectContaining({error:true,text:expect.stringContaining('전송 요청을 시작할 수 없습니다.')})])
    expect(electron.session.fromPartition).not.toHaveBeenCalled()
  })

  it('clears session console history while preserving results, diagnostics and subsequent output', async () => {
    const input = await setup()
    electron.session.fromPartition.mockReturnValue({fetch:async () => new Response('failure details', {status:500})})
    await invoke('start', {...input, request:{...input.request, url:'https://site.test/samples'}})
    await vi.waitFor(async () => expect(await invoke('state')).toMatchObject({completed:'1'}))
    const before = await invoke('state') as PrRunState
    expect(before.sendErrors).toHaveLength(1)
    const result = await invoke('detail', '1', before.runId)
    expect(result).toMatchObject({body:'failure details'})
    await expect(invoke('clearConsole', 'unexpected')).rejects.toThrow()
    blocked = true
    await expect(invoke('clearConsole')).rejects.toThrow()
    blocked = false
    expect(await invoke('console', 0)).not.toEqual([])
    const clearedThrough = await invoke('clearConsole')
    expect(await invoke('console', 0)).toEqual([])
    expect(await invoke('detail', '1', before.runId)).toEqual(result)
    expect(await invoke('state')).toEqual({...before, consoleVersion:clearedThrough})
    await invoke('invalidDraft',input.request.id,input.environmentId,'dispatch',input.request.method,'')
    const subsequent = await invoke('console', before.consoleVersion)
    expect(subsequent).toEqual([expect.objectContaining({id:expect.any(Number), error:true})])
    expect(await invoke('console', clearedThrough)).toEqual(subsequent)
    expect(await invoke('console', 0)).toEqual(subsequent)
  })

  it('prevents duplicate sends and rejects an approval after a shutdown or update begins', async () => {
    const input = await setup()
    let accept!: (result:{response:number}) => void
    electron.dialog.showMessageBox.mockImplementation(() => new Promise(resolve => {accept=resolve}))
    const sending = invoke('start', input)
    await expect(invoke('start', input)).rejects.toThrow()
    blocked = true
    accept({response:1})
    await expect(sending).rejects.toThrow()
    expect(electron.session.fromPartition).not.toHaveBeenCalled()
    blocked = false
    const next = invoke('start', input)
    await service.shutdown()
    accept({response:1})
    await expect(next).rejects.toThrow()
    await expect(invoke('mutate', {type:'request.delete', id:input.request.id})).rejects.toThrow()
    expect(electron.session.fromPartition).not.toHaveBeenCalled()
  })

  it('protects an active request from deletion until the in-flight response completes', async () => {
    const input = await setup()
    let finish!: (response:Response) => void
    const transport = vi.fn(() => new Promise<Response>(resolve => {finish=resolve}))
    electron.session.fromPartition.mockReturnValue({fetch:transport})
    electron.dialog.showMessageBox.mockResolvedValue({response:1})
    await invoke('start', input)
    await vi.waitFor(() => expect(transport).toHaveBeenCalledOnce())
    try {
      await expect(invoke('mutate', {type:'request.delete', id:input.request.id})).rejects.toThrow()
    } finally {
      finish(new Response('done'))
    }
    await vi.waitFor(async () => expect(await invoke('state')).toMatchObject({phase:'completed'}))
    expect(await invoke('mutate', {type:'request.delete', id:input.request.id})).toMatchObject({requests:[]})
  })

  it('uploads selected bytes twice under the same multipart name and checks files before connecting', async () => {
    const input=await setup()
    const path=join(dir,'upload.bin')
    writeFileSync(path,Buffer.from([0,128,255]))
    electron.dialog.showOpenDialog.mockResolvedValue({canceled:false,filePaths:[path]})
    const file=await invoke('chooseFile',input.request.id) as {id:string,name:string}
    expect(file).toEqual({id:expect.any(String),name:'upload.bin'})
    const part={enabled:true,name:'upload',value:'',kind:'file' as const,file,mime:'application/vnd.test'}
    const request:PrRequest={...input.request,url:'https://site.test/upload',method:'POST',bodyMode:'multipart',parts:[
      {enabled:true,name:'label',kind:'text',value:'first',mime:'text/plain'},part,part,
    ]}
    const captured:Request[]=[]
    const fetch=async (url:string,init:RequestInit)=>{
      captured.push(new Request(url,init))
      return new Response('ok')
    }
    electron.session.fromPartition.mockReturnValue({fetch})
    await invoke('start',{...input,request})
    await vi.waitFor(async()=>expect(await invoke('state')).toMatchObject({phase:'completed'}))
    expect(captured[0].headers.get('content-type')).toMatch(/^multipart\/form-data; boundary=/)
    const form=await captured[0].formData()
    expect(form.get('label')).toBe('first')
    const files=form.getAll('upload') as File[]
    expect(files).toHaveLength(2)
    for (const part of files) {
      expect(part.type).toBe('application/vnd.test')
      expect([...new Uint8Array(await part.arrayBuffer())]).toEqual([0,128,255])
    }
    await expect(invoke('start',{...input,request:{...request,headers:{'content-type':'multipart/form-data; boundary=fake'}}})).rejects.toThrow('boundary')
    rmSync(path)
    await expect(invoke('start',{...input,request:{...request,useAuth:true}})).rejects.toThrow('form-data 2행')
    expect(captured).toHaveLength(1)
    expect(JSON.stringify(await invoke('console',0))).not.toContain(path)
  })

  it('retains tokens across selection and unrelated edits, then invalidates changed login credentials', async () => {
    const input = await setup()
    const library = await invoke('read') as PrLibrary
    const environment = {...library.environments[0], variables:{'account"id':'worker',device:'a',password:'first password'},
      apiOrigin:'https://site.test', loginUrl:'https://identity.test/login',
      loginBody:JSON.stringify({user:'${account"id}',password:'${password}','${device}':'literal property name'})}
    await invoke('mutate', {type:'env.save', environment})
    const auth = {...input, request:{...input.request, url:'https://site.test/samples', useAuth:true}}
    const transport = vi.fn(async (url:string) => new Response(url === environment.loginUrl ? '{"token":"fixture"}' : 'ok'))
    electron.session.fromPartition.mockReturnValue({fetch:transport})
    async function send() {
      await invoke('start', auth)
      await vi.waitFor(async () => expect(await invoke('state')).toMatchObject({
        phase:'completed', authenticatedEnvironmentIds:[environment.id],
      }))
    }
    const loggedIn = () => transport.mock.calls.filter(([url]) => url === environment.loginUrl).length
    await send()
    const extra = await invoke('mutate', {type:'env.save', environment:{...environment, id:'', name:'QA'}}) as PrLibrary
    expect(extra.environmentId).not.toBe(environment.id)
    await invoke('mutate', {type:'env.select',id:environment.id})
    environment.variables['account"id'] = 'new-user'
    await invoke('mutate', {type:'env.save', environment})
    await send()
    expect(loggedIn()).toBe(2)
    environment.variables.device = 'b'
    await invoke('mutate', {type:'env.save', environment})
    await send()
    expect(loggedIn()).toBe(2)
    environment.variables.password = 'second password'
    await invoke('mutate', {type:'env.save', environment})
    await send()
    expect(loggedIn()).toBe(3)
    await invoke('logout', environment.id)
    expect(await invoke('state')).toMatchObject({authenticatedEnvironmentIds:[]})
  })

  it('clears only the edited environment token and logs in again only for that environment', async () => {
    const input = await setup()
    const {environments:[base]} = await invoke('read') as PrLibrary
    const env = {...base,apiOrigin:'https://api.test',loginUrl:'https://login.test/session'}
    const qa = {...env,id:'',name:'QA',loginUrl:'https://qa-login.test/session'}
    const saved = await invoke('mutate',{type:'env.batch',saves:[{environment:env},{environment:qa}],deletedIds:[]}) as PrLibrary
    expect(saved.environmentId).toBe(base.id)
    const second = saved.environments[1].id
    const calls: string[] = []
    electron.session.fromPartition.mockReturnValue({fetch:async(url:string)=>{
      calls.push(url)
      return new Response(url.endsWith('/session') ? '{"token":"fixture"}' : 'ok')
    }})
    const send = async (environmentId:string) => {
      await invoke('start',{...input,environmentId,request:{...input.request,useAuth:true,url:'https://api.test/sample'}})
      await vi.waitFor(async()=>expect(await invoke('state')).toMatchObject({phase:'completed'}))
    }
    await send(base.id); await send(second)
    expect(await invoke('state')).toMatchObject({authenticatedEnvironmentIds:[base.id,second]})
    await invoke('logout',second)
    expect(await invoke('state')).toMatchObject({authenticatedEnvironmentIds:[base.id]})
    await send(base.id); await send(second)
    expect(calls.filter(url=>url===env.loginUrl)).toHaveLength(1)
    expect(calls.filter(url=>url===qa.loginUrl)).toHaveLength(2)
  })

  // Several sequential request runs and TLS policy edits each commit to the on-disk fixture.
  it('binds a repeat to its starting connection and retires both directions of a TLS policy change', {timeout: process.platform === 'win32' ? 15000 : 5000}, async () => {
    const input = await setup()
    const {environments:[env]} = await invoke('read') as PrLibrary
    const saved = await invoke('mutate', {type:'env.save', environment:{...env,id:'',name:'QA'}}) as PrLibrary
    const other = saved.environmentId!
    const sent: string[] = []
    let finish!: (response:Response) => void
    const first = new Promise<Response>(resolve => {finish=resolve})
    electron.session.fromPartition.mockImplementation((partition:string) => ({
      setCertificateVerifyProc:vi.fn(),
      fetch:async () => {
        sent.push(partition)
        return sent.length === 1 ? first : new Response('ok')
      },
    }))
    const submit = (environmentId:string, count='1') => invoke('start', {...input, environmentId, count,
      request:{...input.request, method:'POST', url:'https://site.test/items'}})
    const completed = () => vi.waitFor(async () => expect(await invoke('state')).toMatchObject({phase:'completed'}))
    const save = (skipCertificateVerification:boolean) =>
      invoke('mutate', {type:'env.save', environment:{...env,skipCertificateVerification}})

    await submit(env.id,'2')
    await vi.waitFor(() => expect(sent).toHaveLength(1))
    try {
      await save(true)
    } finally {
      finish(new Response('ok'))
    }
    await completed()
    expect(sent).toEqual([sent[0],sent[0]])
    await submit(env.id)
    await completed()
    await submit(other)
    await completed()
    await save(false)
    await submit(env.id)
    await completed()
    // No request observes the intervening edit. The earlier verified connection is still retired.
    await save(true)
    await save(false)
    await submit(env.id)
    await completed()
    expect(new Set(sent).size).toBe(5)
  })

  it('discards a login completing after a policy edit without logging out another environment', async () => {
    const input = await setup()
    const {environments:[base]} = await invoke('read') as PrLibrary
    const environment = {...base, loginUrl:'https://site.test/login', apiOrigin:'https://site.test'}
    const saved = await invoke('mutate', {type:'env.batch', deletedIds:[], saves:[
      {environment}, {environment:{...environment,id:'',name:'QA'}},
    ]}) as PrLibrary
    const other = saved.environments[1].id
    let finish!: (response:Response) => void
    const pending = new Promise<Response>(resolve => {finish=resolve})
    const logins: string[] = []
    const api: (string|null)[] = []
    electron.session.fromPartition.mockImplementation((partition:string) => ({
      setCertificateVerifyProc:vi.fn(),
      fetch:async (url:string, init:RequestInit) => {
        if (url === environment.loginUrl) {
          logins.push(partition)
          if (logins.length === 2) return pending
          return Response.json({token:'test-' + logins.length})
        }
        api.push(new Headers(init.headers).get('authorization'))
        return new Response('ok')
      },
    }))
    const submit = (environmentId:string) => invoke('start', {...input, environmentId,
      request:{...input.request,useAuth:true,url:'https://site.test/items'}})
    const completed = () => vi.waitFor(async () => expect(await invoke('state')).toMatchObject({phase:'completed'}))
    await submit(other)
    await completed()
    await submit(environment.id)
    await vi.waitFor(() => expect(logins).toHaveLength(2))
    try {
      await invoke('mutate', {type:'env.save', environment:{...environment,skipCertificateVerification:true}})
    } finally {
      finish(Response.json({token:'obsolete'}))
    }
    await vi.waitFor(async () => expect(await invoke('state')).toMatchObject({
      phase:'stopped', completed:'0', authenticatedEnvironmentIds:[other],
    }))
    await submit(environment.id)
    await completed()
    await submit(other)
    await completed()
    expect(api).toEqual(['Bearer test-1','Bearer test-3','Bearer test-1'])
    expect(new Set(logins).size).toBe(3)
  })

  it('redacts underlying storage errors and forwards useful validation messages', async () => {
    writeFileSync(join(dir,'postrail.sqlite'), 'private-damaged-database')
    await expect(invoke('read')).rejects.toThrow('PostRail 작업을 완료할 수 없습니다.')
    rmSync(join(dir,'postrail.sqlite'))
    await expect(invoke('mutate', {type:'group.save', name:'  '})).rejects.toThrow('이름과 필수 입력값을 확인하세요.')
  })
})
