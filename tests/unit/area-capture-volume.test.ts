import {mkdtemp, readdir, readFile, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {dirname, join} from 'node:path'
import {expect, it, vi} from 'vitest'
const disk = vi.hoisted(() => ({full:false}))
vi.mock('node:fs/promises', async importActual => {
  const fs = await importActual<typeof import('node:fs/promises')>()
  return {
    ...fs,
    open:async (...args:Parameters<typeof fs.open>) => {
      const handle = await fs.open(...args)
      if (disk.full) vi.spyOn(handle,'sync').mockRejectedValue(Object.assign(new Error('disk full'),{code:'ENOSPC'}))
      return handle
    },
    link:() => { throw Object.assign(new Error('Volume does not support links'),{code:'ENOTSUP'}) },
  }
})
import {openCaptureOutput} from '../../src/main/area-capture/output'

it('publishes only complete files without hard links on the destination volume', async () => {
  const folder = await mkdtemp(join(tmpdir(),'workrail-exfat-'))
  try {
    const output = await openCaptureOutput(folder,'gif')
    await output.write(Uint8Array.of(9))
    const file = await output.commit()
    expect(dirname(dirname(file))).toBe(folder)
    expect(await readFile(file)).toEqual(Buffer.from([9]))
    expect(await readdir(folder)).toHaveLength(1)
  } finally { await rm(folder,{recursive:true,force:true}) }
})

it('removes the temporary capture when flushing to an exhausted destination fails', async () => {
  const folder = await mkdtemp(join(tmpdir(),'workrail-capture-enospc-'))
  disk.full = true
  try {
    const output = await openCaptureOutput(folder,'mp4')
    await output.write(Uint8Array.of(7,8))
    await expect(output.commit()).rejects.toMatchObject({code:'ENOSPC'})
    expect(await readdir(folder)).toEqual([])
  } finally { disk.full = false; await rm(folder,{recursive:true,force:true}) }
})
