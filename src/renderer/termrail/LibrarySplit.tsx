import {useState, type ReactNode} from 'react'
import {tr} from '../../shared/locale'

export function LibrarySplit({servers, layouts}: {servers: ReactNode; layouts: ReactNode}) {
  const [share, setShare] = useState(70)
  const resize = (next: number) => setShare(Math.max(10, Math.min(90, Math.round(next))))
  return <aside className="termrail-sidebar">
    <section style={{flexGrow:share}}>{servers}</section>
    <div className="pane-divider termrail-library-divider" role="separator" aria-label={tr("서버와 레이아웃 목록 높이")}
      aria-orientation="horizontal" aria-valuemin={10} aria-valuemax={90} aria-valuenow={share} aria-valuetext={share + '%'} tabIndex={0}
      onKeyDown={event => {
        switch (event.key) {
          case 'ArrowUp': resize(share - 5); break
          case 'ArrowDown': resize(share + 5); break
          case 'Home': resize(10); break
          case 'End': resize(90); break
          default: return
        }
        event.preventDefault()
      }}
      onPointerDown={event => {
        if (event.button !== 0) return
        event.currentTarget.focus()
        event.currentTarget.setPointerCapture(event.pointerId)
        event.preventDefault()
      }}
      onPointerMove={event => {
        const grip = event.currentTarget
        if (!grip.hasPointerCapture(event.pointerId)) return
        const upper = grip.previousElementSibling!.getBoundingClientRect()
        const lower = grip.nextElementSibling!.getBoundingClientRect()
        const height = upper.height + lower.height
        if (height > 0) resize(100 * (event.clientY - upper.top - grip.offsetHeight / 2) / height)
      }}/>
    <section style={{flexGrow:100 - share}}>{layouts}</section>
  </aside>
}
