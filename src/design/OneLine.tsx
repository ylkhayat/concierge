// A row of chips that stays one line. In a header the chips used to wrap: one more chip (a run starts, an explanation
// is being written) made a second line and pushed the whole thread down, and took it back when it went. Here the
// chips keep their order on one line; the ones that don't fit wait behind "+N", which opens them just under it.
import { Children, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'

const MORE = 44 // px kept for the "+N" button when not everything fits

export function OneLine({ children, className = 'gap-1.5' }: { children: ReactNode; className?: string }) {
  const items = Children.toArray(children)
  const row = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState(items.length)
  const id = 'more' + useId().replace(/[^a-zA-Z0-9]/g, '')
  useLayoutEffect(() => {
    const el = row.current
    if (!el) return
    const measure = () => {
      const kids = [...el.children] as HTMLElement[],
        end = (k: HTMLElement) => k.offsetLeft + k.offsetWidth
      const last = kids.at(-1)
      // everything fits, or as many as leave room for the button
      const n =
        !last || end(last) <= el.clientWidth ? kids.length : kids.filter((k) => end(k) <= el.clientWidth - MORE).length
      setFit((was) => (was === n ? was : n))
    }
    measure()
    const o = new ResizeObserver(measure)
    o.observe(el)
    for (const k of el.children) o.observe(k) // a chip's words change its width
    return () => o.disconnect()
  }, [items.length])
  const rest = items.slice(fit)
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1">
      {/* every chip stays in the row so its width is known; one that doesn't fit is unseen and out of reach there */}
      <div
        ref={row}
        className={`relative flex min-w-0 flex-1 items-center overflow-hidden whitespace-nowrap ${className}`}
      >
        {items.map((c, i) => (
          <span key={i} inert={i >= fit} className={`flex shrink-0 items-center ${i >= fit ? 'invisible' : ''}`}>
            {c}
          </span>
        ))}
      </div>
      {rest.length > 0 && (
        <>
          <button
            popoverTarget={id}
            style={{ anchorName: `--${id}` } as CSSProperties}
            aria-label={`${rest.length} more`}
            title={`${rest.length} more`}
            className="btn-ghost btn-sm shrink-0 px-1.5 tabular-nums"
          >
            +{rest.length}
          </button>
          <div
            id={id}
            popover="auto"
            style={
              {
                positionAnchor: `--${id}`,
                positionArea: 'bottom span-left',
                positionTryFallbacks: 'flip-inline, flip-block',
                inset: 'auto',
              } as CSSProperties
            }
            className="m-0 mt-1.5 max-w-[min(420px,90vw)] rounded-card border-0 bg-surface-2 p-2 text-fg-2 shadow-e2"
          >
            <div className="flex flex-wrap items-center gap-1.5">{rest}</div>
          </div>
        </>
      )}
    </div>
  )
}
