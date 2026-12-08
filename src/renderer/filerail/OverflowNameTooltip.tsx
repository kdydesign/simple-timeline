import {useState, type ReactElement} from 'react'
import {Tooltip, TooltipContent, TooltipTrigger} from '../components/ui/tooltip'

export function OverflowNameTooltip({name, children}: {name: string; children: ReactElement}) {
  const [requested, setRequested] = useState(false)
  const [clipped, setClipped] = useState(false)
  function measure(row: HTMLElement, target: EventTarget | null) {
    const label = row.querySelector<HTMLElement>('.fr-label')
    const onDate = target instanceof Element && target.closest('.fr-modified')
    setClipped(Boolean(!onDate && label && label.scrollWidth > label.clientWidth))
  }
  return <Tooltip open={requested && clipped} onOpenChange={setRequested}>
    <TooltipTrigger asChild onPointerOver={event => measure(event.currentTarget, event.target)}
      onFocus={event => measure(event.currentTarget, event.target)}>{children}</TooltipTrigger>
    <TooltipContent className="app-tooltip" side="bottom" collisionPadding={8}>{name}</TooltipContent>
  </Tooltip>
}
