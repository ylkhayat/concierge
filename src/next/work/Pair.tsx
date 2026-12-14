// Intent and Understanding beside the Board, as one pair that completes itself: Intent's talking points above (each a
// numbered short line, its whole text opened in place), Understanding's sections below, each point pointing to the
// section(s) that explain it (pair.ts) and each section saying which point it answers. What both cards would say (that
// they are out of date, what they cost) is said once, over the pair. Every line still takes a remark (Remarks.tsx).
import { ArrowDownRight, Compass, Target } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { cardOf, type Intent, type Understanding } from '../../../server/card.ts'
import { Md } from '../../components/Md.tsx'
import { Btn } from '../../design/Button.tsx'
import type { Discussions } from '../../thread/Discussion.tsx'
import { tileOf } from '../../thread/cards.ts'
import { Noted, Remarks } from '../../thread/Remarks.tsx'
import { pairUp, sectionsOf, talkingPoints } from './pair.ts'

type Props = { d: Discussions; onChange: (all: Discussions) => void; onSteer?: (text: string) => Promise<unknown> }

/** True when both cards are written: the pair is shown; otherwise the page shows each card as it stands (an offer, its
 *  first words while it is written, or why it failed). */
export const pairReady = (d?: Discussions) => !!d?.intent?.brief && !!d?.understanding?.brief

export function PairCards({ d, onChange, onSteer }: Props) {
  const i = d.intent, u = d.understanding
  const ic = (i.brief!.view ?? cardOf('intent', i.brief!)) as Intent, uc = (u.brief!.view ?? cardOf('understanding', u.brief!)) as Understanding
  const points = useMemo(() => talkingPoints(ic), [ic]), sections = useMemo(() => sectionsOf(uc), [uc])
  const { to, from } = useMemo(() => pairUp(points, sections), [points, sections])
  const [open, setOpen] = useState<string>(), [hot, setHot] = useState<string>()
  const below = useRef<HTMLOListElement>(null)
  const lit = new Set(hot ? to.get(hot) ?? [] : [])
  const sectionEl = (id: string) => below.current?.querySelector<HTMLElement>(`[data-section="${CSS.escape(id)}"]`)
  const show = (id: string | undefined, jump = false) => {
    setHot(id)
    const first = id && to.get(id)?.[0]
    const el = first ? sectionEl(first) : undefined
    if (el) el.scrollIntoView({ block: jump ? 'start' : 'nearest', behavior: jump && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' })
    if (el && jump) el.focus({ preventScroll: true })
  }
  // one header for the two: their state (said once when both say it), and what both cost
  const tiles = [tileOf(i), tileOf(u)]
  const stale = [...new Set(tiles.filter((t) => t.state === 'stale').map((t) => t.why).filter(Boolean))]
  const cost = (i.costUsd ?? 0) + (u.costUsd ?? 0)
  return (
    <div className="work-pair">
      <div className="work-pair-head">
        <Target aria-hidden className="work-pair-i size-3.5" /><span>Intent</span>
        <ArrowDownRight aria-hidden className="size-3 text-fg-4" />
        <Compass aria-hidden className="work-pair-u size-3.5" /><span>Understanding</span>
        {cost > 0 && <span className="work-pair-meta">${cost.toFixed(2)}</span>}
        {stale.length > 0 && <span className="work-pair-stale">{stale.join(' ')}</span>}
      </div>
      <section className="work-pair-card" data-topic="intent" aria-label="Intent: talking points">
        <p className="work-pair-sub">What it is meant to do</p>
        <Remarks target={i.target} topic="intent" notes={i.remarks} onChange={onChange} onSend={onSteer} openOn="click">
          <ol className="work-tps">
            {points.map((p) => {
              const goes = to.get(p.id) ?? []
              return (
                <li key={p.id} data-hot={hot === p.id ? '' : undefined} onMouseEnter={() => setHot(p.id)} onMouseLeave={() => setHot(undefined)} onFocus={(e) => { if (!(e.target as HTMLElement).classList.contains('work-tp')) return; if (e.target.matches(':focus-visible')) show(p.id); else setHot(p.id) }}>
                  <Noted id={p.id}>
                    <Btn variant="ghost" size="sm" className="work-tp" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? undefined : p.id)}>
                      <b className="work-tp-n">{p.n}</b><span className="work-tp-head">{p.head}</span><span className="work-tp-line">{p.line}</span>
                    </Btn>
                  </Noted>
                  {open === p.id && <p className="work-tp-full">{p.full}</p>}
                  {goes.length > 0 && (
                    <Btn variant="ghost" size="sm" className="work-tp-to" aria-label={`Explained in Understanding: ${goes.map((g) => sections.find((s) => s.id === g)?.subject).join(', ')}`} onClick={() => show(p.id, true)}>
                      <ArrowDownRight aria-hidden className="size-3" />{goes.map((g) => sections.find((s) => s.id === g)?.subject).join(' · ')}
                    </Btn>
                  )}
                </li>
              )
            })}
          </ol>
        </Remarks>
      </section>
      <section className="work-pair-card" data-topic="understanding" aria-label="Understanding">
        <p className="work-pair-sub">What to know before you trust it</p>
        <Remarks target={u.target} topic="understanding" notes={u.remarks} onChange={onChange} onSend={onSteer} openOn="click">
          <ol ref={below} className="work-secs">
            {sections.map((s) => (
              <li key={s.id} data-section={s.id} tabIndex={-1} data-lit={lit.has(s.id) ? '' : undefined}>
                <p className="work-sec-head">
                  {(from.get(s.id) ?? []).map((n) => <b key={n} className="work-tp-n" aria-label={`answers point ${n}`}>{n}</b>)}
                  <span><i className="work-sec-kind">{s.kind}</i>{s.subject}</span>
                  {s.file && (!s.subject.includes(s.file.split('/').pop()!) || s.lines) && <span className="work-sec-file">{s.subject.includes(s.file.split('/').pop()!) ? s.lines : `${s.file.split('/').pop()}${s.lines ? ` ${s.lines}` : ''}`}</span>}
                </p>
                <Noted id={s.id}><Md text={s.text} className="work-sec-text" /></Noted>
              </li>
            ))}
          </ol>
        </Remarks>
      </section>
    </div>
  )
}
