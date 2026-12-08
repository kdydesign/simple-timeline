import {mkdir, readFile, realpath, stat, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {startFileRailServer} from '../fixtures/filerail-sftp'
import type {Locator} from 'playwright'
import {expect, test, type Desktop} from './fixture'

test.use({initialTool:'home'})

type TestServer = Awaited<ReturnType<typeof startFileRailServer>>

async function openFileRail({page, app}: Desktop, server: TestServer) {
  // Accept only the disposable loopback server's native host-key prompt.
  await app.evaluate(({dialog}, port) => {
    const original = dialog.showMessageBox.bind(dialog)
    dialog.showMessageBox = (async (...args: Parameters<typeof original>) => {
      const options = args.at(-1) as Electron.MessageBoxOptions
      if (options.detail?.includes('127.0.0.1:' + port) && options.detail.includes('SHA256:')) {
        return {response:1, checkboxChecked:false}
      }
      return original(...args)
    }) as typeof dialog.showMessageBox
  }, server.port)
  await page.getByRole('navigation', {name:'WorkRail 도구'}).getByRole('button', {name:'FileRail', exact:true}).click()
}

async function addServer({page}: Desktop, server: TestServer, name: string, local: string, remote = '/') {
  await page.getByRole('button', {name:'서버', exact:true}).click()
  await page.getByRole('menuitem', {name:'서버 추가', exact:true}).click()
  const dialog = page.getByRole('dialog', {name:'서버 추가'})
  for (const [label, value] of [
    ['서버 이름', name], ['호스트', server.host], ['포트', String(server.port)],
    ['사용자 이름', server.username], ['비밀번호', server.password],
  ]) {
    await dialog.getByLabel(label, {exact:true}).fill(value)
  }
  await dialog.locator('summary').click()
  await dialog.getByLabel('내 컴퓨터', {exact:true}).fill(local)
  await dialog.getByLabel('서버', {exact:true}).fill(remote)
  await dialog.getByRole('button', {name:'저장 후 연결'}).click()
  await expect(page.getByRole('region', {name, exact:true}).getByRole('listbox', {name:'파일 목록'})).toBeVisible()
}

async function bounds(locator: Locator) {
  await expect(locator).toBeVisible()
  return (await locator.boundingBox())!
}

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
    await openFileRail(desktop, server)
    await addServer(desktop, server, 'Fixture SFTP', local)
    const dock=page.getByRole('navigation',{name:'WorkRail 도구'})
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

const fileRow = (pane: Locator, name: string) => pane.locator('[role="option"]').filter({has:pane.page().getByText(name, {exact:true})})
const address = (pane: Locator) => pane.getByRole('combobox', {name:'폴더 주소'})
const fileList = (pane: Locator) => pane.getByRole('listbox', {name:'파일 목록'})

async function enterPath(pane: Locator, path: string) {
  await address(pane).fill(path)
  await address(pane).press('Enter')
}

async function assertTopAligned(pane: Locator) {
  const tree = pane.getByRole('navigation', {name:'폴더 트리'})
  const firstFile = fileList(pane).getByRole('option').first()
  const nextFile = fileList(pane).getByRole('option').nth(1)
  const first = await bounds(firstFile)
  const next = await bounds(nextFile)
  const header = await bounds(pane.locator('.fr-list .fr-head'))
  const treeRow = await bounds(tree.locator('.fr-tree-row').first())
  expect(Math.abs(first.y - header.y - header.height)).toBeLessThanOrEqual(2)
  expect(Math.abs(next.y - first.y - first.height)).toBeLessThanOrEqual(2)
  expect(Math.abs(treeRow.y - first.y)).toBeLessThanOrEqual(2)
  expect(first.height).toBeLessThan(36)
  const [chevron, icon, label] = await Promise.all([
    bounds(tree.locator('.fr-chevron').first()), bounds(tree.locator('.fr-node svg').first()),
    bounds(tree.locator('.fr-node span').first()),
  ])
  expect(Math.abs(icon.x - chevron.x - chevron.width)).toBeLessThan(8)
  expect(label.x - icon.x - icon.width).toBeGreaterThanOrEqual(0)
  expect(label.x - icon.x - icon.width).toBeLessThan(9)
}

test('lays out compact server tabs, editable paths and independently resizable folder trees', async ({desktop}, info) => {
  const {page, profile} = desktop
  const local = join(process.env.FILERAIL_EXAMPLE_PARENT ?? profile, '작업실')
  const remote = join(profile, 'server')
  const project = '/release'
  const longFile = '2026-12-08-release-validation-desktop-client-checklist.md'
  // The optional screenshot directory must be new. Never write into an existing example folder.
  await mkdir(local)
  const canonicalLocal = await realpath(local)
  await mkdir(join(local, '디자인'))
  await mkdir(join(local, '문서'))
  await writeFile(join(local, longFile), 'Release checklist')
  await writeFile(join(local, 'manifest.json'), '{"version":"2.0.0"}')
  await mkdir(join(remote, 'release', 'archive'), {recursive:true})
  await mkdir(join(remote, 'release', 'assets'))
  await writeFile(join(remote, 'release', 'README.md'), 'Release contents')
  await writeFile(join(remote, 'release', 'release.json'), '{"version":"2.0.0"}')
  const server = await startFileRailServer(remote)
  try {
    await page.setViewportSize({width:1400, height:840})
    await openFileRail(desktop, server)
    const firstName = '배포 서버'
    await addServer(desktop, server, firstName, local, project)
    const left = page.getByRole('region', {name:'내 컴퓨터', exact:true})
    const right = page.getByRole('region', {name:firstName, exact:true})
    await expect(address(left)).toHaveValue(canonicalLocal)
    await expect(address(right)).toHaveValue(project)
    await assertTopAligned(left)
    await assertTopAligned(right)

    const center = page.getByRole('separator', {name:'로컬과 서버 영역 크기'})
    const localGrip = left.getByRole('separator', {name:'폴더 트리 너비'})
    const serverGrip = right.getByRole('separator', {name:'폴더 트리 너비'})
    const original = await bounds(localGrip)
    const other = await bounds(serverGrip)
    const outer = await bounds(center)
    await page.mouse.move(original.x + original.width / 2, original.y + original.height / 2)
    await page.mouse.down()
    await page.mouse.move(original.x + 70, original.y + original.height / 2, {steps:8})
    await page.mouse.up()
    expect((await bounds(localGrip)).x).toBeGreaterThan(original.x + 40)
    expect((await bounds(serverGrip)).x).toBe(other.x)
    expect((await bounds(center)).x).toBe(outer.x)

    await enterPath(left, join(local, '디자인'))
    await expect(left.getByText('빈 폴더입니다.')).toBeVisible()
    await left.getByRole('button', {name:'폴더 경로 목록'}).click()
    await left.getByRole('listbox', {name:'폴더 경로 목록'}).getByRole('option', {name:canonicalLocal, exact:true}).click()
    await expect(fileRow(left, longFile)).toBeVisible()
    await enterPath(right, project + '/missing')
    await expect(right.getByRole('alert')).toBeVisible()
    await expect(fileRow(right, 'README.md')).toBeVisible()
    await enterPath(right, project + '/archive')
    await expect(right.getByText('빈 폴더입니다.')).toBeVisible()
    await expect(right.getByRole('alert')).toHaveCount(0)
    await right.getByRole('button', {name:'상위 폴더'}).click()
    await expect(fileRow(right, 'README.md')).toBeVisible()

    const picker = page.locator('.fr-strip').getByRole('button', {name:'서버', exact:true})
    await expect(picker).toHaveText('서버')
    await expect(picker.locator('svg').first()).toBeVisible()
    const tabs = page.getByRole('tablist', {name:'서버 탭'})
    const firstTab = tabs.getByRole('tab', {name:firstName, exact:true})
    const initialWidth = (await bounds(firstTab)).width
    const longName = '프로덕션 릴리즈 검증을 위한 매우 긴 이름의 파일 서버'
    await addServer(desktop, server, longName, local, project)
    const longTab = tabs.getByRole('tab', {name:longName})
    await expect(longTab).toHaveAttribute('aria-selected', 'true')
    expect((await bounds(firstTab)).width).toBe(initialWidth)
    const tabWidth = (await bounds(longTab)).width
    expect(tabWidth).toBeLessThan(230)
    await page.setViewportSize({width:860, height:680})
    const menuButton = await bounds(picker)
    const lastTab = await bounds(tabs.locator('.fr-tab').last())
    expect(menuButton.x - lastTab.x - lastTab.width).toBeLessThan(14)
    expect(menuButton.x).toBeGreaterThanOrEqual(lastTab.x + lastTab.width - 1)
    expect(menuButton.y + menuButton.height / 2).toBeCloseTo(lastTab.y + lastTab.height / 2, 0)
    await firstTab.click()

    const file = fileRow(left, longFile)
    const name = file.locator('.fr-name span').first()
    expect(await name.evaluate(el => el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow === 'ellipsis')).toBe(true)
    await name.hover()
    await expect(page.getByRole('tooltip').getByText(longFile, {exact:true})).toBeVisible()
    const date = file.locator('.fr-modified')
    const dateText = (await date.innerText()).trim()
    expect(dateText).toMatch(/\d{4}/)
    expect(dateText).toMatch(/\d{1,2}:\d{2}:\d{2}/)
    await date.scrollIntoViewIfNeeded()
    expect(await date.evaluate(el => el.clientWidth >= el.scrollWidth)).toBe(true)
    await expect(date).toBeInViewport({ratio:0.99})
    await page.setViewportSize({width:1400, height:840})
    await expect(date).toHaveText(dateText)

    await picker.click()
    await page.getByRole('menuitem', {name:longName + ' 편집'}).click()
    const edit = page.getByRole('dialog')
    await expect(edit.getByLabel('서버 이름', {exact:true})).toHaveValue(longName)
    await edit.getByLabel('서버 이름', {exact:true}).fill('검토 서버')
    await edit.getByRole('button', {name:'저장', exact:true}).click()
    await expect(firstTab).toHaveAttribute('aria-selected', 'true')
    await expect(tabs.getByRole('tab', {name:'검토 서버'})).toBeVisible()
    await tabs.getByRole('button', {name:'검토 서버 탭 닫기'}).click()
    await picker.click()
    await page.getByRole('menuitem', {name:/^검토 서버.*fixture/}).click()
    const login = page.getByRole('dialog', {name:'서버 연결'})
    await login.getByLabel('비밀번호').fill(server.password)
    await login.getByRole('button', {name:'연결', exact:true}).click()
    await expect(page.getByRole('region', {name:'검토 서버'}).getByRole('listbox', {name:'파일 목록'})).toBeVisible()
    await firstTab.click()

    // Read the painted outer margin through any transparent wrapper, in both theme palettes.
    const dock = page.getByRole('navigation', {name:'WorkRail 도구'})
    async function marginColor(tool: Locator) {
      return tool.evaluate(el => {
        const box = el.getBoundingClientRect()
        let layer = document.elementFromPoint(box.left + 3, box.top + 3)
        while (layer) {
          const style = getComputedStyle(layer)
          if (style.backgroundImage !== 'none' || style.backgroundColor !== 'rgba(0, 0, 0, 0)') {
            return [style.backgroundColor, style.backgroundImage]
          }
          layer = layer.parentElement
        }
        return []
      })
    }
    for (const theme of ['light', 'dark']) {
      await page.evaluate(value => { document.documentElement.dataset.theme = value }, theme)
      await dock.getByRole('button', {name:'TermRail', exact:true}).click()
      const terminal = page.locator('.termrail')
      await expect(terminal).toBeVisible()
      const expected = await marginColor(terminal)
      const panelColor = await terminal.locator('.termrail-work').evaluate(el => getComputedStyle(el).backgroundColor)
      expect(expected).toHaveLength(2)
      await dock.getByRole('button', {name:'FileRail', exact:true}).click()
      await expect(right).toBeVisible()
      const explorer = page.locator('.filerail')
      expect(await marginColor(explorer)).toEqual(expected)
      for (const layer of [explorer, explorer.locator('.fr-board'), center]) {
        await expect(layer).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
      }
      for (const pane of [left, right]) await expect(pane).toHaveCSS('background-color', panelColor)
    }
    const footer = page.locator('.fr-status:visible')
    await expect(footer).toContainText('SFTP 연결됨')
    const footerBounds = await bounds(footer)
    const frame = await bounds(page.locator('.filerail'))
    expect(Math.abs(footerBounds.x - frame.x)).toBeLessThanOrEqual(2)
    expect(Math.abs(footerBounds.width - frame.width)).toBeLessThanOrEqual(2)
    expect(Math.abs(footerBounds.y + footerBounds.height - frame.y - frame.height)).toBeLessThanOrEqual(2)
    await left.locator('.fr-list').evaluate(el => { el.scrollLeft = 0 })
    await page.mouse.move(1, 1)
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await page.screenshot({path:info.outputPath('filerail-explorer.png')})
  } finally {
    await server.stop()
  }
})

test('confirms real drag-and-drop uploads and downloads before transferring into the chosen directory', async ({desktop}) => {
  const {page, profile} = desktop
  const local = join(profile, 'local')
  const remote = join(profile, 'server')
  await mkdir(local)
  const canonicalLocal = await realpath(local)
  await mkdir(join(remote, 'incoming'), {recursive:true})
  await writeFile(join(local, 'brief.txt'), 'Upload this file')
  await writeFile(join(remote, 'review.txt'), 'Download this file')
  const server = await startFileRailServer(remote)
  try {
    await openFileRail(desktop, server)
    await addServer(desktop, server, 'Fixture SFTP', local)
    const left = page.getByRole('region', {name:'내 컴퓨터', exact:true})
    const right = page.getByRole('region', {name:'Fixture SFTP', exact:true})
    const upload = () => fileRow(left, 'brief.txt').dragTo(fileRow(right, 'incoming'))
    const list = fileList(left)
    const size = await bounds(list)
    const download = () => fileRow(right, 'review.txt').dragTo(list, {targetPosition:{x:10, y:size.height - 12}})
    for (const operation of [
      {action:upload, title:'업로드', source:join(canonicalLocal, 'brief.txt'), directory:'/incoming', target:join(remote, 'incoming', 'brief.txt'), contents:'Upload this file'},
      {action:download, title:'다운로드', source:'/review.txt', directory:canonicalLocal, target:join(local, 'review.txt'), contents:'Download this file'},
    ]) {
      const dialog = page.getByRole('dialog', {name:operation.title + ' 확인'})
      await operation.action()
      await expect(dialog).toContainText(operation.source)
      await expect(dialog).toContainText(operation.directory)
      await expect(stat(operation.target)).rejects.toMatchObject({code:'ENOENT'})
      await dialog.getByRole('button', {name:'취소', exact:true}).click()
      await expect(dialog).toHaveCount(0)
      await expect(stat(operation.target)).rejects.toMatchObject({code:'ENOENT'})
      await operation.action()
      await dialog.getByRole('button', {name:operation.title, exact:true}).click()
      await expect.poll(() => readFile(operation.target, 'utf8').catch(() => undefined)).toBe(operation.contents)
    }
    await expect(fileRow(left, 'review.txt')).toBeVisible()
  } finally {
    await server.stop()
  }
})

test('uploads operating-system files from the Home widget and confirms remote deletion', async ({desktop}, info) => {
  const {page, profile} = desktop
  const remote = join(profile, 'remote')
  const folder = join(remote, '배포')
  await mkdir(join(folder, 'releases'), {recursive:true})
  await mkdir(join(folder, 'assets'))
  await writeFile(join(folder, 'README.md'), 'Release notes')
  await writeFile(join(folder, 'manifest.json'), '{}')
  const server = await startFileRailServer(remote)
  try {
    await page.setViewportSize({width:1440, height:1000})
    const widget = page.getByRole('region', {name:'FileRail', exact:true})
    await expect(widget.getByRole('combobox')).toBeDisabled()
    await openFileRail(desktop, server)
    await addServer(desktop, server, '배포 서버', profile)
    const dock = page.getByRole('navigation', {name:'WorkRail 도구'})
    await dock.getByRole('button', {name:'Home', exact:true}).click()
    await widget.getByRole('combobox').selectOption({label:'배포 서버'})
    const login = page.getByRole('dialog', {name:'서버 연결'})
    await login.getByLabel('비밀번호').fill(server.password)
    await login.getByRole('button', {name:'연결', exact:true}).click()
    await widget.getByRole('listbox').getByRole('option', {name:/배포/}).dblclick()
    await expect(widget.getByRole('option', {name:/manifest.json/})).toBeVisible()

    const localFile = join(profile, 'build-info.txt')
    await writeFile(localFile, 'Home upload')
    const input = page.locator('input[data-test-drop]')
    await page.evaluate(() => {
      const input = document.createElement('input')
      input.type = 'file'
      input.hidden = true
      input.dataset.testDrop = 'true'
      document.body.appendChild(input)
    })
    await input.setInputFiles(localFile)
    const drop = () => widget.getByRole('listbox').evaluate(list => {
      const files = document.querySelector<HTMLInputElement>('input[data-test-drop]')!.files!
      const dataTransfer = new DataTransfer()
      dataTransfer.items.add(files[0])
      list.dispatchEvent(new DragEvent('drop', {bubbles:true, cancelable:true, dataTransfer}))
    })
    await drop()
    const entry = widget.getByRole('option', {name:/build-info.txt/})
    await expect(entry).toBeVisible()
    expect(await readFile(join(folder, 'build-info.txt'), 'utf8')).toBe('Home upload')
    await drop()
    const conflict = page.getByRole('dialog', {name:'같은 이름의 항목이 있습니다.'})
    await expect(conflict).toHaveCount(1)
    await conflict.getByRole('button', {name:'건너뛰기'}).click()
    await expect(widget.getByText('작업 중…')).toHaveCount(0)
    await expect(page.getByRole('dialog')).toHaveCount(0)

    await entry.click()
    const status = await bounds(page.getByRole('region', {name:'PlanRail 상태'}))
    const node = await bounds(page.getByRole('region', {name:'Node 작업'}))
    const box = await bounds(widget)
    expect(Math.abs(status.x - box.x)).toBeLessThanOrEqual(1)
    expect(Math.abs(node.x + node.width - box.x - box.width)).toBeLessThanOrEqual(1)
    expect(box.y).toBeGreaterThanOrEqual(status.y + status.height)
    const home = await bounds(page.getByRole('main', {name:'Home'}))
    expect(home.y + home.height - box.y - box.height).toBeLessThan(25)
    await page.screenshot({path:info.outputPath('home-filerail.png')})
    await entry.press('Delete')
    const deletion = page.getByRole('dialog', {name:'서버에서 영구 삭제'})
    await expect(deletion.getByText('/배포/build-info.txt')).toBeVisible()
    await deletion.getByRole('button', {name:'취소'}).click()
    expect(await readFile(join(folder, 'build-info.txt'), 'utf8')).toBe('Home upload')
    await entry.press('Delete')
    await deletion.getByRole('button', {name:'서버에서 영구 삭제'}).click()
    await expect(entry).toHaveCount(0)
    await expect(stat(join(folder,'build-info.txt'))).rejects.toMatchObject({code:'ENOENT'})

    await dock.getByRole('button', {name:'FileRail', exact:true}).click()
    await dock.getByRole('button', {name:'Home', exact:true}).click()
    await expect(widget.getByRole('option', {name:/manifest.json/})).toBeVisible()
  } finally {await server.stop()}
})
