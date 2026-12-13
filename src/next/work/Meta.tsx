// The header's quiet details on one line. What doesn't fit waits behind "+N", which says what it holds (its tooltip:
// "Run time, Linear state") and opens as a popover on a click or when the pointer rests on it.
import { isValidElement, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '../../design/Button.tsx'
import { anchorTo, hide, placeNow } from '../../design/pop.ts'

export type MetaItem = { name: string; node: ReactNode }

const MORE = 56 // px kept for the "+N" button when not everything fits
const REST = 200 // ms the pointer rests on it before it opens
const place = { side: 'bottom', align: 'end' } as const

export function Meta({ items }: { items: MetaItem[] }) {
  const row = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null), pop = useRef<HTMLDivElement>(null)
  const clicked = useRef(false), timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const id = 'wm' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const [fit, setFit] = useState(items.length)
  // how many items fit the row (all of them, or as many as leave room for the button), known before paint
  useLayoutEffect(() => {
    const el = row.current
    if (!el) return
    const measure = () => {
      const kids = [...el.children] as HTMLElement[], end = (k: HTMLElement) => k.offsetLeft + k.offsetWidth
      const last = kids.at(-1)
      const n = !last || end(last) <= el.clientWidth ? kids.length : kids.filter((k) => end(k) <= el.clientWidth - MORE).length
      setFit((was) => (was === n ? was : n))
    }
    measure()
    const o = new ResizeObserver(measure)
    o.observe(el)
    for (const k of el.children) o.observe(k)
    return () => o.disconnect()
  }, [items.length])
  useLayoutEffect(() => { if (pop.current && button.current) anchorTo(pop.current, button.current, place) })
  const rest = items.slice(fit)
  const open = () => {
    const p = pop.current
    if (!p || !button.current || p.matches(':popover-open')) return
    try { p.showPopover() } catch { return }
    placeNow(p, button.current, place)
  }
  const close = () => { clearTimeout(timer.current); clicked.current = false; hide(pop.current) }
  const names = rest.map((r) => r.name).join(', ')
  const leave = () => { clearTimeout(timer.current); if (!clicked.current) timer.current = setTimeout(close, 250) }
  return (
    <div className="work-meta-in">
      {/* every item stays in the row so its width is known; one that doesn't fit is unseen and out of reach there */}
      <div ref={row} className="work-meta-row">
        {items.map((c, i) => <span key={i} inert={i >= fit} className={`work-meta-cell ${i >= fit ? 'invisible' : ''}`}>{c.node}</span>)}
      </div>
      {rest.length > 0 && (
        <span className="contents" onPointerEnter={(e) => { if (e.pointerType === 'mouse') { clearTimeout(timer.current); timer.current = setTimeout(open, REST) } }}
              onPointerLeave={(e) => { if (e.pointerType === 'mouse') leave() }}>
          <Button ref={button} variant="ghost" size="sm" popoverTarget={id} aria-haspopup="dialog" aria-label={`${rest.length} more: ${names}`} className="shrink-0 px-1.5 tabular-nums"
                  onClick={(e) => { e.preventDefault(); if (pop.current?.matches(':popover-open') && clicked.current) return close(); clicked.current = true; open() }}>+{rest.length}</Button>
          <div ref={pop} id={id} popover="auto" role="dialog" aria-label="More details" className="pop work-meta-pop" onToggle={(e) => { if (e.newState === 'closed') clicked.current = false }}
               onPointerEnter={() => clearTimeout(timer.current)} onPointerLeave={leave}>
            <dl>{rest.map((r, i) => <div key={i}><dt>{r.name}</dt><dd>{r.node}</dd></div>)}</dl>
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
  if (/\d+\s?(s|m|h)\b|\$\d/.test(label)) return 'Run time'
  return label.split(' · ')[0] || 'Details'
}
