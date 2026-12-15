import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Button } from '../design/Button.tsx'
import { move, navKey } from '../design/listNav.ts'
import { TONE } from '../design/tone.ts'

export type TabOption<T extends string> = {
  id: T
  label: ReactNode
  icon?: LucideIcon
  dot?: 'ok' | 'warn' | 'off' // a status beside the label (an account that can't run, a machine that's down)
  title?: string
}

const DOT = { ok: TONE.ok.dot, warn: TONE.wait.dot, off: TONE.idle.dot }

/**
 * The one control for choosing between a few options, everywhere in Settings: a pill that slides to the chosen one.
 * Each option is as wide as its label. `as` says what it is to a screen reader: tabs that switch a view, or a choice
 * that sets a value. By keyboard it is one stop: Tab reaches the chosen option, the arrows (and Home, End) move the
 * choice, as a row of tabs or radios does everywhere.
 */
export function Tabs<T extends string>({
  value,
  options,
  onChange,
  size = 'md',
  as = 'radio',
  label,
  full,
}: {
  value: T
  options: TabOption<T>[]
  onChange: (v: T) => void
  size?: 'sm' | 'md'
  as?: 'tab' | 'radio'
  label: string // what is being chosen, for screen readers
  full?: boolean // stretch to the row's width
}) {
  const box = useRef<HTMLDivElement>(null)
  const [pill, setPill] = useState<{ left: number; width: number }>()
  const at = options.findIndex((o) => o.id === value)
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
  }, [at, options.length, ...options.map((o) => o.id)])
  const pad = size === 'sm' ? 'px-2 py-0.5 text-meta' : 'px-3 py-1 text-small'
  return (
    <div
      ref={box}
      role={as === 'tab' ? 'tablist' : 'radiogroup'}
      aria-label={label}
      onKeyDown={(e) => {
        const nav = navKey(e.key, 'row')
        if (!nav) return
        e.preventDefault()
        const to = options[move(nav, at, options.length)]
        if (!to) return
        onChange(to.id)
        box.current?.querySelectorAll<HTMLButtonElement>('[data-tab]')[options.indexOf(to)]?.focus()
      }}
      className={`relative ${full ? 'flex w-full' : 'inline-flex'} shrink-0 rounded-ctl bg-fill p-1`}
    >
      {pill && (
        <span
          aria-hidden
          className="absolute inset-y-1 rounded-ctl bg-surface-1 shadow-e1 transition-all duration-300 ease-snappy"
          style={{ left: 0, width: pill.width, transform: `translateX(${pill.left}px)` }}
        />
      )}
      {options.map((o) => {
        const on = o.id === value
        return (
          <Button
            key={o.id}
            variant="bare"
            data-tab
            tip={o.title}
            tabIndex={on || at < 0 ? 0 : -1}
            onClick={() => onChange(o.id)}
            role={as === 'tab' ? 'tab' : 'radio'}
            {...(as === 'tab' ? { 'aria-selected': on } : { 'aria-checked': on })}
            className={`relative z-10 inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-ctl font-medium transition-colors ${pad} ${full ? 'flex-1' : ''} ${on ? 'text-fg-1' : 'text-fg-3 hover:text-fg-1'}`}
          >
            {o.icon && <o.icon className="size-3.5" aria-hidden />}
            {o.label}
            {o.dot && <span aria-hidden className={`size-1.5 rounded-full ${DOT[o.dot]}`} />}
          </Button>
        )
      })}
    </div>
  )
}
