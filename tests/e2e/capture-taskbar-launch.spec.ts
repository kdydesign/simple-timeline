import {test,expect} from '@playwright/test'
import {_electron} from 'playwright'
import type {CaptureEngineBridge} from '../../src/shared/capture-engine'
import {createRequire} from 'node:module'
import {mkdtemp,rm} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createTestAppCleanup} from './electron-cleanup'

test('cold and subsequent capture task launches keep Home hidden and reuse the same instance', async()=>{
  const profile=await mkdtemp(join(tmpdir(),'simple-timeline-capture-launch-'))
  const executable=createRequire(resolve('package.json'))('electron') as string
  const entry=resolve('artifacts/test-app/main/index.cjs')
  const env={...process.env,SIMPLE_TIMELINE_TEST_PROFILE:profile}
  delete (env as NodeJS.ProcessEnv).ELECTRON_RUN_AS_NODE
  const app=await _electron.launch({executablePath:executable,chromiumSandbox:true,args:[entry,'--workrail-capture=screenshot'],env})
  const cleanup=createTestAppCleanup(app)
  const captureVisible = () => app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()
    .some(win => win.isVisible() && win.webContents.getURL().endsWith('/area-capture.html')))
  try {
    for (const action of ['screenshot','record'] as const) {
      if (action==='record') await promisify(execFile)(executable,[entry,'--workrail-capture=record'],{env,timeout:15000})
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
