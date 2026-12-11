import { contextBridge, ipcRenderer } from 'electron'
import type { CaptureEngineBridge } from '../shared/capture-engine'

// Each channel has a handler only on the specific window performing that operation.
const bridge: CaptureEngineBridge = {
  config: () => ipcRenderer.invoke('capture:config'),
  choose: rect => ipcRenderer.invoke('capture:choose', rect),
  stop: () => ipcRenderer.invoke('capture:stop'),
  chunk: bytes => ipcRenderer.invoke('capture:chunk', bytes),
  thumbnail: () => ipcRenderer.invoke('capture:thumbnail'),
  failed: () => ipcRenderer.invoke('capture:failed'),
}
contextBridge.exposeInMainWorld('captureEngine', bridge)
