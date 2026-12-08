import {useState, type CSSProperties, type ReactNode} from 'react'
import {tr} from '../../shared/locale'
import './file-browser.css'

const initialWidth = 30
const minimumWidth = 20
const maximumWidth = 65

export function TreeListSplit({tree, children}: {tree: ReactNode; children: ReactNode}) {
  const [width, setWidth] = useState(initialWidth)
  function resize(next: number) {
    setWidth(Math.max(minimumWidth, Math.min(maximumWidth, Math.round(next))))
  }
  return <div className="fr-inside" style={{'--fr-tree-width': width + 'fr', '--fr-list-width': (100 - width) + 'fr'} as CSSProperties}>
    {tree}
    <div className="pane-divider fr-tree-grip" role="separator" tabIndex={0} aria-label={tr("폴더 트리 너비")}
      aria-orientation="vertical" aria-valuemin={minimumWidth} aria-valuemax={maximumWidth} aria-valuenow={width} aria-valuetext={width + '%'}
      onDoubleClick={() => setWidth(initialWidth)} onPointerDown={event => {
        if (event.button !== 0) return
        event.currentTarget.focus()
        event.currentTarget.setPointerCapture(event.pointerId)
        event.preventDefault()
      }} onPointerMove={event => {
        const divider = event.currentTarget
        if (!divider.hasPointerCapture(event.pointerId)) return
        const bounds = divider.parentElement!.getBoundingClientRect()
        const available = bounds.width - divider.offsetWidth
        if (available > 0) resize(100 * (event.clientX - bounds.left - divider.offsetWidth / 2) / available)
      }} onKeyDown={event => {
        switch (event.key) {
          case 'ArrowLeft': resize(width - 5); break
          case 'ArrowRight': resize(width + 5); break
          case 'Home': resize(minimumWidth); break
          case 'End': resize(maximumWidth); break
          default: return
        }
        event.preventDefault()
      }}/>
    {children}
  </div>
}
