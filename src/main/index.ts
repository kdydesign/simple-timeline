import {app} from 'electron'
import {claimDesktopInstance} from './desktop-launch'
import {developmentMemberOptions,profileDirectory} from './profile'

const appData = app.getPath('appData')
const options = developmentMemberOptions({packaged:app.isPackaged,development:process.env.NODE_ENV==='development',args:process.argv,appData})
const launch = claimDesktopInstance(options?.profileDir ?? profileDirectory(appData))
if (launch) void import('./bootstrap').then(({bootstrap}) => bootstrap(launch,options)).catch(error => {
  console.error('Startup failed',error)
  app.exit(1)
})
