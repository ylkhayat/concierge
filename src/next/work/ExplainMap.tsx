// The explanation as a map (ExplainSlide.tsx fills it), on the Board's dotted ground in the Board's soft cards: the change at the
// left (one card), the parts of the product it touches in the middle (each as tall as what it holds, with a bar for its share of
// the change and its first files), the order to read it in at the right (a path of round numbers). Right-angled connectors run
// root → parts and steps → the part (and file) each is about. Under it a one-line lane, folded: it opens (key d, or a click)
// with the full text of what is picked. Every card has its place from the first moment (a skeleton there) and its words arrive in
// it; hovering lights fills only; the lane opens over the map, so nothing is laid out again.
import {
  ChevronDown,
  ChevronUp,
  FileX2,
  History,
  Layers,
  Lightbulb,
  ListOrdered,
  X,
  type LucideIcon,
} from 'lucide-react'
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import type { Overlay, Skeleton } from '../../../server/explain.ts'
import { Btn, Button } from '../../design/Button.tsx'
import {
  expectedParts,
  inputsOf,
  layoutExplain,
  partsOf,
  type PlacedPart,
  type PlacedStep,
  type Rect,
} from './explainMap.ts'
import './board.css'
import './explainmap.css'

export type Pick =
  { k: 'change' } | { k: 'part'; id: string } | { k: 'step'; i: number } | { k: 'pushes' } | { k: 'left' }
const same = (a?: Pick, b?: Pick) =>
  !!a &&
  !!b &&
  a.k === b.k &&
  (a.k === 'part' ? a.id === (b as typeof a).id : a.k === 'step' ? a.i === (b as typeof a).i : true)
const base = (p: string) => p.split('/').pop()!
const dir = (p: string) => p.slice(0, p.length - base(p).length).replace(/\/$/, '')
const KIND = { added: '+', removed: '−', modified: '~' } as const
type Hot = { part?: string; step?: number } | undefined

export function ExplainMap({
  o,
  skeleton,
  building,
  pick,
  setPick = () => {},
  active = false,
  turns,
  className = '',
}: {
  o?: Overlay
  skeleton?: Skeleton
  building: boolean
  pick?: Pick
  setPick?: (p?: Pick) => void
  active?: boolean
  turns?: () => ReactNode
  className?: string
}) {
  const ground = useRef<HTMLDivElement>(null)
  const [area, setArea] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ground.current
    if (!el) return
    const read = () =>
      setArea((a) => {
        const w = el.clientWidth,
          h = el.clientHeight
        return a.w === w && a.h === h ? a : { w, h }
      })
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const have = partsOf(o)
  const { parts, steps, more } = useMemo(() => inputsOf(o, skeleton), [o, skeleton])
  const expect = useMemo(() => expectedParts(o, skeleton), [o, skeleton])
  const laid = useMemo(() => layoutExplain(parts, steps, area, expect), [parts, steps, area, expect])
  const [hot, setHot] = useState<Hot>()
  const [open, setOpen] = useState(false)

  // what is lit: the part and files a step is about, or the steps about a part; the picked thing's the same
  const focus = hot ?? (pick?.k === 'step' ? { step: pick.i } : pick?.k === 'part' ? { part: pick.id } : undefined)
  const litParts = new Set<string>(),
    litFiles = new Set<string>(),
    litSteps = new Set<number>()
  if (focus?.step !== undefined) {
    litSteps.add(focus.step)
    for (const t of steps?.[focus.step]?.targets ?? []) {
      litParts.add(t.part)
      if (t.path) litFiles.add(t.path)
    }
  }
  if (focus?.part) {
    litParts.add(focus.part)
    ;(steps ?? []).forEach((s, i) => {
      if (s.targets.some((t) => t.part === focus.part)) litSteps.add(i)
    })
  }
  // at rest the steps are numbers on the parts and files they are about; the connector is drawn for the one hovered or picked
  const badges = useMemo(() => {
    const part = new Map<string, number[]>(),
      file = new Map<string, number[]>()
    ;(steps ?? []).forEach((s, i) =>
      s.targets.forEach((t) => {
        part.set(t.part, [...(part.get(t.part) ?? []), i])
        if (t.path) file.set(t.path, [...(file.get(t.path) ?? []), i])
      }),
    )
    return { part, file }
  }, [steps])
  const wireOn = (w: { part: string; step?: number }) =>
    focus?.step !== undefined ? w.step === focus.step : focus?.part ? w.part === focus.part : false

  const pickIt = (p: Pick) => {
    if (same(pick, p)) {
      setPick(undefined)
      setOpen(false)
    } else {
      setPick(p)
      setOpen(true)
    }
  }
  const close = () => {
    setPick(undefined)
    setOpen(false)
  }
  const esc = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && (pick || open)) {
      e.preventDefault()
      e.stopPropagation()
      close()
    }
  }
  // d: the lane opens and folds (while this slide is the one on show and nothing is being typed)
  useEffect(() => {
    if (!active) return
    const on = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'd' || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat) return
      const t = e.target as HTMLElement | null
      if (t?.closest?.('input, textarea, select, [contenteditable="true"]') || document.querySelector('dialog[open]'))
        return
      if (!ground.current?.checkVisibility()) return
      e.preventDefault()
      setOpen((v) => !v)
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [active])

  const ready = area.w > 0
  return (
    <div
      ref={ground}
      className={`xs-ground ${className}`}
      data-building={building ? '' : undefined}
      tabIndex={-1}
      onKeyDown={esc}
      role="group"
      aria-label="The explanation as a map"
      aria-busy={building}
    >
      {ready && (
        <>
          <div className="xs-zoom" style={{ zoom: laid.scale, width: laid.area.w, height: laid.area.h }}>
            <svg className="xs-wires" width={laid.area.w} height={laid.area.h} aria-hidden>
              {laid.wires
                .filter((w) => w.kind === 'root' || (focus?.step !== undefined && w.step === focus.step))
                .map((w) => (
                  <path
                    key={w.id}
                    d={w.d}
                    data-kind={w.kind}
                    data-on={w.kind === 'step' ? '' : wireOn(w) ? '' : undefined}
                  />
                ))}
            </svg>
            <Root
              at={laid.root}
              b={have.users ? o?.business : undefined}
              picked={pick?.k === 'change'}
              onPick={() => pickIt({ k: 'change' })}
            />
            {laid.parts.map((p) => (
              <Part
                key={p.slot}
                p={p}
                on={have.code && !laid.skeleton}
                lit={litParts.has(p.id)}
                litFiles={litFiles}
                badges={badges}
                hotStep={focus?.step}
                picked={pick?.k === 'part' && pick.id === p.id}
                setHot={setHot}
                onPick={() => pickIt({ k: 'part', id: p.id })}
              />
            ))}
            <Steps
              laid={laid.steps}
              on={!!steps}
              lit={litSteps}
              picked={pick?.k === 'step' ? pick.i : undefined}
              setHot={setHot}
              onPick={(i) => pickIt({ k: 'step', i })}
            />
          </div>
          <Lane
            o={o}
            laid={laid.parts}
            skeleton={skeleton}
            pick={pick}
            open={open}
            setOpen={setOpen}
            close={close}
            turns={turns}
            more={more}
          />
        </>
      )}
    </div>
  )
}

const Bone = ({ w = '100%' }: { w?: string }) => <span className="skeleton xs-bone" style={{ width: w }} />
const place = (r: Rect) => ({ left: r.x, top: r.y, width: r.w, height: r.h }) as CSSProperties

/** The change: its headline, how risky, and one line each of what changes, why, and who (the lane has them whole). */
function Root({ at, b, picked, onPick }: { at: Rect; b?: Overlay['business']; picked: boolean; onPick: () => void }) {
  if (!b)
    return (
      <div className="xs-card xs-root" data-bone style={place(at)}>
        <Bone w="80%" />
        <Bone w="45%" />
        <span className="xs-gap" />
        <Bone />
        <Bone />
        <Bone w="70%" />
      </div>
    )
  const rows: [string, string][] = [
    ['What', b.what],
    ['Why', b.why],
    ['Who', b.who],
  ]
  return (
    <div className="xs-card xs-root" style={place(at)} data-pick={picked ? '' : undefined}>
      <Btn
        variant="ghost"
        size="sm"
        className="xs-hit"
        aria-label={`The change: ${b.headline}`}
        aria-expanded={picked}
        onClick={onPick}
      />
      <p className="xs-t" data-in>
        {b.headline}
      </p>
      <span className="xs-risk" data-risk={b.risk} data-in>
        <i />
        {b.risk} risk
      </span>
      <dl className="xs-lines" data-in>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/** A part of the product: its name and files, a bar for its share of the change, its first files, "+N more". */
type Badges = { part: Map<string, number[]>; file: Map<string, number[]> }
const Nums = ({ of, hot }: { of?: number[]; hot?: number }) =>
  of?.length ? (
    <span className="xs-nums" aria-hidden>
      {of.slice(0, 3).map((i) => (
        <i key={i} data-hot={hot === i ? '' : undefined}>
          {i + 1}
        </i>
      ))}
      {of.length > 3 && <em>+</em>}
    </span>
  ) : null
function Part({
  p,
  on,
  lit,
  litFiles,
  badges,
  hotStep,
  picked,
  setHot,
  onPick,
}: {
  p: PlacedPart
  on: boolean
  lit: boolean
  litFiles: Set<string>
  badges: Badges
  hotStep?: number
  picked: boolean
  setHot: (h: Hot) => void
  onPick: () => void
}) {
  if (!on)
    return (
      <div className="xs-card xs-part" data-bone style={place(p)}>
        <Bone w="50%" />
        <Bone w="22%" />
        <Bone />
        <Bone w="85%" />
      </div>
    )
  const n = p.files.length
  return (
    <div
      className="xs-card xs-part"
      style={place(p)}
      data-compact={p.rows === 0 ? '' : undefined}
      data-lit={lit ? '' : undefined}
      data-pick={picked ? '' : undefined}
      onPointerEnter={() => setHot({ part: p.id })}
      onPointerLeave={() => setHot(undefined)}
    >
      <Btn
        variant="ghost"
        size="sm"
        className="xs-hit"
        aria-label={`${p.name}, ${n} ${n === 1 ? 'file' : 'files'}`}
        aria-expanded={picked}
        onClick={onPick}
        onFocus={() => setHot({ part: p.id })}
        onBlur={() => setHot(undefined)}
      />
      <p className="xs-phead" data-in>
        <b className="xs-t">{p.name}</b>
        <Nums of={badges.part.get(p.id)} hot={hotStep} />
        <span className="xs-count">
          {n} {n === 1 ? 'file' : 'files'}
        </span>
      </p>
      <span className="xs-bar" data-in aria-hidden>
        <span style={{ width: `${Math.max(8, Math.round(p.share * 100))}%` }}>
          {p.added > 0 && <i data-k="added" style={{ flexGrow: p.added }} />}
          {p.modified > 0 && <i data-k="modified" style={{ flexGrow: p.modified }} />}
          {p.removed > 0 && <i data-k="removed" style={{ flexGrow: p.removed }} />}
        </span>
      </span>
      {p.rows > 0 && (
        <ul className="xs-frows" data-in>
          {p.files.slice(0, p.rows).map((f) => (
            <li key={f.path} data-lit={litFiles.has(f.path) ? '' : undefined}>
              <i data-k={f.change} aria-hidden>
                {KIND[f.change]}
              </i>
              <b>{base(f.path)}</b>
              <span>{f.what}</span>
              <Nums of={badges.file.get(f.path)} hot={hotStep} />
            </li>
          ))}
        </ul>
      )}
      {p.more > 0 && p.rows > 0 && (
        <p className="xs-fmore" data-in>
          +{p.more} more
        </p>
      )}
    </div>
  )
}

/** The reading order: a path of round numbers, each step one line; the connectors leave from the numbers. */
function Steps({
  laid,
  on,
  lit,
  picked,
  setHot,
  onPick,
}: {
  laid: PlacedStep[]
  on: boolean
  lit: Set<number>
  picked?: number
  setHot: (h: Hot) => void
  onPick: (i: number) => void
}) {
  if (!laid.length) return null
  const first = laid[0],
    last = laid[laid.length - 1]
  return (
    <>
      <span className="xs-path" style={{ left: first.x + 10, top: first.cy, height: last.cy - first.cy }} aria-hidden />
      <ol className="xs-steps" aria-label="Read in this order">
        {laid.map((s) => {
          if (!on)
            return (
              <li key={s.i} className="xs-step" data-bone style={place(s)}>
                <i />
                <Bone w={`${70 - (s.i % 3) * 14}%`} />
              </li>
            )
          return (
            <li
              key={s.i}
              className="xs-step"
              style={place(s)}
              data-lit={lit.has(s.i) ? '' : undefined}
              data-pick={picked === s.i ? '' : undefined}
              onPointerEnter={() => setHot({ step: s.i })}
              onPointerLeave={() => setHot(undefined)}
            >
              <Btn
                variant="ghost"
                size="sm"
                className="xs-hit"
                aria-label={`Step ${s.i + 1}: ${s.title}`}
                aria-expanded={picked === s.i}
                onClick={() => onPick(s.i)}
                onFocus={() => setHot({ step: s.i })}
                onBlur={() => setHot(undefined)}
              />
              <i data-in>{s.i + 1}</i>
              <span data-in>
                <b>{s.title}</b>
                {s.two && s.what && <em>{s.what}</em>}
              </span>
            </li>
          )
        })}
      </ol>
    </>
  )
}

/** The lane under the map: one line folded (what is picked, else why the change is made); open (d), it holds the whole text. */
function Lane({
  o,
  laid,
  skeleton,
  pick,
  open,
  setOpen,
  close,
  turns,
  more,
}: {
  o?: Overlay
  laid: PlacedPart[]
  skeleton?: Skeleton
  pick?: Pick
  open: boolean
  setOpen: (v: boolean) => void
  close: () => void
  turns?: () => ReactNode
  more: number
}) {
  const b = o?.business
  if (!b || !o)
    return (
      <section className="xb-dock xs-lane" data-lane data-map aria-label="Detail">
        <div className="xb-dock-in">
          <p className="xb-lane-line">
            <Bone w="28%" />
          </p>
        </div>
      </section>
    )
  const steps = o.tour?.steps ?? [],
    left = o.tour?.outOfScope ?? []
  const part = pick?.k === 'part' ? laid.find((p) => p.id === pick.id) : undefined
  const step = pick?.k === 'step' ? steps[pick.i] : undefined
  let Icon: LucideIcon = Lightbulb,
    line: ReactNode,
    body: ReactNode
  if (pick?.k === 'part' && part) {
    Icon = Layers
    const sys = skeleton?.systems.find((s) => s.id === part.id)
    line = (
      <>
        <b className="xb-lane-title">{part.name}</b>
        <span className="xb-lane-path">
          {part.files.length} {part.files.length === 1 ? 'file' : 'files'}
          {sys?.businessRole ? ` · ${sys.businessRole}` : ''}
        </span>
      </>
    )
    body = (
      <div className="xs-lane-body">
        {sys && (
          <p className="xs-lane-say">
            {sys.businessRole ? `${sys.businessRole}. ` : ''}
            {sys.summary}
          </p>
        )}
        <ul className="xs-lane-files">
          {part.files.map((f) => {
            const t = o.touched.find((x) => x.path === f.path)
            return (
              <li key={f.path}>
                <i data-k={f.change} aria-hidden>
                  {KIND[f.change]}
                </i>
                <b>{base(f.path)}</b>
                <code>{dir(f.path)}</code>
                <span>{t?.after ?? f.what}</span>
              </li>
            )
          })}
        </ul>
      </div>
    )
  } else if (pick?.k === 'step' && step) {
    Icon = ListOrdered
    line = (
      <>
        <span className="xb-lane-path">
          Step {pick.i + 1} of {steps.length}
        </span>
        <b className="xb-lane-title">{step.title}</b>
      </>
    )
    body = (
      <div className="xs-lane-body">
        {(step.what || step.narrative) && <p className="xs-lane-say">{step.what ?? step.narrative}</p>}
        {step.why && (
          <p className="xs-lane-say" data-quiet>
            {step.why}
          </p>
        )}
        {!!step.check?.length && (
          <ul className="xs-lane-checks">
            {step.check.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        )}
        <p className="xs-lane-paths">
          {step.paths.map((p) => (
            <code key={p}>{p}</code>
          ))}
        </p>
      </div>
    )
  } else if (pick?.k === 'pushes') {
    Icon = History
    line = (
      <>
        <b className="xb-lane-title">How it changed direction</b>
        <span className="xb-lane-path">v{o.iteration}</span>
      </>
    )
    body = <div className="xs-lane-body xs-lane-turns">{turns?.()}</div>
  } else if (pick?.k === 'left') {
    Icon = FileX2
    line = (
      <>
        <b className="xb-lane-title">Left out</b>
        <span className="xb-lane-path">{left.length} not part of it</span>
      </>
    )
    body = (
      <ul className="xs-lane-files">
        {left.map((x) => (
          <li key={x.path}>
            <i data-k="modified" aria-hidden>
              ·
            </i>
            <b>{base(x.path)}</b>
            <code>{dir(x.path)}</code>
            <span>{x.reason}</span>
          </li>
        ))}
      </ul>
    )
  } else {
    line =
      pick?.k === 'change' ? (
        <b className="xb-lane-title">{b.headline}</b>
      ) : (
        <>
          <span className="xb-lane-path">Why</span>
          <b className="xb-lane-title">{b.why}</b>
        </>
      )
    body = (
      <dl className="xs-lane-cols">
        {(
          [
            ['What changes', b.what],
            ['Why', b.why],
            ['Who is affected', b.who],
            [`Risk · ${b.risk}`, b.riskWhy],
          ] as const
        ).map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
        {more > 0 && (
          <div>
            <dt>Not drawn</dt>
            <dd>{more} more files in smaller parts</dd>
          </div>
        )}
      </dl>
    )
  }
  return (
    <section
      className="xb-dock xs-lane"
      data-lane
      data-map
      data-open={open ? '' : undefined}
      aria-label="Detail"
      aria-live="polite"
    >
      <div className="xb-dock-in">
        <p className={open ? 'xs-lane-head' : 'xb-lane-line'}>
          <Icon aria-hidden className="size-3.5 shrink-0" />
          {line}
        </p>
        {open && body}
      </div>
      <span className="xb-dock-acts">
        {pick && <Button variant="ghost" size="sm" label="Close" keys="Esc" icon={X} onClick={close} />}
        <Button
          variant="ghost"
          size="sm"
          icon={open ? ChevronDown : ChevronUp}
          label={open ? 'Hide details' : 'Show details'}
          keys="d"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        />
      </span>
    </section>
  )
}
