import {openPackagedPlanrail} from './packaged-navigation'
import {runNsis,userProgramsDirectory} from './packaged-installer'
import {test,expect} from '@playwright/test'
import {_electron,type ElectronApplication} from 'playwright'
import {execFileSync,spawn,spawnSync} from 'node:child_process'
import {existsSync,realpathSync} from 'node:fs'
import {readFile,writeFile,mkdir,readdir,rm} from 'node:fs/promises'
import {basename,join,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {runInstallerProcess} from './installer-process'
import {windowsPowerShellEnvironment} from '../../src/main/windows-login-startup'
const powershell=join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe')
const powershell32=join(process.env.SystemRoot??'C:\\Windows','SysWOW64','WindowsPowerShell','v1.0','powershell.exe')
const envFor=(extra:NodeJS.ProcessEnv={}):Record<string,string>=>Object.fromEntries(Object.entries({...process.env,...extra}).filter((entry):entry is [string,string]=>typeof entry[1]==='string'&&entry[0]!=='ELECTRON_RUN_AS_NODE'))
const command=(script:string,extra:NodeJS.ProcessEnv={})=>execFileSync(powershell,['-NoLogo','-NoProfile','-NonInteractive','-Command',script],{env:windowsPowerShellEnvironment(envFor(extra)),encoding:'utf8',timeout:30000}).trim()
const waitExit=(child:ReturnType<typeof spawn>)=>new Promise<number|null>((done,reject)=>{const timer=setTimeout(()=>reject(Error('Child exit timeout')),15000);child.once('error',reject);child.once('exit',code=>{clearTimeout(timer);done(code)})})
test('actual0.8.0 manual migration and assisted startup choices preserve OS disable, committed data, update and uninstall contracts',async({},info)=>{
 test.setTimeout(360000)
 if(process.platform!=='win32'||process.arch!=='x64'||process.env.GITHUB_ACTIONS!=='true'||process.env.RUNNER_ENVIRONMENT!=='github-hosted')throw Error('Disposable GitHub Windows VM required')
 const appData=command("[Environment]::GetFolderPath('ApplicationData')"),profile=join(appData,'SimpleTimeline')
 if(existsSync(profile))throw Error('Refusing an existing profile')
 const base=JSON.parse(await readFile('release/release-manifest.json','utf8')),legacy=JSON.parse(await readFile('artifacts/windows-legacy-startup/release-manifest.json','utf8'))
 expect(legacy.sourceSha).toBe('bde6edf63b8f16f6be4943f864aca2e585339245');expect(legacy.version).toBe('0.8.0')
 const directory=join(process.env.RUNNER_TEMP!,'Planrail startup path 🛤 '+Date.now()),exe=join(directory,'Planrail.exe'),installer=resolve('release',base.installer)
 const startupSource=await readFile('resources/windows/login-startup.ps1','utf8'),gateSource=await readFile('resources/windows/install-gate.ps1','utf8')
 const foreignModules=execFileSync('pwsh.exe',['-NoProfile','-NonInteractive','-Command','[IO.Path]::Combine($PSHOME,"Modules")'],{env:envFor(),encoding:'utf8',timeout:30000}).trim()
 const contaminated=(extra:NodeJS.ProcessEnv={})=>({...windowsPowerShellEnvironment(envFor(extra)),PSModulePath:foreignModules})
 const startup=(action:string)=>JSON.parse(command(startupSource,{PLANRAIL_STARTUP_ACTION:action,PLANRAIL_STARTUP_TARGET:exe}))
 const gate=(manual:boolean)=>spawnSync(powershell,['-NoLogo','-NoProfile','-NonInteractive','-Command',gateSource],{env:contaminated({PLANRAIL_INSTALL_TARGET:exe,PLANRAIL_INSTALL_MANUAL:manual?'1':'0'}),encoding:'utf8',timeout:55000})
 const silent=(file=installer,args:string[]=[])=>runNsis(file,['/S',...args],windowsPowerShellEnvironment(envFor()))
 let interactiveAttempt=0
 const interactive=async(startup:'On'|'Off'|'Keep'='Keep',expectFailure=false,selectDirectory?:string)=>{
  const args=['-NoProfile','-NonInteractive','-File',resolve('scripts/testing/windows-installer-ui.ps1'),'-Installer',installer,'-Startup',startup,'-EvidenceDirectory',info.outputPath('installer-ui-'+(++interactiveAttempt))]
  if(expectFailure)args.push('-ExpectFailure')
  if(selectDirectory)args.push('-SelectDirectory',selectDirectory)
  const result=JSON.parse((await runInstallerProcess('pwsh.exe',args,{encoding:'utf8',timeout:140000})).stdout)
  const expected=selectDirectory?join(userProgramsDirectory(),'Workrail'):directory
  expect(result.initialDirectory.toLowerCase()).toBe(expected.toLowerCase())
  expect(basename(result.initialDirectory)).toBe(basename(expected))
  return result
 }
 const windowsVersion=command('$PSVersionTable.PSVersion.ToString()');expect(windowsVersion).toMatch(/^5\.1\./)
 const evidence:Record<string,unknown>={sourceSha:base.sourceSha,legacySourceSha:legacy.sourceSha,legacyInstallerSha256:legacy.sha256,executionPolicy:command('Get-ExecutionPolicy'),windowsPowerShell:windowsVersion,inheritedModulePath:process.env.PSModulePath??null,foreignModules,nativeModuleCommands:JSON.parse(command('Get-Command Add-Type,Get-CimInstance,Get-ExecutionPolicy,Get-Acl,Set-Acl,ConvertTo-Json | Select-Object Name,ModuleName,@{Name="ModulePath";Expression={$_.Module.Path}} | ConvertTo-Json -Compress')),windowsAnsiCodePage:command('[Text.Encoding]::Default.CodePage'),unicodeInstallationPath:directory,cases:[]}
 const cases=evidence.cases as unknown[]
 let instance:ElectronApplication|undefined,restoreAcl:string|undefined,hadFailure=false
 const launch=async(path=exe,args:string[]=[])=>{instance=await _electron.launch({chromiumSandbox:true,executablePath:path,args,env:envFor(),timeout:30000});const page=await instance.firstWindow();await openPackagedPlanrail(page);return page}
 const close=async()=>{if(!instance)return;await instance.evaluate(({app})=>app.exit(0)).catch(()=>{});await instance.close().catch(()=>{});instance=undefined}
 // Observe both promises immediately and finish the installer before cleanup.
 // Report its actual failure ahead of a secondary close timeout.
 const replaceRunning=async()=>{
  const closed=instance!.waitForEvent('close')
  const [exit,installation]=await Promise.allSettled([closed,interactive()])
  if(installation.status==='rejected')throw installation.reason
  if(exit.status==='rejected')throw exit.reason
  instance=undefined
  return installation.value
 }
 const snapshot=async()=>{const page=await instance!.firstWindow();return page.evaluate(async()=>{const result=await window.simpleTimeline.getSnapshot();if(!result.ok)throw Error('DB unavailable');return result.data})}
 const uninstall=async()=>{const file=(await readdir(directory)).find(p=>p.startsWith('Uninstall')&&p.endsWith('.exe'));if(!file)throw Error('Uninstaller missing');runNsis(join(directory,file),['/S']);await expect.poll(()=>existsSync(exe),{timeout:30000}).toBe(false)}
 await mkdir(info.outputDir,{recursive:true})
 try{
  const gateRegression=await runInstallerProcess(powershell,['-NoLogo','-NoProfile','-NonInteractive','-File',resolve('scripts/testing/windows-install-gate-state.test.ps1')],{env:windowsPowerShellEnvironment(envFor()),encoding:'utf8',timeout:30000})
  evidence.gateStateRegression=gateRegression.stdout.trim().split(/\r?\n/)
  cases.push('WindowsPS5 held-handle exit-state regression')
  // Actual WindowsPS5 helpers must resolve native modules even under a pwsh7 parent.
  const contaminatedRead=spawnSync(powershell,['-NoLogo','-NoProfile','-NonInteractive','-Command',startupSource],{env:contaminated({PLANRAIL_STARTUP_ACTION:'Read',PLANRAIL_STARTUP_TARGET:exe}),encoding:'utf8',timeout:30000})
  expect(contaminatedRead.status,contaminatedRead.stderr).toBe(0)
  expect(JSON.parse(contaminatedRead.stdout)).toMatchObject({selected:null,registered:false});cases.push('WindowsPS native modules under inherited pwsh module path')
  expect(startup('Read')).toMatchObject({selected:null,registered:false})
  silent(resolve('artifacts/windows-legacy-startup',legacy.installer),['/D='+directory]);expect(startup('Read').registered).toBe(false)
  // A real old binary from a different path remains alive; helper only scopes its target.
  let page=await launch(resolve('artifacts/windows-legacy-startup/win-unpacked/Planrail.exe'))
  const otherMainPid=await instance!.evaluate(()=>process.pid)
  expect(gate(true).status).toBe(0);expect(await instance!.evaluate(()=>process.pid)).toBe(otherMainPid);expect(instance!.process().exitCode).toBeNull();await close();cases.push('other-path process untouched')
  page=await launch();expect(await instance!.evaluate(({app})=>app.getVersion())).toBe('0.8.0')
  await page.getByRole('button',{name:'프로젝트 추가',exact:true}).click();await page.getByLabel('프로젝트 이름',{exact:true}).fill('commit before manual install');await page.getByRole('button',{name:'저장',exact:true}).click();await expect(page.locator('.saving-shield')).toHaveCount(0)
  await page.getByRole('button',{name:'프로젝트 추가',exact:true}).click();await page.getByLabel('프로젝트 이름',{exact:true}).fill('discard old draft')
  const native=gateSource.match(/Add-Type -TypeDefinition @'\r?\n[\s\S]*?\r?\n'@/)![0]
  // GetFullPath retains aliases; independently resolve the installed image through Node.
  const nodeCanonical=realpathSync.native(exe)
  // On Windows process() can be cmd.exe; inspector globals identify Electron main.
  const electronMain=await instance!.evaluate(()=>({pid:process.pid,execPath:process.execPath}))
  const launcherPid=instance!.process().pid
  evidence.nativeIdentity={rawRequestedPath:exe,nodeCanonical,expectedPid:electronMain.pid,mainExecPath:electronMain.execPath,launcherPid}
  const encodedIdentity=command(native+`
$p=[PlanrailProcess]::new([int]$env:PLANRAIL_TEST_PID,$true)
try {
 $requested=[IO.Path]::GetFullPath($env:PLANRAIL_TEST_TARGET)
 $canonical=[PlanrailProcess]::Canonical($requested)
 $ownerDenied=$false;$timeDenied=$false
 try{$p.StopLegacy($p.Path,'S-1-0-0',$p.Created)}catch{$ownerDenied=$_.Exception.InnerException -is [InvalidOperationException]}
 try{$p.StopLegacy($p.Path,$p.Owner,($p.Created+1))}catch{$timeDenied=$_.Exception.InnerException -is [InvalidOperationException]}
 $report=@{requestedPath=$requested;canonicalTarget=$canonical;processPath=$p.Path;pid=$p.Id;owner=$p.Owner;currentOwner=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value;created=[string]$p.Created;ownerDenied=$ownerDenied;timeDenied=$timeDenied}
 # ASCII transport preserves Unicode diagnostics under WindowsPS5's console code page.
 [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($report|ConvertTo-Json -Compress)))
} finally {$p.Dispose()}`,{PLANRAIL_TEST_PID:String(electronMain.pid),PLANRAIL_TEST_TARGET:exe})
  const identity=JSON.parse(Buffer.from(encodedIdentity,'base64').toString('utf8'))
  evidence.nativeIdentity={rawRequestedPath:exe,nodeCanonical,expectedPid:electronMain.pid,mainExecPath:electronMain.execPath,launcherPid,...identity}
  expect(nodeCanonical).toContain('🛤')
  expect(identity.canonicalTarget).toContain('🛤');expect(identity.processPath).toContain('🛤')
  expect(identity.canonicalTarget.toLowerCase()).toBe(nodeCanonical.toLowerCase())
  expect(identity.processPath.toLowerCase()).toBe(nodeCanonical.toLowerCase())
  expect(identity.pid).toBe(electronMain.pid);expect(identity.owner).toBe(identity.currentOwner)
  expect(identity.ownerDenied).toBe(true);expect(identity.timeDenied).toBe(true)
  expect(await instance!.evaluate(()=>process.pid)).toBe(electronMain.pid)
  expect(instance!.process().exitCode).toBeNull();cases.push('non-ACP native process/final image paths match exact installation; owner and creation-time mismatches rejected')
  // Denied image inspection must abort BEFORE replacement and keep the old process alive.
  restoreAcl=command('(Get-Acl -LiteralPath $env:PLANRAIL_ACL_TARGET).Sddl',{PLANRAIL_ACL_TARGET:exe})
  const beforeHash=createHash('sha256').update(await readFile(exe)).digest('hex')
  command('$a=Get-Acl -LiteralPath $env:PLANRAIL_ACL_TARGET;$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User;$rule=[Security.AccessControl.FileSystemAccessRule]::new($sid,[Security.AccessControl.FileSystemRights]::ReadData,[Security.AccessControl.AccessControlType]::Deny);$a.AddAccessRule($rule);Set-Acl -LiteralPath $env:PLANRAIL_ACL_TARGET -AclObject $a',{PLANRAIL_ACL_TARGET:exe})
  expect((await interactive('Keep',true)).exitCode).not.toBe(0);expect(instance!.process().exitCode).toBeNull()
  command('$a=Get-Acl -LiteralPath $env:PLANRAIL_ACL_TARGET;$a.SetSecurityDescriptorSddlForm($env:PLANRAIL_ACL_SDDL);Set-Acl -LiteralPath $env:PLANRAIL_ACL_TARGET -AclObject $a',{PLANRAIL_ACL_TARGET:exe,PLANRAIL_ACL_SDDL:restoreAcl});restoreAcl=undefined
  expect(createHash('sha256').update(await readFile(exe)).digest('hex')).toBe(beforeHash);cases.push('identity permission failure aborts before replacement')
  const diagnostic=await readFile('scripts/testing/windows-install-gate-diagnostics.ps1','utf8')
  evidence.gateArchitecture=[]
  for(const engine of [powershell,powershell32]){
   const probe=spawnSync(engine,['-NoLogo','-NoProfile','-NonInteractive','-Command',native+'\n'+diagnostic],{env:windowsPowerShellEnvironment(envFor({PLANRAIL_TEST_TARGET:exe})),encoding:'utf8',timeout:30000})
   let detail:unknown
   try{detail=JSON.parse(Buffer.from(probe.stdout.trim(),'base64').toString('utf8'))}catch{detail=null}
   ;(evidence.gateArchitecture as unknown[]).push({engine,status:probe.status,stdout:probe.stdout,stderr:probe.stderr,error:probe.error?.message,detail})
  }
  const oldUi=await replaceRunning()
  expect(oldUi.initialChecked).toBe(true);expect(startup('Read')).toMatchObject({selected:true,registered:true,disabled:false});cases.push('actual pinned0.8.0 manually replaced, default checked')
  page=await launch(exe,['--planrail-autostart']);expect(await instance!.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/index.html'))!.isVisible())).toBe(false)
  expect(await waitExit(spawn(exe,['--planrail-autostart'],{env:envFor(),stdio:'ignore'}))).toBe(0);expect(await instance!.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/index.html'))!.isVisible())).toBe(false)
  expect(await waitExit(spawn(exe,[],{env:envFor(),stdio:'ignore'}))).toBe(0);await expect.poll(()=>instance!.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/index.html'))!.isVisible())).toBe(true)
  expect((await snapshot()).projects.map(p=>p.name)).toEqual(['commit before manual install'])
  await page.getByRole('button',{name:'프로젝트 추가',exact:true}).click();await page.getByLabel('프로젝트 이름',{exact:true}).fill('discard current draft')
  const currentUi=await replaceRunning();expect(currentUi.initialChecked).toBe(true);cases.push('supported version graceful manual exit discards draft')
  command('$k=[Microsoft.Win32.Registry]::CurrentUser.CreateSubKey("Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run");$k.SetValue("Planrail",[byte[]](3,0,0,0,0,0,0,0,0,0,0,0),[Microsoft.Win32.RegistryValueKind]::Binary);$k.Dispose()')
  await launch();expect(startup('Read').disabled).toBe(true);await close()
  expect((await interactive()).initialChecked).toBe(false);expect(startup('Read')).toMatchObject({selected:true,registered:true,disabled:true});cases.push('OS-disabled launch and interactive reinstall preserved')
  expect(startup('On')).toMatchObject({selected:true,registered:true,disabled:false})
  silent(installer,['--updated']);expect(startup('Read').registered).toBe(true)
  expect(startup('Off')).toMatchObject({selected:false,registered:false})
  silent(installer,['--updated']);expect(startup('Read')).toMatchObject({selected:false,registered:false})
  expect((await interactive()).initialChecked).toBe(false);expect(startup('Read')).toMatchObject({selected:false,registered:false});cases.push('explicit OFF and ON survive updated and interactive installs')
  await launch();expect((await snapshot()).projects.map(p=>p.name)).toEqual(['commit before manual install']);await close()
  const db=join(profile,'data/timeline.sqlite3'),dbHash=createHash('sha256').update(await readFile(db)).digest('hex')
  await uninstall();expect(startup('Read')).toMatchObject({selected:null,registered:false});expect(createHash('sha256').update(await readFile(db)).digest('hex')).toBe(dbHash)
  const freshUi=await interactive('Off',false,directory)
  expect(freshUi.initialChecked).toBe(true);expect(existsSync(exe)).toBe(true)
  expect(startup('Read')).toMatchObject({selected:false,registered:false});await uninstall()
  evidence.freshUiDirectories={initial:freshUi.initialDirectory,selected:freshUi.selectedDirectory}
  cases.push('actual uninstall cleans registration, retains DB; fresh default is editable to a space/Unicode path and unchecked install persists OFF')
  evidence.pass=true
 }catch(error){
  hadFailure=true
  const child=error as {stdout?:unknown;stderr?:unknown}
  evidence.failure={message:String(error),stdout:String(child.stdout??''),stderr:String(child.stderr??'')}
  throw error
 }finally{
  const cleanupErrors:string[]=[]
  const cleanup=async(label:string,action:()=>unknown|Promise<unknown>)=>{try{await action()}catch(error){cleanupErrors.push(`${label}: ${String(error)}`)}}
  if(restoreAcl)await cleanup('restore image ACL',()=>command('$a=Get-Acl -LiteralPath $env:PLANRAIL_ACL_TARGET;$a.SetSecurityDescriptorSddlForm($env:PLANRAIL_ACL_SDDL);Set-Acl -LiteralPath $env:PLANRAIL_ACL_TARGET -AclObject $a',{PLANRAIL_ACL_TARGET:exe,PLANRAIL_ACL_SDDL:restoreAcl}))
  await cleanup('close fixture app',close)
  // Only the fresh profile created in this disposable VM is removed.
  await cleanup('remove fixture profile',()=>rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:200}))
  await cleanup('remove fixture install directory',()=>rm(directory,{recursive:true,force:true,maxRetries:10,retryDelay:200}))
  evidence.cleanupErrors=cleanupErrors
  if(cleanupErrors.length)evidence.pass=false
  await cleanup('write evidence',()=>writeFile(info.outputPath('startup-manual-installer-validation.json'),JSON.stringify(evidence,null,2)+'\n'))
  if(!hadFailure&&cleanupErrors.length)throw Error(cleanupErrors.join('\n'))
 }
})
