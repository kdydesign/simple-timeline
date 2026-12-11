import {ipcRenderer} from 'electron'
import {captureChanged, captureChannel, type AreaCaptureApi, type CaptureSnapshot} from '../shared/area-capture'

export const areaCaptureApi: AreaCaptureApi = {
  prepare: (...args) => ipcRenderer.invoke(captureChannel, 'prepare', ...args),
  read: () => ipcRenderer.invoke(captureChannel, 'read'),
  dispatch: action => ipcRenderer.invoke(captureChannel, 'dispatch', action),
  update: (patch, useChosenFolder = false) => ipcRenderer.invoke(captureChannel, 'update', patch, useChosenFolder),
  chooseFolder: () => ipcRenderer.invoke(captureChannel, 'chooseFolder'),
  openFolder: () => ipcRenderer.invoke(captureChannel, 'openFolder'),
  editShortcuts: editing => ipcRenderer.invoke(captureChannel, 'editShortcuts', editing),
  onChange(callback) {
    const listener = (_event: Electron.IpcRendererEvent, state: CaptureSnapshot) => callback(state)
    ipcRenderer.on(captureChanged, listener)
    return () => { ipcRenderer.removeListener(captureChanged, listener) }
  },
}
