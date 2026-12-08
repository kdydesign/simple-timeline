import {contextBridge,ipcRenderer} from 'electron'
import {helpChannel,helpOpened,type HelpApi} from '../shared/help'
const started=performance.now()
contextBridge.exposeInMainWorld('planrailHelp',{
 command:async(command,reading,openId)=>{
  try{return await ipcRenderer.invoke(helpChannel,command,...(reading===undefined?[]:[reading]),...(openId===undefined?[]:[openId]))}
  catch{return {ok:false}}
 },
 onOpen(listener){const handler=()=>listener();ipcRenderer.on(helpOpened,handler);return()=>ipcRenderer.removeListener(helpOpened,handler)},
} satisfies HelpApi)

void ipcRenderer.invoke(helpChannel,'preload-timing',{timeOrigin:performance.timeOrigin,started,completed:performance.now()}).catch(()=>{})

import type {LocaleReader, LocaleState} from '../shared/locale-preference'
contextBridge.exposeInMainWorld('workrailLocaleReader', {
  read: () => ipcRenderer.invoke('workrail:locale', 'read'),
  onChange: callback => {
    const listener = (_event: Electron.IpcRendererEvent, state: LocaleState) => callback(state)
    ipcRenderer.on('workrail:locale-changed', listener)
    return () => ipcRenderer.removeListener('workrail:locale-changed', listener)
  },
} satisfies LocaleReader)
