import {Archive, Braces, File, FileCode, FileSpreadsheet, FileText, Film, Folder, Image, Link, Music2, Terminal} from 'lucide-react'
import type {FileRailEntry} from '../../shared/filerail'
import './file-icons.css'

const icons = {archive:Archive, data:Braces, code:FileCode, document:FileText, spreadsheet:FileSpreadsheet,
  image:Image, video:Film, audio:Music2, script:Terminal, directory:Folder, symlink:Link, file:File}

const extensions = {
  archive:'zip tar gz bz2 xz zst tgz tbz2 txz 7z rar',
  data:'json jsonc jsonl yaml yml toml ini',
  code:'js cjs mjs jsx ts tsx mts cts py rb rs go c h cpp hpp cs java kt swift php css scss html htm vue sql xml',
  document:'txt md markdown rst pdf doc docx odt rtf log',
  spreadsheet:'csv tsv xls xlsx ods',
  image:'png jpg jpeg webp gif bmp tif tiff svg avif ico heic',
  video:'mp4 m4v mov webm mkv avi mpeg mpg',
  audio:'mp3 wav flac ogg m4a aac',
  script:'sh bash zsh fish ps1 bat cmd',
}
const byExtension = new Map<string, keyof typeof icons>()
for (const format of Object.keys(extensions) as (keyof typeof extensions)[]) {
  for (const extension of extensions[format].split(' ')) byExtension.set(extension, format)
}

export function FileEntryIcon({entry}: {entry: Pick<FileRailEntry, 'kind' | 'name'>}) {
  let format: keyof typeof icons = 'file'
  if (entry.kind === 'directory' || entry.kind === 'symlink') format = entry.kind
  else if (entry.kind === 'file') {
    const suffix = /\.([^.]+)$/.exec(entry.name)?.[1].toLowerCase()
    if (suffix) format = byExtension.get(suffix) ?? 'file'
  }
  const Icon = icons[format]
  return <Icon aria-hidden="true" className="fr-entry-icon" data-format={format} strokeWidth={1.65}/>
}
