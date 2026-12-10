import {posix, win32} from 'node:path'
import {act, fireEvent, render, screen, waitFor, within} from '@testing-library/react'
import {expect, it, vi} from 'vitest'
import {AddressBar} from '../../src/renderer/filerail/AddressBar'
import {useExplorer} from '../../src/renderer/filerail/useExplorer'
import type {FileRailApi, FileRailSide} from '../../src/shared/filerail'

const local = {side:'local'} as const
const remote = {side:'remote',tabId:'qa'} as const
function Pane({api, side}: {api: Pick<FileRailApi,'browse'>; side: FileRailSide}) {
  const explorer = useExplorer(api,side,true)
  return <section aria-label={side.side}>
    <AddressBar explorer={explorer} busy={false}/>
    <ul>{explorer.listing?.entries.map(entry => <li key={entry.name}>{entry.name}</li>)}</ul>
    {explorer.error && <p role="alert">{explorer.error}</p>}
  </section>
}

it('navigates typed and suggested addresses per pane, retaining the old listing on error or Escape', async () => {
  const browse = vi.fn<FileRailApi['browse']>(async (side, target) => {
    const home = side.side === 'local' ? 'C:\\Users\\tester' : '/home/user'
    const paths = side.side === 'local' ? win32 : posix
    const path = 'address' in target ? target.address : 'path' in target ? target.path : home
    if (path === 'missing') throw Error('Folder not found')
    return {path, root:paths.parse(path).root, parent:paths.dirname(path), home, entries:[{
      path:path + '/file', name:'file in ' + path, kind:'file', size:1, modifiedAt:0,
    }]}
  })
  const api = {browse}
  // Both panes load on mount. Flush the listing effects before simulating input.
  await act(async () => {
    render(<><Pane api={api} side={local}/><Pane api={api} side={remote}/></>)
  })
  const left = within(screen.getByRole('region',{name:'local'}))
  const right = within(screen.getByRole('region',{name:'remote'}))
  const address = left.getByRole('combobox',{name:'폴더 주소'})
  await waitFor(() => expect(address).toHaveValue('C:\\Users\\tester'))
  const target = 'D:\\Work files\\보고서'
  const enter = async (value:string) => {
    await act(async () => { fireEvent.change(address,{target:{value}}) })
    await act(async () => { fireEvent.keyDown(address,{key:'Enter'}) })
  }
  await enter(target)
  expect(await left.findByText('file in ' + target)).toBeVisible()
  expect(browse).toHaveBeenCalledWith(local,{address:target})
  expect(right.getByRole('combobox')).toHaveValue('/home/user')

  await enter('missing')
  expect(await left.findByRole('alert')).toHaveTextContent('Folder not found')
  expect(address).toHaveValue(target)
  expect(left.getByText('file in ' + target)).toBeVisible()
  const calls = browse.mock.calls.length
  fireEvent.change(address,{target:{value:'unfinished'}})
  fireEvent.keyDown(address,{key:'Escape'})
  expect(address).toHaveValue(target)
  expect(browse).toHaveBeenCalledTimes(calls)

  fireEvent.click(left.getByRole('button',{name:'폴더 경로 목록'}))
  const historyMenu = screen.getByRole('listbox',{name:'폴더 경로 목록'})
  expect(screen.getByRole('region',{name:'local'})).not.toContainElement(historyMenu)
  expect(address).toHaveFocus()
  expect(within(historyMenu).getByRole('option',{name:'D:\\Work files'})).toBeVisible()
  expect(within(historyMenu).getByRole('option',{name:'D:\\'})).toBeVisible()
  expect(within(historyMenu).queryByRole('option',{name:'missing'})).toBeNull()
  fireEvent.keyDown(address,{key:'ArrowDown'})
  fireEvent.keyDown(address,{key:'Enter'})
  await waitFor(() => expect(address).toHaveValue('C:\\Users\\tester'))
  expect(left.queryByRole('alert')).toBeNull()
  expect(browse).toHaveBeenLastCalledWith(local,{path:'C:\\Users\\tester'})

  fireEvent.click(right.getByRole('button',{name:'폴더 경로 목록'}))
  const remoteMenu = screen.getByRole('listbox',{name:'폴더 경로 목록'})
  expect(within(remoteMenu).queryByRole('option',{name:target})).toBeNull()
  fireEvent.click(within(remoteMenu).getByRole('option',{name:'/home'}))
  await waitFor(() => expect(right.getByRole('combobox')).toHaveValue('/home'))
})
