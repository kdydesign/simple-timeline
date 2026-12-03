import {EventEmitter} from 'node:events'
import type {BrowserWindow} from 'electron'
import {beforeEach, expect, it, vi} from 'vitest'
import {confirmMacroRun} from '../../src/main/devicerail/run-confirmation'

const createView = vi.hoisted(() => vi.fn())
vi.mock('electron', () => ({WebContentsView: class { constructor(options:unknown) {return createView(options)} }}))

const ownerUrl = 'file:///app/index.html', promptUrl = 'file:///app/run-confirmation.html'
const model = {targetName:'QA-03', targetAddress:'127.0.0.1:2222', macroName:'작업 경로 확인'}
const modelChannel = 'devicerail:confirmation-model', decisionChannel = 'devicerail:confirmation-decision'

function makeView() {
  const ipc = Object.assign(new EventEmitter(), {handle:vi.fn(), removeHandler:vi.fn()})
  const contents = Object.assign(new EventEmitter(), {ipc, mainFrame:{url:promptUrl}, focus:vi.fn(),
    session:{setPermissionRequestHandler:vi.fn(),setPermissionCheckHandler:vi.fn()},
    setWindowOpenHandler:vi.fn(), setIgnoreMenuShortcuts:vi.fn(), isDestroyed:()=>false, close:vi.fn(),
    loadURL:vi.fn(async (url:string) => {contents.emit('did-start-navigation',{url,isMainFrame:true})}),
  })
  return {webContents:contents, setBounds:vi.fn(), setBackgroundColor:vi.fn()}
}
function fixture() {
  const view = makeView()
  const contents = view.webContents
  const owner = Object.assign(new EventEmitter(), {isVisible:()=>true, isDestroyed:()=>false,
    getContentBounds:()=>({width:800,height:550}), getContentSize:()=>[800,550],
    contentView:{addChildView:vi.fn(),removeChildView:vi.fn()},
    webContents:Object.assign(new EventEmitter(), {isDestroyed:()=>false,focus:vi.fn()}),
  })
  createView.mockReturnValue(view)
  const abort = new AbortController()
  const result = confirmMacroRun(owner as unknown as BrowserWindow,ownerUrl,model,abort.signal)
  const sender = {sender:contents, senderFrame:contents.mainFrame}
  const decide = (...args:unknown[]) => contents.ipc.emit(decisionChannel,sender,...args)
  return {owner, view, contents, abort, result, sender, decide}
}
beforeEach(() => {vi.clearAllMocks()})

it('accepts the display request and single-use decision only from the owned top-level document', async () => {
  const {view,contents,owner,sender,decide,result} = fixture()
  expect(createView).toHaveBeenCalledWith({webPreferences:expect.objectContaining({
    sandbox:true,contextIsolation:true,nodeIntegration:false,webviewTag:false,
    preload:expect.stringMatching(/run-confirmation\.cjs$/),
  })})
  expect(contents.loadURL).toHaveBeenCalledWith(promptUrl)
  expect(contents.setWindowOpenHandler.mock.lastCall![0]({})).toEqual({action:'deny'})
  const getModel = contents.ipc.handle.mock.calls.find(([name])=>name===modelChannel)![1]
  expect(getModel(sender)).toEqual(model)
  for (const untrusted of [{...sender,sender:owner.webContents},{...sender,senderFrame:{url:promptUrl}}]) {
    expect(getModel(untrusted)).not.toEqual(model)
    contents.ipc.emit(decisionChannel,untrusted,'run')
  }
  contents.mainFrame.url = 'file:///app/index.html'
  expect(getModel(sender)).not.toEqual(model)
  decide('run')
  contents.mainFrame.url = promptUrl
  decide('run', 'extra')
  expect(contents.close).not.toHaveBeenCalled()
  decide('run')
  decide('cancel')
  await expect(result).resolves.toBe(true)
  expect(owner.contentView.removeChildView).toHaveBeenCalledExactlyOnceWith(view)
  expect(contents.close).toHaveBeenCalledOnce()
  expect(contents.ipc.listenerCount(decisionChannel)).toBe(0)
})

it('covers the entire owner, blocks its input and returns focus when the user cancels', async () => {
  const {owner,view,contents,decide,result} = fixture()
  expect(owner.contentView.addChildView).toHaveBeenCalledWith(view)
  expect(view.setBounds).toHaveBeenCalledWith({x:0,y:0,width:800,height:550})
  owner.getContentSize=()=>[640,360]
  owner.emit('resize')
  expect(view.setBounds).toHaveBeenLastCalledWith({x:0,y:0,width:640,height:360})
  const event = {preventDefault:vi.fn()}
  owner.webContents.emit('before-input-event',event,{key:'F1'})
  owner.webContents.emit('before-mouse-event',event,{type:'mouseDown'})
  expect(event.preventDefault).toHaveBeenCalledTimes(2)
  expect(contents.setIgnoreMenuShortcuts).toHaveBeenCalledWith(true)
  expect(contents.focus).toHaveBeenCalled()
  decide('cancel')
  await expect(result).resolves.toBe(false)
  expect(owner.webContents.focus).toHaveBeenCalledOnce()
  owner.webContents.emit('before-input-event',event,{key:'F1'})
  expect(event.preventDefault).toHaveBeenCalledTimes(2)
})

it.each(['abort','close','hide','preload-error','render-process-gone','reload','navigation','escape'])(
  'discards an approval on %s and ignores subsequent responses', async reason => {
    const {owner,contents,abort,decide,result} = fixture()
    const event = {preventDefault:vi.fn()}
    switch (reason) {
      case 'abort': abort.abort(); break
      case 'close': case 'hide': owner.emit(reason); break
      case 'reload': contents.emit('did-start-navigation',{url:promptUrl,isMainFrame:true}); break
      case 'navigation': contents.emit('will-frame-navigate',event); expect(event.preventDefault).toHaveBeenCalled(); break
      case 'escape': contents.emit('before-input-event',event,{type:'keyDown',key:'Escape'}); break
      default: contents.emit(reason)
    }
    decide('run')
    await expect(result).resolves.toBe(false)
    expect(contents.close).toHaveBeenCalledOnce()
  },
)
