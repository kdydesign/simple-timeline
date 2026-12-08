/// <reference path="./plist.d.ts" />
import type { Readable } from 'node:stream'
import { open as openZip, type Entry, type ZipFile } from 'yauzl'
import { UPDATE_APP_ID } from '../../shared/updates'

const executable = 'WorkRail.app/Contents/MacOS/WorkRail'
const info = 'WorkRail.app/Contents/Info.plist'
const signature = 'WorkRail.app/Contents/_CodeSignature/CodeResources'

async function openEntry(zip: ZipFile, entry: Entry): Promise<Readable> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (error, stream) => error ? reject(error) : resolve(stream))
  })
}

async function inspectIdentity(zip: ZipFile, entry: Entry, version: string): Promise<void> {
  // The builder writes an XML plist. Bound and parse its actual dictionary on both publisher platforms.
  const maximum = 1024 * 1024
  if (entry.uncompressedSize > maximum) throw new Error('Mac Info.plist too large')
  const chunks: Buffer[] = []
  let length = 0
  for await (const chunk of await openEntry(zip, entry)) {
    length += chunk.length
    if (length > maximum) throw new Error('Mac Info.plist too large')
    chunks.push(chunk)
  }
  const { default: plist } = await import('plist')
  const bundle = plist.parse(Buffer.concat(chunks).toString('utf8'))
  if (!bundle || typeof bundle !== 'object' ||
      !('CFBundleIdentifier' in bundle) || bundle.CFBundleIdentifier !== UPDATE_APP_ID ||
      !('CFBundleShortVersionString' in bundle) || bundle.CFBundleShortVersionString !== version ||
      !('CFBundleExecutable' in bundle) || bundle.CFBundleExecutable !== 'WorkRail') throw new Error('Mac application identity mismatch')
}

async function inspectArchitecture(zip: ZipFile, entry: Entry): Promise<void> {
  let header = Buffer.alloc(0)
  for await (const chunk of await openEntry(zip, entry)) {
    header = Buffer.concat([header, chunk.subarray(0, 8 - header.length)])
    if (header.length === 8) break
  }
  // Thin, little-endian 64-bit Mach-O, CPU_TYPE_ARM64.
  if (header.length !== 8 || header.readUInt32LE(0) !== 0xfeedfacf || header.readUInt32LE(4) !== 0x0100000c) {
    throw new Error('Mac executable architecture mismatch')
  }
}

/** Inspect the archive without extracting files. Squirrel.Mac performs the signature check on the receiving Mac. */
export async function validateMacArchive(path: string, version: string): Promise<void> {
  const zip = await new Promise<ZipFile>((resolve, reject) => {
    openZip(path, { lazyEntries: true, strictFileNames: true, autoClose: false }, (error, file) => {
      if (error || !file) reject(error ?? new Error('Invalid Mac ZIP'))
      else resolve(file)
    })
  })
  try {
    if (zip.entryCount > 100_000) throw new Error('Too many Mac archive entries')
    let expanded = 0
    const required = new Set([info, executable, signature])
    const found = new Set<string>()
    async function inspect(entry: Entry) {
      expanded += entry.uncompressedSize
      if (!Number.isSafeInteger(expanded) || expanded > 2 * 1024 ** 3) throw new Error('Mac archive expansion limit')
      if (!entry.fileName.startsWith('WorkRail.app/') && !entry.fileName.startsWith('__MACOSX/')) throw new Error('Unexpected application in Mac ZIP')
      if (!required.has(entry.fileName)) return
      const type = (entry.externalFileAttributes >>> 16) & 0xf000
      if ((type !== 0 && type !== 0x8000) || entry.isEncrypted() || !entry.uncompressedSize || found.has(entry.fileName)) {
        throw new Error('Invalid or duplicate Mac application file')
      }
      found.add(entry.fileName)
      if (entry.fileName === info) await inspectIdentity(zip, entry, version)
      if (entry.fileName === executable) await inspectArchitecture(zip, entry)
    }
    await new Promise<void>((resolve, reject) => {
      zip.once('error', reject)
      zip.once('end', resolve)
      zip.on('entry', entry => { void inspect(entry).then(() => zip.readEntry()).catch(reject) })
      zip.readEntry()
    })
    if (found.size !== required.size) throw new Error('Missing Mac application identity, executable or signature resources')
  } finally { zip.close() }
}
