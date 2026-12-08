import { tr, getLocale } from '../../shared/locale'
import {useEffect, useLayoutEffect, useRef, useState} from 'react'
import type {PrConsoleLine} from '../../shared/postrail-console'
import type {PostRailController} from './usePostRail'
import './console.css'

export function ConsoleDrawer({postrail, active}: {postrail:PostRailController, active:boolean}) {
  const {consoleSince, clearConsole, run} = postrail
  const [lines, setLines] = useState<PrConsoleLine[]>([])
  const [error, setError] = useState('')
  const [clearing, setClearing] = useState(false)
  const log = useRef<HTMLPreElement>(null)
  const cursor = useRef(0)
  const follow = useRef(true)

  useEffect(()=>{
    if (!active) return
    let current = true
    consoleSince(cursor.current).then(next=>{
      if (!current) return
      setError('')
      const fresh = next.filter(line => line.id > cursor.current)
      if (!fresh.length) return
      cursor.current = fresh[fresh.length-1].id
      setLines(previous => [...previous, ...fresh].slice(-1000))
    }).catch(()=>{ if (current) setError(tr("console을 읽을 수 없습니다.")) })
    return ()=>{current=false}
  },[active,consoleSince,run?.consoleVersion])

  useLayoutEffect(()=>{
    if (active && follow.current && log.current) log.current.scrollTop = log.current.scrollHeight
  },[active,lines])

  async function clear() {
    if (!clearConsole) return
    setClearing(true)
    try {
      const through = await clearConsole()
      cursor.current = Math.max(cursor.current, through)
      setLines(previous => previous.filter(line => line.id > through))
      setError('')
      follow.current = true
    } catch {
      setError(tr("console을 비울 수 없습니다."))
    } finally {
      setClearing(false)
    }
  }

  return <section className="pr-drawer" id="postrail-console" aria-label="console">
    <div className="pr-drawer-tools"><h2>console</h2><span>{lines.length.toLocaleString(getLocale())} {tr("/ 1,000줄")}</span>
      {error && <span className="pr-error" role="alert">{error}</span>}
      <button type="button" className="pr-console-clear" onClick={clear} disabled={clearing || !clearConsole || !lines.length}>Clear</button>
    </div>
    <pre className="pr-console-log" ref={log} tabIndex={0} role="region" aria-label={tr("console 로그")}
      onScroll={event=>{
        const view = event.currentTarget
        follow.current = view.scrollHeight - view.scrollTop - view.clientHeight < 4
      }}>{lines.length ? lines.map(line=><span key={line.id} data-error={line.error}>{line.text}{line.ending ?? '\n'}</span>) : tr("기록된 로그가 없습니다.")}</pre>
  </section>
}
