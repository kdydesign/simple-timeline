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
    const addService = dialog.getByRole('button',{name:'서비스 추가'})
    await addService.click()
    const web = dialog.getByRole('group',{name:'서비스 1', exact:true})
    await web.getByLabel('서비스 이름',{exact:true}).fill('웹 상태')
    const kind = web.getByRole('combobox',{name:'검사 방식'})
    await kind.click()
    await expect(page.getByRole('listbox',{name:'검사 방식'})).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(kind).toBeFocused()
    await kind.click()
    await page.getByRole('option',{name:'HTTP(S) 상태 URL'}).click()
    await web.getByLabel('상태 URL',{exact:true}).fill('http://127.0.0.1:'+(http.address() as AddressInfo).port+'/health')
    const alerts = web.getByRole('switch',{name:'이 서비스 이상 알림'})
    await expect(alerts).not.toBeChecked()
    await alerts.click()
    await addService.click()
    const tcp = dialog.getByRole('group',{name:'서비스 2', exact:true})
    await tcp.getByLabel('서비스 이름',{exact:true}).fill('제품 포트 연결')
    await tcp.getByLabel('제품 포트',{exact:true}).fill(String((http.address() as AddressInfo).port))
    await expect(tcp.getByRole('switch',{name:'이 서비스 이상 알림'})).not.toBeChecked()
    await dialog.getByRole('switch',{name:'SSH 이상 알림'}).click()
    await dialog.getByRole('switch',{name:'즐겨찾기',exact:true}).click()
    await dialog.getByRole('button',{name:'저장',exact:true}).click()
    await expect(dialog).toHaveCount(0)
    const status=()=>page.evaluate(async()=>{
      const state=await window.deviceRail!.snapshot()
      const device=state.devices.find(d=>d.name==='검증 장비')
      if (!device) return
      const health = state.health[device.id]
      return [health?.ssh.state, ...device.services!.map(check => health?.services?.[check.id]?.state)]
    })
    await expect.poll(status).toEqual(['ok','failed','ok'])
    const serverRow=page.getByRole('table',{name:'등록 장비'}).getByRole('row',{name:new RegExp(name)})
    await expect(serverRow).toContainText('정상 1 / 비정상 1')
    const okColor = await serverRow.getByText('가능',{exact:true}).evaluate(element => getComputedStyle(element).color)
    const failedColor = await page.getByRole('table',{name:'제품 서비스 검사'}).getByText('장애',{exact:true})
      .evaluate(element => getComputedStyle(element).color)
    await expect(serverRow.getByText('정상 1',{exact:true})).toHaveCSS('color', okColor)
    await expect(serverRow.getByText('비정상 1',{exact:true})).toHaveCSS('color', failedColor)
    const star=serverRow.getByRole('button',{name:/즐겨찾기 해제/})
    await expect(star).toHaveAttribute('aria-pressed','true')
    const icon=star.locator('svg')
    const fill=await icon.evaluate(svg=>getComputedStyle(svg).fill)
    expect(fill).not.toBe('none')
    await expect(icon).toHaveCSS('stroke',fill)
    await expect(serverRow.getByRole('button',{name:/즐겨찾기/})).toHaveCount(1)
    await expect(serverRow.getByRole('button',{name:name+' 수정'})).toBeVisible()
    await expect(serverRow.getByRole('button',{name:name+' 삭제'})).toBeVisible()
    await expect(serverRow.getByRole('img',{name:'SSH 이상 알림 켜짐'})).toBeVisible()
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
    await expect.poll(messages).toEqual([{title:name+' · 장비 이상',body:'웹 상태 · HTTP 503'}])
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
    const results = page.getByRole('table',{name:'제품 서비스 검사', exact:true})
    await expect(results.getByRole('row',{name:/웹 상태/})).toContainText('HTTP 503')
    await expect(results.getByRole('row',{name:/제품 포트 연결/})).toBeVisible()
    await page.setViewportSize({width:1024,height:800})
    await expect(results).toBeInViewport()
    await page.setViewportSize({width:1280,height:800})
    code=204
    await page.getByRole('button',{name:'다시 검사',exact:true}).click()
    await expect.poll(status).toEqual(['ok','ok','ok'])
    await dock.getByRole('button',{name:'Home',exact:true}).click()
    const widget=page.getByRole('region',{name:'DeviceRail 즐겨찾기',exact:true})
    await expect(widget.getByRole('button',{name,exact:true})).toBeVisible()
    const summaries = page.locator('.workrail-home-grid')
    for (const [width, columns] of [[1440,4],[1160,4],[1159,2],[620,2],[619,1],[1280,4]]) {
      await page.setViewportSize({width,height:800})
      const bounds = await summaries.evaluate(grid => {
        const children = Array.from(grid.querySelectorAll('[data-kind="summary"]'), item=>item.getBoundingClientRect())
        const box = grid.getBoundingClientRect()
        return {columns:children.filter(c=>c.y===children[0].y).length,
          end:box.right-children[children.length-1].right,
          shares:children.map(c=>c.width/(box.width-3*parseFloat(getComputedStyle(grid).columnGap)))}
      })
      expect(bounds.columns).toBe(columns)
      expect(Math.abs(bounds.end)).toBeLessThan(1)
      if (columns===4) [0.2,0.2,0.25,0.35].forEach((share,i)=>expect(bounds.shares[i]).toBeCloseTo(share,3))
    }
    const openLink = widget.getByRole('button',{name:'DeviceRail 열기'})
    const postLink = page.getByRole('button',{name:'PostRail 열기',exact:true})
    await expect(openLink).toHaveCSS('font-size', await postLink.evaluate(link => getComputedStyle(link).fontSize))
    const serverLink = (await widget.getByRole('button',{name,exact:true}).boundingBox())!
    const summary = widget.getByRole('button',{name:/정상 2 \/ 비정상 0/})
    const mutedColor = await widget.locator('.device-widget-total').evaluate(element => getComputedStyle(element).color)
    await expect(summary.getByText('비정상 0',{exact:true})).toHaveCSS('color', mutedColor)
    await summary.hover()
    const tip = page.getByRole('tooltip')
    await expect(tip).toBeInViewport({ratio:1})
    await expect(tip.getByRole('listitem').first()).toContainText('HTTP 204')
    await expect(tip.getByRole('listitem').last()).toContainText('제품 포트 연결')
    await page.keyboard.press('Escape')
    await expect(tip).toHaveCount(0)
    const statusesAndAction = [
      widget.getByText('SSH 가능', {exact:true}), summary,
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
    await expect.poll(status).toEqual(['ok','failed','ok'])
    await dock.getByRole('button',{name:'Home',exact:true}).click()
    await widget.getByRole('button',{name:/정상 1 \/ 비정상 1/}).focus()
    await expect(tip).toContainText('HTTP 503')
    await page.keyboard.press('Tab')
    await expect(tip).toHaveCount(0)
    await widget.getByRole('button',{name:name+' SSH 열기',exact:true}).click()
    await expect(dock.getByRole('button',{name:'TermRail',exact:true})).toHaveAttribute('aria-current','page')
    await expect(page.getByRole('tab',{name:new RegExp(name)})).toBeVisible()
    expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('workrail.termrail.v1') ?? '{"profiles":[]}').profiles)).toHaveLength(0)

    await page.evaluate(async name => {
      const rail = window.deviceRail!
      const device = (await rail.snapshot()).devices.find(item => item.name === name)!
      const tcp = device.services!.find(service => service.check.kind === 'tcp')!
      const extra = Array.from({length:8}, (_, index) => ({...tcp, id:crypto.randomUUID(), name:'추가 포트 ' + (index + 1)}))
      await rail.save({...device, name:'검증 장비 ' + '긴 서버 이름 '.repeat(12).trim(), services:[...device.services!, ...extra]})
    }, name)
    await dock.getByRole('button',{name:'Home',exact:true}).click()
    await page.reload()
    const manyChecks = widget.getByRole('button',{name:/정상 \d+ \/ 비정상/})
    const favoriteName = widget.getByRole('button',{name:/^검증 장비 긴 서버 이름/}).first()
    await expect(favoriteName).toHaveCSS('text-overflow','ellipsis')
    const nameBox = (await favoriteName.boundingBox())!
    const countsBox = (await manyChecks.boundingBox())!
    expect(nameBox.y).toBeLessThan(countsBox.y + countsBox.height)
    expect(nameBox.y + nameBox.height).toBeGreaterThan(countsBox.y)
    await manyChecks.focus()
    const finalCheck = page.locator('.device-service-tip > ul > li').last()
    await expect(finalCheck).toContainText('추가 포트 8')
    await expect(finalCheck).not.toBeInViewport()
    await manyChecks.press('End')
    await expect(finalCheck).toBeInViewport({ratio:1})
    await expect(manyChecks).toBeFocused()
    await manyChecks.press('Escape')
    await expect(tip).toHaveCount(0)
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

test('duplicates a server and preserves its dragged position after restart', async ({desktop}) => {
  async function openList() {
    await desktop.page.getByRole('navigation', {name:'WorkRail 도구'}).getByRole('button', {name:'DeviceRail', exact:true}).click()
    return desktop.page.getByRole('table', {name:'등록 장비'})
  }
  const table = await openList()
  await desktop.page.getByRole('button', {name:'장비 등록', exact:true}).click()
  const editor = desktop.page.getByRole('dialog', {name:'장비 등록'})
  await editor.getByLabel('장비 이름', {exact:true}).fill('Server A')
  await editor.getByLabel('SSH 주소', {exact:true}).fill('127.0.0.1')
  await editor.getByRole('button', {name:'저장', exact:true}).click()
  const original = table.getByRole('row').filter({has:desktop.page.getByRole('button', {name:'Server A', exact:true})})
  await original.getByRole('button', {name:'Server A 복사', exact:true}).click()
  await expect(editor.getByLabel('SSH 주소', {exact:true})).toHaveValue('127.0.0.1')
  await editor.getByLabel('장비 이름', {exact:true}).fill('Server B')
  await editor.getByRole('button', {name:'저장', exact:true}).click()
  await table.getByRole('button', {name:'Server B 순서 변경'}).dragTo(original)
  await expect(table.locator('.device-name')).toHaveText(['Server B', 'Server A'])
  await desktop.restart()
  const savedTable = await openList()
  await expect(savedTable.locator('.device-name')).toHaveText(['Server B', 'Server A'])
})
