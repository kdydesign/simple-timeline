import {fireEvent, render, screen} from '@testing-library/react'
import {afterEach, expect, it, vi} from 'vitest'
import {ServerDialog} from '../../src/renderer/filerail/ServerDialog'

HTMLDialogElement.prototype.showModal ??= function () { this.open = true }
HTMLDialogElement.prototype.close ??= function () { this.open = false }
afterEach(() => vi.restoreAllMocks())

const profile = {id:'qa', name:'QA', host:'qa.test', port:22, username:'tester'}
function edit(platform = 'Linux x86_64') {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform)
  const save = vi.fn(async () => {})
  render(<ServerDialog profile={profile} close={vi.fn()} save={save}/>)
  return save
}
function field(name: string) {return screen.getByLabelText(name, {exact:true})}
function change(name: string, value: string) {fireEvent.change(field(name), {target:{value}})}
function submit() {fireEvent.click(screen.getByRole('button', {name:'저장'}))}

it('shows both optional folders in the editor even when the server has no saved paths', () => {
  edit()
  for (const name of ['내 컴퓨터 시작 폴더','서버 시작 폴더']) {
    expect(field(name)).toBeVisible()
    expect(field(name).closest('details')).toBeNull()
    expect(field(name)).toHaveValue('')
  }
})

it('describes every invalid field, focuses the first and clears errors as values are corrected', () => {
  const save = edit()
  const invalid = {'서버 이름':'   ', '호스트':'https://qa.test', '포트':'65536', '사용자 이름':'   ',
    '내 컴퓨터 시작 폴더':'relative', '서버 시작 폴더':'C:\\remote'}
  for (const [name, value] of Object.entries(invalid)) change(name, value)
  submit()
  for (const name of Object.keys(invalid)) {
    expect(field(name)).toHaveAttribute('aria-invalid','true')
    expect(field(name)).toHaveAccessibleDescription(/.+/)
  }
  expect(field('서버 이름')).toHaveFocus()
  expect(save).not.toHaveBeenCalled()
  change('서버 이름',' QA ')
  expect(field('서버 이름')).not.toHaveAttribute('aria-invalid','true')
  submit()
  expect(field('호스트')).toHaveFocus()
  for (const [name, value] of Object.entries({'호스트':'2001:db8::2','포트':'65535','사용자 이름':' tester ',
    '내 컴퓨터 시작 폴더':'/work files', '서버 시작 폴더':''})) change(name,value)
  submit()
  expect(save).toHaveBeenCalledExactlyOnceWith({name:'QA', host:'2001:db8::2', port:65535, username:'tester', localStart:'/work files'}, undefined)
})

it.each(['D:/Work Files', '\\\\fileserver\\shared\\folder'])('accepts a fully qualified Windows local path %s alongside a POSIX server path', path => {
  const save = edit('Win32')
  change('내 컴퓨터 시작 폴더','\\folder')
  submit()
  expect(field('내 컴퓨터 시작 폴더')).toHaveFocus()
  expect(field('내 컴퓨터 시작 폴더')).toHaveAttribute('aria-invalid','true')
  change('내 컴퓨터 시작 폴더',path)
  change('서버 시작 폴더','/srv/Project Files')
  submit()
  expect(save).toHaveBeenCalledOnce()
  expect(save.mock.calls[0]).toEqual([{name:'QA', host:'qa.test', port:22, username:'tester', localStart:path, remoteStart:'/srv/Project Files'}, undefined])
})

it('explains an invalid Windows folder name under a valid drive or network share', () => {
  const save = edit('Win32')
  change('내 컴퓨터 시작 폴더','D:/Work?/build')
  submit()
  expect(field('내 컴퓨터 시작 폴더')).toHaveFocus()
  expect(field('내 컴퓨터 시작 폴더')).toHaveAccessibleDescription(/폴더 이름.*문자/)
  change('내 컴퓨터 시작 폴더','\\\\server\\share\\nul.txt')
  expect(field('내 컴퓨터 시작 폴더')).toHaveAccessibleDescription(/예약/)
  expect(save).not.toHaveBeenCalled()
})
