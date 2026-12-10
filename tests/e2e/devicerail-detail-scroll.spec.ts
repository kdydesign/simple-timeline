import type {ElectronApplication} from 'playwright'
import {deviceRailChanged, deviceRailChannel, type DeviceSnapshot} from '../../src/shared/device-rail'
import {expect, test} from './fixture'

test.use({initialTool: 'home'})

const macros = ['버전 확인','디스크 확인','상태 확인'].map((name,i)=>({id:String(i),name,commands:'pwd'}))
const device = {id:'local',name:'테스트 서버',host:'localhost',port:22,location:'',description:'',favorite:false,service:{kind:'none' as const},macros}
function snapshot(): DeviceSnapshot {
  const otherDevices = Array.from({length:18},(_,i)=>({...device,id:'extra-'+i,name:'서버 '+(i+1),macros:[]}))
  return {devices:[device,...otherDevices],health:{},macroState:{local:{runs:macros.map(macro=>({
    id:macro.id,deviceId:device.id,deviceName:device.name,host:device.host,port:22,macroId:macro.id,macroName:macro.name,
    phase:'succeeded',startedAt:1,finishedAt:2,stdout:'확인 완료\n'.repeat(60),stderr:'',truncated:false,
  }))}}}
}

async function publish(app:ElectronApplication, snapshot:DeviceSnapshot) {
  await app.evaluate(({ipcMain,BrowserWindow},{snapshot,channel,changed})=>{
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel,(_event,command)=>command==='snapshot'?snapshot:{firstId:1,entries:[]})
    for(const win of BrowserWindow.getAllWindows()) win.webContents.send(changed)
  },{snapshot,channel:deviceRailChannel,changed:deviceRailChanged})
}

test('expanded macro results scroll inside the macro panel while the server info, list and console stay in place', async ({desktop:{app,page}}) => {
  await publish(app,snapshot())
  await page.setViewportSize({width:1200,height:720})
  await page.getByRole('navigation',{name:'WorkRail 도구'}).getByRole('button',{name:'DeviceRail'}).click()
  const info = page.getByRole('region',{name:'서버 정보'})
  const panel = page.getByRole('region',{name:'장비 매크로'})
  const summaries=panel.locator('.device-macro-result summary')
  await expect(summaries).toHaveCount(macros.length)
  for(const summary of await summaries.all()) await summary.click()
  await expect(panel.locator('details[open]')).toHaveCount(macros.length)
  for(const width of [1200,640]) {
    await page.setViewportSize({width,height:720})
    const toggle=page.getByRole('button',{name:'console',exact:true})
    await toggle.click()
    const area=page.locator('.device-workarea')
    expect(await area.evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(1)
    const server=page.getByRole('button',{name:device.name,exact:true})
    const surface=panel.locator('xpath=parent::*')
    await expect(surface).toHaveClass(/workrail-surface/)
    const surfaceBounds=await surface.boundingBox()
    const before=await server.boundingBox()
    const infoBounds=(await info.boundingBox())!
    expect(infoBounds.y + infoBounds.height).toBeLessThan((await panel.boundingBox())!.y)
    const list=page.locator('.device-table-scroll')
    expect(await list.evaluate(el=>el.scrollHeight>el.clientHeight)).toBe(true)
    expect(await panel.evaluate(el=>{
      el.scrollTop=el.scrollHeight
      return el.scrollTop
    })).toBeGreaterThan(0)
    await expect(panel.locator('details').last().locator('pre')).toBeInViewport()
    expect(await surface.boundingBox()).toEqual(surfaceBounds)
    expect(await surface.evaluate(el=>el.scrollTop)).toBe(0)
    expect(await server.boundingBox()).toEqual(before)
    expect(await info.boundingBox()).toEqual(infoBounds)
    expect(await list.evaluate(el=>el.scrollTop)).toBe(0)
    await expect(server).toBeInViewport()
    await expect(toggle).toBeInViewport()
    await toggle.click()
  }
})

test('live stdout follows the newest line until the user reads another result or server', async ({desktop:{app,page}}) => {
  const state=snapshot()
  await publish(app,state)
  await page.setViewportSize({width:1200,height:720})
  await page.getByRole('navigation',{name:'WorkRail 도구'}).getByRole('button',{name:'DeviceRail'}).click()
  const panel=page.getByRole('region',{name:'장비 매크로'})
  const pending=state.macroState.local.runs[2]
  pending.id='new-run'
  pending.phase='running'
  pending.finishedAt=undefined
  pending.stdout=''
  await expect(panel.locator('details')).toHaveCount(3)
  await publish(app,state)
  const live=panel.locator('details').filter({has:page.locator('summary',{hasText:'상태 확인'})})
  const stdout=live.locator('pre')
  await expect(live).toHaveAttribute('open','')
  pending.truncated=true
  pending.stdout='진행 중\n'.repeat(110)+'마지막 줄'
  await publish(app,state)
  await expect(stdout).toContainText('마지막 줄')
  expect(await stdout.evaluate(el=>el.scrollTop)).toBeGreaterThan(0)
  expect(await stdout.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop)).toBeLessThanOrEqual(1)
  expect(await panel.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop)).toBeLessThanOrEqual(1)
  const panelBox=(await panel.boundingBox())!
  const outputBox=(await stdout.boundingBox())!
  expect(outputBox.y + outputBox.height).toBeLessThanOrEqual(panelBox.y + panelBox.height+1)
  expect(await page.locator('.device-workarea').evaluate(el=>el.scrollTop)).toBe(0)
  expect(await page.evaluate(()=>window.scrollY)).toBe(0)

  const older=panel.locator('details').filter({has:page.locator('summary',{hasText:'버전 확인'})})
  await older.locator('summary').click()
  const olderOutput=older.locator('pre')
  await olderOutput.scrollIntoViewIfNeeded()
  await olderOutput.evaluate(el=>{el.scrollTop=80})
  const historyPosition=await panel.evaluate(el=>el.scrollTop)
  pending.stdout+='\n추가 줄'
  await publish(app,state)
  await expect(stdout).toContainText('추가 줄')
  expect(await olderOutput.evaluate(el=>el.scrollTop)).toBe(80)
  expect(await panel.evaluate(el=>el.scrollTop)).toBe(historyPosition)

  await page.getByRole('button',{name:'서버 1',exact:true}).click()
  await expect(panel).toContainText('저장한 매크로가 없습니다.')
  pending.stdout+='\n계속'
  await publish(app,state)
  await expect(panel.locator('details')).toHaveCount(0)
  expect(await panel.evaluate(el=>el.scrollTop)).toBe(0)
})
