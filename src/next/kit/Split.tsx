// One whole, shared between a few things: a bar whose parts are their shares (they add to 100), each named on the bar.
// It is the control too: the divider between two parts is dragged (or moved with the arrow keys) and those two trade,
// so the whole is always 100 and no other part moves (by hand a point at a time, by the keys five, with Shift one). One hue in steps, never a colour per part: the names tell them
// apart. Used for a mix of directions; right for any budget shared between a few.
import { useRef, useState } from 'react'
import './kit.css'

export type SplitPart = { id: string; label: string }

/** Weights as shares of one whole: whole numbers adding to 100 (the largest takes what rounding leaves). None: none. */
export function sharesOf(weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + Math.max(0, b), 0)
  if (!sum) return weights.map(() => 0)
  const out = weights.map((w) => Math.round((Math.max(0, w) / sum) * 100))
  out[out.indexOf(Math.max(...out))] += 100 - out.reduce((a, b) => a + b, 0)
  return out
}

/** One part given `by` more (or less): it trades with the largest of the others, so the whole stays 100. */
export function nudged(value: Record<string, number>, id: string, by: number): Record<string, number> {
  const other = Object.keys(value)
    .filter((k) => k !== id)
    .sort((a, b) => value[b] - value[a])[0]
  if (other === undefined) return value
  const d = Math.max(-(value[id] ?? 0), Math.min(value[other], by))
  return d ? { ...value, [id]: (value[id] ?? 0) + d, [other]: value[other] - d } : value
}

export function Split({
  label,
  parts,
  value,
  onChange,
  step = 5,
  disabled,
}: {
  /** what is shared, for a screen reader: "Effort between the directions" */
  label: string
  parts: SplitPart[]
  /** each part's share, adding to 100 */
  value: Record<string, number>
  /** not given: the bar only shows */
  onChange?: (v: Record<string, number>) => void
  step?: number
  disabled?: boolean
}) {
  const bar = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState(false)
  const of = (id: string) => value[id] ?? 0
  const live = !!onChange && !disabled
  // the divider after part i: part i takes `left` of what it and the next one hold together
  const trade = (i: number, left: number) => {
    const a = parts[i].id,
      b = parts[i + 1].id,
      both = of(a) + of(b),
      v = Math.max(0, Math.min(both, left))
    if (v !== of(a)) onChange?.({ ...value, [a]: v, [b]: both - v })
  }
  // a divider held: where the hand was and what its left part held, so the part follows by how far the hand went
  const held = useRef<{ x: number; left: number }>(undefined)
  const dragTo = (i: number, x: number) => {
    const w = bar.current?.offsetWidth
    if (!w || !held.current) return
    // (by the hand it moves a point at a time, so it follows smoothly; the keys go by `step`)
    trade(i, Math.round(held.current.left + ((x - held.current.x) / w) * 100))
  }
  return (
    <div
      ref={bar}
      role="group"
      aria-label={`${label}: ${parts.map((p) => `${p.label} ${of(p.id)}%`).join(', ')}`}
      data-drag={drag ? '' : undefined}
      className="split flex h-7 min-w-0 overflow-hidden rounded-ctl"
    >
      {parts.flatMap((p, i) => [
        <div
          key={p.id}
          data-n={Math.min(i, 3)}
          style={{ flexGrow: of(p.id), flexBasis: 0 }}
          className="split-part flex min-w-0 items-center gap-2 overflow-hidden text-meta text-fg-1"
        >
          {of(p.id) >= 6 && (
            <>
              <span className="min-w-0 flex-1 truncate pl-2.5 font-medium">{p.label}</span>
              <span className="shrink-0 pr-2.5 tabular-nums text-fg-2">{of(p.id)}%</span>
            </>
          )}
        </div>,
        i < parts.length - 1 && (
          <div
            key={`${p.id}|`}
            role="slider"
            tabIndex={live ? 0 : -1}
            aria-disabled={!live}
            aria-label={`Between ${p.label} and ${parts[i + 1].label}`}
            aria-valuemin={0}
            aria-valuemax={of(p.id) + of(parts[i + 1].id)}
            aria-valuenow={of(p.id)}
            aria-valuetext={`${p.label} ${of(p.id)}%, ${parts[i + 1].label} ${of(parts[i + 1].id)}%`}
            className="split-grip"
            onPointerDown={(e) => {
              if (!live) return
              e.currentTarget.setPointerCapture(e.pointerId)
              held.current = { x: e.clientX, left: of(p.id) }
              setDrag(true)
            }}
            onPointerMove={(e) => {
              if (live && e.currentTarget.hasPointerCapture(e.pointerId)) dragTo(i, e.clientX)
            }}
            onPointerUp={() => setDrag(false)}
            onPointerCancel={() => setDrag(false)}
            onKeyDown={(e) => {
              if (!live) return
              const by =
                e.key === 'ArrowRight' || e.key === 'ArrowUp'
                  ? step
                  : e.key === 'ArrowLeft' || e.key === 'ArrowDown'
                    ? -step
                    : 0
              if (!by) return
              e.preventDefault()
              trade(i, of(p.id) + (e.shiftKey ? Math.sign(by) : by))
            }}
          />
        ),
      ])}
    </div>
  )
}
