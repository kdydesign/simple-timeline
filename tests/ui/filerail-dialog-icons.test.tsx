import {fireEvent, render, screen, within} from '@testing-library/react'
import {afterEach, expect, it, vi} from 'vitest'
import type {FileRailEntry} from '../../src/shared/filerail'
import {setLocale} from '../../src/shared/locale'
import {ConflictDialog, LoginDialog} from '../../src/renderer/filerail/Dialogs'
import {FileEntryIcon} from '../../src/renderer/filerail/FileEntryIcon'
import {NameDialog} from '../../src/renderer/filerail/FileWorkspace'

HTMLDialogElement.prototype.showModal ??= function () { this.open = true }
HTMLDialogElement.prototype.close ??= function () { this.open = false }
afterEach(() => setLocale('ko'))

it.each([
  ['file', 'local', 'en', 'New file', 'File name', 'Local folder', 'Create file'],
  ['directory', 'remote', 'ja', '新規フォルダー', 'フォルダー名', 'リモートフォルダー', 'フォルダーを作成'],
  ['rename', 'remote', 'zh-CN', '重命名', '新名称', '源位置 · 远程服务器 manifest.json', '更改'],
] as const)('shows the real target before the focused %s field', async (kind, side, locale, title, label, context, action) => {
  setLocale(locale)
  const parent = side === 'local' ? 'C:\\Projects\\QA' : '/srv/releases/current'
  const source = {kind:'file' as const, name:'manifest.json', path:parent + '/manifest.json', size:4, modifiedAt:null}
  const location = side === 'local' ? {side,path:parent} : {side,tabId:'session-id',path:parent}
  const apply = vi.fn(async () => {throw new Error('Name is already in use')})
  render(<NameDialog edit={{kind, location, entries:kind === 'rename' ? [source] : []}} busy={false} close={vi.fn()} apply={apply}/>)
  const dialog = within(screen.getByRole('dialog', {name:title}))
  const field = dialog.getByRole('textbox', {name:label})
  const targetPath = kind === 'rename' ? source.path : parent
  expect(field).toHaveFocus()
  expect(field).toHaveAccessibleDescription(context + ' ' + targetPath)
  expect(dialog.getByText(targetPath).compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(field).toHaveValue(kind === 'rename' ? source.name : '')
  if (kind !== 'rename') expect(dialog.getByRole('button', {name:action})).toBeDisabled()
  fireEvent.change(field, {target:{value:'updated'}})
  fireEvent.click(dialog.getByRole('button', {name:action}))
  expect(await dialog.findByRole('alert')).toHaveTextContent('Name is already in use')
  expect(apply).toHaveBeenCalledWith('updated')
})

it('identifies the saved server and endpoint when focusing the password', () => {
  const profile = {id:'qa', name:'QA', username:'operator', host:'qa.example.test', port:2222}
  render(<LoginDialog profile={profile} close={vi.fn()} connect={vi.fn()}/>)
  const field = screen.getByLabelText('비밀번호')
  expect(field).toHaveFocus()
  expect(field).toHaveAccessibleDescription('QA operator@qa.example.test:2222')
  expect(field).toHaveValue('')
})

it.each([
  ['remote', 'local', 'en', 'Download name conflict', 'Source · Remote server', 'Destination · My computer'],
  ['local', 'remote', 'ko', '업로드 중 이름 충돌', '원본 · 내 컴퓨터', '대상 · 원격 서버'],
  ['remote', 'remote', 'zh-CN', '复制时名称冲突', '源位置 · 远程服务器', '目标位置 · 远程服务器'],
  ['local', 'local', 'ja', 'コピー時の名前の競合', 'コピー元 · このコンピューター', 'コピー先 · このコンピューター'],
] as const)('identifies the %s to %s conflict and both full paths in %s', (sourceSide, destinationSide, locale, title, source, target) => {
  setLocale(locale)
  const name = '결과 report.txt'
  const sourcePath = '/long/source/' + name
  const destination = '/long/target/' + name
  render(<ConflictDialog conflict={{id:'test', name, sourceSide, destinationSide, sourcePath, destination, canOverwrite:true}}
    resolve={vi.fn()}/>)
  const dialog = within(screen.getByRole('dialog', {name:title}))
  expect(dialog.getByText(name, {exact:true})).toBeVisible()
  expect(dialog.getByText(sourcePath).parentElement).toContainElement(dialog.getByText(source))
  expect(dialog.getByText(destination).parentElement).toContainElement(dialog.getByText(target))
})

it('shows the connected servers next to identical remote paths', () => {
  const name = 'results.csv'
  const path = '/export/' + name
  const sourceServer = {name:'East', host:'::1', port:2201, username:'east'}
  const destinationServer = {name:'West', host:'qa.test', port:2202, username:'west'}
  render(<ConflictDialog conflict={{id:'cross-tab', name, sourceSide:'remote', destinationSide:'remote',
    sourceServer, destinationServer, sourcePath:path, destination:path, canOverwrite:true}} resolve={vi.fn()}/>)
  const dialog = within(screen.getByRole('dialog', {name:'복사 중 이름 충돌'}))
  for (const [label, server, address] of [
    ['원본 · 원격 서버', 'East', 'east@[::1]:2201'], ['대상 · 원격 서버', 'West', 'west@qa.test:2202'],
  ]) {
    const target = within(dialog.getByText(label).parentElement!)
    expect(target.getByText(server)).toBeVisible()
    expect(target.getByText(address)).toBeVisible()
    expect(target.getByText(path)).toBeVisible()
  }
})

it('selects line icons by extension and preserves the identity of directories and links', () => {
  const items: [FileRailEntry['kind'], string, string][] = [
    ['file','release.TAR.GZ','archive'], ['file','manifest.json','data'], ['file','client.ts','code'],
    ['file','preview.png','image'], ['file','movie.mp4','video'], ['file','music.flac','audio'],
    ['file','deploy.sh','script'], ['file','README.md','document'], ['file','metrics.csv','spreadsheet'],
    ['file','build','file'], ['file','sample.unknown','file'], ['directory','assets.zip','directory'],
    ['symlink','latest.png','symlink'],
  ]
  const {container} = render(<>{items.map(([kind,name]) => <FileEntryIcon key={name} entry={{kind,name}}/>)}</>)
  const icons = [...container.querySelectorAll('svg')]
  expect(icons.map(icon => icon.dataset.format)).toEqual(items.map(([, , format]) => format))
  expect(icons.every(icon => icon.getAttribute('aria-hidden') === 'true')).toBe(true)
  expect(new Set(icons.map(icon => icon.innerHTML)).size).toBe(new Set(items.map(([, , format]) => format)).size)
})
