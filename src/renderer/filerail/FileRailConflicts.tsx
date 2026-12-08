import {useEffect, useState} from 'react'
import type {FileRailConflict} from '../../shared/filerail'
import {ConflictDialog} from './Dialogs'

/** A single window-wide queue also serves transfers that finish in the background. */
export default function FileRailConflicts({active = true}: {active?:boolean}) {
  const api = window.fileRail
  const [queue, setQueue] = useState<FileRailConflict[]>([])
  useEffect(() => {
    if (!api) return
    const off = api.onConflict(item => setQueue(items => [...items, item]))
    const offClosed = api.onConflictClosed(id => setQueue(items => items.filter(item => item.id !== id)))
    return () => {off(); offClosed()}
  }, [api])
  const current = queue[0]
  return api && active && current ? <ConflictDialog key={current.id} conflict={current} resolve={async decision => {
    await api.resolveConflict(current.id, decision)
    setQueue(items => items.filter(item => item.id !== current.id))
  }}/> : null
}
