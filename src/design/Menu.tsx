// A button that opens a short list, in two kinds. Menu: things to do ("Rebase", "Open in GitHub", "Remove"), each row
// runs something. Select: one value among several (a machine, a model, a sort), the button shows the one chosen.
// Both are the platform's popover beside their button (pop.ts), so Escape, a click outside and the top layer are the
// browser's; what is added here is what a list needs from the keyboard (listNav.ts): Enter, Space or an arrow opens
// it with the focus on a row, the arrows move and wrap, Home and End jump, letters go to the row that starts with
// them, Enter chooses, Escape and Tab close it and the focus is back on the button.
//
// Which one for which job: two to five options that fit on a line are a Tabs or a Pick (all visible, one click);
// more, or options that need a line of explanation each, are a Select. Actions that don't fit beside each other, or
// that are rarely wanted, are a Menu. A native <select> only inside a form the browser fills in.
//
// Every row is 32px and one line: a hint follows its label on the same line, quieter and cut short
// (it used to be a second line, so rows were of two heights); a shortcut is key chips at the row's end. A Menu may
// also hold a `segmented` row: a setting of two or three values chosen in place (a theme, a level), so three rows of
// radio items are one. A list taller than the room it opens into is given that room and scrolls inside (pop.ts).
import { Check, ChevronDown, ChevronsUpDown, type LucideIcon } from 'lucide-react'
import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { Button, type ButtonProps } from './Button.tsx'
import { Kbd } from './Kbd.tsx'
import { move, navKey, typeTo } from './listNav.ts'
import { anchorTo, fitInWindow, hide, placeNow, type Place } from './pop.ts'
import { Segmented } from './Segmented.tsx'

export type MenuItem =
  | {
      id: string
      label: string
      icon?: LucideIcon
      /** a second line: what it does, or why it can't be chosen */ hint?: string
      /** its shortcut, shown at the row's end */ keys?: string
      /** one of a choice, and whether it is the one in force: a check in a gutter at the left, as in Select */ on?: boolean
      danger?: boolean
      disabled?: boolean
      onSelect: () => void
    }
  | { separator: true }
  | { heading: string }
  /** a setting of two or three values, chosen in the menu itself (it stays open): its name at the left, the switch at the right */
  | {
      segmented: string
      value: string
      options: { id: string; label: ReactNode; icon?: LucideIcon }[]
      onChange: (v: string) => void
    }
const isRow = (i: MenuItem): i is Extract<MenuItem, { id: string }> => 'id' in i

type Row = {
  key: string
  text: string
  disabled?: boolean
  node: ReactNode
  on?: boolean
  danger?: boolean
  run: () => void
}

/** The list both kinds share: its popover, its rows, the keys. `first`: the row that takes the focus when it opens. */
function useList({ rows, place, fit, first = 0 }: { rows: Row[]; place: Place; fit?: boolean; first?: number }) {
  const id = 'menu' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const button = useRef<HTMLButtonElement>(null),
    pop = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const typed = useRef({ text: '', at: 0 })
  // the rows the arrows walk: each item, and the chosen option of a segmented row
  const els = () => [...(pop.current?.querySelectorAll<HTMLElement>('[data-row], .menu-seg [tabindex="0"]') ?? [])]
  const focus = (i: number) => els()[i]?.focus()
  useLayoutEffect(() => {
    if (pop.current && button.current) anchorTo(pop.current, button.current, place, { fit })
  })
  useEffect(() => {
    const p = pop.current
    if (!p) return
    // beforetoggle, not toggle: it is sent as the popover opens or closes, every time, whoever closed it. `toggle`
    // comes later, and a close followed at once by an open is merged into one that says nothing changed
    const onToggle = (e: Event) => setOpen((e as ToggleEvent).newState === 'open')
    p.addEventListener('beforetoggle', onToggle)
    return () => p.removeEventListener('beforetoggle', onToggle)
  }, [])
  const close = () => hide(pop.current) // the browser puts the focus back on the button
  /** Opens it with the focus on row `to`, all in the press's own turn: nothing waits on a timer or a frame, so the
   *  next key already lands in the list. */
  const show = (to = first) => {
    const p = pop.current
    if (!p || !button.current) return
    try {
      if (!p.matches(':popover-open')) p.showPopover()
    } catch {
      return
    }
    placeNow(p, button.current, place, { fit })
    fitInWindow(p)
    focus(to)
  }
  const onListKey = (e: KeyboardEvent) => {
    const all = els(),
      at = all.indexOf(document.activeElement as HTMLElement),
      nav = navKey(e.key)
    if (nav) {
      e.preventDefault()
      focus(move(nav, at, all.length))
      return
    }
    if (e.key === 'Tab') {
      close()
      return
    } // and the Tab goes on from the button
    if (e.key.length === 1 && e.key !== ' ' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const now = Date.now()
      typed.current = { text: (now - typed.current.at < 600 ? typed.current.text : '') + e.key.toLowerCase(), at: now }
      const to = typeTo(
        typed.current.text,
        at,
        rows.map((r) => r.text),
      )
      if (to >= 0) focus(to)
    }
  }
  const trigger = {
    // popoverTarget ties the two for the browser (a press on the button isn't "outside" the open list); the press
    // itself is answered here, so the list opens and takes the focus in the same turn
    ref: button,
    popoverTarget: id,
    'aria-expanded': open,
    'aria-controls': id,
    onClick: (e: MouseEvent) => {
      e.preventDefault()
      if (pop.current?.matches(':popover-open')) close()
      else show()
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      e.preventDefault()
      show(e.key === 'ArrowUp' ? rows.length - 1 : first)
    },
  }
  return { id, pop, open, close, onListKey, trigger }
}

// a row's name beside its hint: the name keeps its words (up to most of the row), the hint is what is cut short
const KEEPS = 'max-w-3/5 shrink-0'
const rowCls = (r: Row) => `menu-item ${r.danger ? 'menu-danger' : ''}`

/** A button that opens a list of things to do. The button is the kit's Button: give it its look and its words (or an
 *  icon and `label`), as you would a Button. */
export function Menu({
  items,
  side = 'bottom',
  align = 'start',
  ...button
}: ButtonProps & Place & { items: MenuItem[] }) {
  const rows: Row[] = items.filter(isRow).map((i) => ({
    key: i.id,
    text: i.label,
    disabled: i.disabled,
    danger: i.danger,
    run: i.onSelect,
    node: (
      <>
        {i.on !== undefined && (
          <Check aria-hidden className={`size-3.5 shrink-0 text-accent-text ${i.on ? '' : 'invisible'}`} />
        )}
        {i.icon && <i.icon aria-hidden className={`size-3.5 shrink-0 ${i.danger ? '' : 'text-fg-3'}`} />}
        <span className={`truncate ${i.hint ? KEEPS : 'min-w-0'}`}>{i.label}</span>
        <span className="menu-hint">{i.hint}</span>
        {i.keys && <Kbd keys={i.keys} />}
      </>
    ),
  }))
  const l = useList({ rows, place: { side, align } })
  let n = 0
  return (
    <>
      <Button {...button} {...l.trigger} aria-haspopup="menu" />
      <div
        ref={l.pop}
        id={l.id}
        popover="auto"
        role="menu"
        aria-label={button.label ?? (typeof button.children === 'string' ? button.children : undefined)}
        onKeyDown={l.onListKey}
        className="pop menu-pop"
      >
        {items.map((i, k) => {
          if ('separator' in i) return <div key={k} role="separator" className="mx-1 my-1 border-t border-line" />
          if ('heading' in i)
            return (
              <div key={k} role="presentation" className="label px-2 pb-1 pt-1.5 text-fg-4">
                <span className="min-w-0 truncate">{i.heading}</span>
              </div>
            )
          if ('segmented' in i)
            return (
              <div
                key={k}
                role="presentation"
                className="menu-seg"
                // left and right (Home, End) change the value here; up and down go on to the menu's next row
                onKeyDown={(e) => {
                  if (/^(ArrowLeft|ArrowRight|Home|End)$/.test(e.key)) e.stopPropagation()
                }}
              >
                <span className="min-w-0 truncate">{i.segmented}</span>
                <Segmented
                  size="sm"
                  arrows="x"
                  label={i.segmented}
                  value={i.value}
                  options={i.options}
                  onChange={i.onChange}
                />
              </div>
            )
          const r = rows[n++]
          return (
            <Button
              key={r.key}
              variant="bare"
              role="menuitem"
              data-row
              tabIndex={-1}
              aria-disabled={r.disabled || undefined}
              className={rowCls(r)}
              onClick={() => {
                if (r.disabled) return
                l.close()
                r.run()
              }}
            >
              {r.node}
            </Button>
          )
        })}
      </div>
    </>
  )
}

export type SelectOption<T extends string> = {
  value: T
  label: string
  hint?: string
  icon?: LucideIcon
  disabled?: boolean
  /** a heading the list shows above the first option of each group (options of a group sit together) */
  group?: string
  /** a quiet word at the row's end, on its line (a model's tier, what Auto picks now, why it is off) */
  aside?: string
  /** what the button says when this one is chosen, where its label is too short alone to tell it from another group's */
  short?: string
  /** a mark in the icon's place (a piece of work's state) */
  lead?: ReactNode
  /** the word at the row's end says what choosing it does: never cut, on a line of its own where the list is narrow */
  does?: string
  /** listed only once something is typed in the search (the long tail of a list that opens short) */
  found?: boolean
}

/** One value among several: the button shows the chosen one, the list opens under it at least as wide. `label` says
 *  what is being chosen (to a screen reader, before the value). */
export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  placeholder = 'Choose',
  size = 'md',
  disabled,
  className = '',
  side = 'bottom',
  align = 'start',
  tip,
  keys,
  look = 'outline',
  search,
  find: finds = 'Filter…',
  children,
}: Place & {
  label: string
  /** a long list (a setup's skills): a field on top of the list narrows it as you type, and the list is wider, so a
   *  row has room for its one line of what it is */
  search?: boolean
  /** what that field says while it is empty */
  find?: string
  /** what the button shows, in place of the chosen option's label (a mark and two weights of words) */
  children?: ReactNode
  /** `ghost`: no box, one chevron, as a Menu's own button looks (a value in a row of properties) */
  look?: 'outline' | 'ghost'
  /** a line about the button on hover and focus (the list's own rows are not under it, as they are in a Tip's wrapper) */
  tip?: ReactNode
  /** the shortcut that opens it, in that tip */
  keys?: string
  value: T | undefined
  options: SelectOption<T>[]
  onChange: (v: T) => void
  placeholder?: string
  size?: 'sm' | 'md' | 'lg'
  disabled?: boolean
  className?: string
}) {
  const chosen = options.find((o) => o.value === value)
  const [q, setQ] = useState('')
  const all = options
  const shut = options.filter((o) => !o.found)
  const find = q.trim().toLowerCase()
  options = search && find ? all.filter((o) => `${o.label} ${o.hint ?? ''}`.toLowerCase().includes(find)) : shut
  const field = useRef<HTMLInputElement>(null)
  const rows: Row[] = options.map((o) => ({
    key: o.value,
    text: o.label,
    disabled: o.disabled,
    on: o.value === value,
    run: () => onChange(o.value),
    node: (
      <>
        {/* the check has a gutter of its own at the left, so every row's words start on one line */}
        {!o.lead && (
          <Check aria-hidden className={`size-3.5 shrink-0 text-accent-text ${o.value === value ? '' : 'invisible'}`} />
        )}
        {o.lead}
        {o.icon && <o.icon aria-hidden className="size-3.5 shrink-0 text-fg-3" />}
        <span className={`truncate ${o.hint ? KEEPS : 'min-w-0'}`}>{o.label}</span>
        <span className="menu-hint">{o.hint}</span>
        {o.aside && (
          <span className={`truncate text-meta font-normal text-fg-4 ${o.hint ? 'max-w-1/4 shrink-0' : 'min-w-0'}`}>
            {o.aside}
          </span>
        )}
        {o.does && <span className="menu-does">{o.does}</span>}
      </>
    ),
  }))
  const l = useList({
    rows,
    place: { side, align },
    fit: true,
    first: Math.max(
      0,
      options.findIndex((o) => o.value === value),
    ),
  })
  // (opened: the words go in the field, and the list starts whole again)
  const isOpen = l.open
  useEffect(() => {
    if (!search) return
    if (isOpen) field.current?.focus()
    else setQ('')
  }, [search, isOpen])
  return (
    <>
      <Button
        variant={look === 'ghost' ? 'ghost' : 'outline'}
        size={size}
        disabled={disabled}
        tip={tip}
        keys={keys}
        {...l.trigger}
        aria-haspopup="listbox"
        className={`min-w-0 justify-between text-fg-1 ${className}`}
      >
        <span className="sr-only">{label}: </span>
        {children}
        {!children && chosen?.icon && <chosen.icon aria-hidden className="size-3.5 shrink-0 opacity-80" />}
        {!children && (
          <span className={`min-w-0 flex-1 truncate text-left ${chosen ? '' : 'text-fg-3'}`}>
            {chosen ? (chosen.short ?? chosen.label) : placeholder}
          </span>
        )}
        {look === 'ghost' ? (
          <ChevronDown aria-hidden className="size-3.5 shrink-0 text-fg-4" />
        ) : (
          <ChevronsUpDown aria-hidden className="size-3 shrink-0 text-fg-4" />
        )}
      </Button>
      <div
        ref={l.pop}
        id={l.id}
        popover="auto"
        role="listbox"
        aria-label={label}
        onKeyDown={l.onListKey}
        className={`pop menu-pop ${search ? 'menu-wide' : ''}`}
      >
        {search && (
          <div role="presentation" className="menu-search">
            <input
              ref={field}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              // a letter is part of the words here, never a jump in the list; Enter takes the first row left
              onKeyDown={(e) => {
                if (e.key === 'Enter' && options[0] && !options[0].disabled) {
                  e.preventDefault()
                  l.close()
                  onChange(options[0].value)
                } else if (e.key.length === 1 || e.key === 'Home' || e.key === 'End') e.stopPropagation()
              }}
              placeholder={finds}
              aria-label={`Filter: ${label}`}
              spellCheck={false}
              className="field"
            />
          </div>
        )}
        {search && !rows.length && <p className="px-2 py-1.5 text-small text-fg-3">Nothing matches.</p>}
        {rows.map((r, k) => (
          <Fragment key={r.key}>
            {options[k].group && options[k].group !== options[k - 1]?.group && (
              <div role="presentation" className={`label px-2 pb-1 pt-1.5 text-fg-4 ${k ? 'mt-1' : ''}`}>
                <span className="min-w-0 truncate">{options[k].group}</span>
              </div>
            )}
            <Button
              variant="bare"
              role="option"
              data-row
              tabIndex={-1}
              aria-selected={!!r.on}
              aria-disabled={r.disabled || undefined}
              className={rowCls(r)}
              onClick={() => {
                if (r.disabled) return
                l.close()
                r.run()
              }}
            >
              {r.node}
            </Button>
          </Fragment>
        ))}
      </div>
    </>
  )
}
