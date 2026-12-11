import {test,expect} from '@playwright/test'
import {_electron} from 'playwright'
import type {CaptureEngineBridge} from '../../src/shared/capture-engine'
import {createRequire} from 'node:module'
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createTestAppCleanup} from './electron-cleanup'

const executable=createRequire(resolve('package.json'))('electron') as string
const entry=resolve('artifacts/test-app/main/index.cjs')
function taskEnvironment(profile:string) {
  const env = Object.fromEntries(Object.entries(process.env).filter(
    (entry): entry is [string,string] => entry[0] !== 'ELECTRON_RUN_AS_NODE' && typeof entry[1] === 'string',
  ))
  return {...env, SIMPLE_TIMELINE_TEST_PROFILE:profile}
}

test('cold and subsequent capture task launches keep Home hidden and reuse the same instance', async()=>{
  const profile=await mkdtemp(join(tmpdir(),'simple-timeline-capture-launch-'))
  const env=taskEnvironment(profile)
  const app=await _electron.launch({executablePath:executable,chromiumSandbox:true,args:[entry,'--workrail-capture=screenshot'],env})
  const cleanup=createTestAppCleanup(app)
  const captureVisible = () => app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()
    .some(win => win.isVisible() && win.webContents.getURL().endsWith('/area-capture.html')))
  try {
    for (const action of ['screenshot','record'] as const) {
      if (action==='record') {
        // A Jump List helper only forwards the command. Loading desktop services delays its delivery.
        const {stderr}=await promisify(execFile)(executable,[entry,'--workrail-capture=record'],{
          env:{...env,NODE_DEBUG:'module'},timeout:15000,maxBuffer:8*1024*1024,
        })
        const modules=new Set(Array.from(stderr.matchAll(/Module\._load REQUEST (\S+) /g),match=>match[1]))
        expect(modules.has('electron')).toBe(true)
        for (const service of ['ssh2','better-sqlite3','@peculiar/x509']) expect(modules.has(service),service).toBe(false)
      }
      const selector=()=>app.windows().find(p=>p.url().endsWith('/area-capture.html'))
      await expect.poll(captureVisible,{timeout:18000}).toBe(true)
      await expect.poll(()=>Boolean(selector())).toBe(true)
      const overlay=selector()!
      await expect(overlay.locator('body.select #cancel')).toBeVisible()
      expect(await overlay.evaluate(async()=>{
        if (!('captureEngine' in window)) throw Error('Selector preloader unavailable')
        const config=await (window.captureEngine as CaptureEngineBridge).config()
        return config?.view==='select' ? config.action : undefined
      })).toBe(action)
      expect(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/index.html'))?.isVisible())).toBe(false)
      await overlay.keyboard.press('Escape').catch(error=>{
        // Electron may destroy the selector on keydown before CDP delivers keyup.
        if (!overlay.isClosed()) throw error
      })
      await expect.poll(captureVisible).toBe(false)
    }
  } finally {
    await cleanup()
    await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100})
  }
})

test('a cold capture task shows the storage failure and preserves a blocked database', async()=>{
  const profile=await mkdtemp(join(tmpdir(),'simple-timeline-capture-blocked-'))
  const data=join(profile,'data')
  await mkdir(data)
  const database=join(data,'timeline.sqlite3')
  const original='preserve the invalid database'
  await writeFile(database,original)
  const app=await _electron.launch({executablePath:executable,chromiumSandbox:true,args:[entry,'--workrail-capture=record'],env:taskEnvironment(profile)})
  const cleanup=createTestAppCleanup(app)
  try {
    await expect.poll(()=>app.windows().some(page=>page.url().endsWith('/index.html'))).toBe(true)
    const home=app.windows().find(page=>page.url().endsWith('/index.html'))!
    await expect(home.getByRole('alert').filter({hasText:'원본을 보존'})).toBeVisible()
    expect(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().map(w=>[w.isVisible(),w.webContents.getURL().endsWith('/index.html')]))).toEqual([[true,true]])
    expect(await readFile(database,'utf8')).toBe(original)
  } finally {
    await cleanup()
    await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100})
  }
})
