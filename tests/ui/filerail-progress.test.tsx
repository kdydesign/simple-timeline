import {act, render, renderHook, screen} from '@testing-library/react'
import {expect, it, vi} from 'vitest'
import {FileTransferProgress, useFileTransferProgress} from '../../src/renderer/filerail/FileTransferProgress'
import type {FileRailTransferProgress} from '../../src/shared/filerail'

const upload: FileRailTransferProgress = {
  source: {side:'local'}, destination: {side:'remote',tabId:'home'},
  phase:'transferring', name:'bundle.zip', transferredBytes:25, totalBytes:100
}

it('shows the current file percentage and distinguishes a blocked conflict from a completed transfer', () => {
  const view = render(<FileTransferProgress progress={upload}/>)
  const bar = screen.getByRole('progressbar', {name:'파일 전송 진행률'})
  expect(bar).toHaveAttribute('aria-valuenow','25')
  expect(bar).toHaveAttribute('aria-valuetext','업로드 · bundle.zip · 25%')
  view.rerender(<FileTransferProgress progress={{...upload,phase:'waiting'}}/>)
  expect(bar).not.toHaveAttribute('aria-valuenow')
  expect(screen.getByText('이름 충돌 · 선택 대기')).toBeVisible()
  view.rerender(<FileTransferProgress progress={{...upload,totalBytes:0,phase:'completed'}}/>)
  expect(bar).toHaveAttribute('aria-valuenow','100')
})

it('isolates progress by session, clears finished jobs and unsubscribes on unmount', () => {
  let notify: (p:FileRailTransferProgress|null) => void = () => {}
  const unsubscribe = vi.fn()
  const api = {onTransferProgress: (listener:typeof notify) => {notify = listener; return unsubscribe}}
  const {result,rerender,unmount} = renderHook(({tabId}) => useFileTransferProgress(api,tabId), {initialProps:{tabId:'home'}})
  act(() => notify(upload))
  expect(result.current).toEqual(upload)
  act(() => notify({...upload, workspaceId:'other'}))
  expect(result.current).toBeNull()
  act(() => notify({...upload, source:{side:'local'}, destination:{side:'local'}, workspaceId:'home'}))
  expect(result.current?.workspaceId).toBe('home')
  rerender({tabId:'other'})
  expect(result.current).toBeNull()
  act(() => notify(upload))
  expect(result.current).toBeNull()
  const download: FileRailTransferProgress = {...upload,source:{side:'remote',tabId:'other'},destination:{side:'local'}}
  act(() => notify(download))
  expect(result.current).toEqual(download)
  act(() => notify(null))
  expect(result.current).toBeNull()
  unmount()
  expect(unsubscribe).toHaveBeenCalledTimes(2)
})
