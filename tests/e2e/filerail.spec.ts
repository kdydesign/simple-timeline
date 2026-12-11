import {mkdir, readdir, readFile, realpath, stat, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {startFileRailServer} from '../fixtures/filerail-sftp'
import type {Locator} from 'playwright'
import {expect, test, type Desktop} from './fixture'

test.use({initialTool:'home'})

type TestServer = Awaited<ReturnType<typeof startFileRailServer>>

async function copyNativeFiles({app}: Desktop, paths: string[]) {
  const uriList = paths.map(file => pathToFileURL(file).href).join('\r\n') + '\r\n'
  await app.evaluate(async ({clipboard, ClipboardItem}, urls) => {
    await clipboard.write([new ClipboardItem({'text/uri-list':urls})])
  }, uriList)
}

async function prepareNativeDrop(list: Locator, path: string) {
  const input = await list.page().evaluateHandle(() => {
    const input = document.createElement('input')
    input.type = 'file'
    input.hidden = true
    document.body.appendChild(input)
    return input
  })
  await input.setInputFiles(path)
  return () => list.evaluate((element, input) => {
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(input.files![0])
    element.dispatchEvent(new DragEvent('drop', {bubbles:true, cancelable:true, dataTransfer}))
  }, input)
}

// Real SFTP replies stop at this byte offset until the test releases them.
function holdAfter(bytes: number) {
  let paused = false
  let release!: () => void
  const resume = new Promise<void>(resolve => { release = resolve })
  return {
    isPaused: () => paused,
    release,
    reply(offset: number) {
      if (offset < bytes) return
      paused = true
      return resume
    },
  }
}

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
  await page.locator('.fr-strip').getByRole('button', {name:'서버 추가', exact:true}).click()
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
  const {page,profile}=desktop
  const local=join(profile,'local'), remote=join(profile,'remote')
  await mkdir(join(local,'dist','empty'),{recursive:true})
  await mkdir(join(remote,'dist'),{recursive:true})
  await writeFile(join(local,'dist','manifest.json'),'new')
  await writeFile(join(remote,'dist','preserved.txt'),'keep')
  await writeFile(join(remote,'download.txt'),'from server')
  const server=await startFileRailServer(remote)
  try {
    await openFileRail(desktop, server)
    const saved = page.getByRole('region', {name:'서버', exact:true})
    await expect(saved.getByText('등록된 서버가 없습니다.')).toBeVisible()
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
    await copyNativeFiles(desktop, [copiedFile, copiedFolder])
    await right.getByRole('listbox').press('ControlOrMeta+v')
    await expect.poll(() => readFile(join(remote,'copied #1.txt'),'utf8').catch(() => null)).toBe('native clipboard file')
    await expect.poll(() => readFile(join(remote,'폴더','nested.txt'),'utf8').catch(() => null)).toBe('native clipboard folder')
    await expect.poll(() => stat(join(remote,'폴더','empty')).then(item => item.isDirectory()).catch(() => false)).toBe(true)
    const profiles=await page.evaluate(()=>window.fileRail!.profiles())
    expect(profiles.map(v=>v.username)).toEqual([server.username])
    expect(JSON.stringify(profiles)).not.toContain(server.password)
    await expect(right.getByRole('button',{name:'붙여넣기',exact:true})).toBeEnabled()
    await page.getByRole('button', {name:'Fixture SFTP 탭 닫기'}).click()
    const savedServer = saved.getByRole('listitem').filter({hasText:'Fixture SFTP'})
    await expect(savedServer.getByText(server.host + ':' + server.port, {exact:true})).toBeVisible()
    await savedServer.getByRole('button', {name:'연결'}).click()
    const login = page.getByRole('dialog', {name:'서버 연결'})
    const password = login.getByLabel('비밀번호')
    await expect(password).toHaveValue('')
    await expect(password).toHaveAccessibleDescription('Fixture SFTP ' + server.username + '@' + server.host + ':' + server.port)
    await password.fill(server.password)
    await login.getByRole('button', {name:'연결',exact:true}).click()
    await right.getByRole('button', {name:'새 파일'}).click()
    const create = page.getByRole('dialog', {name:'새 파일'})
    const fileName = create.getByLabel('파일 이름')
    await expect(fileName).toHaveAccessibleDescription('원격 폴더 /')
    await fileName.fill('draft.txt')
    await create.getByRole('button', {name:'파일 만들기'}).click()
    await fileRow(right, 'draft.txt').click()
    await right.getByRole('button', {name:'이름 변경'}).click()
    const rename = page.getByRole('dialog', {name:'이름 변경'})
    const newName = rename.getByLabel('새 이름')
    await expect(newName).toHaveAccessibleDescription(/원본.*서버.*draft\.txt.*\/draft\.txt/u)
    await newName.fill('published.txt')
    await rename.getByRole('button', {name:'변경',exact:true}).click()
    await expect(fileRow(right, 'published.txt')).toBeVisible()
    expect((await stat(join(remote, 'published.txt'))).isFile()).toBe(true)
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
    await page.getByRole('listbox', {name:'폴더 경로 목록'}).getByRole('option', {name:canonicalLocal, exact:true}).click()
    await expect(fileRow(left, longFile)).toBeVisible()
    await enterPath(right, project + '/missing')
    await expect(right.getByRole('alert')).toBeVisible()
    await expect(fileRow(right, 'README.md')).toBeVisible()
    await enterPath(right, project + '/archive')
    await expect(right.getByText('빈 폴더입니다.')).toBeVisible()
    await expect(right.getByRole('alert')).toHaveCount(0)
    await right.getByRole('button', {name:'상위 폴더'}).click()
    await expect(fileRow(right, 'README.md')).toBeVisible()

    const strip = page.locator('.fr-strip')
    const serverListTab = strip.getByRole('tab', {name:'서버 목록', exact:true})
    await expect(strip.getByRole('button', {name:'서버 선택', exact:true})).toHaveCount(0)
    const add = strip.getByRole('button', {name:'서버 추가', exact:true})
    await expect(add.locator('svg')).toBeVisible()
    const originalAdd = await bounds(add)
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
    expect((await bounds(add)).x).toBe(originalAdd.x)
    await page.setViewportSize({width:860, height:680})
    const addButton = await bounds(add)
    const stripBounds = await bounds(strip)
    expect(addButton.y).toBeGreaterThanOrEqual(stripBounds.y)
    expect(addButton.y + addButton.height).toBeLessThanOrEqual(stripBounds.y + stripBounds.height)
    expect(stripBounds.x + stripBounds.width - addButton.x - addButton.width).toBeLessThan(8)
    await expect(add).toBeInViewport({ratio:1})
    await firstTab.click()
    expect((await bounds(add)).x).toBe(addButton.x)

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

    await serverListTab.click()
    await expect(fileRow(left, longFile)).toBeVisible()
    await page.screenshot({path:info.outputPath('filerail-servers.png')})
    await page.getByRole('button', {name:longName + ' 수정', exact:true}).click()
    const edit = page.getByRole('dialog')
    await expect(edit.getByLabel('서버 이름', {exact:true})).toHaveValue(longName)
    await expect(edit.getByLabel('내 컴퓨터 시작 폴더', {exact:true})).toHaveValue(local)
    const remoteStart = edit.getByLabel('서버 시작 폴더', {exact:true})
    await expect(remoteStart).toHaveValue(project)
    await remoteStart.fill('relative')
    await edit.getByRole('button', {name:'저장', exact:true}).click()
    await expect(remoteStart).toHaveAttribute('aria-invalid', 'true')
    await expect(remoteStart).toBeFocused()
    await page.screenshot({path:info.outputPath('filerail-server-validation.png')})
    await remoteStart.fill(project)
    await edit.getByLabel('서버 이름', {exact:true}).fill('검토 서버')
    await edit.getByRole('button', {name:'저장', exact:true}).click()
    await expect(serverListTab).toHaveAttribute('aria-selected', 'true')
    await expect(tabs.getByRole('tab', {name:'검토 서버'})).toBeVisible()
    await tabs.getByRole('button', {name:'검토 서버 탭 닫기'}).click()
    await serverListTab.click()
    await page.getByRole('listitem').filter({hasText:'검토 서버'}).getByRole('button', {name:'연결', exact:true}).click()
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
    await page.setViewportSize({width:1707, height:719})
    const widget = page.getByRole('region', {name:'FileRail 서버', exact:true})
    await expect(widget.getByRole('combobox')).toBeDisabled()
    await openFileRail(desktop, server)
    await addServer(desktop, server, '배포 서버', profile)
    const dock = page.getByRole('navigation', {name:'WorkRail 도구'})
    await dock.getByRole('button', {name:'Home', exact:true}).click()
    const picker = widget.getByRole('combobox')
    const serverOption = page.getByRole('listbox', {name:'등록된 서버 선택'}).getByRole('option', {name:'배포 서버'})
    const pickerBounds = await bounds(picker)
    await picker.click()
    await serverOption.click()
    const login = page.getByRole('dialog', {name:'서버 연결'})
    await expect(login.getByLabel('비밀번호')).toBeFocused()
    await login.getByRole('button', {name:'취소'}).click()
    await expect(picker).toBeFocused()
    expect(await bounds(picker)).toEqual(pickerBounds)
    await picker.press('ArrowDown')
    await serverOption.click()
    await login.getByLabel('비밀번호').fill(server.password)
    await login.getByRole('button', {name:'연결', exact:true}).click()
    await widget.getByRole('listbox').getByRole('option', {name:/배포/}).dblclick()
    await expect(widget.getByRole('option', {name:/manifest.json/})).toBeVisible()

    const localFile = join(profile, 'build-info.txt')
    await writeFile(localFile, 'Home upload')
    const drop = await prepareNativeDrop(widget.getByRole('listbox'), localFile)
    await drop()
    const entry = widget.getByRole('option', {name:/build-info.txt/})
    await expect(entry).toBeVisible()
    expect(await readFile(join(folder, 'build-info.txt'), 'utf8')).toBe('Home upload')
    await drop()
    const conflict = page.getByRole('dialog', {name:'업로드 중 이름 충돌'})
    await expect(conflict).toHaveCount(1)
    await conflict.getByRole('button', {name:'건너뛰기'}).click()
    await expect(widget.getByText('작업 중…')).toHaveCount(0)
    await expect(page.getByRole('dialog')).toHaveCount(0)

    const disconnect = widget.getByRole('button', {name:'연결 해제'})
    await expect(disconnect).toHaveClass(/workrail-link/)
    await expect(disconnect.locator('svg')).toHaveAttribute('aria-hidden', 'true')
    await entry.click()
    await entry.press('ArrowDown')
    const selected = widget.getByRole('listbox').getByRole('option', {selected:true})
    await expect(selected).toBeFocused()
    await expect(selected).toHaveCSS('outline-style', 'none')
    await expect(selected).toHaveCSS('box-shadow', 'none')
    await expect(selected).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    const list = widget.locator('.fr-list')
    expect(await list.evaluate(el => el.scrollHeight > el.clientHeight && el.clientHeight >= 50)).toBe(true)
    const status = await bounds(page.getByRole('region', {name:'PlanRail 상태'}))
    const node = await bounds(page.getByRole('region', {name:'Node 작업'}))
    const capture = await bounds(page.getByRole('region', {name:'영역 캡처'}))
    const post = await bounds(page.getByRole('region', {name:'PostRail 즐겨찾기'}))
    const box = await bounds(widget)
    await info.attach('compact-home-panels', {
      body:JSON.stringify({viewport:page.viewportSize(), planRail:status, fileRail:box}),
      contentType:'application/json',
    })
    expect(Math.abs(status.height - box.height)).toBeLessThanOrEqual(1)
    expect(Math.abs(status.x - capture.x)).toBeLessThanOrEqual(1)
    expect(Math.abs(status.width - capture.width)).toBeLessThanOrEqual(1)
    expect(Math.abs(node.x - box.x)).toBeLessThanOrEqual(1)
    expect(Math.abs(post.x + post.width - box.x - box.width)).toBeLessThanOrEqual(1)
    expect(box.y).toBeGreaterThanOrEqual(status.y + status.height)
    await page.screenshot({path:info.outputPath('home-filerail.png')})

    await page.setViewportSize({width:850, height:600})
    await expect.poll(async () => Math.abs((await bounds(widget)).height -
      (await bounds(page.getByRole('region', {name:'PlanRail 상태'}))).height)).toBeLessThanOrEqual(1)
    await widget.scrollIntoViewIfNeeded()
    await expect(disconnect).toBeInViewport()
    await page.setViewportSize({width:1850, height:1000})
    await expect.poll(async () => (await bounds(widget)).height).toBeGreaterThan(box.height)
    const expanded = await bounds(widget)
    const home = await bounds(page.getByRole('main', {name:'Home'}))
    expect(Math.abs(home.y + home.height - expanded.y - expanded.height)).toBeLessThan(25)
    await entry.click()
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

test('shows the filename, direction and written byte percentage while an SFTP transfer waits', async ({desktop}, info) => {
  const {page, profile} = desktop
  const local = join(profile, 'local')
  const remote = join(profile, 'remote')
  const size = 4 * 1024 * 1024
  const upload = holdAfter(size / 4)
  const download = holdAfter(size / 4)
  await mkdir(local)
  await mkdir(remote)
  await writeFile(join(local, 'upload.bin'), Buffer.alloc(size, 0x55))
  await writeFile(join(remote, 'upload.bin'), 'previous version')
  await writeFile(join(remote, 'download.bin'), Buffer.alloc(size, 0x44))
  await writeFile(join(local, 'download.bin'), 'previous local version')
  const server = await startFileRailServer(remote, (request, offset) =>
    (request === 'WRITE' ? upload : download).reply(offset))
  try {
    await openFileRail(desktop, server)
    await addServer(desktop, server, '진행률 서버', local)
    const left = page.getByRole('region', {name:'내 컴퓨터', exact:true})
    const right = page.getByRole('region', {name:'진행률 서버', exact:true})
    const footer = page.locator('.fr-status:visible')
    const bar = footer.getByRole('progressbar', {name:'파일 전송 진행률', includeHidden:true})
    for (const [name, direction, source, destination, gate] of [
      ['upload.bin', '업로드', left, remote, upload],
      ['download.bin', '다운로드', right, local, download],
    ] as const) {
      await fileRow(source, name).click()
      await page.getByRole('button', {name:direction, exact:true}).click()
      const conflict = page.getByRole('dialog', {name:direction + ' 중 이름 충돌'})
      await expect(conflict).toBeVisible()
      await expect(bar).toHaveAttribute('aria-valuetext', direction + ' · ' + name + ' · 이름 충돌 · 선택 대기')
      await expect(bar).not.toHaveAttribute('aria-valuenow', /.+/)
      if (direction === '다운로드') await page.screenshot({path:info.outputPath('filerail-download-conflict.png')})
      await conflict.getByRole('button', {name:'덮어쓰기', exact:true}).click()
      await expect.poll(gate.isPaused).toBe(true)
      await expect(bar).toHaveAttribute('aria-valuetext', new RegExp(direction + ' · ' + name + ' · [1-9]\\d?%'))
      const stage = (await readdir(destination)).find(file => /^\.workrail-.+\.part$/u.test(file))
      expect(stage).toBeDefined()
      const written = (await stat(join(destination, stage!))).size
      expect(written / size).toBeCloseTo(0.25, 1)
      // ssh2 acknowledges complete write buffers, whereas a partially acknowledged
      // buffer can already occupy space on the fixture's disk.
      const diskPercent = Math.floor(100 * written / size)
      await expect.poll(async () => Math.abs(Number(await bar.getAttribute('aria-valuenow')) - diskPercent)).toBeLessThanOrEqual(2)
      if (direction === '업로드') {
        await page.getByRole('tab', {name:'서버 목록', exact:true}).click()
        await page.getByRole('button', {name:'진행률 서버 삭제', exact:true}).click()
        const removal = page.getByRole('dialog', {name:'서버 삭제'})
        await expect(removal).toContainText(server.host)
        await removal.getByRole('button', {name:'취소', exact:true}).click()
        await page.getByRole('button', {name:'진행률 서버 삭제', exact:true}).click()
        await removal.getByRole('button', {name:'삭제', exact:true}).click()
        await expect(page.getByText('등록된 서버가 없습니다.', {exact:true})).toBeVisible()
        expect(await page.evaluate(() => window.fileRail!.profiles())).toEqual([])
        await page.getByRole('tab', {name:'진행률 서버', exact:true}).click()
      }
      gate.release()
      await expect.poll(() => stat(join(destination, name)).then(file => file.size).catch(() => 0)).toBe(size)
      await expect(bar).toHaveCount(0)
      expect((await readFile(join(destination, name))).equals(await readFile(join(direction === '업로드' ? local : remote, name)))).toBe(true)
    }
  } finally {
    upload.release()
    download.release()
    await server.stop()
  }
})

test('finishes a Home clipboard batch and its conflict before disconnecting only the Home session', async ({desktop}) => {
  const {page, profile} = desktop
  const local = join(profile, 'local')
  const remote = join(profile, 'remote')
  const folder = join(remote, 'inbox')
  await mkdir(local)
  await mkdir(folder, {recursive:true})
  const first = join(local, 'first.bin')
  const collision = join(local, 'collision.txt')
  const last = join(local, '마지막 #1.txt')
  const rejected = join(local, 'after-disconnect.txt')
  const payload = Buffer.alloc(2 * 1024 * 1024, 0x46)
  await writeFile(first, payload)
  await writeFile(collision, 'new version')
  await writeFile(join(folder, 'collision.txt'), 'original version')
  await writeFile(last, 'last file in the accepted batch')
  await writeFile(rejected, 'new request after disconnect')
  const upload = holdAfter(payload.length / 2)
  const server = await startFileRailServer(remote, (request, offset) => request === 'WRITE' ? upload.reply(offset) : undefined)
  try {
    await openFileRail(desktop, server)
    await addServer(desktop, server, '공유 서버', local)
    const dock = page.getByRole('navigation', {name:'WorkRail 도구'})
    const widget = page.getByRole('region', {name:'FileRail 서버', exact:true})
    const select = widget.getByRole('combobox', {name:'등록된 서버 선택'})
    await dock.getByRole('button', {name:'Home', exact:true}).click()
    await select.click()
    await page.getByRole('listbox', {name:'등록된 서버 선택'}).getByRole('option', {name:'공유 서버'}).click()
    const login = page.getByRole('dialog', {name:'서버 연결'})
    await login.getByLabel('비밀번호').fill(server.password)
    await login.getByRole('button', {name:'연결', exact:true}).click()
    const list = fileList(widget)
    await fileRow(widget, 'inbox').dblclick()
    await expect(fileRow(widget, 'collision.txt')).toBeVisible()
    await copyNativeFiles(desktop, [first, collision, last])
    await list.press('ControlOrMeta+v')
    await expect.poll(upload.isPaused).toBe(true)
    const disconnect = widget.getByRole('button', {name:'연결 해제', exact:true})
    await disconnect.click()
    await expect(disconnect).toBeDisabled()
    await expect(select).toBeDisabled()
    await expect(widget.getByText('작업이 끝나면 연결을 해제합니다.')).toBeVisible()
    await copyNativeFiles(desktop, [rejected])
    await list.press('ControlOrMeta+v')
    const drop = await prepareNativeDrop(list, rejected)
    await drop()
    await expect(stat(join(folder, 'after-disconnect.txt'))).rejects.toMatchObject({code:'ENOENT'})
    upload.release()
    const conflict = page.getByRole('dialog', {name:'업로드 중 이름 충돌'})
    await expect(conflict).toContainText('/inbox/collision.txt')
    await expect(stat(join(folder, '마지막 #1.txt'))).rejects.toMatchObject({code:'ENOENT'})
    await conflict.getByRole('button', {name:'건너뛰기'}).click()
    await expect(select).toBeEnabled()
    await expect(select).toHaveText('서버 선택')
    await expect(list).toHaveCount(0)
    expect((await readFile(join(folder, 'first.bin'))).equals(payload)).toBe(true)
    expect(await readFile(join(folder, 'collision.txt'), 'utf8')).toBe('original version')
    expect(await readFile(join(folder, '마지막 #1.txt'), 'utf8')).toBe('last file in the accepted batch')
    expect(await readdir(folder)).not.toContain('after-disconnect.txt')
    await dock.getByRole('button', {name:'FileRail', exact:true}).click()
    const mainRemote = page.getByRole('region', {name:'공유 서버', exact:true})
    await fileRow(mainRemote, 'inbox').dblclick()
    await expect(fileRow(mainRemote, '마지막 #1.txt')).toBeVisible()
    await expect(page.locator('.fr-status:visible')).toContainText('SFTP 연결됨')
  } finally {
    upload.release()
    await server.stop()
  }
})
