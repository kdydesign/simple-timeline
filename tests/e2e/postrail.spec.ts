import {once} from 'node:events'
import {writeFile, rm} from 'node:fs/promises'
import {createServer, type ServerResponse} from 'node:http'
import type {AddressInfo} from 'node:net'
import type {ElectronApplication, Locator, Page} from 'playwright'
import {expect, test} from './fixture'

test.use({initialTool:'home'})

async function openSidebarMenu(page: Page, button: Locator) {
  await button.click()
  const menu = page.getByRole('menu')
  await expect(menu).toBeVisible()
  const anchor = (await button.boundingBox())!
  const popup = (await menu.boundingBox())!
  expect(popup.x).toBeCloseTo(anchor.x, 0)
  expect(popup.y).toBeCloseTo(anchor.y + anchor.height, 0)
  return menu
}

// Only the native confirmation is simulated. Both login and API calls use the product transport.
function observeConsent(app:ElectronApplication, allowed:string[]) {
  return app.evaluateHandle(({dialog}, urls) => {
    const original = dialog.showMessageBox
    const warnings: string[] = []
    dialog.showMessageBox = async (first:Electron.BaseWindow | Electron.MessageBoxOptions, second?:Electron.MessageBoxOptions) => {
      const options = second ?? ('message' in first ? first : undefined)
      if (!options) throw Error('확인 창 내용이 없습니다.')
      warnings.push([options.message, options.detail].join(' '))
      const destinations = options.detail?.split('\n').map(line=>line.replace(/^(?:본 요청|로그인) · /,'')) ?? []
      const send = options.buttons?.indexOf('보내기') ?? -1
      const allowed = destinations.length > 0 && destinations.every(url => urls.includes(url))
      return {response:allowed && send >= 0 ? send : (options.cancelId ?? 0), checkboxChecked:false}
    }
    return {warnings, restore:() => {dialog.showMessageBox = original}}
  }, allowed)
}

test('sends a saved indexed POST from the editor and Home to a loopback server', async ({desktop},testInfo) => {
  const received: {method?:string; path?:string; body:string}[] = []
  let missing = false
  const missingBody = '{\n  "reason": "sample not found"\n}'
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(Buffer.from(chunk))
    received.push({method:request.method, path:request.url, body:Buffer.concat(chunks).toString('utf8')})
    if (missing) {
      response.writeHead(404, {'Content-Type':'application/json'}).end(missingBody)
      return
    }
    response.writeHead(201, {'Content-Type':'application/json'})
    response.end(JSON.stringify({receipt:'loopback-' + received.length}))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const endpoint = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/samples'
    const {app, page} = desktop
    const consent = await observeConsent(app, [endpoint])
    try {
      const dock = page.getByRole('navigation', {name:'WorkRail 도구'})
      await dock.getByRole('button', {name:'PostRail', exact:true}).click()
      await page.getByRole('button', {name:'환경 관리', exact:true}).click()
      const environment = page.getByRole('dialog', {name:'환경 관리', exact:true})
      await expect(environment.getByRole('switch',{name:'SSL 인증서 검증 건너뛰기'})).not.toBeChecked()
      await environment.getByLabel('환경 이름').fill('로컬')
      await environment.getByRole('button', {name:'저장', exact:true}).click()
      await expect(environment).toBeHidden()
      const groupMenu = page.getByRole('button', {name:'미분류 그룹 메뉴', exact:true})
      await openSidebarMenu(page, groupMenu)
      await page.keyboard.press('Escape')
      await expect(groupMenu).toBeFocused()
      const addMenu = await openSidebarMenu(page, page.getByRole('button', {name:'추가 메뉴', exact:true}))
      await addMenu.getByRole('menuitem', {name:'요청 추가', exact:true}).click()
      const form = page.getByRole('dialog', {name:'요청 추가', exact:true})
      const name = '로컬 샘플 등록'
      await form.getByLabel('요청 이름').fill(name)
      await form.getByLabel('URL', {exact:true}).fill(endpoint)
      await form.getByRole('button', {name:'저장', exact:true}).click()
      const requestMenu = page.getByRole('button', {name:name + ' 요청 메뉴', exact:true})
      await openSidebarMenu(page, requestMenu)
      await page.keyboard.press('Escape')
      await expect(requestMenu).toBeFocused()
      await page.getByRole('button',{name:'보내기',exact:true}).click()
      const authChoice=page.getByRole('group',{name:'이 요청의 인증'})
      await expect(authChoice.getByRole('button',{name:'환경 설정 따르기'})).toHaveAttribute('aria-pressed','true')
      await expect(page.getByText(/환경 로그인에 필요한 항목/)).toContainText('로그인 URL')
      expect(received).toHaveLength(0)
      await authChoice.getByRole('button',{name:'인증 없음'}).click()
      await expect(page.getByLabel('현재 적용 결과')).toContainText('로컬 · 인증 없음')
      await page.getByRole('combobox', {name:'HTTP 메서드'}).click()
      await page.getByRole('option', {name:'POST', exact:true}).click()
      const splitter=page.getByRole('separator',{name:'요청과 응답 영역 크기'})
      await splitter.focus()
      await splitter.press('ArrowDown')
      await expect(splitter).toHaveAttribute('aria-valuenow','35')
      await splitter.dblclick()
      await expect(splitter).toHaveAttribute('aria-valuenow','30')
      await page.getByLabel('JSON 요청 본문').fill('{"sample":"sample_${index}"}')
      await page.getByRole('button', {name:'변경 저장'}).click()
      await expect(page.getByRole('button', {name:/변경 저장|저장 중…/})).toHaveCount(0)
      const star = page.getByRole('button', {name:name + ' 즐겨찾기', exact:true})
      await star.click()
      await expect(star).toHaveAttribute('aria-pressed', 'true')
      const starIcon = star.locator('svg')
      const fill = await starIcon.evaluate(icon => getComputedStyle(icon).fill)
      expect(fill).not.toBe('none')
      await expect(starIcon).toHaveCSS('stroke',fill)
      await page.getByRole('button', {name:'보내기', exact:true}).click()
      await expect(page.getByLabel('응답 본문 편집')).toHaveValue(/loopback-1/)
      await page.getByLabel('응답 본문 편집').fill('{"value":"Draft draft"}')
      const search = page.getByRole('searchbox',{name:'응답 본문 검색'})
      await search.fill('DRAFT')
      await expect(page.getByText('1/2',{exact:true})).toBeVisible()
      await search.press('Enter')
      await expect(page.getByText('2/2',{exact:true})).toBeVisible()
      expect(await page.evaluate(()=>Array.from(CSS.highlights.get('postrail-response-current') ?? [],range=>range.toString()))).toEqual(['draft'])
      await page.getByRole('button',{name:'응답 본문 복사'}).click()
      await expect.poll(()=>app.evaluate(({clipboard})=>clipboard.readText())).toBe('{"value":"Draft draft"}')
      await page.getByRole('button',{name:'원문',exact:true}).click()
      await expect(page.getByLabel('응답 본문 원문')).toHaveValue('{"receipt":"loopback-1"}')
      const originalBody=page.getByLabel('응답 본문 원문')
      await expect(originalBody).not.toBeEditable()
      await originalBody.click()
      await expect(originalBody).toHaveCSS('outline-style','none')
      await expect(originalBody).toHaveCSS('border-top-width','0px')
      await page.getByRole('button',{name:'편집본',exact:true}).click()
      const editedBody=page.getByLabel('응답 본문 편집')
      await expect(editedBody).toHaveValue('{"value":"Draft draft"}')
      await expect(editedBody).toBeEditable()
      await editedBody.click()
      await expect(editedBody).toHaveCSS('box-shadow','none')
      await expect(editedBody).toHaveCSS('outline-style','none')
      await page.getByRole('button', {name:'회차별 결과', exact:true}).click()
      await expect(page.getByLabel('회차별 결과 로그')).toHaveValue(/201/)

      await page.getByLabel('반복 보내기',{exact:true}).check()
      await page.getByLabel('횟수',{exact:true}).fill('3')
      await page.getByRole('button',{name:'반복 키 추가'}).click()
      await page.getByRole('textbox',{name:'2행 반복 키',exact:true}).fill('sampleName')
      await page.getByLabel('2행 다음 번호').fill('10')
      await page.getByLabel('JSON 요청 본문').fill('{"sample":"sample_${index}","name":"QA_${sampleName}"}')
      await page.getByRole('button',{name:'변경 저장'}).click()
      await expect(page.getByRole('button',{name:/변경 저장|저장 중…/})).toHaveCount(0)
      await dock.getByRole('button', {name:'Home', exact:true}).click()
      const widget = page.getByRole('region', {name:'PostRail 즐겨찾기'})
      await expect(widget.getByLabel(name+' 반복 보내기')).not.toBeChecked()
      await expect(widget.getByLabel(name+' 반복 횟수')).toHaveValue('3')
      await widget.getByRole('button', {name:name + ' 즉시 실행'}).click()
      await expect.poll(() => received.length).toBe(2)
      await expect(widget).toBeVisible()
      await widget.getByRole('button', {name:'결과 보기'}).click()
      await expect(page.getByLabel('응답 본문 편집')).toHaveValue(/loopback-2/)
      await page.getByRole('button',{name:'console',exact:true}).click()
      const consoleLog = page.getByLabel('console 로그')
      await expect(consoleLog).toContainText(/요청 전송[\s\S]*HTTP 201[\s\S]*요청 전송[\s\S]*HTTP 201/)
      await expect(consoleLog).not.toContainText('sample_')
      expect(received.map(row => ({...row, body:JSON.parse(row.body)}))).toEqual([
        {method:'POST', path:'/samples', body:{sample:'sample_1'}},
        {method:'POST', path:'/samples', body:{sample:'sample_2',name:'QA_10'}},
      ])
      await dock.getByRole('button',{name:'Home',exact:true}).click()
      await expect(widget.getByRole('button',{name:'결과 보기'})).toBeHidden()
      await widget.getByLabel(name+' 반복 보내기').check()
      await widget.getByLabel(name+' 반복 횟수').fill('2')
      await widget.screenshot({path:testInfo.outputPath('home-inline-repeat.png')})
      await widget.getByRole('button',{name:name+' 반복 실행'}).click()
      await expect(widget.getByRole('status')).toContainText('2 / 2회 완료')
      await widget.getByRole('button',{name:'결과 보기'}).click()
      await expect(page.getByLabel('응답 본문 편집')).toHaveValue(/loopback-4/)
      await expect(page.getByRole('button',{name:'회차별 결과',exact:true})).toHaveAttribute('aria-expanded','true')
      expect(received.slice(2).map(row=>JSON.parse(row.body))).toEqual([
        {sample:'sample_3',name:'QA_11'},{sample:'sample_4',name:'QA_12'},
      ])
      await expect(page.getByLabel('2행 다음 번호')).toHaveValue('13')
      const warnings = await consent.evaluate(value => value.warnings)
      expect(warnings).toHaveLength(3)
      for (const text of warnings) expect(text).toContain(endpoint)
      missing = true
      await page.getByLabel('반복 보내기',{exact:true}).uncheck()
      await page.getByRole('button',{name:'보내기',exact:true}).click()
      await page.getByRole('button',{name:'전송 오류 · console 열기'}).click()
      await expect.poll(()=>consoleLog.textContent()).toContain(missingBody)
      await expect(consoleLog).toContainText('HTTP 404')
      await page.getByRole('button',{name:'Clear',exact:true}).click()
      await expect(consoleLog).toHaveText('기록된 로그가 없습니다.')
      await page.getByRole('button',{name:'회차별 결과',exact:true}).click()
      await expect(page.getByLabel('회차별 결과 로그')).toHaveValue(/404/)
      await page.getByRole('button',{name:'전송 오류 · console 열기'}).click()
      await expect(consoleLog).toHaveText('기록된 로그가 없습니다.')
      await expect(page.getByRole('button',{name:'Clear',exact:true})).toBeDisabled()
    } finally {
      await consent.evaluate(value => value.restore())
      await consent.dispose()
    }
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  }
})

test('sends login rows and reuses the token in PostRail and Home only on the selected port', async ({desktop:{app,page}}) => {
  const password = 'fixture-pass"\\word'
  const logins: {method?:string; tenant:string|string[]|undefined; body:string}[] = []
  const requests: {server:string; path?:string; authorization?:string}[] = []
  let redirectTo = ''
  const servers = ['login','api','redirect'].map(server => createServer(async (request,response) => {
    response.setHeader('Content-Type','application/json')
    if (server === 'login' && request.url === '/auth/login') {
      const chunks: Buffer[] = []
      for await (const chunk of request) chunks.push(Buffer.from(chunk))
      logins.push({method:request.method, tenant:request.headers['x-tenant'], body:Buffer.concat(chunks).toString()})
      response.end(JSON.stringify({data:{token:'fixture-token-'+logins.length}, private:'login-response-only'}))
      return
    }
    requests.push({server, path:request.url, authorization:request.headers.authorization})
    if (request.headers.authorization !== 'Bearer fixture-token-'+logins.length) {
      response.writeHead(401).end()
    } else if (server === 'api' && redirectTo) {
      response.writeHead(302,{Location:redirectTo}).end(JSON.stringify({echo:[password,'fixture-token-'+logins.length]}))
    } else {
      response.end(JSON.stringify({server, receipt:requests.length, echo:[password,'fixture-token-'+logins.length]}))
    }
  }))
  try {
    const [loginOrigin,apiOrigin,redirectOrigin] = await Promise.all(servers.map(async server => {
      server.listen(0,'127.0.0.1')
      await once(server,'listening')
      return 'http://127.0.0.1:'+(server.address() as AddressInfo).port
    }))
    await observeConsent(app,[loginOrigin+'/auth/login',loginOrigin+'/account',apiOrigin+'/account'])
    await page.evaluate(() => window.postRail!.mutate({type:'request.save',request:{
      id:'', name:'내 계정', groupId:null, method:'GET', url:'${BASE_URL}/account', body:'', headers:{},
      useAuth:false, timeoutMs:null, favorite:true, nextIndex:'1',
    }}))
    const dock = page.getByRole('navigation',{name:'WorkRail 도구'})
    await dock.getByRole('button',{name:'PostRail',exact:true}).click()
    const manage = page.getByRole('button',{name:'환경 관리',exact:true})
    const environment = page.getByRole('dialog',{name:'환경 관리',exact:true})
    await manage.click()
    await environment.getByLabel('환경 이름').fill('통합 시험')
    for (const [key,value] of Object.entries({BASE_URL:loginOrigin, API_URL:apiOrigin, id:'tester', password, tenantId:'north'})) {
      await environment.getByRole('button',{name:'변수 추가'}).click()
      await environment.getByLabel('변수 이름',{exact:true}).last().fill(key)
      await environment.getByLabel('변수 값',{exact:true}).last().fill(value)
    }
    const loginSettings = environment.getByRole('button',{name:'로그인 설정'})
    await loginSettings.click()
    await environment.getByLabel('로그인 URL').fill('${BASE_URL}/auth/login')
    const body = {username:'${id}',password:'${password}',code:'001'}
    for (const [index,[key,value]] of Object.entries(body).entries()) {
      if (index > 0) await environment.getByRole('button',{name:'로그인 본문 추가'}).click()
      await environment.getByLabel('로그인 본문 '+(index+1)+'행 키').fill(key)
      await environment.getByLabel('로그인 본문 '+(index+1)+'행 값').fill(value)
    }
    await environment.getByLabel('로그인 헤더 1행 키').fill('X-Tenant')
    await environment.getByLabel('로그인 헤더 1행 값').fill('${tenantId}')
    const separateServer = environment.getByRole('switch',{name:'다른 API 서버 사용'})
    const tokenServer = environment.getByLabel('토큰을 보낼 서버',{exact:true})
    await expect(separateServer).not.toBeChecked()
    await expect(tokenServer).toHaveText(loginOrigin)
    const saveEnvironment = environment.getByRole('button',{name:'저장',exact:true})
    await saveEnvironment.click()
    await expect(environment).toBeHidden()

    await page.getByRole('tab',{name:'인증',exact:true}).click()
    await page.getByRole('group',{name:'이 요청의 인증'}).getByRole('button',{name:'환경 로그인 사용'}).click()
    const saveRequest = page.getByRole('button',{name:/^(변경 저장|저장 중…)$/})
    await saveRequest.click()
    await expect(saveRequest).toBeHidden()
    const send = page.getByRole('button',{name:'보내기',exact:true})
    const result = page.getByLabel('응답 본문 편집')
    await send.click()
    await expect(result).toHaveValue(/"server"\s*:\s*"login"/)
    const expectedBody = {username:'tester',password,code:'001'}
    expect(logins).toHaveLength(1)
    expect(logins[0]).toMatchObject({method:'POST',tenant:'north'})
    expect(JSON.parse(logins[0].body)).toEqual(expectedBody)

    const widget = page.getByRole('region',{name:'PostRail 즐겨찾기'})
    const runFavorite = widget.getByRole('button',{name:'내 계정 즉시 실행'})
    await dock.getByRole('button',{name:'Home',exact:true}).click()
    await expect(widget.getByText('인증됨',{exact:true})).toBeVisible()
    await runFavorite.click()
    await expect.poll(() => requests.length).toBe(2)
    await expect(runFavorite).toBeEnabled()
    const firstRequest = {server:'login',path:'/account',authorization:'Bearer fixture-token-1'}
    expect(requests).toEqual([firstRequest,firstRequest])
    expect(logins).toHaveLength(1)

    await widget.getByRole('button',{name:'결과 보기'}).click()
    await expect(result).toHaveValue(/"receipt"\s*:\s*2/)
    await expect(result).not.toHaveValue(/fixture-pass|fixture-token/)
    await page.getByLabel('요청 URL').fill('${API_URL}/account')
    await saveRequest.click()
    await expect(saveRequest).toBeHidden()
    await send.click()
    await expect(page.getByRole('button',{name:'전송 오류 · console 열기'})).toHaveAccessibleDescription(/일치/)
    expect(requests).toHaveLength(2)
    await manage.click()
    await loginSettings.click()
    await separateServer.click()
    await tokenServer.fill('${API_URL}')
    const typedBody = {code:123, flags:[true,null], context:{user:'${id}'}}
    await environment.getByRole('button',{name:'로그인 본문 JSON 원문'}).click()
    await environment.getByLabel('로그인 본문 (JSON)').fill(JSON.stringify({...body,...typedBody}))
    await saveEnvironment.click()
    await expect(environment).toBeHidden()
    await send.click()
    await expect(result).toHaveValue(/"server"\s*:\s*"api"/)
    expect(logins).toHaveLength(2)
    expect(logins[1]).toMatchObject({method:'POST',tenant:'north'})
    expect(JSON.parse(logins[1].body)).toEqual({...expectedBody,...typedBody,context:{user:'tester'}})

    redirectTo = redirectOrigin+'/sink'
    await dock.getByRole('button',{name:'Home',exact:true}).click()
    await runFavorite.click()
    await expect(widget.getByRole('status',{name:'최근 실행'})).toContainText('실패 1건')
    const separateRequest = {server:'api',path:'/account',authorization:'Bearer fixture-token-2'}
    expect(requests).toEqual([firstRequest,firstRequest,separateRequest,separateRequest])
    expect(logins).toHaveLength(2)
    await widget.getByRole('button',{name:'결과 보기'}).click()
    await expect(page.getByRole('region',{name:'응답',exact:true})).toContainText('통합 시험 / 내 계정')
    // Chromium can reject a manual redirect before a response body reaches the editor.
    const detail = await page.evaluate(async () => {
      const api = window.postRail!
      const state = await api.state()
      return api.detail('1',state.runId!)
    })
    expect(detail).toMatchObject({iteration:'1',outcome:'error'})
    expect(JSON.stringify(detail)).not.toMatch(/fixture-pass|fixture-token/)
    await page.getByRole('button',{name:'console',exact:true}).click()
    const consoleLog = page.getByLabel('console 로그')
    await expect(consoleLog).toContainText('토큰 재사용')
    await expect(consoleLog).not.toContainText(/fixture-pass|fixture-token|login-response-only/)
  } finally {
    await Promise.all(servers.filter(server=>server.listening).map(server => {
      const closed = once(server,'close')
      server.close()
      server.closeAllConnections()
      return closed
    }))
  }
})

test('keeps sending in the tray, drains the active round on Exit and resumes at the saved index only on demand', async ({desktop}) => {
  const received: {index:string; auth?:string}[] = []
  const held: ServerResponse[] = []
  let logins = 0
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(Buffer.from(chunk))
    response.setHeader('Content-Type', 'application/json')
    if (request.url === '/login') {
      response.end(JSON.stringify({token:'session-' + ++logins}))
    } else if (request.url === '/samples') {
      const {index} = JSON.parse(Buffer.concat(chunks).toString())
      received.push({index, auth:request.headers.authorization})
      if (held.length < 2) held.push(response)
      else response.end('{"ok":true}')
    } else {
      response.writeHead(404).end()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    const allowed = [origin + '/login', origin + '/samples']
    const {page, app} = desktop
    await observeConsent(app, allowed)
    await page.evaluate(async origin => {
      const api = window.postRail!
      await api.mutate({type:'env.save', environment:{
        id:'', name:'로컬', variables:{}, apiOrigin:'', loginUrl:origin + '/login', loginHeaders:{},
        loginBody:'{}', tokenPath:'token', tokenHeader:'Authorization', tokenPrefix:'Bearer ',
      }})
      await api.mutate({type:'request.save', request:{
        id:'', name:'종료 검증', method:'POST', url:origin + '/samples', groupId:null, headers:{}, useAuth:true,
        body:'{"index":"${index}"}', timeoutMs:null, nextIndex:'1', favorite:true,
      }})
    }, origin)
    await page.getByRole('navigation', {name:'WorkRail 도구'}).getByRole('button', {name:'PostRail', exact:true}).click()
    await page.getByRole('checkbox', {name:'반복 보내기'}).check()
    await page.getByLabel('횟수', {exact:true}).fill('3')
    await page.getByRole('button', {name:'3회 보내기'}).click()
    await expect.poll(() => held.length).toBe(1)
    const visible = () => app.evaluate(({BrowserWindow}) =>
      BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('/index.html'))!.isVisible())
    const closing = page.getByRole('button', {name:'창 닫기', exact:true}).click().then(() => null, error => error)
    await expect.poll(visible).toBe(false)
    held[0].end('{"ok":true}')
    await expect.poll(() => held.length).toBe(2)
    expect(await visible()).toBe(false)
    const control = (action:'show'|'requestQuit') => app.evaluate((_electron, action) => {
      const controller = (globalThis as unknown as {desktopController:{show():void; requestQuit():void}}).desktopController
      controller[action]()
    }, action)
    await control('show')
    expect(await closing).toBeNull()
    await expect.poll(visible).toBe(true)
    await expect(page.getByRole('button', {name:'중지', exact:true})).toBeVisible()
    await page.getByRole('button',{name:'console',exact:true}).click()
    await expect(page.getByLabel('console 로그')).toContainText(/로그인 시작[\s\S]*토큰 발급[\s\S]*2회차 · 요청 전송/)
    await expect(page.getByLabel('console 로그')).not.toContainText('session-1')

    const exited = Promise.all([app.waitForEvent('close'), once(app.process(), 'exit')])
    await control('requestQuit')
    // Observe the shutdown write/read fence while the second HTTP response is still pending.
    // A premature exit closes this page and fails the assertion.
    await expect.poll(() => page.evaluate(async () => {
      try {await window.postRail!.state(); return false}
      catch (error) {return String(error).includes('PostRail 접근이 허용되지 않았습니다')}
    })).toBe(true)
    held[1].end('{"ok":true}')
    await exited
    expect(received).toEqual([{index:'1',auth:'Bearer session-1'}, {index:'2',auth:'Bearer session-1'}])
    expect(logins).toBe(1)

    await desktop.restart()
    const restored = await desktop.page.evaluate(async () => ({
      run:await window.postRail!.state(), library:await window.postRail!.read(), lines:await window.postRail!.consoleSince(0),
    }))
    expect(restored.lines).toEqual([])
    expect(restored.run).toMatchObject({phase:'idle', runId:'', authenticatedEnvironmentIds:[], completed:'0'})
    expect(restored.library.requests).toMatchObject([{name:'종료 검증', nextIndex:'3', favorite:true}])
    expect(received).toHaveLength(2)
    const consent = await observeConsent(desktop.app, allowed)
    try {
      await desktop.page.getByRole('button', {name:'종료 검증 즉시 실행'}).click()
      await expect.poll(() => received.length).toBe(3)
      expect(received[2]).toEqual({index:'3',auth:'Bearer session-2'})
      expect(logins).toBe(2)
    } finally {
      await consent.evaluate(value => value.restore())
      await consent.dispose()
    }
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  }
})

test('sends native-selected binary and repeated multipart files to a loopback server', async ({desktop}, testInfo) => {
  const uploads:{body:Buffer,type:string}[]=[]
  const server=createServer(async (req,res)=>{
    const chunks:Buffer[]=[]
    for await (const chunk of req) chunks.push(Buffer.from(chunk))
    uploads.push({body:Buffer.concat(chunks),type:req.headers['content-type'] ?? ''})
    res.writeHead(204).end()
  })
  const path=testInfo.outputPath('upload.bin')
  const bytes=Buffer.from([0,255,10,128,1])
  await writeFile(path,bytes)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  try {
    const url='http://127.0.0.1:'+(server.address() as AddressInfo).port+'/upload'
    await observeConsent(desktop.app,[url])
    await desktop.app.evaluate(({dialog},path)=>{
      dialog.showOpenDialog=async ()=>({canceled:false,filePaths:[path]})
    },path)
    const {page}=desktop
    const saved=await page.evaluate(async url=>{
      const api=window.postRail!
      const env=await api.mutate({type:'env.save',environment:{
        id:'',name:'첨부 시험',variables:{},apiOrigin:'',loginUrl:'',loginHeaders:{},loginBody:'',
        tokenPath:'token',tokenHeader:'Authorization',tokenPrefix:'Bearer ',
      }})
      const request=(await api.mutate({type:'request.save',request:{
        id:'',name:'첨부',method:'POST',url,body:'',headers:{},useAuth:false,groupId:null,
        timeoutMs:null,nextIndex:'1',favorite:false,
      }})).requests[0]
      const file=await api.chooseFile(request.id)
      if (!file) throw Error('첨부 파일 선택 취소')
      const part={name:'uploads',value:'',enabled:true,kind:'file' as const,file,mime:'application/vnd.team'}
      const updated=await api.mutate({type:'request.save',request:{...request,bodyMode:'binary',binaryFile:file,parts:[part,part]}})
      return {request:updated.requests[0],environmentId:env.environmentId!,count:'1'}
    },url)
    expect(saved.request.binaryFile?.name).toBe('upload.bin')
    expect(JSON.stringify(saved)).not.toContain(path)
    await page.evaluate(input=>window.postRail!.start(input),saved)
    await expect.poll(()=>page.evaluate(()=>window.postRail!.state())).toMatchObject({phase:'completed',completed:'1',failed:'0',uncertain:'0'})
    expect(uploads[0]).toEqual({type:'application/octet-stream',body:bytes})
    await page.evaluate(input=>window.postRail!.start({...input,request:{...input.request,bodyMode:'multipart'}}),saved)
    await expect.poll(()=>page.evaluate(()=>window.postRail!.state())).toMatchObject({phase:'completed',completed:'1',failed:'0',uncertain:'0'})
    expect(uploads).toHaveLength(2)
    const mime=uploads[1].type
    expect(mime).toMatch(/^multipart\/form-data; boundary=/)
    const parts=(await new Response(new Uint8Array(uploads[1].body),{headers:{'content-type':mime}}).formData()).getAll('uploads') as File[]
    expect(parts).toHaveLength(2)
    for (const part of parts) {
      expect(part.name).toBe('upload.bin')
      expect(part.type).toBe('application/vnd.team')
      expect(Buffer.from(await part.arrayBuffer())).toEqual(bytes)
    }
    await rm(path)
    await expect(page.evaluate(input=>window.postRail!.start(input),saved)).rejects.toThrow('파일을 다시 선택하세요.')
    expect(uploads).toHaveLength(2)
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve,reject)=>server.close(error=>error ? reject(error) : resolve()))
    await rm(path,{force:true})
  }
})

test('scrolls long requests and responses independently after resizing and opening the console', async ({desktop:{app,page}}) => {
  const rows = Array.from({length:60}, (_,i) => 'field-' + i)
  const longValue = 'w'.repeat(320) + 'marker'
  const body = JSON.stringify({rows, last:longValue}, null, 2)
  const headers = Object.fromEntries(rows.map(name => ['x-' + name, name]))
  const server = createServer((_req,res) => res.writeHead(200, {'Content-Type':'application/json', ...headers}).end(body))
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  try {
    const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/scroll'
    await observeConsent(app,[url])
    await page.evaluate(async ({url,body,headers,longValue}) => {
      const api = window.postRail!
      await api.mutate({type:'env.save', environment:{
        id:'', name:'로컬', variables:{sample:'value'}, apiOrigin:'', loginUrl:'', loginHeaders:{},
        loginBody:'', tokenPath:'', tokenHeader:'', tokenPrefix:'',
      }})
      const fields = Object.entries(headers).map(([name,value]) => ({name,value,enabled:true}))
      await api.mutate({type:'request.save', request:{
        id:'', name:'스크롤 확인', groupId:null, method:'POST', url, headers, body, favorite:false,
        queryRows:fields.map(row => ({...row,enabled:false})), formRows:fields,
        rawBody:fields.map(row => row.name).join('\n') + '\n' + longValue + '${sample}',
        useAuth:false, timeoutMs:null, nextIndex:'1',
      }})
    },{url,body,headers,longValue})
    await page.setViewportSize({width:1200,height:780})
    await page.getByRole('navigation',{name:'WorkRail 도구'}).getByRole('button',{name:'PostRail',exact:true}).click()
    await page.getByRole('button',{name:'보내기',exact:true}).click()
    const request = page.getByRole('region',{name:'요청',exact:true})
    const response = page.getByRole('region',{name:'응답',exact:true})
    const editor = request.getByLabel('JSON 요청 본문')
    const view = response.locator('.pr-response-viewport')
    const search = response.getByLabel('응답 본문 검색')
    const splitter = page.getByRole('separator',{name:'요청과 응답 영역 크기'})
    const layout = () => page.locator('.pr-compose,.pr-bar,.pr-resizer,.pr-response-tools,.pr-footer')
      .evaluateAll(items => items.map(el => el.getBoundingClientRect().top))
    const offset = (el:Locator) => el.evaluate(e => e.scrollTop)
    const remaining = (el:Locator) => el.evaluate(e => e.scrollHeight - e.clientHeight - e.scrollTop)
    const thumb = (el:Locator) => el.evaluate(e => getComputedStyle(e,'::-webkit-scrollbar-thumb').backgroundColor)
    await expect(response.getByLabel('응답 본문 편집')).toHaveValue(/marker/)
    const requestHeight = (await request.boundingBox())!.height, responseHeight = (await response.boundingBox())!.height
    expect(requestHeight/(requestHeight+responseHeight)).toBeCloseTo(.3,2)
    const initial = await layout()
    await editor.hover()
    await expect.poll(() => thumb(editor)).toBe('rgba(180, 196, 210, 0.42)')
    await page.mouse.wheel(0,6000)
    await expect.poll(() => remaining(editor)).toBeLessThanOrEqual(1)
    expect(await offset(view)).toBe(0)
    expect(await layout()).toEqual(initial)
    await search.focus()
    await page.mouse.move(5,5)
    await expect.poll(() => thumb(editor)).toBe('rgba(0, 0, 0, 0)')

    // Drag the native response scrollbar all the way down. The request stays at its last line.
    const box = (await view.boundingBox())!
    await page.mouse.move(box.x+box.width-4,box.y+9)
    await page.mouse.down()
    await page.mouse.move(box.x+box.width-4,box.y+box.height-10,{steps:8})
    await page.mouse.up()
    await expect.poll(() => remaining(view)).toBeLessThanOrEqual(1)
    expect(await remaining(editor)).toBeLessThanOrEqual(1)
    expect(await layout()).toEqual(initial)
    await splitter.press('ArrowDown')
    await page.setViewportSize({width:590,height:640})
    await page.getByRole('button',{name:'console',exact:true}).click()
    await expect(page.getByLabel('console 로그')).toBeVisible()
    const narrow = await layout()
    for (const mode of ['원문','편집본']) {
      await response.getByRole('button',{name:mode,exact:true}).click()
      await search.fill('marker')
      // Leave the end of the match under the vertical scrollbar before searching again.
      await view.evaluate(el => {
        const mark = Array.from(CSS.highlights.get('postrail-response-current')!)[0] as Range
        el.scrollLeft += mark.getBoundingClientRect().right - (el.getBoundingClientRect().left + el.clientWidth + 4)
      })
      await search.fill('')
      await search.fill('marker')
      const hit = await view.evaluate(el => {
        const mark = Array.from(CSS.highlights.get('postrail-response-current') ?? [])[0]
        if (!(mark instanceof Range)) return null
        const r = mark.getBoundingClientRect(), bounds = el.getBoundingClientRect()
        return r.left >= bounds.left && r.right <= bounds.left+el.clientWidth &&
          r.top >= bounds.top && r.bottom <= bounds.top+el.clientHeight ? {x:r.left+1,y:r.top+r.height/2} : null
      })
      expect(hit).toBeTruthy()
      await page.mouse.click(hit!.x,hit!.y)
      const field = response.getByLabel(mode==='원문'?'응답 본문 원문':'응답 본문 편집')
      expect(await field.evaluate((el:HTMLTextAreaElement) => el.selectionStart)).toBe((await field.inputValue()).indexOf('marker'))
      expect(await view.evaluate(el => el.scrollLeft)).toBeGreaterThan(0)
      expect(await layout()).toEqual(narrow)
      await search.fill('')
    }
    await response.getByRole('tab',{name:'헤더'}).click()
    const responseHeaders = response.getByLabel('응답 헤더')
    await responseHeaders.press('End')
    await expect.poll(() => remaining(responseHeaders)).toBeLessThanOrEqual(1)

    const bodyMode = request.getByLabel('본문 방식')
    await bodyMode.selectOption('raw')
    const raw = request.getByLabel('raw 요청 본문')
    const rawLayout = await layout()
    await raw.press('Control+End')
    await expect.poll(() => thumb(raw)).toBe('rgba(180, 196, 210, 0.42)')
    expect(await raw.evaluate(e => e.scrollLeft > 0 && e.scrollTop > 0)).toBe(true)
    const ink = request.locator('.pr-raw-editor .pr-template-ink')
    await expect.poll(() => ink.evaluate(e => [e.scrollLeft,e.scrollTop])).toEqual(
      await raw.evaluate(e => [e.scrollLeft,e.scrollTop]))
    expect(await layout()).toEqual(rawLayout)
    await bodyMode.selectOption('urlencoded')
    for (const [tab,label] of [['본문','폼'],['파라미터','쿼리'],['헤더','헤더']]) {
      await request.getByRole('tab',{name:tab,exact:true}).click()
      const list = request.locator('.pr-param-table')
      const headerOffset = await offset(responseHeaders)
      await list.press('End')
      await expect.poll(() => remaining(list)).toBeLessThanOrEqual(1)
      const lastRow = label === '폼' ? 60 : 61
      await expect(request.getByLabel(label+' '+lastRow+'행 값')).toBeInViewport()
      expect(await offset(responseHeaders)).toBe(headerOffset)
    }
    await request.getByRole('button',{name:'raw',exact:true}).click()
    const rawHeaders = request.getByLabel('raw 요청 헤더')
    await rawHeaders.press('Control+End')
    await expect.poll(() => remaining(rawHeaders)).toBeLessThan(25)
    await page.emulateMedia({forcedColors:'active'})
    const systemText = await page.evaluate(() => {
      const sample = document.createElement('span')
      sample.style.color = 'ButtonText'
      document.body.append(sample)
      const color = getComputedStyle(sample).color
      sample.remove()
      return color
    })
    await expect.poll(() => thumb(rawHeaders)).toBe(systemText)
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve,reject) => server.close(error => error ? reject(error) : resolve()))
  }
})
