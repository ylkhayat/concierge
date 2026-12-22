// A button that opens a small panel over the page (the platform's popover, placed beside it by pop.ts): what was a strip
// or a row of controls in flow is one chip, and what it holds is one click away, in place. Used only.
import { ChevronDown } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '../../design/Button.tsx'
import { anchorTo, hide, showAt, type Place } from '../../design/pop.ts'

export function Pop({
  label,
  name,
  children,
  place = { side: 'top', align: 'start' },
  disabled,
  wide,
}: {
  /** a wider, taller panel (what a chip holds in sections) */
  wide?: boolean
  /** the chip's text; the panel's accessible name */
  label: ReactNode
  /** the panel's accessible name when the label is not plain text */
  name?: string
  children: ReactNode
  place?: Place
  disabled?: boolean
}) {
  const id = 'pop' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const btn = useRef<HTMLButtonElement>(null),
    pop = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    if (pop.current && btn.current) anchorTo(pop.current, btn.current, place)
  })
  return (
    <>
      <Button
        ref={btn}
        variant="ghost"
        size="sm"
        popoverTarget={id}
        aria-expanded={open}
        aria-controls={id}
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={(e) => {
          e.preventDefault()
          if (pop.current?.matches(':popover-open')) hide(pop.current)
          else if (pop.current && btn.current) showAt(pop.current, btn.current, place)
        }}
        className={open ? 'bg-fill-strong' : ''}
      >
        {label}
        <ChevronDown aria-hidden className="size-3.5 text-fg-4" />
      </Button>
      <div
        ref={pop}
        id={id}
        popover="auto"
        role="dialog"
        aria-label={name ?? (typeof label === 'string' ? label : 'Details')}
        onToggle={(e) => setOpen((e.nativeEvent as ToggleEvent).newState === 'open')}
        // (closed it is not laid out: a panel that is only transparent still takes the clicks of what is under it)
        className={`pop hidden max-w-full flex-col overflow-y-auto open:flex rounded-ctl bg-surface-2 py-1 text-small shadow-e2 ${wide ? 'max-h-144 w-96' : 'max-h-80 w-80'}`}
      >
        {children}
      </div>
    </>
  )
}
