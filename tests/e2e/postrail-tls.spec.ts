import 'reflect-metadata'
import {execFileSync} from 'node:child_process'
import {createPrivateKey, webcrypto} from 'node:crypto'
import {once} from 'node:events'
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises'
import {createServer, get} from 'node:https'
import type {AddressInfo, Socket} from 'node:net'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {
  BasicConstraintsExtension, ExtendedKeyUsage, ExtendedKeyUsageExtension, KeyUsageFlags, KeyUsagesExtension,
  SubjectAlternativeNameExtension, X509CertificateGenerator,
} from '@peculiar/x509'
import type {PrEnv, PrRequest} from '../../src/shared/postrail'
import {expect, test as base} from './fixture'

const crypto = webcrypto as unknown as Crypto
const keys = () => crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'}, true, ['sign','verify'])
const signingAlgorithm = {name:'ECDSA', hash:'SHA-256'}
const day = 24 * 60 * 60 * 1000

async function testAuthority() {
  const pair = await keys()
  const root = await X509CertificateGenerator.createSelfSigned({
    name:'CN=PostRail disposable test CA', keys:pair, signingAlgorithm,
    notBefore:new Date(Date.now()-7*day), notAfter:new Date(Date.now()+7*day),
    extensions:[new BasicConstraintsExtension(true,0,true), new KeyUsagesExtension(KeyUsageFlags.keyCertSign,true)],
  }, crypto)
  return {root, signingKey:pair.privateKey}
}
type Authority = Awaited<ReturnType<typeof testAuthority>>

// Chromium on Linux reads user trust from NSS. Only the launched test process sees
// this fresh home. Other platforms can validate the fixture against the same CA via node:https.
async function trustInPrivateHome(home:string, authority:Authority) {
  if (process.platform !== 'linux') return false
  const db = join(home,'.pki','nssdb')
  await mkdir(db,{recursive:true})
  const pem = join(home,'root.pem')
  await writeFile(pem,authority.root.toString('pem'))
  try {
    execFileSync('certutil',['-N','-d','sql:'+db,'--empty-password'])
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
  execFileSync('certutil',['-A','-d','sql:'+db,'-n','PostRail test CA','-t','C,,','-i',pem])
  return true
}

const test = base.extend<{pki:{authority:Authority, home:string, trusted:boolean}}>({
  pki:async ({}, use) => {
    const home = await mkdtemp(join(tmpdir(),'workrail-postrail-tls-'))
    try {
      const authority = await testAuthority()
      await use({authority,home,trusted:await trustInPrivateHome(home,authority)})
    } finally {
      await rm(home,{recursive:true,force:true,maxRetries:5,retryDelay:100})
    }
  },
  appEnvironment:async ({pki}, use) => {
    await use(process.platform === 'linux' ? {HOME:pki.home,XDG_DATA_HOME:join(pki.home,'data')} : {})
  },
})
test.use({initialTool:'home'})

const certificates = [
  {kind:'self-signed', tlsResult:'DEPTH_ZERO_SELF_SIGNED_CERT', chromiumError:'ERR_CERT_AUTHORITY_INVALID'},
  {kind:'expired', tlsResult:'CERT_HAS_EXPIRED', chromiumError:'ERR_CERT_DATE_INVALID'},
  {kind:'hostname', tlsResult:'ERR_TLS_CERT_ALTNAME_INVALID', chromiumError:'ERR_CERT_COMMON_NAME_INVALID'},
  {kind:'valid', tlsResult:'OK', chromiumError:'OK'},
] as const

async function serverIdentity(authority:Authority, kind:typeof certificates[number]['kind']) {
  const pair = await keys()
  const san = kind === 'hostname' ? {type:'dns' as const,value:'other.example.test'} : {type:'ip' as const,value:'127.0.0.1'}
  const leaf = {
    notBefore:new Date(Date.now()-3*day), notAfter:new Date(Date.now()+(kind === 'expired' ? -1 : 3)*day),
    signingAlgorithm, extensions:[new BasicConstraintsExtension(false,undefined,true),
      new KeyUsagesExtension(KeyUsageFlags.digitalSignature,true), new ExtendedKeyUsageExtension([ExtendedKeyUsage.serverAuth]),
      new SubjectAlternativeNameExtension([san])],
  }
  const certificate = kind === 'self-signed'
    ? await X509CertificateGenerator.createSelfSigned({...leaf, name:'CN=PostRail self-signed', keys:pair}, crypto)
    : await X509CertificateGenerator.create({...leaf, issuer:authority.root.subject, subject:'CN=PostRail server',
      publicKey:pair.publicKey, signingKey:authority.signingKey}, crypto)
  const der = Buffer.from(await crypto.subtle.exportKey('pkcs8',pair.privateKey))
  return {cert:certificate.toString('pem'),key:createPrivateKey({key:der,format:'der',type:'pkcs8'}).export({format:'pem',type:'pkcs8'})}
}

for (const fixture of certificates) test('isolates PostRail login and API certificate verification (' + fixture.kind + ')', async ({desktop,pki}) => {
  const {page,app} = desktop
  const calls: {path:string,socket:Socket}[] = []
  const tokens = new Set<string>()
  const server = createServer(await serverIdentity(pki.authority,fixture.kind), (req,res) => {
    if (req.url === '/probe') {
      res.setHeader('Cache-Control','no-store')
      return res.end('ok')
    }
    calls.push({path:req.method+' '+req.url,socket:req.socket})
    if (req.url === '/login') {
      const token = 'fixture-' + (tokens.size+1)
      tokens.add(token)
      return res.end(JSON.stringify({token}))
    }
    if (req.url === '/api' && !tokens.has(req.headers.authorization?.replace(/^Bearer /,'') ?? '')) res.statusCode = 401
    res.end('ok')
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const probeWindow = await app.evaluateHandle(({BrowserWindow}) =>
    new BrowserWindow({show:false, webPreferences:{sandbox:true}}))
  try {
    const origin = 'https://127.0.0.1:' + (server.address() as AddressInfo).port
    const tlsResult = await new Promise<string>((resolve,reject) => {
      const request = get(origin+'/probe',{ca:pki.authority.root.toString('pem')}, response => {
        response.resume()
        resolve('OK')
      })
      request.on('error',(error:NodeJS.ErrnoException) => error.code ? resolve(error.code) : reject(error))
    })
    expect(tlsResult).toBe(fixture.tlsResult)
    // A separate page in Electron's default browser context uses Chromium's normal
    // navigation and certificate handling, independently of the PostRail sessions.
    const marker = 'about:blank#postrail-tls-probe'
    await probeWindow.evaluate((window, url) => window.loadURL(url), marker)
    const probePage = () => app.windows().find(candidate => candidate.url() === marker)
    await expect.poll(() => Boolean(probePage())).toBe(true)
    const probe = probePage()!
    const defaultResult = async () => {
      try {
        const response = await probe.goto(origin+'/probe', {waitUntil:'commit', timeout:8000})
        expect(response?.status()).toBe(200)
        await expect(probe.locator('body')).toHaveText('ok')
        return 'OK'
      } catch (error) {
        const certificateError = /net::(ERR_CERT_[A-Z_]+)/.exec(String(error))
        if (!certificateError) throw error
        return certificateError[1]
      }
    }
    const baseline = await defaultResult()
    if (pki.trusted) expect(baseline).toContain(fixture.chromiumError)
    else expect(baseline).toMatch(/ERR_CERT_/)
    const verified = baseline === 'OK'
    const strict: PrEnv = {id:'',name:'검증',skipCertificateVerification:false,variables:{},apiOrigin:origin,loginUrl:origin+'/login',
      loginHeaders:{},loginBody:'{}',tokenPath:'token',tokenHeader:'Authorization',tokenPrefix:'Bearer '}
    const environments = await page.evaluate(async environment => (await window.postRail!.mutate({
      type:'env.batch',deletedIds:[],saves:[{environment},{environment:{...environment,name:'예외',skipCertificateVerification:true}}],
    })).environments,strict)
    const [normal,relaxed] = environments
    const send = async (id:string, useAuth:boolean, accepted:boolean) => {
      const request:PrRequest = {id:'',groupId:null,name:'로컬 검사',method:'GET',url:origin+(useAuth ? '/api' : '/public'),
        headers:{},body:'',timeoutMs:5000,useAuth,favorite:false,nextIndex:'1'}
      await page.evaluate(input => window.postRail!.start(input),{environmentId:id,request,count:'1'})
      await expect.poll(() => page.evaluate(() => window.postRail!.state()),{intervals:[10,25,50]}).toMatchObject({
        phase:!accepted && useAuth ? 'failed' : 'completed',
        completed:!accepted && useAuth ? '0' : '1', failed:!accepted && !useAuth ? '1' : '0',uncertain:'0',
      })
    }
    const savePolicy = (skipCertificateVerification:boolean) => page.evaluate(
      environment => window.postRail!.mutate({type:'env.save',environment}), {...relaxed,skipCertificateVerification})

    await send(relaxed.id,true,true)
    await send(relaxed.id,false,true)
    expect(calls.map(call=>call.path)).toEqual(['POST /login','GET /api','GET /public'])
    const relaxedSockets = new Set(calls.map(call=>call.socket))
    await send(normal.id,true,verified)
    await send(normal.id,false,verified)
    expect(await defaultResult()).toBe(baseline)
    await savePolicy(false)
    expect((await page.evaluate(() => window.postRail!.state())).authenticatedEnvironmentIds).not.toContain(relaxed.id)
    await send(relaxed.id,true,verified)
    await send(relaxed.id,false,verified)
    const before = calls.length
    await savePolicy(true)
    await send(relaxed.id,true,true)
    expect(calls.slice(before).map(call=>call.path)).toEqual(['POST /login','GET /api'])
    expect(calls.slice(before).every(call=>!relaxedSockets.has(call.socket))).toBe(true)
    expect(await defaultResult()).toBe(baseline)
  } finally {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
    await probeWindow.evaluate(window => window.destroy())
    await probeWindow.dispose()
  }
})
