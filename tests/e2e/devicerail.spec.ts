import {once} from 'node:events'
import {createServer} from 'node:http'
import type {AddressInfo} from 'node:net'
import {Server, type Connection} from 'ssh2'
import {createTestSshHostKey} from '../fixtures/ssh-host-key'
import {expect,test} from './fixture'

test.use({initialTool:'home',fault:'reminder-test'})

test('registers a device, observes independent services, opens a favorite and an unsaved SSH tab',async ({desktop:{app,page}}, info)=>{
  const clients = new Set<Connection>()
  const ssh = new Server({hostKeys:[createTestSshHostKey()]}, client=>{
    clients.add(client)
    client.on('error',()=>{}).on('close',()=>clients.delete(client))
  })
  let code = 503
  const http = createServer((_req,res)=>res.writeHead(code).end())
  try {
    ssh.listen(0,'127.0.0.1')
    http.listen(0,'127.0.0.1')
    await Promise.all([once(ssh,'listening'),once(http,'listening')])
    const dock=page.getByRole('navigation',{name:'WorkRail 도구'})
    await dock.getByRole('button',{name:'DeviceRail',exact:true}).click()
    await expect(page.getByRole('heading',{name:'서버 목록',exact:true})).toBeVisible()
    await page.getByRole('button',{name:'장비 등록',exact:true}).click()
    const dialog=page.getByRole('dialog')
    const name='검증 장비'
    await dialog.getByLabel('장비 이름',{exact:true}).fill(name)
    await page.locator('.workrail-dialog-overlay').click({position:{x:3,y:3}})
    await expect(dialog.getByLabel('장비 이름',{exact:true})).toHaveValue(name)
    await dialog.getByLabel('SSH 주소',{exact:true}).fill('127.0.0.1')
    await dialog.getByLabel('SSH 포트',{exact:true}).fill(String((ssh.address() as AddressInfo).port))
    await expect(dialog.getByLabel('위치',{exact:true})).toHaveCount(0)
    const services=dialog.getByRole('combobox',{name:'제품 서비스 검사'})
    await services.click()
    await expect(page.getByRole('listbox',{name:'제품 서비스 검사'})).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(services).toBeFocused()
    await services.click()
    await page.getByRole('option',{name:'HTTP(S) 상태 URL'}).click()
    await dialog.getByLabel(/^상태 URL/).fill('http://127.0.0.1:'+(http.address() as AddressInfo).port+'/health')
    const alerts = dialog.getByRole('switch',{name:'장비 이상 알림'})
    await expect(alerts).not.toBeChecked()
    await alerts.click()
    await dialog.getByRole('switch',{name:'즐겨찾기',exact:true}).click()
    await dialog.getByRole('button',{name:'저장',exact:true}).click()
    await expect(dialog).toHaveCount(0)
    const status=()=>page.evaluate(async()=>{
      const state=await window.deviceRail!.snapshot()
      const device=state.devices.find(d=>d.name==='검증 장비')
      return device && [state.health[device.id]?.ssh.state,state.health[device.id]?.service.state]
    })
    await expect.poll(status).toEqual(['ok','failed'])
    const serverRow=page.getByRole('table',{name:'등록 장비'}).getByRole('row',{name:new RegExp(name)})
    const star=serverRow.getByRole('button',{name:/즐겨찾기 해제/})
    await expect(star).toHaveAttribute('aria-pressed','true')
    const icon=star.locator('svg')
    const fill=await icon.evaluate(svg=>getComputedStyle(svg).fill)
    expect(fill).not.toBe('none')
    await expect(icon).toHaveCSS('stroke',fill)
    await expect(serverRow.getByRole('button',{name:/즐겨찾기/})).toHaveCount(1)
    await expect(serverRow.getByRole('button',{name:name+' 수정'})).toBeVisible()
    await expect(serverRow.getByRole('button',{name:name+' 삭제'})).toBeVisible()
    await expect(serverRow.getByRole('img',{name:'장비 이상 알림 켜짐'})).toBeVisible()
    await star.click()
    const addFavorite = serverRow.getByRole('button',{name:/즐겨찾기 추가/})
    await expect(addFavorite).toHaveAttribute('aria-pressed','false')
    await addFavorite.click()
    await expect(star).toHaveAttribute('aria-pressed','true')
    const messages = () => app.evaluate(() => (globalThis as typeof globalThis & {
      reminderMessages?: {title:string; body:string}[]
    }).reminderMessages ?? [])
    expect(await messages()).toEqual([])
    await page.getByRole('button',{name:'다시 검사',exact:true}).click()
    await expect.poll(messages).toEqual([{title:name+' · 장비 이상',body:'제품 서비스 · HTTP 503'}])
    await page.getByRole('button',{name:'매크로 추가',exact:true}).click()
    await dialog.getByLabel('매크로 이름',{exact:true}).fill('작업 경로')
    await dialog.getByRole('textbox',{name:'셸 명령',exact:true}).fill('pwd')
    await page.locator('.workrail-dialog-overlay').click({position:{x:3,y:3}})
    await expect(dialog.getByRole('textbox',{name:'셸 명령',exact:true})).toHaveValue('pwd')
    await expect(dialog.getByText('시작 파일 작성 예시',{exact:true})).toBeVisible()
    await dialog.press('Escape')
    const discard = page.getByRole('alertdialog',{name:'변경사항을 버릴까요?'})
    await expect(discard.getByRole('button',{name:'편집 계속'})).toBeFocused()
    await discard.getByRole('button',{name:'편집 계속'}).click()
    await expect(dialog.getByText('대상 서버',{exact:true})).toBeVisible()
    await expect(dialog.getByText('127.0.0.1:' + (ssh.address() as AddressInfo).port,{exact:true})).toBeVisible()
    await dialog.screenshot({path:info.outputPath('device-macro-editor.png')})
    await page.setViewportSize({width:900,height:440})
    expect(await dialog.locator('.device-dialog-body').evaluate(body=>body.scrollHeight>body.clientHeight)).toBe(true)
    await expect(dialog.getByRole('button',{name:'저장',exact:true})).toBeInViewport({ratio:1})
    await dialog.getByRole('button',{name:'저장',exact:true}).click()
    await expect(dialog).toHaveCount(0)
    await page.setViewportSize({width:1280,height:800})
    await page.screenshot({path:info.outputPath('device-status.png')})
    const cards = page.locator('.device-observations > section')
    const bounds = () => Promise.all([cards.nth(0).boundingBox(), cards.nth(1).boundingBox()])
    const [wideSsh, wideService] = await bounds()
    expect(wideService!.y).toBe(wideSsh!.y)
    await page.setViewportSize({width:1024,height:800})
    const [narrowSsh, narrowService] = await bounds()
    expect(narrowService!.x).toBe(narrowSsh!.x)
    expect(narrowService!.y).toBeGreaterThanOrEqual(narrowSsh!.y + narrowSsh!.height)
    await page.setViewportSize({width:1280,height:800})
    code=204
    await page.getByRole('button',{name:'다시 검사',exact:true}).click()
    await expect.poll(status).toEqual(['ok','ok'])
    await dock.getByRole('button',{name:'Home',exact:true}).click()
    const widget=page.getByRole('region',{name:'DeviceRail 즐겨찾기',exact:true})
    await expect(widget.getByRole('button',{name,exact:true})).toBeVisible()
    const openLink = widget.getByRole('button',{name:'DeviceRail 열기'})
    const postLink = page.getByRole('button',{name:'PostRail 열기',exact:true})
    await expect(openLink).toHaveCSS('font-size', await postLink.evaluate(link => getComputedStyle(link).fontSize))
    const serverLink = (await widget.getByRole('button',{name,exact:true}).boundingBox())!
    const statusesAndAction = [
      widget.getByText('SSH 가능', {exact:true}), widget.getByText('서비스 가능', {exact:true}),
      widget.getByRole('button', {name:name+' SSH 열기', exact:true}),
    ]
    for (const item of statusesAndAction) {
      const bounds = (await item.boundingBox())!
      expect(bounds.y).toBeLessThan(serverLink.y + serverLink.height)
      expect(bounds.y + bounds.height).toBeGreaterThan(serverLink.y)
    }
    expect((await openLink.boundingBox())!.y).toBeGreaterThanOrEqual(serverLink.y + serverLink.height)
    expect(await messages()).toHaveLength(1)
    await widget.screenshot({path:info.outputPath('device-favorites.png')})
    await widget.getByRole('button',{name,exact:true}).click()
    await expect(dock.getByRole('button',{name:'DeviceRail',exact:true})).toHaveAttribute('aria-current','page')
    code=503
    await page.getByRole('button',{name:'다시 검사',exact:true}).click()
    await expect.poll(status).toEqual(['ok','failed'])
    await dock.getByRole('button',{name:'Home',exact:true}).click()
    await widget.getByRole('button',{name:name+' SSH 열기',exact:true}).click()
    await expect(dock.getByRole('button',{name:'TermRail',exact:true})).toHaveAttribute('aria-current','page')
    await expect(page.getByRole('tab',{name:new RegExp(name)})).toBeVisible()
    expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('workrail.termrail.v1') ?? '{"profiles":[]}').profiles)).toHaveLength(0)
  } finally {
    for(const c of clients)c.end()
    http.closeAllConnections()
    ssh.close()
    http.close()
  }
})


test('confirms a macro only from the focused layer inside the main window',async ({desktop:{app,page}})=>{
  const target=createServer((_req,res)=>res.end())
  target.listen(0,'127.0.0.1')
  try {
    await once(target,'listening')
    const deviceId=await page.evaluate(async port=>{
      const entry=await window.deviceRail!.save({id:'',name:'로컬 확인 장비',host:'127.0.0.1',port,location:'',description:'',
        favorite:false,service:{kind:'none'},macros:[{id:crypto.randomUUID(),name:'경로 조회',commands:'pwd'}]})
      return entry.device.id
    },(target.address() as AddressInfo).port)
    await page.getByRole('navigation',{name:'WorkRail 도구'}).getByRole('button',{name:'DeviceRail',exact:true}).click()
    const run=page.getByRole('button',{name:'로컬 확인 장비 경로 조회 실행',exact:true})
    const history=()=>page.evaluate(async id=>(await window.deviceRail!.snapshot()).macroState[id]?.runs.length??0,deviceId)
    const focusedText=()=>app.evaluate(async ({webContents})=>{
      const focused=webContents.getFocusedWebContents()
      return focused?.executeJavaScript("document.querySelector('[role=alertdialog]') ? document.activeElement.textContent.trim() : ''")
    })
    const press=(keyCode:string)=>app.evaluate(({webContents},key)=>{
      const view=webContents.getFocusedWebContents()
      if(!view)throw Error('Expected a focused confirmation view')
      view.sendInputEvent({type:'keyDown',keyCode:key})
      view.sendInputEvent({type:'keyUp',keyCode:key})
    },keyCode)
    await run.click()
    await expect.poll(focusedText).toBe('취소')
    await press('Escape')
    await expect(run).toBeFocused()
    expect(await history()).toBe(0)
    await run.click()
    await expect.poll(focusedText).toBe('취소')
    await press('Tab')
    await expect.poll(focusedText).toBe('실행')
    await app.evaluate(async ({webContents})=>{
      const focused=webContents.getFocusedWebContents()!
      const point=await focused.executeJavaScript(`(() => {
        const rect=document.activeElement.getBoundingClientRect()
        return {x:Math.floor(rect.x+rect.width/2),y:Math.floor(rect.y+rect.height/2)}
      })()`)
      focused.sendInputEvent({type:'mouseDown',...point,button:'left',clickCount:1})
      focused.sendInputEvent({type:'mouseUp',...point,button:'left',clickCount:1})
    })
    await expect.poll(history).toBe(1)
    await expect(run).toBeFocused()
  }finally{target.closeAllConnections();target.close()}
})
