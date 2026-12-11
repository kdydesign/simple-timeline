import {act, fireEvent, render, screen, waitFor, within} from '@testing-library/react'
import {afterEach, expect, it, vi} from 'vitest'
import {AreaCaptureWidget} from '../../src/renderer/workrail/AreaCaptureWidget'
import {setLocale} from '../../src/shared/locale'
import type {CaptureSnapshot} from '../../src/shared/area-capture'

function setup() {
  let state:CaptureSnapshot = {phase:'idle', action:null, startedAt:null, result:null, shortcutErrors:{},
    settings:{folder:'/pictures/Screenshots', format:'mp4', preset:'standard', cursor:true, png:'clipboard',
      recordShortcut:'Ctrl+Shift+G', screenshotShortcut:'Ctrl+Shift+S'}}
  let listener: ((snapshot:CaptureSnapshot) => void) | undefined
  function publish(next:CaptureSnapshot) {state = next; listener?.(next); return next}
  const api = {
    read:vi.fn(async () => state), prepare:vi.fn(async () => {}), dispatch:vi.fn(async () => state), openFolder:vi.fn(async () => {}),
    chooseFolder:vi.fn(async () => '/captures'),
    editShortcuts:vi.fn(async () => state),
    update:vi.fn(async (patch:Partial<CaptureSnapshot['settings']>, chosen=false) =>
      publish({...state, settings:{...state.settings,...patch,...(chosen && {folder:'/captures'})}})),
    onChange:(next:typeof listener) => {listener=next; return () => {listener=undefined}},
  }
  vi.stubGlobal('workrailAreaCapture', api)
  render(<AreaCaptureWidget/>)
  return {api,setState:(patch:Partial<CaptureSnapshot>) => act(() => {publish({...state,...patch})})}
}
afterEach(() => {vi.unstubAllGlobals(); setLocale('ko')})
const button = (name:string) => screen.getByRole('button',{name})

it('prepares the idle selector on pointer or keyboard intent without starting a capture', async () => {
  const {api,setState} = setup()
  const record = button('영역 녹화')
  await waitFor(() => expect(record).toBeEnabled())
  expect(api.prepare).not.toHaveBeenCalled()
  fireEvent.pointerEnter(record)
  fireEvent.focus(button('스크린샷'))
  expect(api.prepare.mock.calls).toEqual([['record'], ['screenshot']])
  expect(api.dispatch).not.toHaveBeenCalled()
  setState({phase:'recording', action:'record', startedAt:Date.now()})
  fireEvent.pointerEnter(button('녹화 종료'))
  expect(api.prepare).toHaveBeenCalledTimes(2)
})

it('dispatches Home actions, opens the actual folder, and shows recording and partial results', async () => {
  const {api,setState} = setup()
  await waitFor(() => expect(button('영역 녹화')).toBeEnabled())
  fireEvent.click(button('영역 녹화'))
  fireEvent.click(button('스크린샷'))
  fireEvent.click(button('저장 폴더 열기'))
  expect(api.dispatch.mock.calls).toEqual([['record'],['screenshot']])
  expect(api.openFolder).toHaveBeenCalledTimes(1)
  setState({phase:'preparing',action:'record',startedAt:null})
  expect(screen.getByText('녹화 준비 중')).toBeVisible()
  expect(button('영역 녹화')).toBeDisabled()
  setState({phase:'recording',action:'record',startedAt:Date.now()-71000})
  expect(screen.getByText('01:11')).toBeVisible()
  fireEvent.click(button('녹화 종료'))
  expect(api.dispatch).toHaveBeenLastCalledWith('record')
  setState({phase:'idle',action:null,result:{status:'partial',copied:false,file:'/captures/demo.png',error:'clipboard busy'}})
  expect(screen.getByRole('alert')).toHaveTextContent('demo.png')
  expect(screen.getByRole('alert')).toHaveTextContent('clipboard busy')
})

it('edits capture preferences and shortcuts, shows partial chords, and restores shortcuts on Escape', async () => {
  const {api} = setup()
  await waitFor(() => expect(button('캡처 설정')).toBeEnabled())
  fireEvent.click(button('캡처 설정'))
  const dialog = within(screen.getByRole('dialog',{name:'캡처 설정'}))
  fireEvent.click(dialog.getByRole('radio',{name:'GIF'}))
  expect(api.update).not.toHaveBeenCalled()
  fireEvent.click(dialog.getByRole('button',{name:'폴더 선택'}))
  await dialog.findByText('/captures')
  const record = dialog.getByRole('textbox',{name:'녹화 시작·종료'})
  act(() => record.focus())
  expect(api.editShortcuts).toHaveBeenCalledWith(true)
  fireEvent.keyDown(record,{key:'Control',ctrlKey:true})
  expect(record).toHaveValue('Ctrl')
  fireEvent.keyDown(record,{key:'Shift',shiftKey:true,ctrlKey:true})
  expect(record).toHaveValue('Ctrl + Shift')
  fireEvent.keyDown(record,{key:'Escape'})
  expect(api.editShortcuts).toHaveBeenLastCalledWith(false)
  expect(record).toHaveValue('Ctrl + Shift + G')
  act(() => record.focus())
  fireEvent.keyDown(record,{key:'K',code:'KeyK',ctrlKey:true,shiftKey:true})
  expect(record).toHaveValue('Ctrl + Shift + K')
  fireEvent.click(dialog.getByRole('button',{name:'저장'}))
  await waitFor(() => expect(api.update).toHaveBeenCalledWith({format:'gif',recordShortcut:'Ctrl+Shift+K'}, true))
  expect(api.editShortcuts).toHaveBeenLastCalledWith(false)
})

it('updates MP4 and GIF estimates when the draft format or quality changes', async () => {
  setup()
  await waitFor(() => expect(button('캡처 설정')).toBeEnabled())
  expect(screen.getByText('약 45 MB/분')).toBeVisible()
  fireEvent.click(button('캡처 설정'))
  const dialog = within(screen.getByRole('dialog',{name:'캡처 설정'}))
  expect(dialog.getByRole('radio',{name:'표준'})).toBeChecked()
  fireEvent.click(dialog.getByRole('radio',{name:'작게'}))
  expect(dialog.getByText(/약 22\.5 MB\/분/)).toBeVisible()
  fireEvent.click(dialog.getByRole('radio',{name:'GIF'}))
  expect(dialog.getByText(/약 12\.8 MB\/분/)).toHaveTextContent('Home에서 스크롤')
  fireEvent.click(dialog.getByRole('radio',{name:'표준'}))
  expect(dialog.getByText(/약 13\.9 MB\/분/)).toBeVisible()
})

it('discards format and folder changes when the settings dialog is cancelled', async () => {
  const {api} = setup()
  await waitFor(() => expect(button('캡처 설정')).toBeEnabled())
  fireEvent.click(button('캡처 설정'))
  const dialog = within(screen.getByRole('dialog',{name:'캡처 설정'}))
  fireEvent.click(dialog.getByRole('radio',{name:'GIF'}))
  fireEvent.click(dialog.getByRole('button',{name:'폴더 선택'}))
  await dialog.findByText('/captures')
  fireEvent.click(dialog.getByRole('button',{name:'취소'}))
  expect(api.update).not.toHaveBeenCalled()
  fireEvent.click(button('캡처 설정'))
  expect(screen.getByRole('radio',{name:'MP4'})).toBeChecked()
  expect(screen.getByText('/pictures/Screenshots')).toBeVisible()
})

it.each([
  ['en','Area capture','Capture settings','Start or stop recording','Choose folder'],
  ['ja','範囲キャプチャ','キャプチャ設定','録画の開始・停止','フォルダーを選択'],
  ['zh-CN','区域捕获','捕获设置','开始或停止录制','选择文件夹'],
] as const)('renders capture actions and shortcut settings in %s', async (locale,title,settings,record,folder) => {
  setLocale(locale)
  setup()
  expect(screen.getByRole('region',{name:title})).toBeVisible()
  await waitFor(() => expect(button(settings)).toBeEnabled())
  fireEvent.click(button(settings))
  const dialog = within(screen.getByRole('dialog',{name:settings}))
  expect(dialog.getByRole('textbox',{name:record})).toHaveValue('Ctrl + Shift + G')
  expect(dialog.getByRole('button',{name:folder})).toBeVisible()
})

it.each(['K','G'])('reports a failed Ctrl+Shift+%s registration and clears the draft warning after cancelling', async key => {
  const {api} = setup()
  await waitFor(() => expect(button('캡처 설정')).toBeEnabled())
  fireEvent.click(button('캡처 설정'))
  const dialog = within(screen.getByRole('dialog',{name:'캡처 설정'}))
  const record = dialog.getByRole('textbox',{name:'녹화 시작·종료'})
  act(() => record.focus())
  fireEvent.keyDown(record,{key,code:'Key'+key,ctrlKey:true,shiftKey:true})
  api.update.mockResolvedValueOnce({...await api.read(),shortcutErrors:{record:'unavailable'}})
  fireEvent.click(dialog.getByRole('button',{name:'저장'}))
  await waitFor(() => expect(record).toHaveAttribute('aria-invalid','true'))
  expect(record).toHaveAccessibleDescription(/다른 조합/)
  fireEvent.click(dialog.getByRole('button',{name:'취소'}))
  fireEvent.click(button('캡처 설정'))
  const current = screen.getByRole('textbox',{name:'녹화 시작·종료'})
  expect(current).toHaveValue('Ctrl + Shift + G')
  expect(current).toHaveAttribute('aria-invalid','false')
})
