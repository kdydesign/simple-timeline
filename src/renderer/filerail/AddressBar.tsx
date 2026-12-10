import {useEffect, useId, useRef, useState, type KeyboardEvent} from 'react'
import {Check, ChevronDown} from 'lucide-react'
import {tr} from '../../shared/locale'
import {Popover, PopoverAnchor, PopoverContent} from '../components/ui/popover'
import {breadcrumbs} from './FolderTree'
import type {Explorer} from './useExplorer'
import './address-bar.css'

export function AddressBar({explorer, busy}: {explorer: Explorer; busy: boolean}) {
  const {listing, history, loading, load} = explorer
  const input = useRef<HTMLInputElement>(null)
  const listId = useId()
  const [draft, setDraft] = useState<string>()
  const [expanded, setExpanded] = useState(false)
  const [highlight, setHighlight] = useState(-1)
  const value = draft ?? listing?.path ?? ''
  const locations = listing ? [...new Set([
    ...history.filter(path => path !== listing.path), ...breadcrumbs(listing).reverse().slice(1).map(item => item.path),
    listing.home, listing.path,
  ])] : []
  const shown = expanded && !busy && !loading && locations.length > 0
  const active = shown ? locations[highlight] : undefined

  useEffect(() => {
    setDraft(undefined)
    setExpanded(false)
    setHighlight(-1)
  }, [listing])
  useEffect(() => {
    if (active) document.getElementById(listId + '-' + highlight)?.scrollIntoView?.({block:'nearest'})
  }, [active, highlight, listId])

  function reset() {
    setExpanded(false)
    setDraft(undefined)
    setHighlight(-1)
  }
  function navigate(path: string, listed: boolean) {
    reset()
    void load(listed ? path : {address: path})
  }
  function keyboard(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      reset()
    } else if (loading) return
    else if (event.key === 'Enter') {
      navigate(active ?? value, active !== undefined)
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && locations.length) {
      setExpanded(true)
      const down = event.key === 'ArrowDown'
      setHighlight(shown && highlight >= 0 ? (highlight + (down ? 1 : -1) + locations.length) % locations.length
        : down ? 0 : locations.length - 1)
    } else return
    event.preventDefault()
    event.stopPropagation()
  }

  return <Popover open={shown} onOpenChange={setExpanded}>
    <PopoverAnchor asChild>
      <div className="fr-address select-trigger" data-compact="" onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) reset()
      }}>
        <input ref={input} role="combobox" aria-label={tr("폴더 주소")} aria-autocomplete="none"
          aria-expanded={shown} aria-controls={shown ? listId : undefined} aria-activedescendant={active ? listId + '-' + highlight : undefined}
          autoComplete="off" spellCheck={false} value={value} readOnly={loading} disabled={busy}
          onFocus={event => event.currentTarget.select()}
          onChange={event => {setDraft(event.target.value); setExpanded(false); setHighlight(-1)}}
          onKeyDown={keyboard}/>
        <button type="button" className="fr-address-toggle" aria-label={tr("폴더 경로 목록")} aria-haspopup="listbox"
          aria-expanded={shown} disabled={busy || loading || !locations.length} tabIndex={-1}
          onMouseDown={event => event.preventDefault()} onClick={() => {
            input.current?.focus()
            setExpanded(!shown)
            setHighlight(-1)
          }}><ChevronDown aria-hidden="true"/></button>
      </div>
    </PopoverAnchor>
    {shown && <PopoverContent role="listbox" id={listId} className="select-popover fr-address-menu" data-compact=""
      aria-label={tr("폴더 경로 목록")} align="start" sideOffset={3} collisionPadding={8}
      onOpenAutoFocus={event => event.preventDefault()} onCloseAutoFocus={event => event.preventDefault()}
      onInteractOutside={event => {
        if (input.current?.parentElement?.contains(event.target as Node)) event.preventDefault()
      }}>
      {locations.map((path, index) => <div key={path} id={listId + '-' + index} role="option"
        aria-selected={highlight === index} data-highlighted={highlight === index || undefined}
        data-state={path === listing?.path ? 'checked' : undefined} onMouseDown={event => event.preventDefault()}
        onClick={() => navigate(path, true)}><span>{path}</span>
        {path === listing?.path && <span data-slot="select-item-indicator"><Check aria-hidden="true"/></span>}
      </div>)}
    </PopoverContent>}
  </Popover>
}
