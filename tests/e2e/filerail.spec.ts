import {mkdir, readFile, stat, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {startFileRailServer} from '../fixtures/filerail-sftp'
import {expect, test} from './fixture'

test.use({initialTool:'home'})
test('registers an SFTP server, merges an upload, downloads a file and keeps the session across navigation', async ({desktop})=>{
  const {page,app,profile}=desktop
  const local=join(profile,'local'), remote=join(profile,'remote')
  await mkdir(join(local,'dist','empty'),{recursive:true})
  await mkdir(join(remote,'dist'),{recursive:true})
  await writeFile(join(local,'dist','manifest.json'),'new')
  await writeFile(join(remote,'dist','preserved.txt'),'keep')
  await writeFile(join(remote,'download.txt'),'from server')
  const server=await startFileRailServer(remote)
  try {
    // Only handle this test server's native host-key prompt in the disposable app.
    await app.evaluate(({dialog},port)=>{
      const original=dialog.showMessageBox.bind(dialog)
      dialog.showMessageBox=(async (...args: Parameters<typeof original>)=>{
        const options=args.at(-1) as Electron.MessageBoxOptions
        if(options.detail?.includes('127.0.0.1:'+port) && options.detail.includes('SHA256:'))return {response:1,checkboxChecked:false}
        return original(...args)
      }) as typeof dialog.showMessageBox
    },server.port)
    const dock=page.getByRole('navigation',{name:'WorkRail 도구'})
    await dock.getByRole('button',{name:'FileRail',exact:true}).click()
    await page.getByRole('button',{name:'서버 추가',exact:true}).click()
    const dialog=page.getByRole('dialog',{name:'서버 추가'})
    for(const [label,value] of [['서버 이름','Fixture SFTP'],['호스트',server.host],['포트',String(server.port)],['사용자 이름',server.username],['비밀번호',server.password]]){
      await dialog.getByLabel(label,{exact:true}).fill(value)
    }
    await dialog.locator('summary').click()
    await dialog.getByLabel('내 컴퓨터',{exact:true}).fill(local)
    await dialog.getByRole('button',{name:'저장 후 연결'}).click()
    const left=page.getByRole('region',{name:'내 컴퓨터',exact:true})
    const right=page.getByRole('region',{name:'Fixture SFTP',exact:true})
    await expect(right.locator('[data-name="download.txt"]')).toBeVisible()
    await left.locator('[role=option][data-name="dist"]').click()
    await page.getByRole('button',{name:'업로드',exact:true}).click()
    await expect.poll(()=>readFile(join(remote,'dist','manifest.json'),'utf8').catch(()=>null)).toBe('new')
    expect(await readFile(join(remote,'dist','preserved.txt'),'utf8')).toBe('keep')
    await dock.getByRole('button',{name:'PlanRail',exact:true}).click()
    await dock.getByRole('button',{name:'FileRail',exact:true}).click()
    await right.locator('[role=option][data-name="download.txt"]').click()
    await page.getByRole('button',{name:'다운로드',exact:true}).click()
    await expect.poll(()=>readFile(join(local,'download.txt'),'utf8').catch(()=>null)).toBe('from server')
    const external = join(profile,'outside FileRail')
    const copiedFile = join(external,'copied #1.txt')
    const copiedFolder = join(external,'폴더')
    await mkdir(join(copiedFolder,'empty'), {recursive:true})
    await writeFile(copiedFile,'native clipboard file')
    await writeFile(join(copiedFolder,'nested.txt'),'native clipboard folder')
    await expect(right.getByRole('button',{name:'붙여넣기',exact:true})).toBeEnabled()
    const uriList = [copiedFile,copiedFolder].map(file => pathToFileURL(file).href).join('\r\n') + '\r\n'
    await app.evaluate(async ({clipboard,ClipboardItem},urls) => {
      await clipboard.write([new ClipboardItem({'text/uri-list':urls})])
    },uriList)
    await right.getByRole('listbox').press('ControlOrMeta+v')
    await expect.poll(() => readFile(join(remote,'copied #1.txt'),'utf8').catch(() => null)).toBe('native clipboard file')
    await expect.poll(() => readFile(join(remote,'폴더','nested.txt'),'utf8').catch(() => null)).toBe('native clipboard folder')
    await expect.poll(() => stat(join(remote,'폴더','empty')).then(item => item.isDirectory()).catch(() => false)).toBe(true)
    const profiles=await page.evaluate(()=>window.fileRail!.profiles())
    expect(profiles.map(v=>v.username)).toEqual([server.username])
    expect(JSON.stringify(profiles)).not.toContain(server.password)
  } finally {await server.stop()}
})
