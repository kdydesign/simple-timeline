import {deviceRailChanged, deviceRailChannel, type DeviceSnapshot} from '../../src/shared/device-rail'
import {expect, test} from './fixture'

test.use({initialTool: 'home'})

test('expanded macro results scroll inside server details while the list and console stay in place', async ({desktop:{app,page}}) => {
  const macros = ['버전 확인','디스크 확인','상태 확인'].map((name,i)=>({id:String(i),name,commands:'pwd'}))
  const device = {id:'local',name:'테스트 서버',host:'localhost',port:22,location:'',description:'',favorite:false,service:{kind:'none' as const},macros}
  const otherDevices = Array.from({length:18},(_,i)=>({...device,id:'extra-'+i,name:'서버 '+(i+1),macros:[]}))
  const snapshot:DeviceSnapshot = {devices:[device,...otherDevices],health:{},macroState:{local:{runs:macros.map(macro=>({
    id:macro.id,deviceId:device.id,deviceName:device.name,host:device.host,port:22,macroId:macro.id,macroName:macro.name,
    phase:'succeeded',startedAt:1,finishedAt:2,stdout:'확인 완료\n'.repeat(30),stderr:'',truncated:false,
  }))}}}
  await app.evaluate(({ipcMain,BrowserWindow},{snapshot,channel,changed})=>{
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel,(_event,command)=>command==='snapshot'?snapshot:{firstId:1,entries:[]})
    for(const win of BrowserWindow.getAllWindows()) win.webContents.send(changed)
  },{snapshot,channel:deviceRailChannel,changed:deviceRailChanged})
  await page.setViewportSize({width:1200,height:720})
  await page.getByRole('navigation',{name:'WorkRail 도구'}).getByRole('button',{name:'DeviceRail'}).click()
  const detail=page.getByRole('region',{name:'장비 상세'})
  const summaries=detail.locator('.device-macro-result summary')
  await expect(summaries).toHaveCount(macros.length)
  for(const summary of await summaries.all()) await summary.click()
  await expect(detail.locator('details[open]')).toHaveCount(macros.length)
  for(const width of [1200,640]) {
    await page.setViewportSize({width,height:720})
    const toggle=page.getByRole('button',{name:'console',exact:true})
    await toggle.click()
    const area=page.locator('.device-workarea')
    expect(await area.evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(1)
    const server=page.getByRole('button',{name:device.name,exact:true})
    const before=await server.boundingBox()
    const list=page.locator('.device-table-scroll')
    expect(await list.evaluate(el=>el.scrollHeight>el.clientHeight)).toBe(true)
    expect(await detail.evaluate(el=>{
      el.scrollTop=el.scrollHeight
      return el.scrollTop
    })).toBeGreaterThan(0)
    await expect(detail.locator('details').last().locator('pre').last()).toBeInViewport()
    expect(await server.boundingBox()).toEqual(before)
    expect(await list.evaluate(el=>el.scrollTop)).toBe(0)
    await expect(server).toBeInViewport()
    await expect(toggle).toBeInViewport()
    await toggle.click()
  }
})
