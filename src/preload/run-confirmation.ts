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
