// The header's quiet details on one line. What doesn't fit waits behind "+N", which says what it holds (its tooltip:
// "Run time, Linear state") and opens as a popover on a click or when the pointer rests on it.
import { isValidElement, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '../../design/Button.tsx'
import { anchorTo, hide, placeNow } from '../../design/pop.ts'

/** One detail of the header. `short`: what it shows when the row is short of room (an icon and a value, never a label);
 *  `text`: the words it is in the "+N" popover where its node is a button with a popover of its own (a chip): a row of
 *  label and value, said once. */
export type MetaItem = { name: string; node: ReactNode; short?: ReactNode; text?: string }

const MORE = 56 // px kept for the "+N" button when not everything fits
const REST = 200 // ms the pointer rests on it before it opens
const place = { side: 'bottom', align: 'end' } as const
// all the values the row can take: every item whole; the ones that have a short form in it; then collapsing from the end
type Level = 0 | 1

export function Meta({ items }: { items: MetaItem[] }) {
  const wrap = useRef<HTMLDivElement>(null),
    row = useRef<HTMLDivElement>(null),
    button = useRef<HTMLButtonElement>(null),
    pop = useRef<HTMLDivElement>(null)
  const clicked = useRef(false),
    timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const id = 'wm' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const [fit, setFit] = useState(items.length)
  const [level, setLevel] = useState<Level>(0)
  const width = useRef(0)
  const hasShort = items.some((i) => i.short)
  // how many items fit the room (all of them, or as many as leave room for the button), known before paint. Short of
  // room, the items that have a short form take it first; only then do the last ones wait behind "+N". An item that
  // does not fit leaves the row's flow (it keeps its width, so it can come back), so the row is as wide as what shows
  // and "+N" sits right after the last of it
  useLayoutEffect(() => {
    const room = wrap.current,
      el = row.current
    if (!room || !el) return
    const measure = () => {
      const kids = [...el.children] as HTMLElement[],
        gap = parseFloat(getComputedStyle(el).columnGap) || 0
      let used = 0
      const ends = kids.map((k, i) => (used += k.offsetWidth + (i ? gap : 0)))
      // (in its short form the row keeps the room of "+N": what the short form drops is said there)
      const all = !ends.length || ends[ends.length - 1] <= room.clientWidth - (level === 1 && hasShort ? MORE : 0)
      if (!all && level === 0 && hasShort) return setLevel(1)
      const n = all ? kids.length : ends.filter((e) => e <= room.clientWidth - MORE).length
      setFit((was) => (was === n ? was : n))
    }
    measure()
    const o = new ResizeObserver(() => {
      // a new width is a new question: start again from the whole items
      if (width.current !== room.clientWidth) {
        width.current = room.clientWidth
        if (level !== 0) return setLevel(0)
      }
      measure()
    })
    width.current = room.clientWidth
    o.observe(room)
    for (const k of el.children) o.observe(k)
    return () => o.disconnect()
  }, [items.length, level, hasShort])
  useLayoutEffect(() => {
    if (pop.current && button.current) anchorTo(pop.current, button.current, place)
  })
  // what waits behind "+N": the items that did not fit, and the ones that show in their short form (it says less than they do)
  const rest = items.filter((c, i) => i >= fit || (level === 1 && !!c.short))
  const open = () => {
    const p = pop.current
    if (!p || !button.current || p.matches(':popover-open')) return
    try {
      p.showPopover()
    } catch {
      return
    }
    placeNow(p, button.current, place)
  }
  const close = () => {
    clearTimeout(timer.current)
    clicked.current = false
    hide(pop.current)
  }
  const names = rest.map((r) => r.name).join(', ')
  const leave = () => {
    clearTimeout(timer.current)
    if (!clicked.current) timer.current = setTimeout(close, 250)
  }
  return (
    <div ref={wrap} className="work-meta-in">
      {/* (out of the flow it keeps its own width, w-max: squeezed to the row's it would measure narrower, "fit", come back and not fit, for ever) */}
      {/* every item stays in the row so its width is known; one that doesn't fit is unseen, out of reach and out of the flow */}
      <div ref={row} className="work-meta-row">
        {items.map((c, i) => (
          <span
            key={i}
            inert={i >= fit}
            className={`work-meta-cell ${i >= fit ? 'invisible absolute left-0 top-0 w-max' : ''}`}
          >
            {level === 1 && c.short ? c.short : c.node}
          </span>
        ))}
      </div>
      {rest.length > 0 && (
        <span
          className="contents"
          onPointerEnter={(e) => {
            if (e.pointerType === 'mouse') {
              clearTimeout(timer.current)
              timer.current = setTimeout(open, REST)
            }
          }}
          onPointerLeave={(e) => {
            if (e.pointerType === 'mouse') leave()
          }}
        >
          <Button
            ref={button}
            variant="ghost"
            size="sm"
            popoverTarget={id}
            aria-haspopup="dialog"
            aria-label={`${rest.length} more: ${names}`}
            className="shrink-0 px-1.5 tabular-nums"
            onClick={(e) => {
              e.preventDefault()
              if (pop.current?.matches(':popover-open') && clicked.current) return close()
              clicked.current = true
              open()
            }}
          >
            +{rest.length}
          </Button>
          <div
            ref={pop}
            id={id}
            popover="auto"
            role="dialog"
            aria-label="More details"
            className="pop work-meta-pop work-under"
            onToggle={(e) => {
              if (e.newState === 'closed') clicked.current = false
            }}
            onPointerEnter={() => clearTimeout(timer.current)}
            onPointerLeave={leave}
          >
            <dl>
              {rest.map((r, i) => (
                <div key={i}>
                  <dt>{r.name}</dt>
                  <dd>{r.text ?? r.node}</dd>
                </div>
              ))}
            </dl>
          </div>
        </span>
      )}
    </div>
  )
}

/** The words a node says, flattened (a chip's label is a fragment of strings and numbers). */
export function textOf(n: ReactNode): string {
  if (n === null || n === undefined || typeof n === 'boolean') return ''
  if (typeof n === 'string' || typeof n === 'number') return String(n)
  if (Array.isArray(n)) return n.map(textOf).join('')
  if (isValidElement(n)) return textOf((n.props as { children?: ReactNode }).children)
  return ''
}

/** What a chip of the hooks' row is, in two words, for the "+N" that holds it: from its own label. */
export function nameOfChip(label: string): string {
  if (/^crit/i.test(label)) return 'Crit'
  if (/^Linear/.test(label)) return 'Linear state'
  if (/^(Production|Dev|Reading Sentry)/.test(label)) return 'Environment'
  if (/^Explain/.test(label)) return 'Explain'
  if (/\bfiles?\b.*[+−]/.test(label)) return 'Size'
  if (/drift/.test(label)) return 'Norms'
  if (/\d+\s?(s|m|h)\b|\$\d/.test(label)) return 'Run time'
  return label.split(' · ')[0] || 'Details'
}
