import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { once } from 'node:events'
import { afterEach, expect, it, vi } from 'vitest'
import { PostRailRunner } from '../../src/main/postrail/runner'
import type { PrEnv, PrRequest } from '../../src/shared/postrail'
import {environmentLoginErrors} from '../../src/shared/postrail-environment'
import { postRailBusy, usesPostRailIndex } from '../../src/shared/postrail-run'

const cleanup: (() => Promise<void>)[] = []
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close() })

async function fixture(serve: (url: string, body: string, req: IncomingMessage, res: ServerResponse) => void, onChange?: () => void, password='secret-"password') {
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    serve(req.url!, Buffer.concat(chunks).toString(), req, res)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('server address')
  const origin = 'http://127.0.0.1:' + address.port
  cleanup.push(async () => { const closed = once(server, 'close'); server.close(); server.closeAllConnections(); await closed })
  const environment: PrEnv = {
    id: 'e', name: '개발', variables: { base:origin, user:'worker', password }, apiOrigin: '${base}', loginUrl:'${base}/login',
    loginHeaders:{}, loginBody:'{"pw":"${password}","user":"${user}"}', tokenPath:'data.token',
    tokenHeader:'Authorization', tokenPrefix:'Bearer ',
  }
  const request: PrRequest = {
    id:'r', name:'등록', groupId:null, method:'POST', url:'${base}/samples', headers:{}, useAuth:true,
    body:'{"name":"test_${index}","user":"${user}","count":2,"enabled":true}',
    timeoutMs:null, favorite:false, nextIndex:'9007199254740993',
  }
  const reservations: string[] = []
  const store = {
    read: () => ({ environments:[environment], requests:[request], groups:[], environmentId:'e' }),
    reserveVariables: () => {
      const value = request.nextIndex
      reservations.push(value)
      request.nextIndex = String(BigInt(value) + 1n)
      return {index:value}
    },
  }
  const fetchForEnvironment = vi.fn((_env:PrEnv) => fetch)
  const runner = new PostRailRunner(store, fetchForEnvironment, 30000, onChange)
  cleanup.push(() => runner.shutdown())
  const input = { request, environmentId: 'e', count: '1', allowPlaintext: true }
  const finish = async () => {
    await vi.waitFor(() => expect(postRailBusy(runner.state().phase)).toBe(false))
    return runner.state()
  }
  return { runner, request, environment, origin, reservations, input, finish, fetchForEnvironment }
}

it('logs in once, reserves exact indices, continues past a conflict, and redacts echoed credentials', async () => {
  let logins = 0
  const payloads: unknown[] = []
  const auth: unknown[] = []
  let login: unknown
  const f = await fixture((url, body, req, res) => {
    if (url === '/login') { login = JSON.parse(body); logins++; res.end('{"data":{"token":"test-bearer-token"}}'); return }
    auth.push(req.headers.authorization)
    payloads.push(body ? JSON.parse(body) : null)
    res.statusCode = payloads.length === 1 ? 409 : 201
    res.setHeader('x-echo', 'test-bearer-token')
    res.setHeader('set-cookie', 'private=session')
    res.end(JSON.stringify({ token:'test-bearer-token', pw:'secret-"password' }))
  })
  expect(f.runner.preview(f.input).httpTargets).toEqual(expect.arrayContaining([
    {role:'login',url:f.origin+'/login'}, {role:'request',url:f.origin+'/samples'},
  ]))
  f.runner.start({ ...f.input, count:'2' })
  expect(() => f.runner.start(f.input)).toThrow()
  expect(await f.finish()).toMatchObject({ completed:'2', failed:'1', phase:'completed', authenticatedEnvironmentIds:['e'] })
  expect(login).toEqual({ pw:'secret-"password', user:'worker' })
  expect(payloads).toEqual([
    { name:'test_9007199254740993', user:'worker', count:2, enabled:true },
    { name:'test_9007199254740994', user:'worker', count:2, enabled:true },
  ])
  expect(f.reservations).toEqual(['9007199254740993', '9007199254740994'])
  expect(f.runner.page('0').map(r => [r.iteration,r.status,r.outcome])).toEqual([['1',409,'error'],['2',201,'success']])
  const detail = f.runner.detail('1')!
  expect(detail.body).not.toContain('password')
  expect(JSON.stringify(detail)).not.toMatch(/test-bearer-token|private=session/)
  expect(f.runner.page('0')[0]).not.toHaveProperty('body')
  expect(f.runner.preview(f.input).httpTargets).toEqual([{role:'request',url:f.origin+'/samples'}])
  f.runner.start({ ...f.input, request:{ ...f.request, method:'GET' } })
  await f.finish()
  expect(logins).toBe(1)
  expect(auth).toEqual(['Bearer test-bearer-token', 'Bearer test-bearer-token', 'Bearer test-bearer-token'])
  expect(f.runner.detail('2')).toBeNull()
})

it('refuses invalid input, origin mismatches, embedded credentials and plaintext before issuing login or reserving', async () => {
  let calls = 0
  const f = await fixture((_url, _body, _req, res) => { calls++; res.end() })
  const invalid:Partial<PrRequest>[] = [
    {url:'http://different.local/'}, {url:'http://admin:pw@host.local/'}, {url:'${base}/?password=${password}'},
    {url:'${base}/${index}'}, {url:'file:///invalid'}, {headers:{ aUtHoRiZaTiOn:'duplicate' }},
    {headers:{Host:'different.local'}}, {headers:{'cookie':'session=exposed'}}, {body:'bad JSON'},
    {body:'{"a":"${missing}"}'}, {timeoutMs:0}, {method:'DELETE' as const},
  ]
  for (const patch of invalid) expect(() => f.runner.start({ ...f.input, count:'2', request:{ ...f.request,...patch } })).toThrow()
  expect(() => f.runner.start({ ...f.input, allowPlaintext:false })).toThrow()
  expect(() => f.runner.start({ ...f.input, count:'0' })).toThrow()
  expect(() => f.runner.start({ ...f.input, request:{...f.request, id:'absent'} })).toThrow()
  expect(calls).toBe(0)
  expect(f.reservations).toEqual([])
})

it('keeps redirect and authentication failures away from main requests and subsequent origins', async () => {
  const calls: string[] = []
  const f = await fixture((url, _body, _req, res) => {
    calls.push(url)
    res.writeHead(302,{location:'/other'}); res.end('raw secret')
  })
  f.runner.start(f.input)
  expect(await f.finish()).toMatchObject({phase:'failed',completed:'0'})
  expect(calls).toEqual(['/login'])
  expect(f.reservations).toEqual([])
  f.runner.start({ ...f.input, request:{...f.request,useAuth:false} })
  expect(await f.finish()).toMatchObject({phase:'completed',failed:'1',completed:'1'})
  expect(calls).toEqual(['/login','/samples'])
})

it('invalidates 401 and leaves huge remaining iterations unreserved and pageable', async () => {
  let login = 0
  const f = await fixture((url,_body,_req,res) => {
    if (url === '/login') { login++; res.end('{"data":{"token":"test-bearer-token"}}') }
    else { res.statusCode=401; res.end() }
  })
  f.runner.start({...f.input,count:'90071992547410000'})
  expect(await f.finish()).toMatchObject({phase:'stopped',completed:'1',failed:'1',authenticatedEnvironmentIds:[]})
  expect(f.runner.page('90071992547409998')).toMatchObject([
    {iteration:'90071992547409999',outcome:'unsent'}, {iteration:'90071992547410000',outcome:'unsent'},
  ])
  expect(f.runner.page('0')).toHaveLength(100)
  expect(f.reservations).toEqual(['9007199254740993'])
  f.runner.start(f.input); await f.finish()
  expect(login).toBe(2)
})

it('waits for the active response before stopping and shutdown never sends the next iteration', async () => {
  let accept!: () => void
  const received = new Promise<void>(resolve => { accept=resolve })
  let response!: ServerResponse
  const f = await fixture((_url,_body,_req,res) => { response=res; accept() })
  f.runner.start({...f.input, request:{...f.request,useAuth:false}, count:'4'})
  await received
  expect(f.runner.stop().phase).toBe('stopping')
  const closing=f.runner.shutdown()
  expect(f.runner.state().completed).toBe('0')
  response.end('done')
  await closing
  expect(f.reservations).toHaveLength(1)
  expect(f.runner.state().authenticatedEnvironmentIds).toEqual([])
  expect(() => f.runner.start(f.input)).toThrow()
})

it('times out a stalled response body, records an uncertain attempt and does not retry', async () => {
  const f = await fixture((_url,_body,_req,res) => { res.write('started') })
  f.runner.start({...f.input, request:{...f.request,useAuth:false,timeoutMs:60},count:'2'})
  expect(await f.finish()).toMatchObject({phase:'completed',completed:'2',uncertain:'2'})
  expect(f.runner.detail('1')).toMatchObject({outcome:'uncertain'})
  expect(f.reservations).toHaveLength(2)
})

it('counts only POST body string values as index references', () => {
  expect(usesPostRailIndex({method:'POST',body:'{"${index}":"value"}'})).toBe(false)
  expect(usesPostRailIndex({method:'POST',body:'{"item":[{"name":"a${index}"}]}'})).toBe(true)
  expect(usesPostRailIndex({method:'GET',body:'{"name":"${index}"}'})).toBe(false)
})

it('fences a pending login on logout and discards an expired server token before sending', async () => {
  let observed!: () => void
  let finishLogin!: (body:string) => void
  const received = new Promise<void>(resolve => { observed=resolve })
  const calls:string[] = []
  const f = await fixture((url,_body,_req,res) => {
    calls.push(url)
    if (calls.length === 1) { finishLogin=body => res.end(body); observed() }
    else res.end('{"data":{"token":"token"},"expires_in":0}')
  })
  f.runner.start(f.input)
  await received
  f.runner.invalidateEnvironment('e')
  finishLogin('{"data":{"token":"outdated"}}')
  expect(await f.finish()).toMatchObject({phase:'stopped',completed:'0',authenticatedEnvironmentIds:[]})
  f.runner.start(f.input)
  expect(await f.finish()).toMatchObject({phase:'failed',completed:'0',authenticatedEnvironmentIds:[]})
  expect(calls).toEqual(['/login','/login'])
  expect(f.reservations).toEqual([])
})

it('pins the plaintext confirmation to the shown URL list even if authentication changes', async () => {
  const f=await fixture((url,_body,_req,res) => res.end(url === '/login' ? '{"data":{"token":"token"}}' : '{}'))
  f.runner.start(f.input); await f.finish()
  const approvedHttpTargets = f.runner.preview(f.input).httpTargets
  expect(approvedHttpTargets).toEqual([{role:'request',url:f.origin+'/samples'}])
  f.runner.invalidateEnvironment('e')
  expect(() => f.runner.start({...f.input,approvedHttpTargets})).toThrow()
  expect(f.reservations).toHaveLength(1)
})

it('requires separate plaintext consent when login becomes necessary at the already approved request URL', async () => {
  const f=await fixture((_url,_body,_req,res)=>res.end('{"data":{"token":"issued"}}'))
  f.environment.loginUrl=f.request.url
  f.runner.start(f.input)
  await f.finish()
  const approvedHttpTargets=f.runner.preview(f.input).httpTargets
  f.runner.invalidateEnvironment('e')
  expect(()=>f.runner.start({...f.input,approvedHttpTargets})).toThrow(/다시 확인/)
  expect(f.reservations).toHaveLength(1)
})

it('requires fresh plaintext consent for a different URL on an approved origin', async () => {
  const f=await fixture((_url,_body,_req,res)=>res.end('{}'))
  const input={...f.input,request:{...f.request,useAuth:false}}
  const approvedHttpTargets=f.runner.preview(input).httpTargets
  expect(()=>f.runner.start({...input,request:{...input.request,url:f.origin+'/other'},approvedHttpTargets})).toThrow(/다시 확인/)
  expect(f.fetchForEnvironment).not.toHaveBeenCalled()
})

it('selects the environment transport once after confirmation for login and every iteration', async () => {
  const calls:string[]=[]
  const f=await fixture((url,_body,_req,res)=>{calls.push(url);res.end(url==='/login' ? '{"data":{"token":"issued"}}' : 'ok')})
  f.environment.loginBody='{}'
  const input={...f.input,count:'2'}
  const approvedHttpTargets=f.runner.preview(input).httpTargets
  expect(()=>f.runner.start({...input,approvedHttpTargets:[]})).toThrow()
  expect(f.fetchForEnvironment).not.toHaveBeenCalled()
  f.runner.start({...input,approvedHttpTargets})
  await f.finish()
  expect(f.fetchForEnvironment.mock.calls).toEqual([[f.environment]])
  expect(calls).toEqual(['/login','/samples','/samples'])
})

it('uses a password variable in request fields and masks echoes when the environment has no login settings', async () => {
  let body = '', header = ''
  const f=await fixture((_url,data,req,res) => {
    body=data; header=String(req.headers['x-example'])
    res.end(data)
  })
  const request={...f.request, useAuth:false, body:'{"pw":"${password}"}', headers:{'x-example':'${password}'}}
  f.environment.loginUrl=''
  f.environment.apiOrigin=''
  f.environment.variables.password='secret-user-"password'
  f.runner.start({...f.input,request})
  expect(await f.finish()).toMatchObject({completed:'1',failed:'0'})
  expect(JSON.parse(body)).toEqual({pw:'secret-user-"password'})
  expect(header).toBe('secret-user-"password')
  expect(f.runner.detail('1')!.body).not.toContain('password')
  expect(f.reservations).toEqual([])
})

it('derives the token recipient from the expanded login URL and checks the port before using a cached token', async () => {
  const calls:{url:string,auth?:string}[]=[]
  const f=await fixture((url,_body,req,res)=>{
    calls.push({url,auth:req.headers.authorization})
    res.end(url==='/auth/login?flow=api' ? '{"data":{"token":"issued"}}' : 'ok')
  })
  f.environment.apiOrigin=''
  f.environment.loginUrl='${base}/auth/login?flow=api'
  f.runner.start({...f.input,count:'2'})
  expect(await f.finish()).toMatchObject({completed:'2',failed:'0'})
  expect(()=>f.runner.preview({...f.input,request:{...f.request,url:'http://127.0.0.1:1/samples'}})).toThrow(/토큰 수신 API 주소/)
  f.runner.start(f.input)
  expect(await f.finish()).toMatchObject({completed:'1',failed:'0'})
  expect(calls).toEqual([{url:'/auth/login?flow=api',auth:undefined},
    {url:'/samples',auth:'Bearer issued'},{url:'/samples',auth:'Bearer issued'},{url:'/samples',auth:'Bearer issued'}])
})

it('retains an explicit token recipient on a different port from the login server', async () => {
  const atApi:string[]=[]
  const api=await fixture((_url,_body,req,res)=>{atApi.push(req.headers.authorization ?? '');res.end('ok')})
  const atLogin:string[]=[]
  const f=await fixture((url,_body,_req,res)=>{atLogin.push(url);res.end('{"data":{"token":"issued"}}')})
  f.environment.variables.api=api.origin
  f.environment.apiOrigin='${api}'
  expect(()=>f.runner.start(f.input)).toThrow(/토큰 수신 API 주소/)
  const request={...f.request,url:'${api}/samples'}
  f.runner.start({...f.input,request})
  expect(await f.finish()).toMatchObject({completed:'1',failed:'0'})
  expect(atLogin).toEqual(['/login'])
  expect(atApi).toEqual(['Bearer issued'])
})

it('validates missing password references on send while permitting edits to a pending migration', async () => {
  const hits:string[]=[]
  const f=await fixture((url,_body,_req,res)=>{hits.push(url);res.end(url==='/login' ? '{"data":{"token":"issued"}}' : 'ok')})
  f.environment.variables.password='available'
  f.runner.start(f.input)
  await f.finish()
  delete f.environment.variables.password
  f.environment.passwordMigrationPending=true
  expect(environmentLoginErrors(f.environment)).toEqual({})
  expect(environmentLoginErrors({...f.environment,passwordMigrationPending:false})).toHaveProperty('loginBody')
  expect(()=>f.runner.start(f.input)).toThrow(/변수|이관/)
  f.runner.start({...f.input,request:{...f.request,useAuth:false}})
  await f.finish()
  expect(hits).toEqual(['/login','/samples','/samples'])
})

it('checks the expanded login header value before sending a request', async () => {
  const f=await fixture((_url,_body,_req,res)=>res.end())
  f.environment.loginHeaders={'X-Tenant':'${tenant}'}
  f.environment.variables.tenant='sample\n'
  expect(environmentLoginErrors(f.environment)).toHaveProperty('loginHeaders')
  expect(()=>f.runner.preview(f.input)).toThrow(/헤더/)
})

it('masks a known password and cached token echoed by subsequent authenticated and unauthenticated requests', async () => {
  const f=await fixture((url,_body,_req,res)=>{
    if (url==='/login') {res.end('{"data":{"token":"issued-secret"}}');return}
    res.writeHead(400,{'X-Echo':'local-password'})
    res.end('value local-password issued-secret')
  },undefined,'local-password')
  f.runner.start(f.input)
  await f.finish()
  for (const useAuth of [true,false]) {
    f.runner.start({...f.input,request:{...f.request,useAuth}})
    await f.finish()
    expect(f.runner.detail('1')).toMatchObject({body:'value •••• ••••',headers:{'x-echo':'••••'}})
  }
  expect(JSON.stringify(f.runner.consoleSince(0))).not.toMatch(/local-password|issued-secret/)
})

it('masks credentials supplied by ordinary variables in login fields without hiding ordinary response values', async () => {
  const f=await fixture((url,_body,_req,res)=>{
    if (url==='/login') {res.end('{"data":{"token":"issued-secret"}}');return}
    res.writeHead(400,{'X-Echo':'login-code'})
    res.end('sample login-code header-credential team-blue')
  })
  Object.assign(f.environment.variables,{entryCode:'login-code',ticket:'header-credential',team:'team-blue'})
  f.environment.loginBody='{"login":{"password":"${entryCode}"},"team":"${team}"}'
  f.environment.loginHeaders={'X-Api-Key':'${ticket}'}
  for (let n=0;n<2;n++) {
    f.runner.start(f.input)
    await f.finish()
    expect(f.runner.detail('1')).toMatchObject({body:'sample •••• •••• team-blue',headers:{'x-echo':'••••'}})
  }
  expect(JSON.stringify(f.runner.consoleSince(0))).not.toMatch(/login-code|header-credential/)
})

it('masks custom login header credentials in stored details and console while preserving ordinary header values', async () => {
  let status=200
  const f=await fixture((url,_body,_req,res)=>{
    if (url==='/login') {res.end('{"data":{"token":"issued"}}');return}
    res.writeHead(status,{'X-Echo':'Ticket fixture-entry','X-Label':'application/json'})
    res.end('fixture-entry | Ticket fixture-entry | application/json | en-US | trace-ok')
  })
  f.environment.variables.entry='fixture-entry'
  f.environment.loginHeaders={'X-Entry':'  Ticket ${entry}  ','Content-Type':'application/json','Accept-Language':'en-US'}
  for (const useAuth of [true,true,false]) {
    f.runner.start({...f.input,request:{...f.request,useAuth}})
    await f.finish()
    const body='•••• | •••• | application/json | en-US | trace-ok'
    expect(f.runner.detail('1')).toMatchObject({status,body,headers:{'x-echo':'••••','x-label':'application/json'}})
    if (status===400) expect(f.runner.consoleSince(0).at(-1)?.text).toBe(body)
    status=400
  }
})

it('masks a newly returned custom credential header and echoes of its value', async () => {
  const f=await fixture((_url,_body,_req,res)=>{
    res.writeHead(400,{'x-entry':'issued-ticket','X-Echo':'issued-ticket','X-Trace':'trace-ok'})
    res.end('echo issued-ticket and trace-ok')
  })
  f.environment.loginHeaders={'X-Entry':'old-ticket'}
  f.runner.start({...f.input,request:{...f.request,useAuth:false}})
  await f.finish()
  const body='echo •••• and trace-ok'
  expect(f.runner.detail('1')).toMatchObject({body,headers:{'x-entry':'••••','x-echo':'••••','x-trace':'trace-ok'}})
  expect(f.runner.consoleSince(0).at(-1)?.text).toBe(body)
})

it('masks credentials issued in standard response headers wherever they are echoed', async () => {
  const f=await fixture((_url,_body,_req,res)=>{
    res.writeHead(400,{
      'Set-Cookie':['sid="issued-session"; Path=/; SameSite=Strict; Secure','tiny=7; Max-Age=60'],
      'Cookie':'a=first-cookie; b=second-cookie',
      'Authorization':'Bearer issued-access',
      'X-Api-Key':'issued-api-key',
      'X-Echo':'issued-session | issued-access | issued-api-key | first-cookie | second-cookie | 7',
    })
    res.end('echo issued-session | Bearer issued-access | issued-access | issued-api-key | first-cookie | second-cookie | 7 | 170 | Strict | 60 | application/json')
  })
  f.environment.tokenHeader='X-Environment-Entry'
  f.runner.start({...f.input,request:{...f.request,useAuth:false}})
  await f.finish()
  const body='echo •••• | •••• | •••• | •••• | •••• | •••• | •••• | 170 | Strict | 60 | application/json'
  expect(f.runner.detail('1')).toMatchObject({body,headers:{
    'set-cookie':'••••',cookie:'••••',authorization:'••••','x-api-key':'••••',
    'x-echo':'•••• | •••• | •••• | •••• | •••• | ••••',
  }})
  expect(f.runner.consoleSince(0).at(-1)?.text).toBe(body)
})

it('masks both the wire and parsed spellings of a numeric login credential in an echoed string', async () => {
  let loginBody=''
  const f=await fixture((url,body,_req,res)=>{
    if (url==='/login') {loginBody=body;res.end('{"data":{"token":"issued"}}');return}
    res.statusCode=400
    res.end('{"wire":"9007199254740993","parsed":"9007199254740992","rank":12345}')
  })
  f.environment.loginBody='{"password":9007199254740993}'
  f.runner.start(f.input)
  await f.finish()
  expect(loginBody).toBe('{"password":9007199254740993}')
  const masked='{"wire":"••••","parsed":"••••","rank":12345}'
  expect(f.runner.detail('1')?.body).toBe(masked)
  expect(f.runner.consoleSince(0).at(-1)?.text).toBe(masked)
})

it('masks Unicode-escaped echoes of a password in the stored response and console, preserving other JSON source', async () => {
  const before=' { "name":"\\u0061", "id":9007199254740993, "echo" : '
  const after=', "id":-0 } '
  const f=await fixture((url,_body,_req,res)=>{
    res.statusCode=url==='/ok' ? 200 : 422
    res.end(before+'"value qa\\u0026pw\\ud55c"'+after)
  },undefined,'qa&pw한')
  const masked=before+'"value ••••"'+after
  for (const [path,status] of [['/ok',200],['/invalid',422]] as const) {
    f.runner.start({...f.input,request:{...f.request,url:f.origin+path,useAuth:false}})
    await f.finish()
    expect(f.runner.detail('1')).toMatchObject({body:masked,status})
  }
  expect(f.runner.consoleSince(0).at(-1)?.text).toBe(masked)
})

it('stops after a 401 even when its response body times out', async () => {
  let attempts = 0
  const f = await fixture((url, _body, _req, res) => {
    if (url === '/login') { res.end('{"data":{"token":"test-bearer-token"}}'); return }
    attempts++
    res.writeHead(401, {'x-reply':'received', 'x-echo':'test-bearer-token'})
    res.write('partial')
  })
  f.runner.start({...f.input, request:{...f.request, timeoutMs:200}, count:'2'})
  expect(await f.finish()).toMatchObject({phase:'stopped', completed:'1', failed:'1', authenticatedEnvironmentIds:[]})
  expect(f.runner.detail('1')).toMatchObject({status:401, outcome:'error', headers:{'x-reply':'received', 'x-echo':'••••'}})
  expect(f.runner.detail('2')).toMatchObject({outcome:'unsent'})
  expect(attempts).toBe(1)
  expect(f.reservations).toHaveLength(1)
})

it('stops before reserving the next index when the cached token expires during a response', async () => {
  const now = Date.now.bind(Date)
  let offset = 0
  const clock = vi.spyOn(Date,'now').mockImplementation(() => now() + offset)
  try {
    let samples = 0, logins = 0
    const f = await fixture((url, _body, _req, res) => {
      if (url === '/login') { logins++; res.end('{"data":{"token":"session"},"expires_in":60}'); return }
      if (++samples === 2) offset = 61_000
      res.end('{}')
    })
    f.runner.start({...f.input, request:{...f.request, method:'GET'}})
    expect(await f.finish()).toMatchObject({completed:'1', authenticatedEnvironmentIds:['e']})
    f.runner.start({...f.input, count:'2'})
    expect(await f.finish()).toMatchObject({phase:'stopped', completed:'1', authenticatedEnvironmentIds:[]})
    expect(f.runner.detail('2')).toMatchObject({outcome:'unsent'})
    expect(f.reservations).toEqual(['9007199254740993'])
    expect(logins).toBe(1)
  } finally { clock.mockRestore() }
})

it('preserves JSON numeric literals in login and indexed request bodies', async () => {
  const bodies: string[] = []
  const f = await fixture((url, body, _req, res) => {
    bodies.push(body)
    res.end(url === '/login' ? '{"data":{"token":"session"}}' : '{}')
  })
  f.environment.loginBody = '{"account":9007199254740993}'
  const request = {...f.request, body:'{"index":"${index}","large":[9007199254740993,1e400,-0,1.00000000000000001]}'}
  f.runner.start({...f.input, request})
  expect(await f.finish()).toMatchObject({phase:'completed', completed:'1', failed:'0'})
  expect(bodies).toEqual([
    '{"account":9007199254740993}',
    '{"index":"9007199254740993","large":[9007199254740993,1e400,-0,1.00000000000000001]}',
  ])
  expect(() => f.runner.start({...f.input, request:{...request, body:'9007199254740993'}})).toThrow()
})

it('notifies open views when the last run token expires while idle', async () => {
  let capture = () => {}
  const states:string[][] = []
  const f = await fixture((url, _body, _req, res) => {
    res.end(url === '/login' ? '{"data":{"token":"session"},"expires_in":0.3}' : '{}')
  }, () => capture())
  capture = () => {
    const state = f.runner.state()
    if (state.phase === 'completed') states.push(state.authenticatedEnvironmentIds)
  }
  f.runner.start(f.input)
  await f.finish()
  expect(states).toContainEqual(['e'])
  await vi.waitFor(() => expect(states).toContainEqual([]))
})

it('encodes structured query and path components, preserves raw URL segments and repeats a form without reserving indices', async () => {
  const calls:{url:string,body:string,mime:unknown}[]=[]
  const f=await fixture((url,body,req,res)=>{calls.push({url,body,mime:req.headers['content-type']});res.end('ok')})
  f.environment.variables.term = 'A&B +한'
  const request:PrRequest = {...f.request, useAuth:false, url:'${base}/items/:id?old=%2f&q=unused', pathValues:{id:'a/b'},
    queryRows:[{enabled:true,name:'old',value:'/',raw:'old=%2f'}, {enabled:true,name:'q',value:'${term}'},{enabled:false,name:'off',value:'1'}],
    bodyMode:'urlencoded',formRows:[{enabled:true,name:'title',value:'A&B'}],headerRows:[]}
  f.runner.start({...f.input,request,count:'2'})
  await f.finish()
  expect(calls).toHaveLength(2)
  for (const c of calls) {
    expect(c.url).toMatch(/^\/items\/a%2Fb\?old=%2f&q=/)
    expect([...new URL(c.url,f.origin).searchParams]).toEqual([['old','/'],['q','A&B +한']])
    expect(c.body).toBe('title=A%26B')
    expect(c.mime).toMatch(/^application\/x-www-form-urlencoded/)
  }
  expect(f.reservations).toEqual([])
})

it('rejects invalid multipart selection and protected URL parameters before login', async () => {
  const f=await fixture((_url,_body,_req,res)=>res.end())
  const request:PrRequest={...f.request,bodyMode:'multipart',parts:[
    {kind:'file',file:null,name:'item',value:'',mime:'',enabled:true}
  ]}
  expect(()=>f.runner.start({...f.input,request})).toThrow('form-data 1행')
  expect(()=>f.runner.start({...f.input,request:{...request,bodyMode:'none',queryRows:[{name:'token',value:'v',enabled:true}]}})).toThrow('비밀값')
  expect(f.reservations).toEqual([])
})

it('retains scoped preflight and login errors without exposing wire values, clearing the icon on success', async () => {
  let rejectLogin = true
  const f = await fixture((url, _body, _req, res) => {
    if (url === '/login') {
      res.statusCode = rejectLogin ? 401 : 200
      res.end(rejectLogin ? 'invalid credentials' : '{"data":{"token":"PRIVATE_TOKEN"}}')
    } else res.end('PRIVATE_RESPONSE')
  })
  const request = {...f.request, url:f.origin+'/samples?filter=PRIVATE_QUERY', headers:{'X-Note':'PRIVATE_HEADER'}}
  expect(() => f.runner.preview({...f.input,request:{...request,url:'https://elsewhere.test/?filter=PRIVATE_QUERY'}})).toThrow()
  const preflight = f.runner.state().sendErrors!
  expect(preflight).toMatchObject([{requestId:'r', environmentId:'e', preflight:true}])
  expect(f.runner.consoleSince(0).at(-1)?.text).toContain(preflight[0].message)
  f.runner.start({...f.input,request})
  await f.finish()
  expect(f.runner.state().sendErrors![0].message).toMatch(/로그인.*401.*미전송/)
  rejectLogin = false
  f.runner.start({...f.input,request}); await f.finish()
  f.runner.start({...f.input,request}); await f.finish()
  expect(f.runner.state().sendErrors).toEqual([])
  const lines = f.runner.consoleSince(0)
  expect(lines.filter(line => line.error && line.text.includes(' · ERROR · '))).toHaveLength(2)
  expect(lines.some(line => line.text === 'invalid credentials')).toBe(true)
  expect(lines.map(line => line.text).join('\n')).toMatch(/로그인 시작[\s\S]*토큰 발급[\s\S]*토큰 재사용/)
  expect(JSON.stringify(lines)).not.toMatch(/PRIVATE_|secret-|\/samples|9007199254740993/)
  expect(f.runner.consoleSince(lines.at(-2)!.id)).toEqual(lines.slice(-1))
})

it('retains the latest 1,000 session lines independently of the results and clears them on shutdown', async () => {
  const f = await fixture((_url,_body,_req,res) => res.end())
  f.runner.invalidDraft(f.request.id,'e','headers',f.request.method,'3행 · 같은 이름의 헤더가 두 번 있습니다.')
  expect(f.runner.state().sendErrors![0].message).toBe('3행 · 같은 이름의 헤더가 두 번 있습니다.')
  f.runner.invalidDraft(f.request.id,'e','params',f.request.method,'경로 값 PRIVATE_FIELD을 입력하세요.')
  expect(f.runner.consoleSince(0).at(-1)?.text).not.toContain('PRIVATE_FIELD')
  for (let i=2; i<1000; i++) f.runner.invalidDraft(f.request.id,'e','headers',f.request.method)
  f.runner.start({...f.input,request:{...f.request,useAuth:false}})
  await f.finish()
  const lines = f.runner.consoleSince(0)
  expect(lines).toHaveLength(1000)
  expect(lines[0].id).toBe(3)
  expect(lines.at(-1)?.text).toContain('HTTP 200')
  expect(f.runner.page('0')).toHaveLength(1)
  await f.runner.shutdown()
  expect(f.runner.consoleSince(0)).toEqual([])
})

it('keeps imported delimiter templates and literal path placeholders when opening the parameter table', async () => {
  const urls:string[]=[]
  const f=await fixture((url,_body,_req,res)=>{urls.push(url);res.end()})
  f.environment.variables.endpoint=f.origin+'/items/:id?take=1&empty'
  f.environment.variables.suffix='a&flag=1'
  const request:PrRequest={...f.request,useAuth:false,method:'GET',url:'${endpoint}',queryRows:[]}
  f.runner.start({...f.input,request});await f.finish()
  const source=f.origin+'/items/:id?q=${suffix}&q=%2f&empty'
  const {queryFromUrl}=await import('../../src/shared/postrail-parameters')
  f.runner.start({...f.input,request:{...request,url:source,queryRows:queryFromUrl(source)}});await f.finish()
  expect(urls).toEqual(['/items/:id?take=1&empty','/items/:id?q=a&flag=1&q=%2f&empty'])
})

it('uses the selected raw MIME and masks encoded form credentials echoed by a server', async () => {
  const received:{body:string,type:unknown}[]=[]
  const f=await fixture((_url,body,req,res)=>{received.push({body,type:req.headers['content-type']});res.end(body)})
  const request:PrRequest={...f.request,useAuth:false,bodyMode:'raw',rawBody:'<name>${user}</name>',headerRows:[
    {enabled:true,name:'Content-Type',value:'application/vnd.team+xml'}, {enabled:false,name:'X-Ignore',value:'${missing}'},
  ]}
  f.runner.start({...f.input,request});await f.finish()
  expect(received[0]).toEqual({body:'<name>worker</name>',type:'application/vnd.team+xml'})
  const value='top secret!~'
  const form:PrRequest={...request,bodyMode:'urlencoded',headerRows:[{enabled:true,name:'X-Api-Key',value}],
    formRows:[{enabled:true,name:'credential',value}]}
  f.runner.start({...f.input,request:form});await f.finish()
  expect(received[1].body).toBe('credential=top+secret%21%7E')
  expect(f.runner.detail('1')?.body).toBe('credential=••••')
  f.runner.start({...f.input,request:{...form,bodyMode:'none'}});await f.finish()
  expect(received[2]).toEqual({body:'',type:undefined})
})

it('distinguishes a main-request 401 with or without the environment token and preserves its error after other sends', async () => {
  const f = await fixture((url,_body,_req,res) => {
    if (url === '/login') { res.end('{"data":{"token":"PRIVATE_TOKEN"}}'); return }
    res.statusCode = url === '/ok' ? 200 : 401
    res.end('token=PRIVATE_ERROR')
  })
  f.runner.start({...f.input,request:{...f.request,useAuth:false}})
  await f.finish()
  expect(f.runner.state().sendErrors![0].message).toContain('환경 인증 없이 전송한 본 요청 HTTP 401')
  f.runner.start(f.input)
  await f.finish()
  expect(f.runner.state().sendErrors![0].message).toContain('환경 토큰을 붙인 본 요청 HTTP 401 · 캐시 폐기')
  f.runner.start({...f.input,request:{...f.request,id:'other',method:'GET',url:f.origin+'/ok',useAuth:false}})
  await f.finish()
  expect(f.runner.state().sendErrors).toMatchObject([{requestId:'r',environmentId:'e'}])
  const errors = f.runner.consoleSince(0).filter(line=>line.error)
  expect(errors.filter(line=>line.text.includes(' · ERROR · '))).toHaveLength(2)
  expect(JSON.stringify(errors)).not.toMatch(/PRIVATE_/)
})

it('masks multipart-quoted credentials when a server echoes a part name with punctuation',async()=>{
  const f=await fixture((_url,body,_req,res)=>res.end(body),undefined,'secret space!"\\~')
  const request:PrRequest={...f.request,useAuth:false,bodyMode:'multipart',parts:[
    {kind:'text',enabled:true,name:'${password}',value:'ok',mime:''}
  ]}
  f.runner.start({...f.input,request})
  await f.finish()
  expect(f.runner.detail('1')?.body).toContain('name="••••"')
})

it('expands only literal URL-typed query placeholders component-wise, preserving original percent escapes', async()=>{
  const urls:string[]=[]
  const f=await fixture((url,_body,_req,res)=>{urls.push(url);res.end()})
  f.environment.variables.value='A&B +한'
  const raw='q=%24%7Bmissing%7D${value}'
  const request:PrRequest={...f.request,method:'GET',useAuth:false,url:'${base}/items?'+raw,
    queryRows:[{enabled:true,name:'q',value:'${missing}${value}',raw,encodeVariables:true}]}
  f.runner.start({...f.input,request});await f.finish()
  expect([...new URL(urls[0],f.origin).searchParams]).toEqual([['q','${missing}A&B +한']])
})

it('keeps HTTP error formatting and masks sensitive fields, paths and credentials in server echoes', async () => {
  const body = '  {\r\n  "issue" : "<script>invalid</script>",\r\n  "id":9007199254740993, "id":-0,\r\n  "refresh_token" : {"nested":"PRIVATE_REFRESH"}, "pass\\u0077ord":"PRIVATE_PASSWORD",\r\n  "route":"https://user:PRIVATE_URL@host.test/?token=PRIVATE_QUERY",\r\n  "cause":"see C:\\\\Users\\\\PRIVATE_PATH\\\\file.txt"\r\n}  '
  const f = await fixture((_url,_body,_req,res)=>{
    res.statusCode = 422
    res.setHeader('set-cookie','name=PRIVATE_COOKIE')
    res.end(body)
  })
  f.runner.start({...f.input,request:{...f.request,useAuth:false}})
  await f.finish()
  const lines = f.runner.consoleSince(0)
  expect(lines[1].text).toContain('HTTP 422')
  expect(lines.slice(2).map(line=>line.text)).toEqual([
    '  {','  "issue" : "<script>invalid</script>",','  "id":9007199254740993, "id":-0,',
    '  "refresh_token" : "••••", "pass\\u0077ord":"••••",','  "route":"••••",','  "cause":"see ••••"','}  ',
  ])
  expect(lines.slice(2).every(line=>line.error)).toBe(true)
  expect(JSON.stringify([lines,f.runner.state()])).not.toContain('PRIVATE_')
  expect(f.runner.detail('1')?.body).toBe(body)
  expect(f.runner.state().sendErrors![0].message).toBe('응답 HTTP 422')
})

it('logs the transport code and message before a response for both login and main requests',async()=>{
  const f = await fixture((_url,_body,_req,res)=>res.end())
  const runner = new PostRailRunner({
    read:()=>({requests:[f.request],environments:[f.environment],groups:[],environmentId:'e'}),
    reserveVariables:()=>({index:'1'}),
  },()=>async()=>{throw new TypeError('fetch failed',{cause:Object.assign(new Error('connection lost at /tmp/PRIVATE_PATH refused'),{code:'ECONNRESET'})})})
  cleanup.push(()=>runner.shutdown())
  for (const useAuth of [false,true]) {
    runner.start({...f.input,request:{...f.request,useAuth}})
    await vi.waitFor(()=>expect(postRailBusy(runner.state().phase)).toBe(false))
    expect(runner.consoleSince(0).at(-1)?.text).toBe('ECONNRESET · connection lost at •••• refused')
  }
  expect(JSON.stringify(runner.state())).not.toContain('connection lost')
})

it('bounds a single multiline error and its individual bytes in the session console',async()=>{
  let body = 'x\n'.repeat(1500)
  const f=await fixture((_url,_body,_req,res)=>{res.statusCode=400;res.end(body)})
  const input={...f.input,request:{...f.request,useAuth:false}}
  f.runner.start(input);await f.finish()
  const lines=f.runner.consoleSince(0)
  expect(lines.length).toBeLessThanOrEqual(1000)
  expect(lines.some(line=>line.text.includes('HTTP 400'))).toBe(true)
  expect(lines.at(-1)?.text).toContain('생략')
  body='한'.repeat(20000)
  f.runner.start(input);await f.finish()
  const tail=f.runner.consoleSince(lines.at(-1)!.id)
  expect(tail.at(-1)?.text).toContain('생략')
  expect(Buffer.byteLength(tail.map(line=>line.text).join('\n'))).toBeLessThan(17*1024)
})

it('masks login secrets in plain text and XML, preserving nonsecret numbers and the separate response record',async()=>{
  const f=await fixture((url,_body,_req,res)=>{
    res.statusCode=401
    if(url==='/login') res.end('Bad credential PRIVATE_LITERAL or PRIVATE_HEADER\n<error><access_token>PRIVATE_XML</access_token></error>')
    else res.end('{"code":401,"page":12,"type":"application/json"}')
  })
  f.environment.loginBody='{"nested":{"password":"PRIVATE_LITERAL"}}'
  f.environment.loginHeaders={'X-Login-Auth':'PRIVATE_HEADER','Content-Type':'application/json'}
  f.runner.start(f.input);await f.finish()
  const login=f.runner.consoleSince(0)
  expect(login.slice(-2).map(line=>line.text)).toEqual(['Bad credential •••• or ••••','<error><access_token>••••</access_token></error>'])
  f.runner.start({...f.input,request:{...f.request,useAuth:false,url:f.origin+'/samples?page=1'}});await f.finish()
  const actual='{"code":401,"page":12,"type":"application/json"}'
  expect(f.runner.consoleSince(login.at(-1)!.id).at(-1)?.text).toBe(actual)
  expect(f.runner.detail('1')?.body).toBe(actual)
})

it('retains HTTP status and sanitized stream error after headers for login and API',async()=>{
  const f = await fixture((_url,_body,_req,res)=>res.end())
  const runner = new PostRailRunner({
    read:()=>({requests:[f.request],environments:[f.environment],groups:[],environmentId:'e'}),
    reserveVariables:()=>({index:'1'}),
  },()=>async()=>new Response(new ReadableStream({start(controller) {
    controller.error(Object.assign(new Error("socket '/tmp/private dir/PRIVATE_SOCKET' reset by peer"),{code:'ECONNRESET'}))
  }}),{status:502}))
  cleanup.push(()=>runner.shutdown())
  for (const useAuth of [false,true]) {
    const before=runner.state().consoleVersion!
    runner.start({...f.input,request:{...f.request,useAuth}})
    await vi.waitFor(()=>expect(postRailBusy(runner.state().phase)).toBe(false))
    const lines=runner.consoleSince(before)
    expect(lines.at(-2)?.text).toContain('HTTP 502')
    expect(lines.at(-1)?.text).toBe("ECONNRESET · socket '••••' reset by peer")
  }
})


it('resolves inherited and overridden authentication at send time against the selected environment', async () => {
  const sent:(string|undefined)[]=[]
  const f=await fixture((url,_body,req,res)=>{
    if (url==='/login') return void res.end('{"data":{"token":"fixture-token"}}')
    sent.push(req.headers.authorization)
    res.end('ok')
  })
  f.environment.apiOrigin=''
  for (const enabled of [true,false]) {
    f.environment.defaultUseAuth=enabled
    for (const authMode of ['inherit','environment','none'] as const) {
      f.runner.start({...f.input,request:{...f.request,useAuth:false,authMode}})
      await f.finish()
    }
  }
  expect(sent).toEqual(['Bearer fixture-token','Bearer fixture-token',undefined,undefined,'Bearer fixture-token',undefined])
  f.environment.defaultUseAuth=true
  f.environment.loginUrl=''
  expect(()=>f.runner.start({...f.input,request:{...f.request,authMode:'inherit'}})).toThrow('로그인 URL')
  expect(f.reservations).toHaveLength(6)
  f.environment.defaultUseAuth=false
  f.runner.start({...f.input,request:{...f.request,authMode:'inherit'}})
  expect(await f.finish()).toMatchObject({phase:'completed',failed:'0'})
  expect(sent).toHaveLength(7)
  expect(sent.at(-1)).toBeUndefined()
})
