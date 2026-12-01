import {expect,test} from './fixture'

test.use({initialTool:'home'})

test('keeps request controls compact and displays the send diagnostic above the editor',async({desktop:{page}})=>{
  await page.evaluate(async()=>{
    const api=window.postRail!
    await api.mutate({type:'env.save',environment:{id:'',name:'로컬',variables:{},apiOrigin:'',loginUrl:'',
      loginHeaders:{},loginBody:'',tokenPath:'',tokenHeader:'',tokenPrefix:''}})
    await api.mutate({type:'request.save',request:{id:'',name:'레이아웃 확인',groupId:null,method:'GET',
      url:'https://example.test',headers:{},body:'',useAuth:false,timeoutMs:null,favorite:false,nextIndex:'1'}})
  })
  await page.getByRole('navigation',{name:'WorkRail 도구'}).getByRole('button',{name:'PostRail',exact:true}).click()
  const row=page.locator('.pr-request-row').filter({hasText:'레이아웃 확인'})
  await expect(row).toBeVisible()
  expect((await row.boundingBox())!.height).toBeLessThanOrEqual(26)

  for (const name of ['실행 환경 선택','HTTP 메서드']) {
    const trigger=page.getByRole('combobox',{name})
    expect((await trigger.boundingBox())!.height).toBeLessThanOrEqual(24)
    const methodColor=name==='HTTP 메서드' ? await trigger.getByText('GET',{exact:true}).evaluate(el=>getComputedStyle(el).color) : undefined
    await trigger.press('ArrowDown')
    const menu=page.getByRole('listbox',{name})
    await expect(menu).toBeVisible()
    expect((await menu.getByRole('option').first().boundingBox())!.height).toBeLessThanOrEqual(24)
    if (methodColor) {
      const option=menu.getByRole('option',{name:'GET',exact:true}).getByText('GET',{exact:true})
      expect(await option.evaluate(el=>getComputedStyle(el).color)).toBe(methodColor)
    }
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()
  }

  await page.getByLabel('요청 URL').fill('invalid-url')
  await page.getByRole('button',{name:'보내기',exact:true}).click()
  const diagnostic=page.getByRole('button',{name:'전송 오류 · console 열기'})
  await diagnostic.focus()
  const tooltip=page.locator('.pr-send-tooltip')
  await expect(tooltip).toBeVisible()
  for (const size of [{width:960,height:640},{width:790,height:490}]) {
    await page.setViewportSize(size)
    await expect.poll(()=>tooltip.evaluate(el=>{
      const rect=el.getBoundingClientRect()
      const atCenter=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)
      return rect.top>=0 && rect.left>=0 && rect.bottom<=innerHeight && rect.right<=innerWidth && el.contains(atCenter)
    })).toBe(true)
  }
  await diagnostic.press('Escape')
  await expect(tooltip).toBeHidden()
  await diagnostic.hover()
  await expect(tooltip).toBeVisible()
  await diagnostic.click()
  await expect(page.getByLabel('console 로그')).toBeVisible()
})


test('keeps environment actions fixed while scrolling a long login form in a small window',async({desktop:{page}})=>{
  await page.evaluate(async()=>{
    const entries=Object.fromEntries(Array.from({length:18},(_,i)=>['Field-'+i,'value']))
    await window.postRail!.mutate({type:'env.save',environment:{id:'',name:'QA',variables:{},apiOrigin:'',
      loginUrl:'https://qa.test/login',loginHeaders:entries,loginBody:JSON.stringify(entries),tokenPath:'token',
      tokenHeader:'Authorization',tokenPrefix:'Bearer '}})
  })
  await page.getByRole('navigation',{name:'WorkRail 도구'}).getByRole('button',{name:'PostRail',exact:true}).click()
  await page.setViewportSize({width:700,height:410})
  await page.getByRole('button',{name:'환경 관리',exact:true}).click()
  const dialog=page.getByRole('dialog',{name:'환경 관리'})
  await dialog.getByRole('button',{name:'로그인 설정'}).click()
  const body=dialog.getByRole('region',{name:'로그인 설정 본문'})
  const title=dialog.getByRole('heading',{name:'환경 관리'})
  const save=dialog.getByRole('button',{name:'저장',exact:true})
  const initialTitle=await title.boundingBox()
  const initialSave=await save.boundingBox()
  await dialog.getByText('고급 헤더 설정').click()
  const prefix=dialog.getByLabel('토큰 접두어',{exact:true})
  await prefix.scrollIntoViewIfNeeded()
  await expect(prefix).toBeInViewport()
  const input=await prefix.boundingBox()
  expect(input!.y+input!.height).toBeLessThanOrEqual(initialSave!.y)
  expect(await body.evaluate(el=>el.scrollTop)).toBeGreaterThan(0)
  expect(await title.boundingBox()).toEqual(initialTitle)
  expect(await save.boundingBox()).toEqual(initialSave)
  await save.click()
  await expect(dialog).toBeHidden()
})

test('shows the value of the hovered reference and completes URLs inside the environment dialog',async({desktop:{page}})=>{
  await page.evaluate(async()=>{
    const api=window.postRail!
    await api.mutate({type:'env.save',environment:{id:'',name:'검증',variables:{BASE_URL:'https://example.test',password:'test-only',sample:'demo'},
      apiOrigin:'',loginUrl:'',loginHeaders:{},loginBody:'{}',tokenPath:'',tokenHeader:'',tokenPrefix:''}})
    await api.mutate({type:'request.save',request:{id:'',name:'변수',method:'POST',groupId:null,
      url:'${BASE_URL}/${sample}',body:'{"name":"QA_${sample}","password":"${password}"}',headers:{},useAuth:false,timeoutMs:null,
      nextIndex:'1',repeatVariables:[{name:'index',next:'1'},{name:'sample',next:'10'}],favorite:false}})
  })
  await page.getByRole('navigation',{name:'WorkRail 도구'}).getByRole('button',{name:'PostRail',exact:true}).click()
  for (const [field,key,tip] of [['요청 URL','sample','환경 변수 · demo'],['JSON 요청 본문','sample','요청 반복 변수 · 다음 값 10'],
    ['JSON 요청 본문','password','환경 변수 · test-only']]) {
    const input=page.getByLabel(field,{exact:true})
    const reference=input.locator('..').locator('[data-variable="'+key+'"]')
    const box=await reference.boundingBox()
    expect(box).toBeTruthy()
    await page.mouse.move(box!.x+box!.width/2,box!.y+box!.height/2)
    await expect(page.getByRole('tooltip')).toHaveText(tip)
    await page.mouse.click(box!.x+box!.width/2,box!.y+box!.height/2)
    await expect(input).toBeFocused()
  }
  await page.getByRole('button',{name:'환경 관리',exact:true}).click()
  const dialog=page.getByRole('dialog',{name:'환경 관리'})
  await dialog.getByRole('button',{name:'로그인 설정'}).click()
  const loginUrl=dialog.getByLabel('로그인 URL',{exact:true})
  await loginUrl.fill('/login?q=1')
  await loginUrl.press('Home')
  await loginUrl.pressSequentially('${BA')
  await dialog.getByRole('option',{name:'BASE_URL'}).click()
  await expect(loginUrl).toHaveValue('${BASE_URL}/login?q=1')
  await expect(loginUrl).toBeFocused()
})
