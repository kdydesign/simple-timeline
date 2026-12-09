// Small real SFTP v3 endpoint for isolated tests; paths are relative to the fixture root.
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { chmodSync, closeSync, fstatSync, lstatSync, mkdirSync, openSync, readSync, readdirSync, realpathSync, renameSync, rmdirSync, statSync, unlinkSync, writeSync, type Stats } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { isAbsolute, join, posix, relative, sep } from 'node:path'
import { Server, utils, type Connection, type SFTPWrapper } from 'ssh2'
import { createTestSshHostKey } from './ssh-host-key'
import { sendLoopbackRepliesImmediately } from './ssh-loopback'

type BeforeDataReply = (request: 'READ' | 'WRITE', offset: number) => Promise<void> | undefined

function serveFiles(sftp: SFTPWrapper, directory: string, beforeDataReply?: BeforeDataReply) {
  const root = realpathSync(directory)
  const local = (virtual: string) => {
    const parts = posix.resolve('/', virtual).split('/').filter(Boolean)
    if (parts.some(part=>part.includes('\\') || part.includes(':'))) throw Error('Invalid fixture path')
    const path = join(root, ...parts)
    const parent = path === root ? root : realpathSync(join(path, '..'))
    const rel = relative(root, parent)
    if (rel === '..' || rel.startsWith('..'+sep) || isAbsolute(rel)) throw Error('Outside fixture')
    return path
  }
  const attributes = (stat: Stats) => ({
    mode:stat.mode, uid:stat.uid, gid:stat.gid, size:stat.size,
    mtime:Math.floor(stat.mtimeMs/1000), atime:Math.floor(stat.atimeMs/1000),
  })
  const status = utils.sftp.STATUS_CODE
  function respond(id:number, action:()=>void) {
    try { action() } catch(error) {
      const code=(error as NodeJS.ErrnoException).code
      sftp.status(id,code==='ENOENT'?status.NO_SUCH_FILE:status.FAILURE)
    }
  }
  function dataReply(request: 'READ' | 'WRITE', id: number, offset: number, action: () => void) {
    const wait = beforeDataReply?.(request, offset)
    if (wait) void wait.then(() => respond(id, action))
    else respond(id, action)
  }
  let next=0
  const directories=new Map<string,{path:string,read:boolean}>()
  const files=new Map<string,number>()
  const handle=()=>Buffer.from(String(++next))
  function fd(h:Buffer) {
    const id=files.get(h.toString())
    if(id===undefined) throw Error('Invalid handle')
    return id
  }
  sftp.on('REALPATH',(id,p)=>respond(id,()=>{
    const full=realpathSync(local(p))
    const filename='/'+relative(root,full).split(sep).join('/')
    sftp.name(id,[{filename,longname:filename,attrs:attributes(statSync(full))}])
  }))
  sftp.on('LSTAT',(id,p)=>respond(id,()=>sftp.attrs(id,attributes(lstatSync(local(p))))))
  sftp.on('STAT',(id,p)=>respond(id,()=>sftp.attrs(id,attributes(statSync(local(p))))))
  sftp.on('OPENDIR',(id,p)=>respond(id,()=>{
    const path=local(p)
    if(!statSync(path).isDirectory())throw Error('Expected directory')
    const h=handle();directories.set(h.toString(),{path,read:false});sftp.handle(id,h)
  }))
  sftp.on('READDIR',(id,h)=>respond(id,()=>{
    const dir=directories.get(h.toString())
    if(!dir)throw Error('Invalid directory handle')
    if(dir.read){sftp.status(id,status.EOF);return}
    const entries=readdirSync(dir.path).map(filename=>({filename,longname:filename,attrs:attributes(lstatSync(join(dir.path,filename)))}))
    dir.read=true
    if(entries.length)sftp.name(id,entries)
    else sftp.status(id,status.EOF)
  }))
  sftp.on('OPEN',(id,p,flags,attrs)=>respond(id,()=>{
    const mode=utils.sftp.flagsToString(flags)
    if(!mode)throw Error('Invalid flags')
    const h=handle();files.set(h.toString(),openSync(local(p),mode,attrs.mode));sftp.handle(id,h)
  }))
  sftp.on('SETSTAT',(id,p,attrs)=>respond(id,()=>{
    if (typeof attrs.mode !== 'number') throw Error('Missing mode')
    chmodSync(local(p), attrs.mode & 0o777)
    sftp.status(id,status.OK)
  }))
  sftp.on('FSTAT',(id,h)=>respond(id,()=>sftp.attrs(id,attributes(fstatSync(fd(h))))))
  sftp.on('READ',(id,h,offset,len)=>dataReply('READ',id,offset,()=>{
    const buf=Buffer.alloc(Math.min(len,64*1024))
    const n=readSync(fd(h),buf,0,buf.length,offset)
    if(n)sftp.data(id,buf.subarray(0,n))
    else sftp.status(id,status.EOF)
  }))
  sftp.on('WRITE',(id,h,offset,data)=>dataReply('WRITE',id,offset,()=>{
    writeSync(fd(h),data,0,data.length,offset);sftp.status(id,status.OK)
  }))
  sftp.on('CLOSE',(id,h)=>respond(id,()=>{
    if(!directories.delete(h.toString())){closeSync(fd(h));files.delete(h.toString())}
    sftp.status(id,status.OK)
  }))
  sftp.on('MKDIR',(id,p)=>respond(id,()=>{mkdirSync(local(p));sftp.status(id,status.OK)}))
  sftp.on('REMOVE',(id,p)=>respond(id,()=>{unlinkSync(local(p));sftp.status(id,status.OK)}))
  sftp.on('RMDIR',(id,p)=>respond(id,()=>{rmdirSync(local(p));sftp.status(id,status.OK)}))
  sftp.on('RENAME',(id,old,p)=>respond(id,()=>{
    const dest=local(p)
    try { lstatSync(dest);throw Error('Target exists') } catch(e) {if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e}
    renameSync(local(old),dest);sftp.status(id,status.OK)
  }))
  sftp.on('EXTENDED', id=>sftp.status(id,status.OP_UNSUPPORTED))
  sftp.on('end',()=>{for(const id of files.values())closeSync(id);files.clear()})
}

export async function startFileRailServer(directory:string, beforeDataReply?: BeforeDataReply) {
  const username='fixture',password=randomUUID(),host='127.0.0.1'
  const clients=new Set<Connection>()
  const server=new Server({hostKeys:[createTestSshHostKey()]},client=>{
    sendLoopbackRepliesImmediately(client)
    clients.add(client)
    client.on('error',()=>{}).on('close',()=>clients.delete(client))
    client.on('authentication',auth=>{
      if(auth.method==='password' && auth.username===username && auth.password===password)auth.accept()
      else auth.reject(['password'])
    }).on('ready',()=>client.on('session',accept=>accept().on('sftp',acceptSftp=>serveFiles(acceptSftp(),directory,beforeDataReply))))
  })
  server.listen(0,host)
  await once(server,'listening')
  return {host,port:(server.address() as AddressInfo).port,username,password,async stop(){
    const closed=once(server,'close')
    for(const client of clients)client.end()
    server.close();await closed
  }}
}
