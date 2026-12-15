// The explanation as a map (ExplainSlide.tsx fills it): what changes for users at the left, the parts of the code touched in the
// middle (boxes sized by how much changed in each), how it was read and how it turned at the right, on the Board's dotted ground
// in the Board's soft boxes. Every box has its place from the first moment (a skeleton of its size) and its words arrive in
// it: nothing moves when a part comes in. A box opens its detail over the map, in place (nothing under it reflows).
import { Briefcase, Code2, FilePlus2, FileX2, FileDiff, History, ListOrdered, ShieldAlert, Users, X, type LucideIcon } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import type { Overlay, Skeleton } from '../../../server/explain.ts'
import { Btn, Button } from '../../design/Button.tsx'
import { groupsOf, MAX_GROUPS, partsOf, type Group } from './explainMap.ts'
import './explainmap.css'

const base = (p: string) => p.split('/').pop()!
export type Open = { col: 'users' | 'code' | 'turns'; id: string }
/** What the detail layer holds for each box that opens (the slide supplies the heavy ones: the brief, the pushes). */
export type Details = { users: () => ReactNode; turns: () => ReactNode }

export function ExplainMap({ o, skeleton, building, details, className = '' }: { o?: Overlay; skeleton?: Skeleton; building: boolean; details?: Details; className?: string }) {
  const parts = partsOf(o)
  const [open, setOpen] = useState<Open>()
  const { groups, more } = groupsOf(o?.touched, skeleton?.systems)
  const shown = open && (open.col === 'users' ? parts.users : open.col === 'code' ? groups.some((g) => g.id === open.id) : parts.turns) ? open : undefined
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && shown) { e.preventDefault(); e.stopPropagation(); setOpen(undefined) } }
  const b = o?.business
  const risk = b?.risk
  return (
    <div className={`xs-ground ${className}`} data-building={building ? '' : undefined} onKeyDown={esc} role="group" aria-label="The explanation as a map" aria-busy={building}>
      <Col col="users" icon={Users} name="Users" open={shown} setOpen={setOpen} detail={details?.users} heading="What changes for users">
        <Box id="headline" kind="users" on={parts.users} open={shown} setOpen={setOpen} icon={Briefcase} grow={1.3}>{b && <><p className="xs-t" data-clamp="3">{b.headline}</p>{risk && <span className="xs-risk" data-risk={risk}><i />{risk} risk</span>}</>}</Box>
        <Box id="what" kind="users" on={parts.users} open={shown} setOpen={setOpen} grow={1.6}>{b && <><b className="xs-k">What changes</b><p className="xs-p" data-clamp="4">{b.what}</p></>}</Box>
        <Box id="who" kind="users" on={parts.users} open={shown} setOpen={setOpen} grow={1}>{b && <><b className="xs-k">Who is affected</b><p className="xs-p" data-clamp="2">{b.who}</p></>}</Box>
        <Box id="risk" kind="users" on={parts.users} open={shown} setOpen={setOpen} icon={ShieldAlert} grow={1}>{b && <><b className="xs-k">Risk</b><p className="xs-p" data-clamp="2">{b.riskWhy}</p></>}</Box>
      </Col>
      <Col col="code" icon={Code2} name="Code" open={shown} setOpen={setOpen} detail={() => shown?.col === 'code' ? <Files g={groups.find((g) => g.id === shown.id)} /> : null} heading={groups.find((g) => g.id === shown?.id)?.name ?? 'Code'} wide>
        <div className="xs-cells">
          {Array.from({ length: MAX_GROUPS }, (_, k) => {
            const g = groups[k]
            return <div key={k} className="xs-cell">{parts.code ? g && <Tile g={g} open={shown} setOpen={setOpen} more={k === MAX_GROUPS - 1 || k === groups.length - 1 ? more : 0} /> : <span className="xs-box" data-bone style={{ '--xs-n': k } as CSSProperties}><Bone /></span>}</div>
          })}
        </div>
      </Col>
      <Col col="turns" icon={History} name="How it turned" open={shown} setOpen={setOpen} detail={shown?.id === 'pushes' ? details?.turns : () => <Steps o={o} />} heading={shown?.id === 'pushes' ? 'How it changed direction' : 'Read in this order'} right>
        <Box id="steps" kind="turns" on={parts.turns} open={shown} setOpen={setOpen} icon={ListOrdered} grow={2}>
          {o && <><b className="xs-k">Read in this order</b><ol className="xs-steps">{(o.tour?.steps ?? []).slice(0, 5).map((s, i) => <li key={i}><i>{i + 1}</i><span>{s.title}</span></li>)}</ol></>}
        </Box>
        <Box id="pushes" kind="turns" on={parts.turns} open={shown} setOpen={setOpen} icon={History} grow={1}>
          {o && <><b className="xs-k">Pushes</b><p className="xs-p"><span className="xs-n">v{o.iteration}</span> {o.asked} files read{o.reused ? `, ${o.reused} carried over` : ''}</p></>}
        </Box>
        <Box id="left" kind="turns" on={parts.turns} open={shown} setOpen={setOpen} grow={1}>
          {o && <><b className="xs-k">Left out</b><p className="xs-p" data-quiet={o.tour?.outOfScope?.length ? undefined : ''}>{o.tour?.outOfScope?.length ? `${o.tour.outOfScope.length} not part of it` : 'Nothing left out'}</p></>}
        </Box>
      </Col>
    </div>
  )
}

const Bone = () => <><span className="skeleton xs-bone" style={{ width: '45%' }} /><span className="skeleton xs-bone" /><span className="skeleton xs-bone" style={{ width: '70%' }} /></>

/** A column: its small heading, its boxes, and the detail that opens over it from the box you pressed. */
function Col({ col, icon: I, name, children, open, setOpen, detail, heading, wide, right }: { col: Open['col']; icon: LucideIcon; name: string; children: ReactNode; open?: Open; setOpen: (o?: Open) => void; detail?: () => ReactNode; heading: string; wide?: boolean; right?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const mine = open?.col === col
  const [top, setTop] = useState(0)
  // the detail starts at the box that opened it (read once as it opens: it floats, nothing reflows)
  useLayoutEffect(() => {
    if (!mine) return
    const c = ref.current, b = c?.querySelector<HTMLElement>('[data-open]')
    if (c && b) setTop(Math.max(0, Math.min(b.getBoundingClientRect().top - c.getBoundingClientRect().top, c.clientHeight - 160)))
  }, [mine, open?.id])
  return (
    <section ref={ref} className="xs-col" data-col={col} aria-label={name}>
      <h3 className="xs-h"><I aria-hidden className="size-3.5" />{name}</h3>
      <div className="xs-boxes" data-wide={wide ? '' : undefined}>{children}</div>
      {mine && detail && (
        <div className="xs-detail" data-right={right ? '' : undefined} role="dialog" aria-label={heading} style={{ top }}>
          <div className="xs-detail-h"><span>{heading}</span><Button variant="ghost" size="sm" icon={X} label="Close" keys="Esc" tipSide="bottom" onClick={() => setOpen(undefined)} /></div>
          <div className="xs-detail-b">{detail()}</div>
        </div>
      )}
    </section>
  )
}

/** A box of the map: a skeleton until its part is in, then its words, in the same box. It opens its detail. */
function Box({ id, kind, on, open, setOpen, icon: I, grow, children }: { id: string; kind: Open['col']; on: boolean; open?: Open; setOpen: (o?: Open) => void; icon?: LucideIcon; grow: number; children?: ReactNode }) {
  const style = { flexGrow: grow } as CSSProperties
  if (!on) return <span className="xs-box" data-bone style={style}><Bone /></span>
  const isOpen = open?.col === kind && (kind === 'users' || open.id === id)
  return (
    <Btn variant="ghost" size="sm" className="xs-box" style={style} data-open={isOpen ? '' : undefined} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? undefined : { col: kind, id })}>
      {I && <I aria-hidden className="xs-i" />}<span className="xs-body" data-in>{children}</span>
    </Btn>
  )
}

/** A part of the code, sized by how much changed in it: its name, how many files, and what kind of change. */
function Tile({ g, open, setOpen, more }: { g: Group; open?: Open; setOpen: (o?: Open) => void; more: number }) {
  const isOpen = open?.col === 'code' && open.id === g.id
  return (
    <Btn variant="ghost" size="sm" className="xs-box xs-tile" style={{ '--w': g.weight } as CSSProperties} data-open={isOpen ? '' : undefined} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? undefined : { col: 'code', id: g.id })}>
      <span className="xs-body" data-in>
        <b className="xs-t" data-clamp="1">{g.name}</b>
        <span className="xs-kinds">
          <span className="xs-count">{g.files.length} {g.files.length === 1 ? 'file' : 'files'}</span>
          {g.added > 0 && <i data-k="added"><FilePlus2 aria-hidden />{g.added}</i>}
          {g.modified > 0 && <i data-k="modified"><FileDiff aria-hidden />{g.modified}</i>}
          {g.removed > 0 && <i data-k="removed"><FileX2 aria-hidden />{g.removed}</i>}
          {more > 0 && <span className="xs-more">+{more}</span>}
        </span>
      </span>
    </Btn>
  )
}

/** The files of one part: where, what they were, what they are now, and why. */
function Files({ g }: { g?: Group }) {
  if (!g) return null
  return (
    <ul className="xs-files">
      {g.files.map((f) => (
        <li key={f.path}>
          <p className="xs-file"><i data-k={f.change} aria-hidden /><b>{base(f.path)}</b><code>{f.path.slice(0, f.path.length - base(f.path).length).replace(/\/$/, '')}</code></p>
          <p className="xs-p">{f.after}</p>
          {f.before && <p className="xs-p" data-quiet>Before: {f.before}</p>}
          {f.why && <p className="xs-p" data-quiet>{f.why}</p>}
        </li>
      ))}
    </ul>
  )
}

/** The tour: the change in the order that makes sense, each step with what it does and why. */
function Steps({ o }: { o?: Overlay }) {
  return (
    <ol className="xs-files">
      {(o?.tour?.steps ?? []).map((s, i) => (
        <li key={i}>
          <p className="xs-file"><i data-n aria-hidden>{i + 1}</i><b>{s.title}</b></p>
          {(s.what || s.narrative) && <p className="xs-p">{s.what ?? s.narrative}</p>}
          {s.why && <p className="xs-p" data-quiet>{s.why}</p>}
        </li>
      ))}
    </ol>
  )
}
