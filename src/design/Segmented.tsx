// The one control for choosing between two or three options that all fit in view: a track with a thumb that slides to
// the chosen one. Each option is as wide as its label. `as` says what it is to a screen reader: tabs that switch a
// view, or a choice that sets a value. By keyboard it is one stop: Tab reaches the chosen option, the arrows (and
// Home, End) move the choice, as a row of tabs or radios does everywhere.
//
// Which one: 2 or 3 choices are a Segmented; the panes of a page are a TabBar (TabBar.tsx: words on the page's bar,
// the chosen one underlined); more choices, or ones that need a line each, are a Select or a Menu.
// In the new design it is 28px tall (`size="sm"`: 24) and only the thumb moves (transform, 160ms). The old design
// keeps the pill it had: `Tabs` in components/Tabs.tsx is this component under its older name.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Button } from './Button.tsx'
import { nextOn } from './Kbd.tsx'
import { move, navKey } from './listNav.ts'
import { TONE } from './tone.ts'

export type SegmentedOption<T extends string> = {
  id: T
  label: ReactNode
  icon?: LucideIcon
  dot?: 'ok' | 'warn' | 'off' // a status beside the label (an account that can't run, a machine that's down)
  /** a line about the option, on hover and focus */
  title?: string
}

const DOT = { ok: TONE.ok.dot, warn: TONE.wait.dot, off: TONE.idle.dot }

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size = 'md',
  as = 'radio',
  label,
  full,
  arrows = 'both',
}: {
  value: T
  options: SegmentedOption<T>[]
  onChange: (v: T) => void
  size?: 'sm' | 'md'
  as?: 'tab' | 'radio'
  label: string // what is being chosen, for screen readers
  full?: boolean // stretch to the row's width
  /** `x`: only left and right move the choice (inside a menu, where up and down walk the menu's rows) */
  arrows?: 'both' | 'x'
}) {
  const next = nextOn()
  const box = useRef<HTMLDivElement>(null)
  const [pill, setPill] = useState<{ left: number; width: number }>()
  const moved = useRef(false) // the thumb is placed once without motion; after that it slides
  const at = options.findIndex((o) => o.id === value)
  const ids = options.map((o) => o.id).join('\n')
  useLayoutEffect(() => {
    const measure = () => {
      const el = box.current?.querySelectorAll<HTMLButtonElement>('[data-tab]')[at]
      setPill((was) => {
        const now = el ? { left: el.offsetLeft, width: el.offsetWidth } : undefined
        return was?.left === now?.left && was?.width === now?.width ? was : now
      })
    }
    measure()
    // a full-width row follows its column: when that is resized (a list that goes beside its item), the pill follows
    if (!box.current || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(box.current)
    return () => ro.disconnect()
  }, [at, ids])
  useLayoutEffect(() => {
    if (pill) moved.current = true
  }, [pill])
  const pad = size === 'sm' ? 'px-2 py-0.5 text-meta' : 'px-3 py-1 text-small'
  return (
    <div
      ref={box}
      role={as === 'tab' ? 'tablist' : 'radiogroup'}
      aria-label={label}
      data-size={size}
      data-full={full || undefined}
      onKeyDown={(e) => {
        const nav = arrows === 'x' && /^Arrow(Up|Down)$/.test(e.key) ? undefined : navKey(e.key, 'row')
        if (!nav) return
        e.preventDefault()
        const to = options[move(nav, at, options.length)]
        if (!to) return
        onChange(to.id)
        box.current?.querySelectorAll<HTMLButtonElement>('[data-tab]')[options.indexOf(to)]?.focus()
      }}
      className={next ? 'seg' : `relative ${full ? 'flex w-full' : 'inline-flex'} shrink-0 rounded-ctl bg-fill p-1`}
    >
      {pill && (
        <span
          aria-hidden
          data-moves={moved.current || undefined}
          className={
            next
              ? 'seg-thumb'
              : 'absolute inset-y-1 rounded-ctl bg-surface-1 shadow-e1 transition-all duration-300 ease-snappy'
          }
          style={{ left: 0, width: pill.width, transform: `translateX(${pill.left}px)` }}
        />
      )}
      {options.map((o) => {
        const on = o.id === value
        return (
          <Button
            key={o.id}
            variant={next ? 'seg' : 'bare'}
            data-tab
            tip={o.title}
            tabIndex={on || at < 0 ? 0 : -1}
            onClick={() => onChange(o.id)}
            role={as === 'tab' ? 'tab' : 'radio'}
            {...(as === 'tab' ? { 'aria-selected': on } : { 'aria-checked': on })}
            className={
              next
                ? ''
                : `relative z-10 inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-ctl font-medium transition-colors ${pad} ${full ? 'flex-1' : ''} ${on ? 'text-fg-1' : 'text-fg-3 hover:text-fg-1'}`
            }
          >
            {o.icon && <o.icon className="size-3.5 shrink-0" aria-hidden />}
            {o.label}
            {o.dot && <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${DOT[o.dot]}`} />}
          </Button>
        )
      })}
    </div>
  )
}
