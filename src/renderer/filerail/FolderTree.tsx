import {useEffect, useMemo, useState} from 'react'
import {ChevronDown, ChevronRight, Folder, FolderOpen} from 'lucide-react'
import {tr} from '../../shared/locale'
import type {FileRailListing} from '../../shared/filerail'
import {OverflowNameTooltip} from './OverflowNameTooltip'
import type {Explorer} from './useExplorer'

export function breadcrumbs(listing: FileRailListing) {
  const {root, path} = listing
  const separator = root.endsWith('\\') ? '\\' : '/'
  const segments = path.slice(root.length).split(separator).filter(Boolean)
  const result = [{path:root, name:root}]
  let current = root
  for (const name of segments) {
    current += (current.endsWith(separator) ? '' : separator) + name
    result.push({path:current, name})
  }
  return result
}

export function FolderTree({explorer, busy}: {explorer: Explorer; busy:boolean}) {
  const {listing, cache, loadTree, load} = explorer
  const chain = useMemo(() => listing ? breadcrumbs(listing) : [], [listing])
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  useEffect(() => {
    setExpanded(old => new Set([...old, ...chain.map(item => item.path)]))
  }, [chain])

  function node(folder: {path:string; name:string}, depth: number) {
    const open = expanded.has(folder.path)
    const current = folder.path === listing?.path
    const children = cache.get(folder.path)?.filter(entry => entry.kind === 'directory') ??
      (chain[depth]?.path === folder.path ? chain.slice(depth + 1, depth + 2) : [])
    const hasChildren = !cache.has(folder.path) || children.length > 0
    const label = open ? tr("폴더 접기: {0}",folder.name) : tr("폴더 펼치기: {0}",folder.name)
    return <div key={folder.path}>
      <div className="fr-tree-row" data-fr-drop-path={folder.path} data-current={current} style={{paddingInlineStart:`min(${4 + depth * 10}px, 30%)`}}>
        {hasChildren ? <button disabled={busy} aria-label={label} aria-expanded={open} className="fr-chevron" onClick={() => {
          setExpanded(old => {const next = new Set(old); if (open) next.delete(folder.path); else next.add(folder.path); return next})
          if (!open && !cache.has(folder.path)) void loadTree(folder.path)
        }}>{open ? <ChevronDown/> : <ChevronRight/>}</button> : <span className="fr-chevron"/>}
        <OverflowNameTooltip name={folder.name}><button disabled={busy} className="fr-node" aria-current={current ? 'location' : undefined} onClick={() => void load(folder.path)}>
          {current ? <FolderOpen/> : <Folder/>}<span className="fr-label">{folder.name}</span>
        </button></OverflowNameTooltip>
      </div>
      {open && children.map(child => node(child, depth + 1))}
    </div>
  }
  return <nav className="fr-tree" aria-label={tr("폴더 트리")}>
    <div className="fr-head">{tr("폴더")}</div>
    {chain.length > 0 && node(chain[0], 0)}
  </nav>
}
