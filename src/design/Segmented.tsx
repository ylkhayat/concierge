// The one control for choosing between two or three options that all fit in view: a track with a thumb that slides to
// the chosen one. Each option is as wide as its label. `as` says what it is to a screen reader: tabs that switch a
// view, or a choice that sets a value. By keyboard it is one stop: Tab reaches the chosen option, the arrows (and
// Home, End) move the choice, as a row of tabs or radios does everywhere.
//
// Which one: 2 or 3 choices are a Segmented; the panes of a page are a TabBar (TabBar.tsx: words on the page's bar,
// the chosen one underlined); more choices, or ones that need a line each, are a Select or a Menu.
// It is 28px tall (`size="sm"`: 24) and only the thumb moves (transform, 160ms). `Tabs` in components/Tabs.tsx is this
// component under its older name.
// Never wider than its box: an option with long words is cut first (down to about three characters, layout/give.ts).
// When the options do not fit even so, they are too many to cut: each has its whole width again and the track
// scrolls inside its box as a TabBar does, with no scrollbar and the chosen one in view.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Button } from './Button.tsx'
import { GIVES_ALWAYS, GIVES_WORDS_ALWAYS, isLong } from './layout/give.ts'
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
  const box = useRef<HTMLDivElement>(null)
  const [pill, setPill] = useState<{ left: number; width: number }>()
  const [scrolls, setScrolls] = useState(false) // more options than fit, each at its least width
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
      // too many: the options at their least widths (a long one's words at their floor) are wider than the track.
      // Read from the widths as they stand, so the answer is the same whether the track scrolls now or not
      const b = box.current
      if (!b) return
      const pad = getComputedStyle(b)
      let least = parseFloat(pad.paddingLeft) + parseFloat(pad.paddingRight)
      for (const o of b.querySelectorAll<HTMLElement>('[data-tab]')) {
        const w = o.querySelector<HTMLElement>('[data-gives]')
        least += o.offsetWidth - (w ? Math.max(0, w.offsetWidth - parseFloat(getComputedStyle(w).minWidth)) : 0)
      }
      setScrolls(least > b.clientWidth + 1)
    }
    measure()
    // a full-width row follows its column: when that is resized (a list that goes beside its item), the pill follows
    if (!box.current || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(box.current)
    return () => ro.disconnect()
  }, [at, ids, scrolls])
  useLayoutEffect(() => {
    if (pill) moved.current = true
  }, [pill])
  // the chosen one in view: the track's own scroll only (scrollIntoView moves every box around it too)
  useLayoutEffect(() => {
    const b = box.current
    if (!b || !scrolls || !pill) return
    if (pill.left < b.scrollLeft) b.scrollLeft = pill.left - 2
    else if (pill.left + pill.width > b.scrollLeft + b.clientWidth)
      b.scrollLeft = pill.left + pill.width - b.clientWidth + 2
  }, [scrolls, pill])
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
      className={`seg max-w-full ${scrolls ? 'overflow-x-auto overflow-y-hidden [scrollbar-width:none]' : ''}`}
    >
      {pill && (
        <span
          aria-hidden
          data-moves={moved.current || undefined}
          className="seg-thumb"
          style={{ left: 0, width: pill.width, transform: `translateX(${pill.left}px)` }}
        />
      )}
      {options.map((o) => {
        const on = o.id === value
        const words = typeof o.label === 'string'
        const long = words && isLong(o.label as string)
        return (
          <Button
            key={o.id}
            variant="seg"
            data-tab
            // (short words keep their width, long ones give way until the track scrolls; a node is its caller's.
            // While it scrolls its edge would cut a ring drawn outside the option: it is drawn inside, as a tab's is)
            className={`${long && !scrolls ? GIVES_ALWAYS : words ? 'shrink-0' : 'min-w-0'} ${scrolls ? '-outline-offset-2' : ''}`}
            tabIndex={on || at < 0 ? 0 : -1}
            onClick={() => onChange(o.id)}
            role={as === 'tab' ? 'tab' : 'radio'}
            {...(as === 'tab' ? { 'aria-selected': on } : { 'aria-checked': on })}
          >
            {o.icon && <o.icon className="size-3.5 shrink-0" aria-hidden />}
            {words ? (
              <span
                data-gives={long ? '' : undefined}
                className={`truncate ${long ? (scrolls ? 'min-w-6' : GIVES_WORDS_ALWAYS) : 'min-w-0'}`}
              >
                {o.label}
              </span>
            ) : (
              o.label
            )}
            {o.dot && <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${DOT[o.dot]}`} />}
          </Button>
        )
      })}
    </div>
  )
}
