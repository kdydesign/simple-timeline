import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import type { DeviceMacroRun } from '../../src/shared/device-rail'
import { device, observation, setup, snapshot } from './devicerail-fixture'

it('shows separate observations, stale times and unconfigured services and opens favorites without running a command', async () => {
  const { open, api, ssh } = setup()
  const home = within(screen.getByRole('region', { name: 'DeviceRail 즐겨찾기' }))
  const list = within(await screen.findByRole('table', { name: '등록 장비' }))
  expect(home.getByText('SSH 가능')).toBeVisible()
  expect(home.getByRole('button', {name:/정상 0 \/ 비정상 1/})).toBeVisible()
  expect(home.getByText('오래됨')).toBeVisible()
  expect(home.queryByText('대기 장비')).toBeNull()
  fireEvent.click(list.getByRole('button', { name: '대기 장비' }))
  expect(screen.getByRole('heading', { name: '대기 장비' })).toBeVisible()
  expect(within(list.getByRole('row', {name:/대기 장비/})).getByText('서비스 미등록')).toBeVisible()
  fireEvent.click(home.getByRole('button', { name: '검증 API SSH 열기' }))
  expect(ssh).toHaveBeenCalledExactlyOnceWith(device)
  expect(open).not.toHaveBeenCalled()
  fireEvent.click(home.getByRole('button', { name: '검증 API' }))
  expect(open).toHaveBeenCalledOnce()
  expect(screen.getByRole('heading', { name: '검증 API' })).toBeVisible()
  expect(screen.getByText('HTTP 503')).toBeVisible()
  expect(api.runMacro).not.toHaveBeenCalled()
})

it('shows at most five favorite servers in saved order and promotes the next one after removal', async () => {
  const value = snapshot()
  for (const name of ['서버 2', '서버 3', '서버 4', '서버 5', '서버 6']) {
    value.devices.push({ ...device, id: name, name })
  }
  const { changed, open } = setup(value)
  const home = within(screen.getByRole('region', { name: 'DeviceRail 즐겨찾기' }))
  const favorites = within(await home.findByRole('list'))
  const names = () => favorites.getAllByRole('listitem').map(row => row.querySelector('button')?.textContent)
  expect(names()).toEqual(['검증 API', '서버 2', '서버 3', '서버 4', '서버 5'])
  value.devices = value.devices.map(item => item.id === device.id ? { ...item, favorite: false } : item)
  changed()
  await waitFor(() => expect(names()).toEqual(['서버 2', '서버 3', '서버 4', '서버 5', '서버 6']))
  value.devices = []
  changed()
  await waitFor(() => expect(home.queryByRole('list')).toBeNull())
  expect(home.getByText(/서버 이름 왼쪽의 별/)).toBeVisible()
  const openLink = home.getByRole('button', { name: 'DeviceRail 열기' })
  expect(openLink.querySelector('svg.lucide-chevron-right')).toHaveAttribute('aria-hidden', 'true')
  fireEvent.click(openLink)
  expect(open).toHaveBeenCalledOnce()
})

it('only requests the selected macro preview on click, and prompts for credentials only during login', async () => {
  const { api } = setup()
  fireEvent.click(await screen.findByRole('button', { name: /작업 경로 실행$/ }))
  expect(api.runMacro).toHaveBeenCalledWith('qa', 'info')
  expect(screen.queryByLabelText('비밀번호')).toBeNull()
})

it('shows a favorite save error in Home with the last saved server still visible', async () => {
  const { api } = setup()
  const table = within(await screen.findByRole('table', {name: '등록 장비'}))
  api.setFavorite.mockRejectedValueOnce(new Error('즐겨찾기를 저장할 수 없습니다.'))
  fireEvent.click(table.getByRole('button', {name: device.name + ' 즐겨찾기 해제'}))
  const home = within(screen.getByRole('region', {name: 'DeviceRail 즐겨찾기'}))
  expect(await home.findByRole('alert')).toHaveTextContent('즐겨찾기를 저장할 수 없습니다.')
  expect(home.getByRole('button', {name: device.name})).toBeVisible()
})

it('returns keyboard focus to the surviving server or the register button after a row is deleted', async () => {
  const user = userEvent.setup()
  setup()
  const page = within(screen.getByRole('main', { name: 'DeviceRail' }))
  for (const name of [device.name, '대기 장비']) {
    const table = within(await page.findByRole('table', { name: '등록 장비' }))
    await user.click(table.getByRole('button', { name: name + ' 삭제' }))
    await user.click(within(screen.getByRole('dialog', { name: '장비 삭제' })).getByRole('button', { name: '삭제' }))
    const next = name === device.name ? '대기 장비' : '장비 등록'
    await waitFor(() => expect(page.getByRole('button', { name: next })).toHaveFocus())
  }
})

it('removes confirmed devices immediately and keeps focus on the next server or registration after a failed refresh', async () => {
  const user = userEvent.setup()
  const {api} = setup()
  const page = within(screen.getByRole('main', {name:'DeviceRail'}))
  const table = within(await page.findByRole('table', {name:'등록 장비'}))
  for (const [name, next] of [[device.name, '대기 장비'], ['대기 장비', '장비 등록']]) {
    const deleted = table.getByRole('button', {name:name + ' 삭제'})
    await user.click(deleted)
    api.snapshot.mockRejectedValueOnce(new Error('조회 실패'))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', {name:'삭제'}))
    await waitFor(() => expect(deleted).not.toBeInTheDocument())
    await waitFor(() => expect(page.getByRole('button', {name:next})).toHaveFocus())
  }
  expect(page.queryByRole('region', {name:'장비 상세'})).toBeNull()
  expect(page.getByText(/등록한 장비가 없습니다/)).toBeVisible()
})

it.each([false, true])('returns focus to add macro after deletion, including after a failed reload (%s)', async failedReload => {
  const user = userEvent.setup()
  const { api, changed } = setup()
  const detail = within(await screen.findByRole('region', {name: '장비 상세'}))
  const opener = detail.getByRole('button', {name: '작업 경로 삭제'})
  await user.click(opener)
  await user.click(within(screen.getByRole('dialog')).getByRole('button', {name: '취소'}))
  expect(opener).toHaveFocus()
  await user.click(opener)
  if (failedReload) api.snapshot.mockRejectedValueOnce(new Error('조회 실패'))
  await user.click(within(screen.getByRole('dialog', {name: '매크로 삭제'})).getByRole('button', {name: '삭제'}))
  const add = detail.getByRole('button', {name: '매크로 추가'})
  await waitFor(() => expect(add).toHaveFocus())
  if (failedReload) {
    expect(opener).not.toBeInTheDocument()
    changed()
    await waitFor(() => expect(screen.queryByText('조회 실패')).not.toBeInTheDocument())
    expect(add).toHaveFocus()
  }
})

it('preserves saved macro commands on a subsequent rename when the post-save snapshot fails', async () => {
  const {api} = setup()
  const page = within(screen.getByRole('main', {name:'DeviceRail'}))
  fireEvent.click(await page.findByRole('button', {name:'작업 경로 수정'}))
  let dialog = within(screen.getByRole('dialog', {name:'매크로 수정'}))
  fireEvent.change(dialog.getByLabelText('셸 명령'), {target:{value:'date -u'}})
  api.snapshot.mockRejectedValueOnce(new Error('조회 실패'))
  fireEvent.click(dialog.getByRole('button', {name:'저장'}))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  fireEvent.click(page.getByRole('button', {name:'장비 수정'}))
  dialog = within(screen.getByRole('dialog', {name:'장비 수정'}))
  fireEvent.change(dialog.getByLabelText('장비 이름'), {target:{value:'QA-04'}})
  fireEvent.click(dialog.getByRole('button', {name:'저장'}))
  await page.findByRole('heading', {name:'QA-04'})
  fireEvent.click(page.getByRole('button', {name:'작업 경로 수정'}))
  expect(screen.getByLabelText('셸 명령')).toHaveValue('date -u')
})

it('selects the ID assigned by the write when registering a matching endpoint and the next snapshot is unavailable', async () => {
  const value = snapshot()
  const {api} = setup(value)
  const page = within(screen.getByRole('main', {name:'DeviceRail'}))
  await page.findByRole('heading', {name:device.name})
  fireEvent.click(page.getByRole('button', {name:'장비 등록'}))
  const dialog = within(screen.getByRole('dialog', {name:'장비 등록'}))
  fireEvent.change(dialog.getByLabelText('장비 이름'), {target:{value:device.name}})
  fireEvent.change(dialog.getByLabelText('SSH 주소'), {target:{value:device.host}})
  api.snapshot.mockRejectedValueOnce(new Error('조회 실패'))
  fireEvent.click(dialog.getByRole('button', {name:'저장'}))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  const list = within(page.getByRole('table', {name:'등록 장비'}))
  const saved = list.getAllByRole('button', {name:device.name})
  expect(saved).toHaveLength(2)
  const newId = value.devices[2].id
  expect(newId).toBeTruthy()
  expect(saved[1]).toHaveAttribute('data-device-id', newId)
  expect(saved[1]).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(page.getByRole('button', {name:'장비 수정'}))
  fireEvent.change(screen.getByLabelText('장비 이름'), {target:{value:'새 등록 장비'}})
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', {name:'저장'}))
  await page.findByRole('heading', {name:'새 등록 장비'})
  expect(value.devices.map(row => row.id)).toEqual([device.id, 'second', newId])
})

it('registers a TCP service with a separate SSH port and keeps the device dialog open after a failed save', async () => {
  const { api } = setup()
  await screen.findByRole('heading', { name: '검증 API' })
  fireEvent.click(screen.getByRole('button', { name: '장비 등록' }))
  const form = within(screen.getByRole('dialog', { name: '장비 등록' }))
  expect(form.getByRole('switch', { name: 'SSH 이상 알림' })).not.toBeChecked()
  fireEvent.change(form.getByLabelText('장비 이름'), { target: { value: '신규 장비' } })
  fireEvent.change(form.getByLabelText('SSH 주소'), { target: { value: 'new.example' } })
  fireEvent.change(form.getByLabelText('SSH 포트'), { target: { value: '2222' } })
  const user = userEvent.setup()
  await user.click(form.getByRole('button', {name: '서비스 추가'}))
  await user.type(form.getByLabelText('서비스 이름'), 'API')
  await user.click(form.getByRole('combobox', { name: '검사 방식' }))
  await user.click(screen.getByRole('option', { name: 'TCP 포트' }))
  fireEvent.change(form.getByLabelText('제품 포트'), { target: { value: '8443' } })
  api.save.mockRejectedValueOnce(new Error('저장 공간 부족'))
  fireEvent.click(form.getByRole('button', { name: '저장' }))
  expect(await form.findByRole('alert')).toHaveTextContent('저장 공간 부족')
  fireEvent.click(form.getByRole('button', { name: '저장' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(api.save).toHaveBeenLastCalledWith(expect.objectContaining({ host: 'new.example', port: 2222, services: [expect.objectContaining({name:'API', check:{kind:'tcp',port:8443}, alertsEnabled:false})], alertsEnabled: false }))
})

it('saves keyboard changes to device alerts independently of favorites and discards a cancelled edit', async () => {
  const user = userEvent.setup()
  const { api } = setup()
  const edit = await screen.findByRole('button', { name: '장비 수정' })
  await user.click(edit)
  const form = within(screen.getByRole('dialog', { name: '장비 수정' }))
  const alerts = form.getByRole('switch', { name: 'SSH 이상 알림' })
  expect(alerts).not.toBeChecked()
  form.getByLabelText('SSH 포트').focus()
  await user.tab()
  expect(alerts).toHaveFocus()
  await user.keyboard('[Space]')
  expect(alerts).toBeChecked()
  expect(form.getByRole('switch', { name: '즐겨찾기' })).toBeChecked()
  expect(api.save).not.toHaveBeenCalled()
  await user.click(form.getByRole('button', { name: '저장' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(api.save).toHaveBeenCalledWith(expect.objectContaining({ id: 'qa', alertsEnabled: true, favorite: true }))

  await user.click(edit)
  const saved = screen.getByRole('switch', { name: 'SSH 이상 알림' })
  expect(saved).toBeChecked()
  await user.click(saved)
  expect(saved).not.toBeChecked()
  await user.click(screen.getByRole('button', { name: '취소' }))
  await user.click(edit)
  expect(screen.getByRole('switch', { name: 'SSH 이상 알림' })).toBeChecked()
  expect(api.save).toHaveBeenCalledOnce()
})

it('scopes credentials to one pending run and keeps its disabled trigger focusable', async () => {
  const value = snapshot()
  const run: DeviceMacroRun = { id:'r', deviceId:'qa', macroId:'info', deviceName:device.name, host:device.host, port:22,
    macroName:'작업 경로', phase:'login', startedAt:Date.now(), stdout:'', stderr:'', truncated:false }
  value.macroState.qa = { runs: [run] }
  const { api } = setup(value)
  const password = await screen.findByLabelText('비밀번호')
  const trigger=screen.getByRole('button', {name:/작업 경로 실행$/})
  expect(trigger).toHaveAttribute('aria-disabled','true')
  fireEvent.click(trigger)
  expect(api.runMacro).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('SSH 계정'), {target:{value:'operator'}})
  fireEvent.change(password, {target:{value:'local-test-only'}})
  fireEvent.click(screen.getByRole('button', {name:'로그인'}))
  expect(api.login).toHaveBeenCalledWith('qa','r','operator','local-test-only')
})

it('saves macros and favorites independently, preserves the device on cancelled deletion, and removes it on confirmation', async () => {
  const {api} = setup()
  await screen.findByRole('heading', {name:device.name})
  const table = within(screen.getByRole('table', {name:'등록 장비'}))
  fireEvent.click(table.getByRole('button', {name:device.name + ' 즐겨찾기 해제'}))
  const home = within(screen.getByRole('region', {name:'DeviceRail 즐겨찾기'}))
  await waitFor(() => expect(home.queryByRole('button', {name:device.name})).toBeNull())
  fireEvent.click(screen.getByRole('button', {name:'매크로 추가'}))
  let form = within(screen.getByRole('dialog', {name:'매크로 추가'}))
  fireEvent.change(form.getByLabelText('매크로 이름'), {target:{value:'시간 확인'}})
  fireEvent.change(form.getByLabelText('셸 명령'), {target:{value:'date\npwd'}})
  fireEvent.click(form.getByRole('button', {name:'저장'}))
  await screen.findByRole('button', {name:/시간 확인 실행$/})
  fireEvent.click(screen.getByRole('button', {name:'시간 확인 수정'}))
  form = within(screen.getByRole('dialog', {name:'매크로 수정'}))
  fireEvent.change(form.getByLabelText('셸 명령'), {target:{value:'date -u'}})
  fireEvent.click(form.getByRole('button', {name:'저장'}))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(api.save).toHaveBeenLastCalledWith(expect.objectContaining({favorite:false,macros:expect.arrayContaining([expect.objectContaining({commands:'date -u'})])}))
  fireEvent.click(screen.getByRole('button', {name:'시간 확인 삭제'}))
  fireEvent.click(within(screen.getByRole('dialog', {name:'매크로 삭제'})).getByRole('button', {name:'삭제'}))
  await waitFor(() => expect(screen.queryByRole('button', {name:/시간 확인 실행$/})).toBeNull())
  expect(screen.getByRole('button', {name:/작업 경로 실행$/})).toBeEnabled()
  fireEvent.click(screen.getByRole('button', {name:'장비 삭제'}))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', {name:'취소'}))
  expect(api.remove).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', {name:'장비 삭제'}))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', {name:'삭제'}))
  await waitFor(() => expect(screen.queryByRole('heading', {name:device.name})).toBeNull())
  expect(api.remove).toHaveBeenCalledWith('qa')
  expect(api.runMacro).not.toHaveBeenCalled()
})

it('binds changed host-key approval to the pending fingerprint and shows uncertain termination independently of probe success', async () => {
  const value = snapshot()
  const run: DeviceMacroRun = { id:'r', deviceId:'qa', macroId:'info', deviceName:device.name, host:device.host, port:22,
    macroName:'작업 경로', phase:'host-key', previousFingerprint:'previous', fingerprint:'presented', startedAt:Date.now(),
    stdout:'', stderr:'', truncated:false }
  value.macroState.qa = { runs:[run] }
  const {api, changed} = setup(value)
  const trust = await screen.findByRole('form', { name:'호스트 키 확인' })
  expect(within(trust).getByText('호스트 키 변경')).toBeVisible()
  expect(within(trust).getByText('previous')).toBeVisible()
  expect(within(trust).getByText('presented')).toBeVisible()
  expect(screen.queryByLabelText('비밀번호')).toBeNull()
  fireEvent.click(within(trust).getByRole('button', {name:'지문 승인'}))
  expect(api.trust).toHaveBeenCalledWith('qa','r','presented')
  value.macroState.qa = { runs:[{...run, phase:'uncertain', finishedAt:Date.now(), stdout:'일부 출력', stderr:'연결 종료', truncated:true}] }
  changed()
  await waitFor(() => expect(screen.queryByRole('form', {name:'호스트 키 확인'})).toBeNull())
  const history = within(screen.getByRole('region', {name:'매크로 실행 기록'}))
  expect(history.getByText('결과 확인 필요', { selector: 'summary *' })).toBeVisible()
  expect(await screen.findByText('일부 출력')).toBeVisible()
  expect(screen.getByText('출력이 길어 일부만 표시합니다.')).toBeVisible()
  expect(within(screen.getByRole('region', {name:'SSH 검사 결과'})).getByText('가능')).toBeVisible()
  expect(api.runMacro).not.toHaveBeenCalled()
})

it('counts a device with two failures once and includes non-favorites in the Home and table totals', async () => {
  const value = snapshot()
  value.health.qa = { ssh:observation('failed'), service:observation('failed') }
  value.health.second = { ssh:observation('failed'), service:observation('unconfigured') }
  const {changed} = setup(value)
  const home = within(screen.getByRole('region', {name:'DeviceRail 즐겨찾기'}))
  expect(await home.findByText('전체 장비 중 점검 필요 2대')).toBeVisible()
  expect(screen.getByText('등록 장비 2대 · 점검 필요 2대')).toBeVisible()
  value.health.qa = {ssh:observation('ok'), service:observation('unknown', null)}
  value.health.second = {ssh:observation('ok'), service:observation('unconfigured')}
  changed()
  expect(await home.findByText('전체 장비 중 점검 필요 0대')).toBeVisible()
  expect(screen.getByText('등록 장비 2대 · 점검 필요 0대')).toBeVisible()
})

it('routes masked debug input and manual commands to the prompt on their own macro row', async () => {
  const value = snapshot()
  const run: DeviceMacroRun = {id:'run', deviceId:'qa', macroId:'info', macroName:'작업 경로',
    deviceName:device.name, host:device.host, port:22, startedAt:Date.now(), phase:'debug-password',
    inputToken:'password-step', promptOutput:'Debug Password:', stdout:'', stderr:'', truncated:false}
  value.macroState.qa = {runs:[run]}
  const {api, changed} = setup(value)
  const prompt = await screen.findByRole('form', {name:'디버그 비밀번호 대기'})
  expect(prompt.closest('li')).toHaveTextContent('작업 경로')
  const secret = within(prompt).getByLabelText('디버그 비밀번호')
  expect(secret).toHaveAttribute('type', 'password')
  expect(within(prompt).queryByRole('button', {name:'셸 준비 확인'})).toBeNull()
  fireEvent.change(secret, {target:{value:'fixture-secret'}})
  fireEvent.click(within(prompt).getByRole('button', {name:'비밀번호 보내기'}))
  expect(api.macroInput).toHaveBeenCalledWith('qa','run','password-step','password','fixture-secret')
  expect(secret).toHaveValue('')
  value.macroState.qa = {runs:[{...run, phase:'input', inputToken:'review-step', canConfirmReady:true,
    promptOutput:'Select mode>'}]}
  changed()
  const manual = await screen.findByRole('form', {name:'입력 대기'})
  expect(within(manual).getByText('Select mode>')).toBeVisible()
  fireEvent.click(within(manual).getByRole('button', {name:'비밀번호 입력'}))
  const masked = within(manual).getByLabelText('디버그 비밀번호')
  expect(masked).toHaveAttribute('type','password')
  fireEvent.change(masked,{target:{value:'fixture-pin'}})
  fireEvent.click(within(manual).getByRole('button', {name:'비밀번호 보내기'}))
  await waitFor(() => expect(api.macroInput).toHaveBeenCalledWith('qa','run','review-step','password','fixture-pin'))
  await waitFor(() => expect(within(manual).getByRole('button',{name:'일반 명령 입력'})).toBeEnabled())
  fireEvent.click(within(manual).getByRole('button',{name:'일반 명령 입력'}))
  expect(within(manual).getByLabelText('일반 명령 한 줄')).toHaveValue('')
  fireEvent.change(within(manual).getByLabelText('일반 명령 한 줄'), {target:{value:'version'}})
  fireEvent.click(within(manual).getByRole('button', {name:'한 줄 보내기'}))
  expect(api.macroInput).toHaveBeenCalledWith('qa','run','review-step','line','version')
  await waitFor(() => expect(within(manual).getByRole('button', {name:'셸 준비 확인'})).toBeEnabled())
  fireEvent.click(within(manual).getByRole('button', {name:'셸 준비 확인'}))
  expect(api.macroInput).toHaveBeenCalledWith('qa','run','review-step','ready',undefined)
  await waitFor(() => expect(within(manual).getByRole('button', {name:'취소'})).toBeEnabled())
  fireEvent.click(within(manual).getByRole('button', {name:'취소'}))
  expect(api.macroInput).toHaveBeenCalledWith('qa','run','review-step','cancel',undefined)
})

it('opens the footer console with ordered raw chunks, preserves line endings and marks errors', async () => {
  const value = snapshot()
  const {api, changed} = setup(value)
  const entry = {id:1, at:Date.now(), runId:'run', deviceName:device.name, macroName:'작업 경로',
    phase:'running', text:'line one\r\nleft', error:false} as const
  api.consoleSince.mockResolvedValueOnce({firstId:1, entries:[entry]})
  const toggle = await screen.findByRole('button', {name:'console'})
  expect(toggle).toHaveAttribute('aria-expanded','false')
  expect(api.consoleSince).not.toHaveBeenCalled()
  fireEvent.click(toggle)
  const log = await screen.findByRole('region', {name:'console 로그'})
  await waitFor(() => expect(log.textContent).toContain('실행 중\nline one\r\nleft'))
  api.consoleSince.mockResolvedValueOnce({firstId:1, entries:[{...entry,id:2,text:' right\nremote error\n',error:true}]})
  value.consoleVersion = 2
  changed()
  await waitFor(() => expect(log.textContent).toContain('line one\r\nleft right\nremote error\n'))
  expect(api.consoleSince).toHaveBeenLastCalledWith(1)
  expect(log.querySelector('[data-error="true"]')?.textContent).toBe(' right\nremote error\n')
  fireEvent.keyDown(log,{key:'Escape'})
  expect(screen.queryByRole('region', {name:'console 로그'})).toBeNull()
  expect(toggle).toHaveFocus()
})

it('clears the console in its drawer, resumes the same run and keeps its result', async () => {
  const value = snapshot()
  const {api, changed} = setup(value)
  const run: DeviceMacroRun = {id:'active', deviceId:device.id, macroId:'info', deviceName:device.name,
    host:device.host, port:device.port, macroName:'작업 경로', phase:'running', startedAt:1,
    stdout:'saved result', stderr:'', truncated:false}
  value.macroState.qa = {runs:[run]}
  value.consoleVersion = 1
  const chunk = {id:1, at:1, runId:run.id, deviceName:device.name, macroName:run.macroName,
    phase:run.phase, text:'before clearing', error:false}
  let entries = [chunk]
  api.consoleSince.mockImplementation(async after => ({
    firstId:entries[0]?.id ?? 3, entries:entries.filter(entry => entry.id > after),
  }))
  api.clearConsole.mockImplementation(async () => {
    entries = []
    value.consoleVersion = 2
    changed()
  })
  changed()
  const toggle = await screen.findByRole('button', {name:'console'})
  fireEvent.click(toggle)
  const drawer = within(screen.getByRole('region', {name:'console'}))
  const log = drawer.getByRole('region', {name:'console 로그'})
  await waitFor(() => expect(log).toHaveTextContent('before clearing'))
  fireEvent.click(drawer.getByRole('button', {name:'Clear'}))
  await waitFor(() => expect(log).toHaveTextContent('기록된 로그가 없습니다.'))
  expect(screen.getByText('saved result')).toBeVisible()
  entries = [{...chunk,id:3,text:'after clearing'}]
  value.consoleVersion = 3
  changed()
  await waitFor(() => expect(log).toHaveTextContent('after clearing'))
  expect(log).not.toHaveTextContent('before clearing')
  fireEvent.click(toggle)
  fireEvent.click(toggle)
  const reopened = screen.getByRole('region', {name:'console 로그'})
  await waitFor(() => expect(reopened).toHaveTextContent('after clearing'))
  expect(reopened).not.toHaveTextContent('before clearing')
})

it('summarizes named services by device and shows each failing reason and alert choice in detail', async () => {
  const value = snapshot()
  value.devices[0] = {...device, services:[
    {id:'api', name:'제품 API', check:{kind:'tcp',port:5000}, alertsEnabled:true},
    {id:'queue', name:'작업 큐', check:{kind:'tcp',port:5001}, alertsEnabled:false},
  ]}
  value.health.qa.services = {api:observation('ok'), queue:{...observation('failed'), message:'연결 거부'}}
  const {changed} = setup(value)
  const home = within(screen.getByRole('region', {name:'DeviceRail 즐겨찾기'}))
  expect(await home.findByRole('button', {name:/정상 1 \/ 비정상 1/})).toBeVisible()
  const list = within(screen.getByRole('table', {name:'등록 장비'}))
  expect(list.getByRole('row', {name:/검증 API/})).toHaveTextContent('정상 1 / 비정상 1')
  expect(screen.getByRole('region', {name:'제품 서비스 검사 결과'})).toHaveTextContent('정상 1 / 비정상 1')
  const detail = within(screen.getByRole('table', {name:'제품 서비스 검사'}))
  const api = within(detail.getByRole('row', {name:/제품 API/}))
  expect(api.getByText('정상')).toBeVisible()
  expect(api.getByRole('img', {name:'제품 API 이상 알림 켜짐'})).toBeVisible()
  const queue = within(detail.getByRole('row', {name:/작업 큐/}))
  expect(queue.getByText('연결 거부')).toBeVisible()
  expect(queue.getByRole('img', {name:'작업 큐 이상 알림 꺼짐'})).toBeVisible()
  value.health.qa.services.queue = observation('ok', Date.now() - 95_000)
  changed()
  expect(await home.findByRole('button', {name:/정상 1 \/ 비정상 0.*오래됨 1/})).toBeVisible()
  value.health.qa.services.queue = observation('unknown', null)
  changed()
  expect(await home.findByRole('button', {name:/정상 1 \/ 비정상 0.*미확인 1/})).toBeVisible()
})

it('shows the configured checks in order from the favorite summary on hover and keyboard focus', async () => {
  const value = snapshot()
  value.devices[0].services = [
    {id:'web', name:'웹 상태', check:{kind:'http', url:'https://qa.example/status'}, alertsEnabled:false},
    {id:'api', name:'제품 API', check:{kind:'tcp', port:5000}, alertsEnabled:false},
    {id:'old', name:'이전 결과', check:{kind:'tcp', port:5001}, alertsEnabled:false},
    {id:'pending', name:'대기 포트', check:{kind:'tcp', port:5002}, alertsEnabled:false},
  ]
  value.health.qa.services = {api:observation('ok'), web:{...observation('failed'), message:'HTTP 503'},
    old:observation('ok', Date.now() - 95_000)}
  value.devices[1].favorite = true
  setup(value)
  const user = userEvent.setup()
  const home = within(screen.getByRole('region', {name:'DeviceRail 즐겨찾기'}))
  const trigger = await home.findByRole('button', {name:/정상 1 \/ 비정상 1.*미확인 1.*오래됨 1/})
  expect(home.getByText('서비스 미등록')).toBeVisible()
  expect(home.queryByRole('button', {name:/서비스 미등록/})).toBeNull()
  await user.hover(trigger)
  const tip = await screen.findByRole('tooltip')
  expect(trigger).toHaveAttribute('aria-describedby', tip.id)
  const rows = within(tip).getAllByRole('listitem')
  expect(rows).toHaveLength(4)
  expect(rows[0]).toHaveTextContent(/웹 상태.*https:\/\/qa.example\/status.*비정상.*HTTP 503/)
  expect(rows[1]).toHaveTextContent(/제품 API.*TCP.*5000.*정상/)
  expect(rows[2]).toHaveTextContent(/이전 결과.*오래됨/)
  expect(rows[3]).toHaveTextContent(/대기 포트.*미확인/)
  await user.unhover(trigger)
  await user.tab()
  expect(home.getByRole('button', {name:'검증 API'})).toHaveFocus()
  await user.tab()
  expect(trigger).toHaveFocus()
  expect(await screen.findByRole('tooltip')).toBeVisible()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('tooltip')).toBeNull()
  expect(trigger).toHaveFocus()
  await user.tab()
  expect(home.getByRole('button', {name:'검증 API SSH 열기'})).toHaveFocus()
})
