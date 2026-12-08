import {startLocalizedWindow} from "./state/locale"
import { createRoot } from 'react-dom/client'
import { App } from './App'
performance.mark('timeline-module-ready')
const root = createRoot(document.getElementById('root')!)
void startLocalizedWindow(() => root.render(<App initialTool="home" />))
