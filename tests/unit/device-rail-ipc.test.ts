import {beforeEach, describe, expect, it, vi} from 'vitest'
import type {BrowserWindow, IpcMainInvokeEvent} from 'electron'
import {registerDeviceRailIpc} from '../../src/main/devicerail/ipc'
import type {RailDevice} from '../../src/shared/device-rail'

const mocks = vi.hoisted(() => ({
  handle:vi.fn(), removeHandler:vi.fn(), confirm:vi.fn(), createService:vi.fn(),
}))
vi.mock('electron', () => ({
  ipcMain:{handle:mocks.handle, removeHandler:mocks.removeHandler},
  dialog:{},
}))
vi.mock('../../src/main/devicerail/run-confirmation', () => ({confirmMacroRun:mocks.confirm}))
vi.mock('../../src/main/devicerail/service', () => ({createDeviceService:mocks.createService}))

const url = 'file:///app/index.html'
const frame = {url}
const sender = {mainFrame:frame, isDestroyed:()=>false, send:vi.fn()}
const window = {webContents:sender, isDestroyed:()=>false} as unknown as BrowserWindow
const event = {sender, senderFrame:frame} as unknown as IpcMainInvokeEvent
const device: RailDevice = {id:'d1', name:'실험 장비', host:'127.0.0.1', port:2222,
  service:{kind:'none'}, description:'', location:'', favorite:true,
  macros:[{id:'m1',name:'작업 위치',commands:'pwd\ndate'}]}
const service = {
  moveDevice:vi.fn(),
  snapshot:vi.fn(), refresh:vi.fn(), suspend:vi.fn(), resume:vi.fn(), save:vi.fn(), remove:vi.fn(), runMacro:vi.fn(),
  macroInput:vi.fn(), consoleSince:vi.fn(), clearConsole:vi.fn(), setFavorite:vi.fn(), trust:vi.fn(), login:vi.fn(), disconnect:vi.fn(), close:vi.fn(), clearStartupDrafts:vi.fn(),
}
let blocked: boolean
let ipc: ReturnType<typeof registerDeviceRailIpc>
let handle: (e: Partial<IpcMainInvokeEvent>, method: string, ...args:unknown[]) => Promise<unknown>
const invoke = (method:string, ...args:unknown[]) => handle(event, method, ...args)

describe('DeviceRail IPC', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    blocked = false
    mocks.createService.mockReturnValue(service)
    service.snapshot.mockReturnValue({devices:[device], macroState:{}, health:{}})
    ipc = registerDeviceRailIpc(window, url, '/test-profile', () => blocked)
    handle = mocks.handle.mock.lastCall![1]
  })

  it('rejects a child frame, blocked writes and malformed commands before dispatch', async () => {
    await expect(handle({...event,senderFrame:{url} as IpcMainInvokeEvent['senderFrame']}, 'snapshot')).rejects.toThrow()
    await expect(invoke('login',device.id,'r1',['fake'],'secret')).rejects.toThrow()
    await expect(invoke('runMacro',device.id,'m1', {confirmed:true})).rejects.toThrow()
    blocked = true
    await expect(invoke('save',device)).rejects.toThrow()
    expect(service.save).not.toHaveBeenCalled()
    expect(service.login).not.toHaveBeenCalled()
    expect(mocks.confirm).not.toHaveBeenCalled()
    expect(await invoke('snapshot')).toHaveProperty('devices',[device])
  })

  it('accepts only a registered ID and boolean shape for a favorite write and returns the committed server', async () => {
    for (const args of [[device, true], ['', true], [device.id, 'false'], [device.id, false, device]]) {
      await expect(invoke('setFavorite', ...args)).rejects.toThrow()
    }
    blocked = true
    await expect(invoke('setFavorite', device.id, false)).rejects.toThrow()
    expect(service.setFavorite).not.toHaveBeenCalled()
    blocked = false
    const checking = {state:'unknown', checking:true, checkedAt:null, lastSuccessAt:null, message:''}
    const committed = {device:{...device, name:'변경된 장비', favorite:false},
      health:{ssh:checking, service:checking}, macroState:{runs:[]}}
    service.setFavorite.mockReturnValue(committed)
    await expect(invoke('setFavorite', device.id, false)).resolves.toEqual(committed)
    expect(service.setFavorite).toHaveBeenCalledExactlyOnceWith(device.id, false)
  })

  it('allows clearing the session console only as a zero-argument write', async () => {
    await expect(invoke('clearConsole', device.id)).rejects.toThrow()
    blocked = true
    await expect(invoke('clearConsole')).rejects.toThrow()
    expect(service.clearConsole).not.toHaveBeenCalled()
    blocked = false
    await invoke('clearConsole')
    expect(service.clearConsole).toHaveBeenCalledExactlyOnceWith()
  })

  it('allows moving a server only as a write with two IDs', async () => {
    for (const args of [[device.id], [device.id, ''], [device, 'd2'], [device.id, 'd2', 'extra']]) {
      await expect(invoke('moveDevice', ...args)).rejects.toThrow()
    }
    blocked = true
    await expect(invoke('moveDevice', device.id, 'd2')).rejects.toThrow()
    expect(service.moveDevice).not.toHaveBeenCalled()
    blocked = false
    await invoke('moveDevice', device.id, 'd2')
    expect(service.moveDevice).toHaveBeenCalledExactlyOnceWith(device.id, 'd2')
  })

  it('dispatches prompt-bound input and rejects multiline, long and malformed payloads', async () => {
    const ids = ['d1','run','token']
    for (const args of [['line','two\nlines'],['password','x'.repeat(4097)],['ready','extra'],['other']]) {
      await expect(invoke('macroInput',...ids,...args)).rejects.toThrow()
    }
    expect(service.macroInput).not.toHaveBeenCalled()
    await invoke('macroInput',...ids,'password','fixture')
    expect(service.macroInput).toHaveBeenCalledWith(...ids,'password','fixture')
    await invoke('macroInput',...ids,'cancel')
    expect(service.macroInput).toHaveBeenCalledWith(...ids,'cancel')
    await invoke('consoleSince',0)
    expect(service.consoleSince).toHaveBeenCalledExactlyOnceWith(0)
    await expect(invoke('consoleSince',-1)).rejects.toThrow()
  })

  it('opens the in-app prompt with only the saved display fields and runs once on approval', async () => {
    mocks.confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    await invoke('runMacro',device.id,'m1')
    expect(mocks.confirm).toHaveBeenCalledWith(window, url, {
      targetName:device.name, targetAddress:'127.0.0.1:2222', macroName:device.macros[0].name,
    }, expect.any(AbortSignal))
    expect(service.runMacro).not.toHaveBeenCalled()
    await invoke('runMacro',device.id,'m1')
    expect(service.runMacro).toHaveBeenCalledExactlyOnceWith(device.id,'m1')
  })

  function pendingApproval() {
    let decide!: (value:boolean)=>void
    mocks.confirm.mockImplementation(() => new Promise(resolve => {decide=resolve}))
    const pending = invoke('runMacro',device.id,'m1')
    return {pending,approve:()=>decide(true)}
  }

  it.each([
    ['script', {...device,macros:[{...device.macros[0],commands:'date'}]}],
    ['device name', {...device,name:'새 이름'}],
    ['endpoint', {...device,port:22}],
    ['macro name', {...device,macros:[{...device.macros[0],name:'새 매크로'}]}],
  ])('requires fresh approval after a change to the %s', async (_field, replacement) => {
    const {pending,approve} = pendingApproval()
    await expect(invoke('runMacro',device.id,'m1')).rejects.toThrow()
    service.snapshot.mockReturnValue({devices:[replacement],health:{},macroState:{}})
    approve()
    await expect(pending).rejects.toThrow('변경되었습니다')
    expect(service.runMacro).not.toHaveBeenCalled()
  })

  it('rejects approval if another run started in the meantime', async () => {
    const {pending,approve} = pendingApproval()
    service.snapshot.mockReturnValue({devices:[device],health:{},macroState:{d1:{runs:[{phase:'running'}]}}})
    approve()
    await expect(pending).rejects.toThrow('이미 매크로')
    expect(service.runMacro).not.toHaveBeenCalled()
  })

  it('rejects a stale approval even if another run has already finished', async () => {
    const {pending,approve} = pendingApproval()
    service.snapshot.mockReturnValue({devices:[device],health:{},macroState:{d1:{runs:[{id:'new',finishedAt:100}]}}})
    approve()
    await expect(pending).rejects.toThrow()
    expect(service.runMacro).not.toHaveBeenCalled()
  })

  it.each(['resetDocument','shutdown'] as const)('discards an outstanding approval on %s', async lifecycle => {
    const {pending,approve} = pendingApproval()
    ipc[lifecycle]()
    expect(mocks.confirm.mock.lastCall![3].aborted).toBe(true)
    approve()
    await pending
    expect(service.runMacro).not.toHaveBeenCalled()
  })

  it('requires a fresh confirmation when an attachment is replaced under the same file name', async () => {
    const startup = {id:crypto.randomUUID(),name:'startup.txt'}
    service.snapshot.mockReturnValue({devices:[{...device, macros:[{...device.macros[0],startup}]}],health:{},macroState:{}})
    const {pending,approve} = pendingApproval()
    expect(mocks.confirm.mock.lastCall![2]).toEqual({macroName:device.macros[0].name,
      targetName:device.name,targetAddress:'127.0.0.1:2222'})
    startup.id = crypto.randomUUID()
    approve()
    await expect(pending).rejects.toThrow('변경되었습니다')
    expect(service.runMacro).not.toHaveBeenCalled()
  })

  it('allows another device to request approval after the layer closes while a startup file opens', async () => {
    const attached = {...device, macros:[{...device.macros[0],startup:{id:'fixture',name:'startup.txt'}}]}
    const other = {...device,id:'d2'}
    service.snapshot.mockReturnValue({devices:[attached,other],health:{},macroState:{}})
    mocks.confirm.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    let finish!:()=>void
    service.runMacro.mockImplementationOnce(()=>new Promise<void>(resolve=>{finish=resolve}))
    const first = invoke('runMacro',attached.id,'m1')
    await vi.waitFor(()=>expect(service.runMacro).toHaveBeenCalledOnce())
    try {
      await expect(invoke('runMacro',attached.id,'m1')).rejects.toThrow()
      await expect(invoke('runMacro',other.id,'m1')).resolves.toBeUndefined()
      expect(mocks.confirm).toHaveBeenCalledTimes(2)
    } finally {finish(); await first}
  })

  it('refuses a run click on a busy device before displaying another prompt', async () => {
    service.snapshot.mockReturnValue({devices:[device],health:{},macroState:{d1:{runs:[{phase:'running'}]}}})
    await expect(invoke('runMacro',device.id,'m1')).rejects.toThrow()
    expect(mocks.confirm).not.toHaveBeenCalled()
    expect(service.runMacro).not.toHaveBeenCalled()
  })

  it('starts monitoring before any renderer request and releases it once on shutdown', async () => {
    expect(mocks.createService).toHaveBeenCalledOnce()
    ipc.suspend()
    expect(service.suspend).toHaveBeenCalledOnce()
    ipc.resume()
    expect(service.resume).toHaveBeenCalledOnce()
    ipc.shutdown()
    ipc.dispose()
    ipc.suspend()
    expect(service.suspend).toHaveBeenCalledOnce()
    ipc.resume()
    await expect(invoke('snapshot')).rejects.toThrow()
    expect(service.resume).toHaveBeenCalledOnce()
    expect(service.close).toHaveBeenCalledOnce()
    expect(mocks.removeHandler).toHaveBeenCalledOnce()
  })

  it('coalesces change notifications and only signals the trusted main document', () => {
    vi.useFakeTimers()
    try {
      const changed = mocks.createService.mock.lastCall![1]
      changed()
      changed()
      vi.advanceTimersByTime(100)
      expect(sender.send).toHaveBeenCalledExactlyOnceWith('devicerail:changed')
      frame.url = 'file:///app/help.html'
      changed()
      vi.advanceTimersByTime(100)
      expect(sender.send).toHaveBeenCalledOnce()
    } finally {
      ipc.dispose()
      frame.url = url
      vi.useRealTimers()
    }
  })
})
