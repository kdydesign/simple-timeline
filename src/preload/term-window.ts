import { contextBridge, ipcRenderer } from 'electron'
import { termPasteChannel, termWindowChannel, type TermWindowApi } from '../shared/term-window'

contextBridge.exposeInMainWorld('workrailTermWindow', {
  readPaste: frameName => ipcRenderer.invoke(termPasteChannel, frameName),
  prepare: bounds => ipcRenderer.sendSync(termWindowChannel, bounds),
} satisfies TermWindowApi)
