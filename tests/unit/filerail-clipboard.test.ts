import { ClipboardItem } from 'electron'
import { expect, it, vi } from 'vitest'
import { FileClipboard, clipboardPaths } from '../../src/main/filerail/clipboard'

class Item {
  readonly types: string[]
  constructor(private readonly values: Record<string,string>) { this.types = Object.keys(values) }
  async getType(type: string) { return new Blob([this.values[type]]) }
}
vi.mock('electron', () => ({get ClipboardItem() { return Item }}))

it('uses the native copied-files format and discards stale FileRail selections', async () => {
  let items: Electron.ClipboardItem[] = []
  const clipboard = new FileClipboard<string>({
    read: async () => items,
    write: async values => { items = values },
  })
  const paths = ['/remote/one']
  await clipboard.copy('tab', paths); paths[0] = 'changed'
  expect(await clipboard.read()).toEqual({external:false,source:'tab',paths:['/remote/one']})
  items = [new ClipboardItem({'text/uri-list':'#comment\r\nfile:///tmp/a%20b\r\nhttps://example.org/ignored\r\nfile:///tmp/%ED%95%9C\r\n'})]
  if (process.platform !== 'win32') expect(await clipboard.read()).toEqual({external:true,paths:['/tmp/a b','/tmp/한']})
  items = []
  expect(await clipboard.read()).toEqual({external:true,paths:[]})
})

it('decodes multiple Explorer paths including UNC targets, escapes and Unicode', () => {
  expect(clipboardPaths('file:///C:/Engineering/a%20b%23.txt\r\nfile://server/share/%ED%95%9C\r\n', true))
    .toEqual(['C:\\Engineering\\a b#.txt', '\\\\server\\share\\한'])
})

it('waits for a recent copy before reading a paste arriving in the same event loop', async () => {
  let items: Electron.ClipboardItem[] = []
  let finish!: () => void
  const nativeWrite = new Promise<void>(resolve => { finish = resolve })
  const clipboard = new FileClipboard<string>({
    read: async () => items,
    write: async values => { await nativeWrite; items = values },
  })
  const copied = clipboard.copy('tab', ['/remote/file'])
  const pasted = clipboard.read()
  finish(); await copied
  expect(await pasted).toEqual({external:false,source:'tab',paths:['/remote/file']})
})
