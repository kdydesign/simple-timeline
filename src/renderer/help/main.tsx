import {startLocalizedWindow} from "../state/locale"
import {createRoot} from 'react-dom/client'
import {HelpApp} from './HelpApp'
import './help.css'
performance.mark('help-module-ready')
const root = createRoot(document.getElementById('root')!)
void startLocalizedWindow(() => root.render(<HelpApp api={window.planrailHelp??{command:async()=>({ok:false})}}/> ))
