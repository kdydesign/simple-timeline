import { contextBridge, ipcRenderer } from 'electron'
import type { CaptureEngineBridge, SelectorView } from '../shared/capture-engine'

// Each channel has a handler only on the specific window performing that operation.
const bridge: CaptureEngineBridge = {
  ready: revision => ipcRenderer.invoke('capture:ready', revision),
  onSelectorChange(callback) {
    const listener = (_event: Electron.IpcRendererEvent, config: SelectorView) => callback(config)
    ipcRenderer.on('capture:selector-changed', listener)
    return () => { ipcRenderer.removeListener('capture:selector-changed', listener) }
  },
  config: () => ipcRenderer.invoke('capture:config'),
  choose: (rect, revision) => ipcRenderer.invoke('capture:choose', {rect, revision}),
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
