import {startLocalizedWindow} from "../state/locale"
import {createRoot} from 'react-dom/client'
import {ReleaseNotesApp} from './ReleaseNotesApp'
import '../help/help.css'
const root = createRoot(document.getElementById('root')!)
void startLocalizedWindow(() => root.render(<ReleaseNotesApp api={window.planrailReleaseNotes??{command:async()=>({ok:false})}}/>))
