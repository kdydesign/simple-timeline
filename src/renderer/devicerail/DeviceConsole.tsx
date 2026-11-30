import { Terminal } from 'lucide-react'
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { DeviceConsoleEntry } from '../../shared/device-rail'
import { phaseLabels } from './DeviceMacros'
import { DeviceTime } from './DeviceStatus'
import type { DeviceRailController } from './useDeviceRail'
import '../postrail/console.css'

function ConsoleOutput({ rail }: { rail: DeviceRailController }) {
  const [entries, setEntries] = useState<DeviceConsoleEntry[]>([])
  const [error, setError] = useState(false)
  const cursor = useRef(0)
  const log = useRef<HTMLPreElement>(null)
  const follow = useRef(true)
  const { consoleSince, snapshot: {consoleVersion} } = rail
  useEffect(() => {
    let current = true
    consoleSince(cursor.current).then(page => {
      if (!current) return
      setError(false)
      if (!page.entries.length) return
      cursor.current = page.entries[page.entries.length - 1].id
      setEntries(previous => [...previous.filter(entry => entry.id >= page.firstId), ...page.entries])
    }).catch(() => { if (current) setError(true) })
    return () => { current = false }
  }, [consoleVersion, consoleSince])
  useLayoutEffect(() => {
    if (follow.current && log.current) log.current.scrollTop = log.current.scrollHeight
  }, [entries])

  return <section id="devicerail-console" aria-label="console">
    {error && <p className="device-error" role="alert">console을 읽을 수 없습니다.</p>}
    <pre className="pr-console-log" ref={log} tabIndex={0} role="region" aria-label="console 로그"
      onScroll={event => {
        const view = event.currentTarget
        follow.current = view.scrollHeight - view.scrollTop - view.clientHeight < 4
      }}>{entries.length ? entries.map((entry, index) => {
        const previous = entries[index - 1]
        const heading = previous?.runId !== entry.runId || previous.phase !== entry.phase
        return <Fragment key={entry.id}>
          {heading && <span className="device-console-stage" data-error={entry.error}>
            {index > 0 && '\n'}<DeviceTime at={entry.at}/>{' · ' + entry.deviceName + ' · ' + entry.macroName + ' · ' + phaseLabels[entry.phase] + '\n'}
          </span>}
          <span data-error={entry.error}>{entry.text}</span>
        </Fragment>
      }) : '기록된 로그가 없습니다.'}</pre>
  </section>
}

export function DeviceConsole({ rail }: { rail: DeviceRailController }) {
  const [open, setOpen] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  return <footer className="device-console" onKeyDown={event => {
    if (open && event.key === 'Escape') {
      event.preventDefault()
      setOpen(false)
      toggle.current?.focus()
    }
  }}>
    {open && <ConsoleOutput rail={rail}/>}
    <div className="planrail-status"><button type="button" ref={toggle} aria-controls="devicerail-console"
      aria-expanded={open} onClick={() => setOpen(current => !current)}>
      <Terminal size={15} aria-hidden="true"/>console
    </button></div>
  </footer>
}
