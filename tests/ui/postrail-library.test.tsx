import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {useState} from 'react'
import {PostRailStore} from '../../src/main/postrail/store'
import {act, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {expect, it, vi} from 'vitest'
import type {PrEnv, PrLibrary, PrMutation, PrRequest} from '../../src/shared/postrail'
import {Sidebar} from '../../src/renderer/postrail/Sidebar'
import {EnvironmentManagerButton} from '../../src/renderer/postrail/EnvironmentDialog'

HTMLDialogElement.prototype.showModal ??= function () { this.open = true }
HTMLDialogElement.prototype.close ??= function () { this.open = false }

const request: PrRequest = {id:'r', name:'장비 조회', groupId:'g', method:'POST', url:'${deviceUrl}/sensor',
  headers:{Accept:'application/json'}, body:'{"sample":"${index}"}', useAuth:true, timeoutMs:65000, favorite:true, nextIndex:'87'}
const environment: PrEnv = {id:'dev', name:'개발', variables:{deviceUrl:'https://dev.test'}, apiOrigin:'https://dev.test',
  loginUrl:'', loginHeaders:{}, loginBody:'', tokenPath:'data.token', tokenHeader:'Authorization', tokenPrefix:'Bearer '}
const library: PrLibrary = {groups:[{id:'g',name:'장비'},{id:'h',name:'기록'}], requests:[request], environments:[environment], environmentId:'dev'}
const click = (name: string) => fireEvent.click(screen.getByRole('button', {name}))
const menuItem = (name:string) => fireEvent.click(screen.getByRole('menuitem', {name}))
const change = (name:string, value:string) => fireEvent.change(screen.getByLabelText(name), {target:{value}})
const controller = () => ({library, reloadLibrary:vi.fn<()=>Promise<PrLibrary>>().mockResolvedValue(library), mutate:vi.fn<(change:PrMutation)=>Promise<PrLibrary|null>>().mockResolvedValue(library),
  logout:vi.fn().mockResolvedValue(undefined)})

it('copies a saved snapshot to the focused group after the source changes, without touching the system clipboard', async () => {
  const postrail=controller(), onSelect=vi.fn()
  const {rerender}=render(<Sidebar postrail={postrail} selectedId="r" onSelect={onSelect}/>)
  fireEvent.keyDown(screen.getByRole('button',{name:'POST 장비 조회'}),{ctrlKey:true,key:'c'})
  const other={...request,id:'second',name:'장비 조회 복사본',groupId:'h'}
  const updated={...library, requests:[{...request,method:'GET' as const,body:'',favorite:false},other]}
  rerender(<Sidebar postrail={{...postrail,library:updated}} selectedId="r" onSelect={onSelect}/>)
  click('장비 조회 요청 메뉴')
  await act(async () => menuItem('복제'))
  expect(postrail.mutate).toHaveBeenCalledWith({type:'request.duplicate',id:'r',groupId:'g'})
  const copy={...request,id:'copy',name:'장비 조회 복사본 2',groupId:'h',favorite:false,nextIndex:'1'}
  postrail.mutate.mockResolvedValue({...updated,requests:[...updated.requests,copy]})
  fireEvent.keyDown(screen.getByRole('button',{name:'기록'}),{ctrlKey:true,key:'v'})
  expect(postrail.mutate).toHaveBeenLastCalledWith({type:'request.save',copyFilesFrom:'r',request:{...copy,id:''}})
  await waitFor(()=>expect(onSelect).toHaveBeenCalledWith('copy'))
})

it('creates a GET in the selected group and selects it only after storage succeeds', async () => {
  const postrail=controller(), onSelect=vi.fn()
  render(<Sidebar postrail={postrail} selectedId="r" onSelect={onSelect}/>)
  click('추가 메뉴'); menuItem('요청 추가')
  expect(screen.getByLabelText('그룹')).toHaveValue('g')
  change('요청 이름','상태'); change('URL','http://localhost/site/:id?q=${deviceUrl}')
  postrail.mutate.mockResolvedValueOnce(null)
  click('저장')
  await waitFor(()=>expect(screen.getByRole('button',{name:'저장'})).toBeEnabled())
  expect(onSelect).not.toHaveBeenCalled()
  postrail.mutate.mockResolvedValueOnce({...library, requests:[request,{...request,id:'new',name:'상태'}]})
  click('저장')
  expect(postrail.mutate).toHaveBeenLastCalledWith({type:'request.save',request:expect.objectContaining({
    id:'',groupId:'g',method:'GET',authMode:'inherit',url:'http://localhost/site/:id?q=${deviceUrl}',name:'상태',nextIndex:'1',favorite:false,pathValues:{id:''},
    queryRows:[{enabled:true,raw:'q=${deviceUrl}',name:'q',value:'${deviceUrl}',encodeVariables:true}]})})
  await waitFor(()=>expect(onSelect).toHaveBeenCalledWith('new'))
})

it('keeps a group when its delete confirmation is dismissed and toggles the saved favorite', async () => {
  const postrail=controller()
  render(<Sidebar postrail={postrail} selectedId={null} onSelect={vi.fn()}/>)
  click('장비 그룹 메뉴'); menuItem('수정'); click('그룹 삭제')
  fireEvent.keyDown(screen.getByRole('dialog'),{key:'Escape'})
  expect(postrail.mutate).not.toHaveBeenCalled()
  click('장비 조회 즐겨찾기')
  await waitFor(()=>expect(postrail.mutate).toHaveBeenCalledWith({type:'request.favorite',id:'r',favorite:false}))
})

it('edits password as an ordinary variable, retaining validation for index and duplicate names', async () => {
  const postrail=controller()
  render(<EnvironmentManagerButton postrail={postrail}/>)
  click('환경 관리')
  expect(screen.getByText('변수 값은 이 PC에 평문으로 저장됩니다.')).toBeVisible()
  const firstValue=screen.getByLabelText('변수 값')
  expect(firstValue.compareDocumentPosition(screen.getByRole('button',{name:'변수 추가'})) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  click('변수 추가')
  const name=screen.getAllByLabelText('변수 이름').at(-1)!
  expect(name).toHaveFocus()
  for (const invalid of ['index','deviceUrl']) {
    fireEvent.change(name,{target:{value:invalid}})
    click('저장')
    expect(name).toHaveAttribute('aria-invalid','true')
    expect(postrail.mutate).not.toHaveBeenCalled()
  }
  fireEvent.change(name,{target:{value:'password'}})
  fireEvent.change(screen.getAllByLabelText('변수 값')[1],{target:{value:'test-password'}})
  click('로그인 설정')
  expect(screen.queryByLabelText('비밀번호')).toBeNull()
  expect(screen.queryByLabelText('이 PC에 저장')).toBeNull()
  change('로그인 본문 1행 키','password')
  change('로그인 본문 1행 값','${password}')
  await act(async()=>click('저장'))
  const command=postrail.mutate.mock.lastCall?.[0]
  expect(command).toEqual({type:'env.batch',saves:[{environment:{...environment,
    variables:{deviceUrl:'https://dev.test',password:'test-password'},loginBody:expect.any(String)}}],deletedIds:[]})
  if (command?.type==='env.batch') expect(JSON.parse(command.saves[0].environment.loginBody)).toEqual({password:'${password}'})
})

it('verifies TLS and inherits login for new environments and preserves saved TLS exceptions', async () => {
  const postrail=controller()
  const empty={...library,environments:[],environmentId:null}
  const view=render(<EnvironmentManagerButton postrail={{...postrail,library:empty}}/>)
  click('환경 관리')
  expect(screen.getByLabelText('환경 이름')).toHaveFocus()
  const policy=()=>screen.getByRole('switch',{name:'SSL 인증서 검증 건너뛰기'})
  expect(policy()).not.toBeChecked()
  expect(policy()).toHaveAccessibleDescription('켜면 이 환경에서 HTTPS 서버의 신원을 확인하지 않습니다.')
  click('로그인 설정')
  const login=screen.getByRole('switch',{name:'환경 로그인 사용'})
  expect(login).toBeChecked()
  expect(screen.getByRole('switch',{name:'다른 API 서버 사용'})).not.toBeChecked()
  fireEvent.click(login)
  change('환경 이름','QA')
  await act(async()=>click('저장'))
  expect(postrail.mutate).toHaveBeenCalledWith({type:'env.batch',saves:[{environment:expect.objectContaining({
    id:'',name:'QA',skipCertificateVerification:false,defaultUseAuth:false,apiOrigin:'',loginUrl:''})}],deletedIds:[]})
  const saved={...library,environments:[{...environment,skipCertificateVerification:true}]}
  postrail.reloadLibrary.mockResolvedValue(saved)
  view.rerender(<EnvironmentManagerButton postrail={{...postrail,library:saved}}/>)
  click('환경 관리')
  expect(policy()).toBeChecked()
})

it('shows a pending password migration only in the affected environment and preserves it on unrelated edits', async () => {
  const postrail=controller()
  const qa={...environment,id:'qa',name:'QA',passwordMigrationPending:true,loginBody:'{"pwd":"${password}"}'}
  const data={...library,environments:[environment,qa]}
  postrail.reloadLibrary.mockResolvedValue(data)
  render(<EnvironmentManagerButton postrail={{...postrail,library:data}}/>)
  click('환경 관리')
  await screen.findByRole('button',{name:'QA'})
  expect(screen.queryByText(/비밀번호 이관/)).toBeNull()
  click('QA')
  expect(screen.getByText(/비밀번호 이관/)).toBeVisible()
  change('환경 이름','QA 2')
  await act(async()=>click('저장'))
  expect(postrail.mutate).toHaveBeenCalledWith({type:'env.batch',saves:[{environment:{...qa,name:'QA 2'}}],deletedIds:[]})
})

async function openPendingEnvironment(env:PrEnv) {
  const postrail=controller()
  const data={...library,environments:[{...env,passwordMigrationPending:true}]}
  postrail.reloadLibrary.mockResolvedValue(data)
  render(<EnvironmentManagerButton postrail={{...postrail,library:data}}/>)
  click('환경 관리')
  await screen.findByText(/비밀번호 이관/)
  return postrail
}

it('validates login references when deleting a visible pending password and sends its original value on save', async () => {
  const env={...environment,variables:{...environment.variables,password:'previous'},
    loginBody:'{"credentials":{"pass":"${password}"}}',loginHeaders:{'X-Login':'${password}'}}
  const postrail=await openPendingEnvironment(env)
  click('password 변수 삭제')
  await act(async()=>click('저장'))
  expect(postrail.mutate).not.toHaveBeenCalled()
  expect(screen.getByLabelText('로그인 본문 (JSON)')).toHaveAccessibleDescription(/등록되지 않은/)
  expect(screen.getByLabelText('로그인 헤더 1행 값')).toHaveAccessibleDescription(/등록되지 않은/)
  change('로그인 본문 (JSON)','')
  click('로그인 헤더 1행 삭제')
  await act(async()=>click('저장'))
  expect(postrail.mutate).toHaveBeenCalledWith({type:'env.batch',deletedIds:[],saves:[{pendingPasswordBeforeEdit:'previous',
    environment:{...env,passwordMigrationPending:true,variables:environment.variables,loginBody:'',loginHeaders:{}}}]})
})

it.each([[null,''],['','replacement']] as const)('distinguishes an absent pending password from an empty string when changing it', async (before,after) => {
  const vars={...environment.variables}
  if (before!==null) vars.password=before
  const postrail=await openPendingEnvironment({...environment,variables:vars})
  if (before===null) {
    click('변수 추가')
    fireEvent.change(screen.getAllByLabelText('변수 이름').at(-1)!,{target:{value:'password'}})
  }
  fireEvent.change(screen.getAllByLabelText('변수 값').at(-1)!,{target:{value:after}})
  await act(async()=>click('저장'))
  expect(postrail.mutate).toHaveBeenCalledWith({type:'env.batch',saves:[{pendingPasswordBeforeEdit:before,
    environment:{...environment,passwordMigrationPending:true,variables:{...environment.variables,password:after}}}],deletedIds:[]})
})

it('rechecks locked passwords on either entry to the manager and keeps open drafts across library refreshes', async () => {
  const postrail=controller()
  const locked={...environment,passwordMigrationPending:true}
  const before={...library,environments:[locked]}
  const after={...library,environments:[{...environment,variables:{...environment.variables,password:'migrated'}}]}
  postrail.reloadLibrary.mockResolvedValueOnce(before).mockResolvedValueOnce(after)
  const view=render(<EnvironmentManagerButton postrail={{...postrail,library:before}}/>)
  click('환경 관리')
  await screen.findByText(/비밀번호 이관/)
  change('환경 이름','편집 중')
  view.rerender(<EnvironmentManagerButton postrail={{...postrail,library:after}}/>)
  expect(screen.getByLabelText('환경 이름')).toHaveValue('편집 중')
  click('닫기')
  click('폐기')
  view.rerender(<EnvironmentManagerButton open postrail={{...postrail,library:before}}/>)
  await screen.findByLabelText('로그인 URL')
  click('변수')
  expect(screen.queryByText(/비밀번호 이관/)).toBeNull()
  expect(screen.getByDisplayValue('password')).toBeVisible()
  expect(screen.getByDisplayValue('migrated')).toBeVisible()
  expect(postrail.reloadLibrary).toHaveBeenCalledTimes(2)
})

it('keeps the pending environment available if refreshing its library fails', async () => {
  const postrail=controller()
  postrail.reloadLibrary.mockRejectedValueOnce(Error('read failed'))
  const data={...library,environments:[{...environment,passwordMigrationPending:true}]}
  render(<EnvironmentManagerButton postrail={{...postrail,library:data}}/>)
  click('환경 관리')
  expect(await screen.findByRole('alert')).toHaveTextContent(/읽/)
  expect(screen.getByText(/비밀번호 이관/)).toBeVisible()
  expect(screen.getByLabelText('환경 이름')).toHaveValue('개발')
})

it('commits sidebar edits, moves requests to 미분류 on group deletion and removes only the confirmed environment', async () => {
  const directory=mkdtempSync(join(tmpdir(),'postrail-library-ui-'))
  const vault={isEncryptionAvailable:()=>false,encryptString:()=>{throw Error()},decryptString:()=>{throw Error()}}
  const store=new PostRailStore(directory,vault)
  const submit=async (name='저장')=>{click(name); await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull())}
  function Workspace() {
    const [data,setData]=useState(()=>store.read())
    const [selectedId,onSelect]=useState<string|null>(null)
    const postrail={logout:async()=>{},library:data,reloadLibrary:async()=>store.read(),mutate:async(cmd:PrMutation)=>{
      const committed=store.mutate(cmd)
      setData(committed)
      return committed
    }}
    return <><Sidebar postrail={postrail} selectedId={selectedId} onSelect={onSelect}/><EnvironmentManagerButton postrail={postrail}/></>
  }
  try {
    render(<Workspace/>)
    click('추가 메뉴'); menuItem('그룹 추가'); change('그룹 이름','테스트 그룹'); await submit()
    click('테스트 그룹 그룹 메뉴'); menuItem('요청 추가')
    change('요청 이름','상태 조회'); change('URL','https://example.test/health'); await submit()
    click('상태 조회 즐겨찾기')
    await waitFor(()=>expect(screen.getByRole('button',{name:'상태 조회 즐겨찾기'})).toHaveAttribute('aria-pressed','true'))
    click('상태 조회 요청 메뉴'); menuItem('수정'); change('요청 이름','상태 확인'); await submit()
    click('테스트 그룹 그룹 메뉴'); menuItem('삭제'); await submit('삭제')
    expect(screen.getByRole('button',{name:'미분류'})).toBeVisible()
    expect(store.read().requests[0]).toMatchObject({groupId:null,name:'상태 확인',favorite:true})
    click('환경 관리'); change('환경 이름','개발'); await submit()
    click('환경 관리'); click('환경 삭제'); click('취소')
    expect(store.read().environments.map(env=>env.name)).toEqual(['개발'])
    click('환경 삭제'); click('삭제')
    expect(store.read().environments).toHaveLength(1)
    await submit()
    expect(store.read().environments).toHaveLength(0)
    expect(screen.getByRole('button',{name:'상태 확인 즐겨찾기'})).toHaveAttribute('aria-pressed','true')
  } finally {
    store.close()
    rmSync(directory,{recursive:true,force:true})
  }
})

it('retains two environment drafts during selection and failed saves, and confirms discard by name', async () => {
  const postrail=controller()
  const qa={...environment,id:'qa',name:'QA'}
  render(<EnvironmentManagerButton postrail={{...postrail,library:{...library,environments:[environment,qa]}}}/>)
  click('환경 관리')
  change('환경 이름','개발 2')
  click('QA')
  change('환경 이름','QA 2')
  click('개발 2')
  expect(screen.getByLabelText('환경 이름')).toHaveValue('개발 2')
  expect(postrail.mutate).not.toHaveBeenCalled()
  postrail.mutate.mockResolvedValueOnce(null)
  click('저장')
  await waitFor(()=>expect(screen.getByRole('alert')).toBeVisible())
  expect(postrail.mutate).toHaveBeenCalledWith({type:'env.batch',saves:[
    {environment:{...environment,name:'개발 2'}},{environment:{...qa,name:'QA 2'}}],deletedIds:[]})
  click('닫기')
  expect(screen.getByRole('dialog')).toHaveTextContent('개발 2')
  expect(screen.getByRole('dialog')).toHaveTextContent('QA 2')
  click('계속 편집')
  expect(screen.getByLabelText('환경 이름')).toHaveValue('개발 2')
})

it('shows login configuration errors at the field, preserves an explicitly empty prefix and trailing spaces', async () => {
  const postrail=controller()
  render(<EnvironmentManagerButton postrail={postrail}/>)
  click('환경 관리'); click('로그인 설정')
  click('로그인 본문 JSON 원문')
  change('로그인 본문 (JSON)','{')
  click('저장')
  expect(screen.getByLabelText('로그인 본문 (JSON)')).toHaveAttribute('aria-invalid','true')
  expect(screen.getByRole('alert')).toHaveTextContent('JSON 객체')
  change('로그인 본문 (JSON)','{"team":"${missing}"}')
  expect(screen.getByRole('alert')).toHaveTextContent('등록되지 않은')
  change('로그인 본문 (JSON)','{"team":"${deviceUrl}"}')
  fireEvent.click(screen.getByText('고급 헤더 설정'))
  change('토큰 접두어','')
  postrail.mutate.mockResolvedValueOnce(null)
  click('저장')
  await waitFor(()=>expect(postrail.mutate).toHaveBeenCalledWith(expect.objectContaining({
    saves:[{environment:expect.objectContaining({tokenPrefix:''})}]})))
  change('토큰 접두어','Team  ')
  click('저장')
  await waitFor(()=>expect(postrail.mutate).toHaveBeenCalledWith(expect.objectContaining({
    saves:[{environment:expect.objectContaining({tokenPrefix:'Team  '})}]})))
})

function openLogin(env:PrEnv) {
  const postrail=controller()
  render(<EnvironmentManagerButton postrail={{...postrail,library:{...library,environments:[env]}}}/>)
  click('환경 관리')
  click('로그인 설정')
  return postrail
}

it('keeps strings and empty values when editing login rows in either view; skips untouched rows', async () => {
  const postrail=openLogin({...environment,loginHeaders:{'X-Site':'${deviceUrl}'}})
  expect(screen.getByLabelText('로그인 헤더 1행 키')).toHaveValue('X-Site')
  change('로그인 본문 1행 키','code')
  change('로그인 본문 1행 값','001')
  click('로그인 본문 추가')
  expect(screen.getByLabelText('로그인 본문 2행 키')).toHaveFocus()
  change('로그인 본문 2행 키','empty')
  click('로그인 본문 추가')
  click('로그인 본문 JSON 원문')
  const body=screen.getByLabelText<HTMLTextAreaElement>('로그인 본문 (JSON)')
  expect(JSON.parse(body.value)).toEqual({code:'001',empty:''})
  change('로그인 본문 (JSON)','{"code":"001","empty":"","path":"C:\\\\temp"}')
  click('로그인 본문 표')
  expect(screen.getByLabelText('로그인 본문 3행 값')).toHaveValue('C:\\temp')
  click('로그인 헤더 추가')
  change('로그인 헤더 2행 키','X-Remove')
  click('로그인 헤더 1행 삭제')
  click('로그인 헤더 JSON 원문')
  const headers=screen.getByLabelText<HTMLTextAreaElement>('로그인 헤더 (JSON)')
  expect(JSON.parse(headers.value)).toEqual({'X-Remove':''})
  change('로그인 헤더 (JSON)','{"X-Empty": "", "X-Code": "001"}')
  click('로그인 헤더 표')
  expect(screen.getByLabelText('로그인 헤더 2행 값')).toHaveValue('001')
  click('로그인 헤더 추가')
  await act(async()=>click('저장'))
  const cmd=postrail.mutate.mock.lastCall?.[0]
  expect(cmd).toMatchObject({type:'env.batch',saves:[{environment:{loginHeaders:{'X-Empty':'','X-Code':'001'}}}]})
  if (cmd?.type==='env.batch') expect(JSON.parse(cmd.saves[0].environment.loginBody)).toEqual({code:'001',empty:'',path:'C:\\temp'})
})

it('locates missing, duplicate and invalid login entries at their table cells', async () => {
  const postrail=openLogin({...environment,variables:{tenant:'team',bad:'header\nvalue'}})
  change('로그인 본문 1행 값','${unknown}')
  click('저장')
  const bodyKey=screen.getByLabelText('로그인 본문 1행 키')
  expect(bodyKey).toHaveAccessibleDescription(/키/)
  change('로그인 본문 1행 키','tenant')
  expect(screen.getByLabelText('로그인 본문 1행 값')).toHaveAccessibleDescription(/변수/)
  change('로그인 본문 1행 값','${tenant}')
  click('로그인 본문 추가')
  change('로그인 본문 2행 키','tenant')
  expect(screen.getByLabelText('로그인 본문 2행 키')).toHaveAccessibleDescription(/같은|중복/)
  click('로그인 본문 2행 삭제')
  change('로그인 헤더 1행 키','X-Site')
  change('로그인 헤더 1행 값','${tenant}')
  click('로그인 헤더 추가')
  change('로그인 헤더 2행 키','x-site')
  expect(screen.getByLabelText('로그인 헤더 2행 키')).toHaveAccessibleDescription(/같은|중복/)
  change('로그인 헤더 2행 키','Bad Header')
  expect(screen.getByLabelText('로그인 헤더 2행 키')).toHaveAccessibleDescription(/헤더/)
  change('로그인 헤더 2행 키','X-Other')
  change('로그인 헤더 2행 값','${bad}')
  expect(screen.getByLabelText('로그인 헤더 2행 값')).toHaveAccessibleDescription(/헤더|제어/)
  click('저장')
  expect(postrail.mutate).not.toHaveBeenCalled()
  change('로그인 헤더 2행 값','')
  await act(async()=>click('저장'))
  expect(postrail.mutate).toHaveBeenCalledWith(expect.objectContaining({saves:[{environment:expect.objectContaining({
    loginHeaders:{'X-Site':'${tenant}','X-Other':''}})}]}))
})

it('keeps line breaks in string keys and values when a JSON body opens as rows', async () => {
  const raw=String.raw`{"line\nkey":"a\nb"}`
  const postrail=openLogin({...environment,loginBody:raw})
  expect(screen.getByLabelText('로그인 본문 1행 키')).toHaveValue('line\nkey')
  expect(screen.getByLabelText('로그인 본문 1행 값')).toHaveValue('a\nb')
  change('로그인 본문 1행 값','c\nd')
  await act(async()=>click('저장'))
  const cmd=postrail.mutate.mock.lastCall?.[0]
  expect(cmd?.type).toBe('env.batch')
  if (cmd?.type==='env.batch') expect(JSON.parse(cmd.saves[0].environment.loginBody)).toEqual({'line\nkey':'c\nd'})
})

it('opens typed login bodies in raw mode and keeps their exact numbers when another field changes', async () => {
  const raw='{"large":900719925474099312345,"data":[true,null,{"name":"${deviceUrl}"}]}'
  const postrail=openLogin({...environment,loginBody:raw})
  const source=screen.getByLabelText('로그인 본문 (JSON)')
  expect(source).toHaveValue(raw)
  const table=screen.getByRole('button',{name:'로그인 본문 표'})
  expect(table).toBeDisabled()
  expect(table).toHaveAccessibleDescription(/문자열/)
  change('로그인 헤더 1행 키','X-Empty')
  await act(async()=>click('저장'))
  expect(postrail.mutate).toHaveBeenCalledWith(expect.objectContaining({saves:[{environment:expect.objectContaining({
    loginBody:raw,loginHeaders:{'X-Empty':''}})}]}))
})

it.each(['','{  }'])('retains the original empty body form %j across row and raw view switches', async raw => {
  const postrail=openLogin({...environment,loginBody:raw})
  change('로그인 본문 1행 키','temporary')
  click('로그인 본문 JSON 원문')
  click('로그인 본문 표')
  click('로그인 본문 1행 삭제')
  click('로그인 본문 추가')
  click('로그인 본문 JSON 원문')
  expect(screen.getByLabelText('로그인 본문 (JSON)')).toHaveValue(raw)
  click('로그인 본문 표')
  change('환경 이름','개발 2')
  await act(async()=>click('저장'))
  expect(postrail.mutate).toHaveBeenCalledWith(expect.objectContaining({saves:[{environment:expect.objectContaining({loginBody:raw})}]}))
})

it('retains invalid raw input and rejects duplicate JSON keys before they can be collapsed', () => {
  const postrail=openLogin(environment)
  click('로그인 본문 JSON 원문')
  const duplicate=String.raw`{"code":123,"co\u0064e":"001"}`
  change('로그인 본문 (JSON)',duplicate)
  click('저장')
  expect(screen.getByLabelText('로그인 본문 (JSON)')).toHaveAccessibleDescription(/같은|중복/)
  expect(screen.getByLabelText('로그인 본문 (JSON)')).toHaveValue(duplicate)
  expect(screen.getByRole('button',{name:'로그인 본문 표'})).toBeDisabled()
  change('로그인 본문 (JSON)','{"nested":[{"code":1,"code":2}]}')
  expect(screen.getByLabelText('로그인 본문 (JSON)')).toHaveAccessibleDescription(/같은|중복/)
  change('로그인 본문 (JSON)','{"code":"001"}')
  click('로그인 본문 표')
  expect(screen.getByLabelText('로그인 본문 1행 값')).toHaveValue('001')
  click('로그인 헤더 JSON 원문')
  change('로그인 헤더 (JSON)','{"X-Test":"a","x-test":"b"}')
  expect(screen.getByLabelText('로그인 헤더 (JSON)')).toHaveAccessibleDescription(/같은|중복/)
  change('로그인 헤더 (JSON)','{"X-Test":2}')
  expect(screen.getByLabelText('로그인 헤더 (JSON)')).toHaveAccessibleDescription(/문자열/)
  change('로그인 헤더 (JSON)','\u00a0{"X-Test":"v"}')
  expect(screen.getByLabelText('로그인 헤더 (JSON)')).toHaveAccessibleDescription(/JSON 객체/)
  change('로그인 헤더 (JSON)','{"":"v"}')
  expect(screen.getByLabelText('로그인 헤더 (JSON)')).toHaveAccessibleDescription(/키|이름/)
  click('저장')
  expect(postrail.mutate).not.toHaveBeenCalled()
})

it('restores the automatic login origin with the resolved port and keeps an independent explicit template in the draft', async () => {
  const env={...environment,variables:{LOGIN:'https://qa.test:8450',API:'https://qa.test:8450'},
    loginUrl:'${LOGIN}/auth/login',apiOrigin:'${API}'}
  const postrail=openLogin(env)
  const useOther=screen.getByRole('switch',{name:'다른 API 서버 사용'})
  expect(useOther).toBeChecked()
  expect(screen.getByLabelText('토큰을 보낼 서버')).toHaveValue('${API}')
  fireEvent.click(useOther)
  expect(screen.getByLabelText('토큰을 보낼 서버')).toHaveTextContent('https://qa.test:8450')
  fireEvent.click(useOther)
  expect(screen.getByLabelText('토큰을 보낼 서버')).toHaveValue('${API}')
  change('토큰을 보낼 서버','')
  click('저장')
  expect(screen.getByLabelText('토큰을 보낼 서버')).toHaveAttribute('aria-invalid','true')
  expect(postrail.mutate).not.toHaveBeenCalled()
  fireEvent.click(useOther)
  await act(async()=>click('저장'))
  expect(postrail.mutate).toHaveBeenCalledWith({type:'env.batch',saves:[{environment:{...env,apiOrigin:''}}],deletedIds:[]})
})

it('can close after viewing raw text and discards edited body, header and policy drafts across environments', () => {
  const postrail=controller()
  const qa={...environment,id:'qa',name:'QA'}
  render(<EnvironmentManagerButton postrail={{...postrail,library:{...library,environments:[environment,qa]}}}/>)
  click('환경 관리')
  click('로그인 설정')
  click('로그인 본문 JSON 원문')
  click('닫기')
  expect(screen.queryByRole('dialog')).toBeNull()
  click('환경 관리')
  click('로그인 설정')
  change('로그인 본문 1행 키','dev-only')
  click('QA')
  click('로그인 헤더 JSON 원문')
  change('로그인 헤더 (JSON)','{"X-Group":"QA"}')
  fireEvent.click(screen.getByRole('switch',{name:'SSL 인증서 검증 건너뛰기'}))
  click('개발')
  expect(screen.getByLabelText('로그인 본문 1행 키')).toHaveValue('dev-only')
  expect(screen.getByRole('switch',{name:'SSL 인증서 검증 건너뛰기'})).not.toBeChecked()
  click('QA')
  expect(screen.getByLabelText('로그인 헤더 (JSON)')).toHaveValue('{"X-Group":"QA"}')
  click('닫기')
  click('폐기')
  expect(postrail.mutate).not.toHaveBeenCalled()
  click('환경 관리')
  click('로그인 설정')
  expect(screen.getByLabelText('로그인 본문 1행 키')).toHaveValue('')
})

it('discards a token immediately for the edited environment only, independently of definition drafts', async () => {
  const postrail=controller()
  const qa={...environment,id:'qa',name:'QA'}
  const data={...library,environments:[environment,qa]}
  const state={phase:'completed' as const,environmentName:'',environmentId:'',requestName:'',requestId:'',runId:'',total:'1',
    completed:'1',failed:'0',uncertain:'0',message:'',authenticatedEnvironmentIds:['dev','qa']}
  const view=render(<EnvironmentManagerButton postrail={{...postrail,library:data,run:state}}/>)
  click('환경 관리'); click('QA'); click('로그인 설정'); change('환경 이름','QA draft')
  click('저장된 토큰 비우기')
  expect(screen.getByRole('dialog')).toHaveTextContent('현재 회차 후 중지')
  click('취소')
  expect(postrail.logout).not.toHaveBeenCalled()
  click('저장된 토큰 비우기'); click('비우기')
  await waitFor(()=>expect(postrail.logout).toHaveBeenCalledWith('qa'))
  view.rerender(<EnvironmentManagerButton postrail={{...postrail,library:data,run:{...state,authenticatedEnvironmentIds:['dev']}}}/>)
  await waitFor(()=>expect(screen.queryByRole('button',{name:'저장된 토큰 비우기'})).toBeNull())
  click('개발')
  expect(screen.getByRole('button',{name:'저장된 토큰 비우기'})).toBeVisible()
  click('닫기');click('폐기')
  expect(postrail.mutate).not.toHaveBeenCalled()
})

it('updates saved path and query parameters when the URL changes in the request menu', async () => {
  const saved:PrRequest={...request,url:'https://example.test/:same/:removed?one=1',
    pathValues:{same:'kept',removed:'gone'},queryRows:[{enabled:true,name:'one',value:'1'},{enabled:false,name:'off',value:'two'}]}
  const postrail={...controller(),library:{...library,requests:[saved]}}
  render(<Sidebar postrail={postrail} selectedId={saved.id} onSelect={vi.fn()}/>)
  click('장비 조회 요청 메뉴'); menuItem('수정')
  change('URL','https://example.test/:same/:new/:constructor?other=2')
  await act(async ()=>click('저장'))
  expect(postrail.mutate).toHaveBeenCalledWith({type:'request.metadata',id:saved.id,address:{
    url:'https://example.test/:same/:new/:constructor?other=2',pathValues:{same:'kept',new:'',constructor:''},
    queryRows:[{enabled:true,name:'other',value:'2',raw:'other=2'},{enabled:false,name:'off',value:'two'}]}})
})

it('shows unknown URL references next to the metadata field and retains the literal template', () => {
  render(<Sidebar postrail={controller()} selectedId="r" onSelect={vi.fn()}/>)
  click('장비 조회 요청 메뉴'); menuItem('수정')
  change('URL','${OTHER}/read')
  const input=screen.getByRole('textbox',{name:'URL'})
  expect(input).toHaveValue('${OTHER}/read')
  expect(input).toHaveAccessibleDescription(/OTHER/)
  expect(screen.getByText('${OTHER}',{selector:'.pr-json-variable'})).toBeVisible()
})

it('completes the URL reference at the caret and saves the selected POST method from the add dialog',async()=>{
  const postrail=controller()
  render(<Sidebar postrail={postrail} selectedId="r" onSelect={vi.fn()}/>)
  click('추가 메뉴'); menuItem('요청 추가')
  change('요청 이름','수집')
  const url=screen.getByLabelText('URL') as HTMLInputElement
  fireEvent.change(url,{target:{value:'${dev/list?q=1',selectionStart:5,selectionEnd:5}})
  fireEvent.click(screen.getByRole('option',{name:'deviceUrl'}))
  expect(url).toHaveValue('${deviceUrl}/list?q=1')
  expect(url.selectionStart).toBe('${deviceUrl}'.length)
  fireEvent.change(screen.getByLabelText('HTTP 메서드'),{target:{value:'POST'}})
  await act(async()=>click('저장'))
  expect(postrail.mutate).toHaveBeenCalledWith({type:'request.save',request:expect.objectContaining({
    method:'POST',url:'${deviceUrl}/list?q=1',
  })})
})

it('paints login JSON keys, values and placeholders without rewriting incomplete input',()=>{
  render(<EnvironmentManagerButton postrail={controller()}/>)
  click('환경 관리'); click('로그인 설정')
  for (const label of ['로그인 본문','로그인 헤더']) {
    click(label+' JSON 원문')
    const field=screen.getByLabelText(label+' (JSON)')
    const text='{"url":"${deviceUrl}","attempt":2,'
    fireEvent.change(field,{target:{value:text}})
    expect(field).toHaveValue(text)
    const mirror=field.parentElement!
    expect(mirror.querySelector('.pr-json-key')).toHaveTextContent('"url"')
    expect(mirror.querySelector('.pr-json-number')).toHaveTextContent('2')
    expect(mirror.querySelector('.pr-json-variable')).toHaveTextContent('${deviceUrl}')
  }
})
