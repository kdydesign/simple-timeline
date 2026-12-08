import { contextBridge, ipcRenderer } from 'electron'
import {
  deviceConfirmationDecisionChannel, deviceConfirmationModelChannel, type DeviceRunConfirmationApi,
} from '../shared/device-run-confirmation'

contextBridge.exposeInMainWorld('deviceRunConfirmation', {
  getModel: () => ipcRenderer.invoke(deviceConfirmationModelChannel),
  decide(decision) {
    if (decision === 'cancel' || decision === 'run') {
      ipcRenderer.send(deviceConfirmationDecisionChannel, decision)
    }
  },
} satisfies DeviceRunConfirmationApi)

import type {LocaleReader, LocaleState} from '../shared/locale-preference'
contextBridge.exposeInMainWorld('workrailLocaleReader', {
  read: () => ipcRenderer.invoke('workrail:locale', 'read'),
  onChange: callback => {
    const listener = (_event: Electron.IpcRendererEvent, state: LocaleState) => callback(state)
    ipcRenderer.on('workrail:locale-changed', listener)
    return () => ipcRenderer.removeListener('workrail:locale-changed', listener)
  },
} satisfies LocaleReader)
