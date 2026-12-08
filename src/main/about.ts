import {tr} from '../shared/locale'
import {app,dialog,nativeImage} from 'electron'
// An unparented native dialog is visible even when the main window is in the tray.
export function createAbout(icon: string): () => void {
  let open=false
  return () => {
    if(open)return
    open=true
    void (async()=>{
      try {
        await dialog.showMessageBox({
          type:'info',title:tr('WorkRail 정보'),message:'WorkRail',
          detail:[tr('버전 {0}',app.getVersion()),tr('일정과 개발 환경을 관리하는 팀 도구'),tr('개발자: daeyong'),'Copyright © 2026 daeyong'].join('\n'),
          icon:nativeImage.createFromPath(icon),buttons:[tr('닫기')],defaultId:0,cancelId:0,noLink:true,
        })
      } catch { /* Keep the running editor intact if the OS cannot show the dialog. */ }
      finally {open=false}
    })()
  }
}
