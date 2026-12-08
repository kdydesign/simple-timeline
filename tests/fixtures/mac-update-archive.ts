import {createRequire} from 'node:module'
const {ZipFile}=createRequire(import.meta.url)('yazl')
export async function macArchive(intel:boolean,version='0.8.0',appId='com.kdydesign.simpletimeline') {
  const binary=Buffer.alloc(32)
  binary.writeUInt32LE(0xfeedfacf)
  binary.writeUInt32LE(intel?0x01000007:0x0100000c,4)
  const zip=new ZipFile(), chunks:Buffer[]=[]
  const complete=new Promise<Buffer>((resolve,reject)=>{
    zip.outputStream.on('data',(chunk:Buffer)=>chunks.push(chunk))
    zip.outputStream.once('error',reject)
    zip.outputStream.once('end',()=>resolve(Buffer.concat(chunks)))
  })
  const plist=`<?xml version="1.0"?><plist version="1.0"><dict>
    <key>CFBundleExecutable</key><string>WorkRail</string>
    <key>CFBundleIdentifier</key><string>${appId}</string>
    <key>CFBundleShortVersionString</key><string>${version}</string>
  </dict></plist>`
  zip.addBuffer(Buffer.from(plist),'WorkRail.app/Contents/Info.plist')
  zip.addBuffer(binary,'WorkRail.app/Contents/MacOS/WorkRail')
  zip.addBuffer(Buffer.from('test signature resource'),'WorkRail.app/Contents/_CodeSignature/CodeResources')
  zip.end()
  return complete
}
