import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { ClipboardItem } from 'electron'

const selectionFormat = 'web application/x-workrail-filerail-selection'
const fileFormat = 'text/uri-list'

export function clipboardPaths(uriList: string, windows = process.platform === 'win32') {
  const paths: string[] = []
  for (const line of uriList.split(/\r?\n/u)) {
    if (!line.startsWith('file:')) continue
    try {
      const file = fileURLToPath(line, {windows})
      if (!file.includes('\0')) paths.push(file)
    } catch { /* Ignore malformed URLs and non-local hosts on POSIX. */ }
  }
  return paths
}

export class FileClipboard<T> {
  private pendingWrite = Promise.resolve()
  private selection?: {token:string, source:T, paths:string[]}
  constructor(private readonly clipboard: Pick<Electron.Clipboard, 'read' | 'write'>) {}

  copy(source: T, paths: readonly string[]) {
    const token = randomUUID()
    const selection = {token, source, paths:[...paths]}
    const write = this.pendingWrite.then(async () => {
      await this.clipboard.write([new ClipboardItem({[selectionFormat]: token})])
      this.selection = selection
    })
    this.pendingWrite = write.catch(() => {})
    return write
  }

  async read(): Promise<{source:T, paths:string[], external:false} | {paths:string[], external:true}> {
    await this.pendingWrite
    const items = await this.clipboard.read()
    const selection = this.selection
    const internal = items.find(item => item.types.includes(selectionFormat))
    if (internal && selection && await (await internal.getType(selectionFormat)).text() === selection.token)
      return {source:selection.source, paths:[...selection.paths], external:false}
    const paths: string[] = []
    // Electron maps Explorer CF_HDROP and Finder's copied file URLs to this main-process format.
    for (const item of items) {
      if (item.types.includes(fileFormat)) {
        const uris = await (await item.getType(fileFormat)).text()
        for (const path of clipboardPaths(uris)) paths.push(path)
      }
    }
    return {external:true, paths}
  }
}
