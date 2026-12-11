import { contextBridge, ipcRenderer } from 'electron'
import type { CaptureEngineBridge } from '../shared/capture-engine'

// Each channel has a handler only on the specific window performing that operation.
const bridge: CaptureEngineBridge = {
  ready: () => ipcRenderer.invoke('capture:ready'),
  config: () => ipcRenderer.invoke('capture:config'),
  choose: rect => ipcRenderer.invoke('capture:choose', rect),
  onStarted(callback) {
    const listener = (_event: Electron.IpcRendererEvent, startedAt: number) => callback(startedAt)
    ipcRenderer.on('capture:started', listener)
    return () => { ipcRenderer.removeListener('capture:started', listener) }
  },
  stop: () => ipcRenderer.invoke('capture:stop'),
  chunk: bytes => ipcRenderer.invoke('capture:chunk', bytes),
  thumbnail: () => ipcRenderer.invoke('capture:thumbnail'),
  failed: () => ipcRenderer.invoke('capture:failed'),
}
contextBridge.exposeInMainWorld('captureEngine', bridge)
