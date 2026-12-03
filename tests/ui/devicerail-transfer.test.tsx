import {fireEvent, screen, waitFor, within} from '@testing-library/react'
import {expect, it} from 'vitest'
import {setup} from './devicerail-fixture'

it('exports only checked registrations after explaining that macro bodies are included', async () => {
  const {api} = setup()
  fireEvent.click(await screen.findByRole('button',{name:'JSON 내보내기'}))
  const modal = within(await screen.findByRole('dialog',{name:'장비 JSON 내보내기'}))
  expect(modal.getByText(/매크로 본문/)).toBeVisible()
  expect(modal.getByText(/WorkRail 1\.8\.0 이상/)).toBeVisible()
  expect(modal.getByRole('button',{name:'내보내기'})).toBeDisabled()
  fireEvent.click(modal.getByRole('checkbox',{name:/검증 API/}))
  fireEvent.click(modal.getByRole('button',{name:'내보내기'}))
  await waitFor(() => expect(api.exportDevices).toHaveBeenCalledExactlyOnceWith(['qa']))
})

it('shows losses before an optional replacement and applies only selected duplicates', async () => {
  const {api} = setup()
  api.previewDeviceImport.mockResolvedValueOnce({token:'preview',errors:[],rows:[
    {name:'가져온 장비',host:'qa.example',port:22,macroCount:2,serviceCount:1,sshAlertsEnabled:false,
      enabledServices:['API'],matches:[{id:'qa',name:'검증 API',removedMacros:['기존 매크로'],serviceCount:2,sshAlertsEnabled:true,
        enabledServices:['작업 큐'],serviceAlertChanges:[{name:'API',alertsEnabled:true},{name:'작업 큐',alertsEnabled:false}]}]},
  ]})
  fireEvent.click(await screen.findByRole('button',{name:'JSON 가져오기'}))
  const modal = within(await screen.findByRole('dialog',{name:'장비 JSON 가져오기'}))
  expect(modal.getByText(/기존 매크로/)).toBeVisible()
  expect(modal.getByText(/서비스 2개 → 1개 · SSH 알림 켜짐 → 꺼짐/)).toBeVisible()
  expect(modal.getByText(/API 켜짐, 작업 큐 꺼짐/)).toBeVisible()
  expect(modal.getByRole('button',{name:'가져오기'})).toBeDisabled()
  fireEvent.click(modal.getByRole('checkbox',{name:/검증 API/}))
  fireEvent.click(modal.getByRole('button',{name:'가져오기'}))
  await waitFor(() => expect(api.applyDeviceImport).toHaveBeenCalledExactlyOnceWith('preview',[{row:0,deviceId:'qa'}]))
})

it('keeps invalid previews read-only and discards cancelled imports', async () => {
  const {api} = setup()
  api.previewDeviceImport.mockResolvedValueOnce({token:'invalid',errors:['장비 2 · 잘못된 포트'],rows:[]})
  fireEvent.click(await screen.findByRole('button',{name:'JSON 가져오기'}))
  const modal = within(await screen.findByRole('dialog',{name:'장비 JSON 가져오기'}))
  expect(modal.getByRole('alert')).toHaveTextContent('잘못된 포트')
  expect(modal.getByRole('button',{name:'가져오기'})).toBeDisabled()
  fireEvent.click(modal.getByRole('button',{name:'취소'}))
  await waitFor(() => expect(api.cancelDeviceImport).toHaveBeenCalledWith('invalid'))
  expect(api.applyDeviceImport).not.toHaveBeenCalled()
})
