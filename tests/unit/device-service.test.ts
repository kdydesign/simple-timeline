import {once} from 'node:events'
import {mkdtempSync, rmSync} from 'node:fs'
import {createServer, type AddressInfo} from 'node:net'
import {createServer as createHttpServer} from 'node:http'
import type {ReminderSender} from '../../src/main/reminders/engine'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {afterEach, expect, it, vi} from 'vitest'
import type {RailDevice} from '../../src/shared/device-rail'
import {createDeviceService} from '../../src/main/devicerail/service'

afterEach(() => vi.useRealTimers())

it('keeps the last run per macro in execution order until its target, command or app session changes', async () => {
  const profile = mkdtempSync(join(tmpdir(), 'workrail-device-history-'))
  const server = createServer(socket => socket.end())
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const device: RailDevice = {id:'', name:'QA-03', host:'127.0.0.1', port:(server.address() as AddressInfo).port,
    service:{kind:'none'}, favorite:false, description:'', location:'',
    macros:[{id:'health', name:'상태 확인', commands:'hostname'}, {id:'version', name:'버전 확인', commands:'date'}]}
  let service = createDeviceService(profile, () => {})
  const runs = (id: string) => service.snapshot().macroState[id].runs
  function cancelRun(id: string, macroId: string) {
    service.runMacro(id, macroId)
    service.disconnect(id)
    return runs(id).find(run => run.macroId === macroId)!.id
  }
  try {
    service.suspend()
    const registration = service.save(device)
    service.save({...device, name:'DEV-API'})
    const [qa, dev] = service.snapshot().devices
    expect(registration).toEqual({device:qa, health:service.snapshot().health[qa.id], macroState:{runs:[]}})
    cancelRun(qa.id, 'version')
    const health = cancelRun(qa.id, 'health')
    cancelRun(qa.id, 'version')
    const version = cancelRun(qa.id, 'version')
    const other = cancelRun(dev.id, 'version')
    expect(service.consoleSince(0).entries.length).toBeGreaterThan(0)
    service.clearConsole()
    expect(service.consoleSince(0).entries).toEqual([])
    expect(runs(qa.id).map(run => run.id)).toEqual([health, version])
    expect(runs(dev.id).map(run => run.id)).toEqual([other])

    const beforeMove = service.snapshot()
    service.moveDevice(dev.id, qa.id)
    expect(service.snapshot()).toEqual({...beforeMove, devices:[dev, qa]})

    service.setFavorite(qa.id, true)
    service.save({...qa, favorite:true, name:'QA 수정'})
    expect(runs(qa.id).map(run => [run.id, run.deviceName])).toEqual([[health, qa.name],[version, qa.name]])
    const edited = {...qa, favorite:true, name:'QA 수정', macros:[qa.macros[0], {...qa.macros[1], commands:'uname'}]}
    const savedEdit = service.save(edited)
    expect(runs(qa.id).map(run => run.id)).toEqual([health])
    expect(savedEdit).toEqual({device:edited, health:service.snapshot().health[qa.id], macroState:{runs:runs(qa.id)}})
    cancelRun(qa.id, 'version')
    service.save({...edited, macros:[edited.macros[0]]})
    expect(runs(qa.id).map(run => run.id)).toEqual([health])
    service.save({...edited, host:'localhost'})
    expect(runs(qa.id)).toEqual([])
    expect(runs(dev.id).map(run => run.id)).toEqual([other])
    service.close()
    service = createDeviceService(profile, () => {})
    expect(service.snapshot().devices.map(item => item.id)).toEqual([dev.id, qa.id])
    expect(runs(qa.id)).toEqual([])
    expect(runs(dev.id)).toEqual([])
  } finally {
    service.close()
    await new Promise<void>(resolve => server.close(() => resolve()))
    rmSync(profile, {recursive:true,force:true})
  }
})

it('checks registered devices at startup and every 30 seconds until closed; favorites and snapshots share the same observations', async () => {
  vi.useFakeTimers({toFake:['setInterval','clearInterval']})
  const profile = mkdtempSync(join(tmpdir(), 'workrail-device-service-'))
  let connections = 0
  const server = createServer(socket => {
    connections++
    socket.end('SSH-2.0-TestDevice\r\n')
  })
  await new Promise<void>(resolve => server.listen(0,'127.0.0.1',resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('테스트 서버 포트가 없습니다.')
  const device: RailDevice = {id:'', name:'로컬 장비', host:'127.0.0.1', port:address.port, location:'',description:'',
    favorite:true, service:{kind:'none'}, macros:[{id:'a', name:'예시', commands:'pwd'}]}
  let service = createDeviceService(profile, () => {})
  try {
    const registrationProbe = once(server, 'connection')
    service.save(device)
    await registrationProbe
    await service.refresh()
    const saved = service.snapshot().devices[0]
    expect(service.snapshot().health[saved.id]).toMatchObject({ssh:{state:'ok'}, service:{state:'unconfigured'}})
    const before = service.snapshot()
    expect(service.setFavorite(saved.id, false)).toEqual({
      device:{...saved, favorite:false}, health:before.health[saved.id], macroState:before.macroState[saved.id],
    })
    expect(service.snapshot().devices[0].favorite).toBe(false)
    expect(service.snapshot().health[saved.id].ssh.state).toBe('ok')
    const scheduledProbe = once(server, 'connection')
    vi.advanceTimersByTime(30_000)
    await scheduledProbe
    await service.refresh()
    expect(connections).toBe(2)
    service.suspend()
    vi.advanceTimersByTime(75_000)
    await service.refresh()
    expect(vi.getTimerCount()).toBe(0)
    expect(connections).toBe(2)
    const resumeProbe = once(server, 'connection')
    service.resume()
    await resumeProbe
    await service.refresh()
    expect(connections).toBe(3)
    vi.advanceTimersByTime(5_000)
    await new Promise<void>(resolve => setImmediate(resolve))
    expect(service.snapshot().health[saved.id].ssh.checking).toBe(false)
    expect(connections).toBe(3)
    expect(service.snapshot().macroState[saved.id].runs).toEqual([])
    service.close()
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(60_000)
    const startupProbe = once(server, 'connection')
    service = createDeviceService(profile, () => {})
    await startupProbe
    await service.refresh()
    expect(connections).toBe(4)
    expect(service.snapshot().devices).toEqual([{...saved,favorite:false}])
    expect(() => service.runMacro(saved.id,'other')).toThrow()
    service.remove(saved.id)
    expect(() => service.runMacro(saved.id,'a')).toThrow()
    expect(service.snapshot().devices).toEqual([])
    expect(service.snapshot().health).toEqual({})
  } finally {
    service.close()
    await new Promise<void>(resolve => server.close(() => resolve()))
    rmSync(profile,{recursive:true, force:true})
  }
})

// This integration case probes loopback servers and commits multiple incident rounds across a real database reopen.
it('sends only confirmed device incidents, combining results per device, honoring mute and retaining sent claims on restart', {timeout: process.platform === 'win32' ? 15000 : 5000}, async () => {
  const profile = mkdtempSync(join(tmpdir(), 'workrail-device-alert-'))
  let muted = true
  let sshOk = false
  let serviceOk = false
  const ssh = createServer(socket => socket.end(sshOk ? 'SSH-2.0-Test\r\n' : 'HTTP/1.1 400\r\n'))
  const http = createHttpServer((_request, response) => response.writeHead(serviceOk ? 204 : 503).end())
  const listen = (server: typeof ssh) => new Promise<number>(resolve => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)))
  const [port, servicePort] = await Promise.all([listen(ssh), listen(http)])
  const send = vi.fn<ReminderSender>().mockResolvedValue('submitted')
  const notifications = {muted:() => muted, send, open:() => {}}
  let service = createDeviceService(profile, () => {}, notifications)
  try {
    service.save({id:'', name:'검증 장비', host:'127.0.0.1', port, location:'', description:'', favorite:false,
      services:['제품 API','작업 큐','무음'].map((name,index) => ({id:'svc-' + index,name,
        check:{kind:'http',url:'http://127.0.0.1:' + servicePort},alertsEnabled:index < 2})),
      alertsEnabled:true, macros:[]})
    await service.refresh() // join registration
    await service.refresh()
    expect(send).not.toHaveBeenCalled()
    muted = false
    await service.refresh()
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0][0]).toMatchObject({title:'검증 장비 · 장비 이상',body:expect.stringMatching(/^SSH.*\n제품 API · HTTP 503\n작업 큐 · HTTP 503$/)})
    service.close()
    service = createDeviceService(profile, () => {}, notifications)
    await service.refresh()
    await service.refresh()
    expect(send).toHaveBeenCalledTimes(1)
    serviceOk = true
    await service.refresh()
    serviceOk = false
    await service.refresh()
    expect(send).toHaveBeenCalledTimes(1)
    await service.refresh()
    expect(send).toHaveBeenCalledTimes(2)
    expect(send.mock.calls[1][0].body).toBe('제품 API · HTTP 503\n작업 큐 · HTTP 503')
    sshOk = true
    await service.refresh()
  } finally {
    service.close()
    await Promise.all([ssh, http].map(server => new Promise<void>(resolve => server.close(()=>resolve()))))
    rmSync(profile, {recursive:true, force:true})
  }
})
