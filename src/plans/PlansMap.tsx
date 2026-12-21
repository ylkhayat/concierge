// The map of every plan (plansMap.ts): which comes first, which can go on side by side, which replaces which. On the
// dotted board like a single plan's; a press on a plan opens it.
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '../design/Button.tsx'
import { Page } from '../next/kit/Page.tsx'
import { PageHead } from '../next/kit/PageHead.tsx'
import { layoutPlans, type MapPlan } from './plansMap.ts'
import { openPlan } from './ties.tsx'
import './planboard.css'

const SAYS = { needs: 'then', feeds: 'then', parallel: 'beside', supersedes: 'replaces' } as const

export function PlansMap({ plans }: { plans: MapPlan[] }) {
  const ground = useRef<HTMLDivElement>(null)
  const [area, setArea] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ground.current
    if (!el) return
    const read = () =>
      setArea((a) =>
        a.w === el.clientWidth && a.h === el.clientHeight ? a : { w: el.clientWidth, h: el.clientHeight },
      )
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const laid = useMemo(() => (area.w ? layoutPlans(plans, area) : undefined), [plans, area])
  return (
    <Page label="How plans are tied" head={<PageHead name="How plans are tied" />}>
      <div className="relative min-h-0 flex-1">
        <div ref={ground} className="pb-ground" aria-label="Every plan and how they are tied">
          {laid && (
            <>
              <svg aria-hidden className="pb-wires" width={area.w} height={area.h}>
                {laid.wires.map((w) => (
                  <path key={`${w.from}>${w.to}`} d={w.d} data-kind={w.kind} />
                ))}
              </svg>
              {laid.boxes.map((b) => {
                const out = laid.edges.filter(
                  (w) => w.from === b.id && (w.kind === 'parallel' || w.kind === 'supersedes'),
                )
                return (
                  <Button
                    key={b.id}
                    variant="ghost"
                    onClick={() => openPlan(b.id)}
                    style={{ left: b.x, top: b.y, width: b.w, height: b.h }}
                    className="pb-box pb-plan"
                    data-now={b.now}
                  >
                    <span className="pb-name">{b.title}</span>
                    <span className="pb-count">
                      {out.length
                        ? out.map((w) => `${SAYS[w.kind]} ${laid.boxes.find((x) => x.id === w.to)?.title}`).join(' · ')
                        : b.standing && b.standing.state !== 'draft'
                          ? `${b.standing.done}/${b.standing.total} done${b.now === 'waiting' && b.waits?.length ? ` · waits for ${b.waits.join(', ')}` : ''}`
                          : `${b.count ?? 0} items · draft${b.now === 'waiting' && b.waits?.length ? ` · waits for ${b.waits.join(', ')}` : ''}`}
                    </span>
                  </Button>
                )
              })}
            </>
          )}
        </div>
      </div>
    </Page>
  )
}
