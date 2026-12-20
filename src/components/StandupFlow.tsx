// The standup as a pipeline: three stages left to right (what I did → what blocks me
// → what I'll do), one lane per project in its own colour (side quests last, grey), and in each lane a box per stage
// with its tickets as rows. A project's boxes are wired across the stages, so its day reads as one line.
import { Crosshair, Plus, X } from 'lucide-react'
import { Button } from '../design/Button.tsx'
import { designNow, isTyping } from '../lib.ts'
import { hrefOf, linkTo } from '../links.ts'
import { createContext, Fragment, useContext, useEffect, useId, useRef, useState, type CSSProperties } from 'react'

export type Stage = 'did' | 'blockers' | 'next'
// review: someone else's PR, not my own work. facts: what the hover card says besides the title (state, PR, priority…)
export type Row = { id: string; title: string; lead: string; review?: boolean; facts?: [string, string][] }
export type Lane = { name?: string; rows: Record<Stage, Row[]> }
type Box = { lane: Lane; stage: Stage; hue?: number; onOpen: (id: string) => void }
// what you chose to talk about: picked tickets stand out, the rest dims (kept per standup day, in this browser)
type Focus = { on: Set<string>; toggle: (id: string) => void; hover: (id?: string) => void } // hover: the ticket under the pointer, for Space
const FocusCtx = createContext<Focus>({ on: new Set(), toggle: () => {}, hover: () => {} })
export function useFocus(key?: string): Omit<Focus, 'hover'> & { clear: () => void } {
  const store = key && `standup-focus:${key}`
  const read = () => {
    try {
      return new Set<string>(store ? JSON.parse(localStorage.getItem(store) ?? '[]') : [])
    } catch {
      return new Set<string>()
    }
  }
  const [on, setOn] = useState(read)
  useEffect(() => setOn(read()), [store]) // eslint-disable-line react-hooks/exhaustive-deps
  const keep = (next: Set<string>) => {
    setOn(next)
    try {
      if (store) localStorage.setItem(store, JSON.stringify([...next]))
    } catch {
      /* not kept */
    }
  }
  return {
    on,
    toggle: (id) => {
      const n = new Set(on)
      if (!n.delete(id)) n.add(id)
      keep(n)
    },
    clear: () => keep(new Set()),
  }
}

const STAGES: { id: Stage; label: string; tone: string }[] = [
  { id: 'did', label: 'Did', tone: 'text-ok-text' },
  { id: 'blockers', label: 'Blocked', tone: 'text-wait-text' },
  { id: 'next', label: 'Next', tone: 'text-accent-text' },
]
/** Whether the window fits the three columns side by side; narrower, they stack, one stage under the other. */
function useSideBySide() {
  const [on, setOn] = useState(() => matchMedia('(min-width: 900px)').matches)
  useEffect(() => {
    const m = matchMedia('(min-width: 900px)'),
      f = () => setOn(m.matches)
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [])
  return on
}
const ROWS = 6 // a box shows this many tickets, then says how many more
/** A steady hue per project, from its name: the same colour every day, without a table to keep. */
// Lanes take one of a few hues far apart on the wheel, kept away from the two row marks (violet: my work, amber:
// reviews), so no two projects and no project and a mark read alike. A project keeps its hue every day (from its name).
// (hue and lightness both differ: every pair, marks included, is at least 18 apart in OKLab ×100, past the floor of 15)
const LANES: [number, number][] = [
  [180, 0.6],
  [20, 0.6],
  [230, 0.8],
  [350, 0.8],
  [100, 0.6],
  [150, 0.8],
] // [hue, lightness]
export const hueOf = (name: string) => [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9973, 7) % LANES.length // an index into LANES
const laneColour = (lane?: number) =>
  lane === undefined ? 'var(--fg-3)' : `oklch(${LANES[lane][1]} 0.15 ${LANES[lane][0]})`
// the row marks: my own work, and reviews of someone else's PR, in colours no theme accent or lane takes
const MINE = 'oklch(0.66 0.22 295)',
  REVIEW = 'oklch(0.8 0.16 75)'

function BoxNode({ lane, stage, hue, onOpen }: Box) {
  const focus = useContext(FocusCtx)
  // in place, as always; a box shows down to its last pick, so a pick never hides behind "+N more"
  const rows = lane.rows[stage],
    shows = Math.max(ROWS, rows.findLastIndex((r) => focus.on.has(r.id)) + 1)
  const quiet = focus.on.size > 0 && !rows.some((r) => focus.on.has(r.id))
  return (
    <div
      className={`card relative text-left transition-opacity duration-120 ${quiet ? 'opacity-40 hover:opacity-80' : ''}`}
    >
      <p className="flex h-[38px] items-center gap-2 border-b border-line px-3">
        <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: laneColour(hue) }} />
        <span className="min-w-0 flex-1 truncate text-small font-semibold text-fg-1" title={lane.name}>
          {lane.name ?? 'Side quests'}
        </span>
        <span className="text-meta tabular-nums text-fg-3">{rows.length}</span>
      </p>
      <div className="p-1.5">
        {rows.slice(0, shows).map((r) => (
          <RowItem key={r.id} r={r} onOpen={onOpen} />
        ))}
        {rows.length > shows && (
          <p className="flex h-6 items-center px-2 text-meta text-fg-4">+{rows.length - shows} more</p>
        )}
      </div>
    </div>
  )
}

/** A ticket in a box: its name first (two lines at most), what happened under it; hover for the whole of it. */
function RowItem({ r, onOpen }: { r: Row; onOpen: (id: string) => void }) {
  const focus = useContext(FocusCtx),
    picked = focus.on.has(r.id),
    dim = focus.on.size > 0 && !picked
  const name = '--r' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const card = useRef<HTMLDivElement>(null)
  const show = (on: boolean) => {
    try {
      if (on) card.current?.showPopover()
      else card.current?.hidePopover()
    } catch {
      /* already so */
    }
  }
  return (
    <>
      <a
        {...linkTo(hrefOf('ticket', r.id), () => onOpen(r.id))}
        onMouseEnter={() => {
          show(true)
          focus.hover(r.id)
        }}
        onMouseLeave={() => {
          show(false)
          focus.hover(undefined)
        }}
        onFocus={() => show(true)}
        onBlur={() => show(false)}
        style={{ anchorName: name } as CSSProperties}
        className={`group/row flex w-full min-w-0 items-start gap-2 overflow-hidden rounded-ctl px-2 py-1.5 text-left transition-[background-color,opacity] ${picked ? 'bg-accent-soft' : 'hover:bg-hover'} ${dim ? 'opacity-40 hover:opacity-90' : ''}`}
      >
        <span
          style={designNow() === 'next' ? undefined : { backgroundColor: r.review ? REVIEW : MINE }}
          className={`mt-1 h-3.5 w-1 shrink-0 rounded-full ${designNow() === 'next' ? (r.review ? 'bg-fg-2' : 'bg-line-strong') : ''}`}
          aria-label={r.review ? "Review of someone else's PR" : 'My work'}
        />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-small font-medium leading-snug text-fg-1">{r.title || r.id}</span>
          <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-meta text-fg-3">
            <span className="shrink-0 font-mono">{r.id}</span>
            <span className="truncate">{r.lead}</span>
          </span>
        </span>
        {/* talk about this one: picked stands out, the rest dims */}
        <span
          role="button"
          tabIndex={0}
          aria-pressed={picked}
          aria-label={picked ? 'Not talking about it' : 'Talk about this one: focus on it, dim the rest'}
          title={picked ? 'Not talking about it' : 'Talk about this one: focus on it, dim the rest'}
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            focus.toggle(r.id)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              e.stopPropagation()
              focus.toggle(r.id)
            }
          }}
          className={`shrink-0 rounded p-0.5 transition-colors ${picked ? 'text-accent-text' : 'invisible text-fg-4 hover:bg-hover hover:text-fg-1 group-hover/row:visible group-focus-visible/row:visible focus-visible:visible'}`}
        >
          <Crosshair className="size-3.5" />
        </span>
      </a>
      <div
        ref={card}
        popover="manual"
        role="tooltip"
        style={
          {
            positionAnchor: name,
            positionArea: 'right span-bottom',
            positionTryFallbacks: 'flip-inline, flip-block',
            inset: 'auto',
          } as CSSProperties
        }
        className="pointer-events-none m-0 ml-2 w-[min(320px,calc(100vw/var(--z)-24px))] rounded-card border-0 bg-surface-2 p-3 text-left shadow-e2 ring-1 ring-line-strong"
      >
        <p className="font-mono text-meta font-semibold text-fg-3">{r.id}</p>
        <p className="mt-0.5 text-small font-semibold leading-snug text-fg-1">{r.title}</p>
        <p className="mt-1.5 text-small text-fg-2">{r.lead}</p>
        {r.facts?.length ? (
          <dl className="mt-2 grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-2 gap-y-1 border-t border-line pt-2 text-meta">
            {r.facts.map(([k, v]) => (
              <Fragment key={k}>
                <dt className="text-fg-3">{k}</dt>
                <dd className="min-w-0 text-fg-1">{v}</dd>
              </Fragment>
            ))}
          </dl>
        ) : null}
      </div>
    </>
  )
}
/** A lane's line across a gap: from the box before to the box after, at the height of their headers, in the lane's colour. */
const Wire = ({ hue, moving, className }: { hue?: number; moving?: boolean; className: string }) => (
  <span
    aria-hidden
    className={`pointer-events-none absolute top-[18px] h-0.5 ${className}`}
    style={{
      background: `repeating-linear-gradient(90deg, color-mix(in oklch, ${laneColour(hue)} 60%, transparent) 0 ${moving ? '5px' : '100%'}, transparent ${moving ? '5px 9px' : '100%'})`,
    }}
  />
)

/**
 * The pipeline: three columns (did, blocked, next), a row per project (most to say first, side quests last), a box where
 * a project has something in a stage, and its boxes joined across the row. It is the page's own layout, not a canvas:
 * it scrolls like the page, every ticket is a Tab away, and on a narrow window the columns keep a readable width and
 * scroll sideways together.
 */
export function StandupFlow({
  lanes,
  counts,
  onOpen,
  focusKey,
  notes,
  onNotes,
  inline,
}: {
  lanes: Lane[]
  counts: Record<Stage, number>
  onOpen: (id: string) => void
  focusKey?: string
  /** the new design: your own lines per stage, listed in its column; `inline`: a field to add one at the column's foot (else the page's Add menu does) */
  notes?: Partial<Record<Stage, string[]>>
  onNotes?: (stage: Stage, lines: string[]) => void
  inline?: boolean
}) {
  const shown = lanes.filter((l) => STAGES.some((s) => l.rows[s.id].length))
  const picks = useFocus(focusKey)
  const wide = useSideBySide()
  // Space over a ticket picks it (or lets it go); Esc lets every pick go. Never while typing
  const over = useRef<string>(undefined),
    latest = useRef(picks)
  latest.current = picks
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e) || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === ' ' && over.current) {
        e.preventDefault()
        e.stopPropagation()
        latest.current.toggle(over.current)
      } else if (e.key === 'Escape' && latest.current.on.size) {
        e.preventDefault()
        e.stopPropagation()
        latest.current.clear()
      }
    }
    addEventListener('keydown', onKey, true) // before the app's own Esc (closing what's open)
    return () => removeEventListener('keydown', onKey, true)
  }, [])
  const focus = {
    ...picks,
    hover: (id?: string) => {
      over.current = id
    },
  }
  const ids = new Set(shown.flatMap((l) => STAGES.flatMap((s) => l.rows[s.id].map((r) => r.id))))
  const picked = [...focus.on].filter((id) => ids.has(id)).length
  const laneLit = (l: Lane) => !focus.on.size || STAGES.some((s) => l.rows[s.id].some((r) => focus.on.has(r.id)))
  // the new design: three flat columns between hairlines (stacked, one stage under the other, when narrow); a project is a quiet label, not a colour
  if (designNow() === 'next')
    return (
      <FocusCtx.Provider value={focus}>
        <div>
          <p className="flex h-9 shrink-0 items-center gap-2 text-meta text-fg-4">
            <Crosshair className={`size-3.5 ${picked ? 'text-accent-text' : ''}`} />
            {picked ? (
              <>
                <span className="font-medium text-fg-1">Focusing on {picked}</span>
                <span className="text-fg-3">· the rest is dimmed</span>
                <Button variant="ghost" size="sm" icon={X} onClick={focus.clear} keys="Escape" className="ml-auto">
                  Clear
                </Button>
              </>
            ) : (
              <span>
                Hover a ticket and press{' '}
                <kbd className="rounded-chip px-1 font-sans text-micro text-fg-3 ring-1 ring-line">Space</kbd> to pick
                what to talk about
              </span>
            )}
          </p>
          <div className={wide ? 'grid grid-cols-3 border-t border-line' : 'border-t border-line'}>
            {STAGES.map((stage, k) => {
              const here = shown.filter((l) => l.rows[stage.id].length),
                mine = notes?.[stage.id] ?? []
              return (
                <section
                  key={stage.id}
                  aria-label={stage.label}
                  className={`min-w-0 py-3 ${wide ? `px-4 ${k > 0 ? 'border-l border-line' : 'pl-0'}` : 'border-b border-line'}`}
                >
                  <h2 className="flex items-center gap-2 pb-1 text-small font-semibold text-fg-1">
                    {stage.label}
                    <span
                      className={`text-meta font-normal tabular-nums ${stage.id === 'blockers' && counts.blockers > 0 ? 'text-fail-text' : 'text-fg-3'}`}
                    >
                      {counts[stage.id]}
                    </span>
                  </h2>
                  {here.map((lane) => (
                    <div key={lane.name ?? 'side'} className="pt-2">
                      <p className="flex items-center gap-1.5 text-meta font-medium text-fg-3">
                        <span
                          className={`size-1.5 shrink-0 rounded-full ${stage.id === 'blockers' ? 'bg-fail' : 'bg-fg-4'}`}
                        />
                        <span className="truncate">{lane.name ?? 'Side quests'}</span>
                      </p>
                      {lane.rows[stage.id]
                        .slice(0, Math.max(ROWS, lane.rows[stage.id].findLastIndex((r) => focus.on.has(r.id)) + 1))
                        .map((r) => (
                          <RowItem key={r.id} r={r} onOpen={onOpen} />
                        ))}
                      {lane.rows[stage.id].length >
                        Math.max(ROWS, lane.rows[stage.id].findLastIndex((r) => focus.on.has(r.id)) + 1) && (
                        <p className="flex h-6 items-center px-2 text-meta text-fg-4">
                          +{lane.rows[stage.id].length - ROWS} more
                        </p>
                      )}
                    </div>
                  ))}
                  {mine.length > 0 && (
                    <div className="pt-2">
                      <p className="text-meta font-medium text-fg-3">Yours</p>
                      {mine.map((x, i) => (
                        <p key={i} className="group flex items-baseline gap-2 px-2 py-1 text-small text-fg-1">
                          <span className="min-w-0 flex-1">{x}</span>
                          <Button
                            variant="ghost"
                            size="sm"
                            icon={X}
                            label={`Remove: ${x}`}
                            onClick={() =>
                              onNotes?.(
                                stage.id,
                                mine.filter((_, j) => j !== i),
                              )
                            }
                            className="-my-1 shrink-0 opacity-0 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"
                          />
                        </p>
                      ))}
                    </div>
                  )}
                  {!here.length && !mine.length && <p className="px-2 pt-2 text-small text-fg-4">Nothing</p>}
                  {inline && onNotes && <AddLine stage={stage.id} own={mine} onNotes={onNotes} />}
                </section>
              )
            })}
          </div>
        </div>
      </FocusCtx.Provider>
    )
  return (
    <FocusCtx.Provider value={focus}>
      <div className="flex flex-col overflow-hidden rounded-card bg-[var(--bg-app)] ring-1 ring-line">
        {shown.length > 0 && (
          <p className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-4 text-meta">
            <Crosshair className={`size-3.5 ${picked ? 'text-accent-text' : 'text-fg-4'}`} />
            {picked ? (
              <>
                <span className="font-medium text-fg-1">Focusing on {picked}</span>
                <span className="text-fg-3">· the rest is dimmed</span>
                <button
                  onClick={focus.clear}
                  title="Esc"
                  className="ml-auto inline-flex items-center gap-1 rounded-ctl px-1.5 py-0.5 text-fg-3 transition-colors hover:bg-hover hover:text-fg-1"
                >
                  <X className="size-3" />
                  Clear
                  <kbd className="ml-1 rounded border border-line-strong px-1 font-sans text-micro text-fg-4">Esc</kbd>
                </button>
              </>
            ) : (
              <span className="text-fg-3">
                Hover a ticket and press{' '}
                <kbd className="rounded border border-line-strong px-1 font-sans text-micro">Space</kbd> to pick what to
                talk about
              </span>
            )}
          </p>
        )}
        {shown.length && !wide ? (
          <div className="space-y-5 p-4">
            {STAGES.map((stage, k) => {
              const here = shown.filter((l) => l.rows[stage.id].length)
              return here.length === 0 ? null : (
                <section key={stage.id} className="space-y-2">
                  <p className="flex items-center gap-2 text-body font-semibold">
                    <span
                      className={`flex size-6 items-center justify-center rounded-full bg-fill text-meta ${stage.tone}`}
                    >
                      {k + 1}
                    </span>
                    <span className="text-fg-1">{stage.label}</span>
                    <span className="text-small tabular-nums text-fg-3">{counts[stage.id]}</span>
                    {k === 0 && (
                      <span className="ml-auto flex items-center gap-3 text-micro font-normal text-fg-3">
                        <span className="flex items-center gap-1.5">
                          <span className="h-3 w-1 rounded-full" style={{ backgroundColor: MINE }} />
                          My work
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="h-3 w-1 rounded-full" style={{ backgroundColor: REVIEW }} />
                          Reviews
                        </span>
                      </span>
                    )}
                  </p>
                  {here.map((lane) => (
                    <BoxNode
                      key={`${lane.name}:${stage.id}`}
                      lane={lane}
                      stage={stage.id}
                      hue={lane.name ? hueOf(lane.name) : undefined}
                      onOpen={onOpen}
                    />
                  ))}
                </section>
              )
            })}
          </div>
        ) : shown.length ? (
          <div>
            <div className="grid grid-cols-3 gap-x-10 gap-y-5 p-4 pt-0">
              {STAGES.map((stage, k) => (
                <p
                  key={stage.id}
                  className="sticky top-0 z-10 -mx-1 flex items-center gap-2 bg-[var(--bg-app)] px-1 pb-1 pt-3.5 text-body font-semibold"
                >
                  <span
                    className={`flex size-6 items-center justify-center rounded-full bg-fill text-meta ${stage.tone}`}
                  >
                    {k + 1}
                  </span>
                  <span className="text-fg-1">{stage.label}</span>
                  <span className="text-small tabular-nums text-fg-3">{counts[stage.id]}</span>
                  {/* what the row marks mean, once, over the last column */}
                  {k === 2 && (
                    <span className="ml-auto flex items-center gap-3 text-micro font-normal text-fg-3">
                      <span className="flex items-center gap-1.5">
                        <span className="h-3 w-1 rounded-full" style={{ backgroundColor: MINE }} />
                        My work
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span className="h-3 w-1 rounded-full" style={{ backgroundColor: REVIEW }} />
                        Reviews
                      </span>
                    </span>
                  )}
                </p>
              ))}
              {shown.map((lane, i) => {
                const hue = lane.name ? hueOf(lane.name) : undefined,
                  lit = laneLit(lane)
                const has = STAGES.map((s) => lane.rows[s.id].length > 0)
                return STAGES.map((s, k) => {
                  const before = has.slice(0, k).some(Boolean),
                    after = has.slice(k + 1).some(Boolean)
                  return (
                    <div key={`${i}:${s.id}`} className={`relative min-w-0 ${lit ? '' : '[&>span]:opacity-30'}`}>
                      {/* the line into this box from the one before it; an empty stage between two boxes carries it across */}
                      {has[k] && before && <Wire hue={hue} moving={s.id === 'next'} className="-left-10 w-10" />}
                      {!has[k] && before && after && (
                        <Wire
                          hue={hue}
                          moving={STAGES.slice(k + 1).find((x, j) => has[k + 1 + j])?.id === 'next'}
                          className="-left-10 -right-0 w-[calc(100%+2.5rem)]"
                        />
                      )}
                      {has[k] && <BoxNode lane={lane} stage={s.id} hue={hue} onOpen={onOpen} />}
                    </div>
                  )
                })
              })}
            </div>
          </div>
        ) : (
          <p className="px-4 py-3 text-small text-fg-3">Nothing on your tickets for this standup.</p>
        )}
      </div>
    </FocusCtx.Provider>
  )
}

export const ADD_HINT: Record<Stage, string> = {
  did: 'Something you did (a call, a spike)',
  blockers: 'A blocker (an answer, access)',
  next: 'A plan for today',
}
/** The new design: a field at a column's foot to add a line of your own. */
function AddLine({
  stage,
  own,
  onNotes,
}: {
  stage: Stage
  own: string[]
  onNotes: (stage: Stage, lines: string[]) => void
}) {
  const [draft, setDraft] = useState('')
  const add = () => {
    const v = draft.trim()
    if (v) {
      onNotes(stage, [...own, v])
      setDraft('')
    }
  }
  return (
    <div className="mt-2 flex items-center gap-2 px-2">
      <Plus className="size-3.5 shrink-0 text-fg-4" />
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') add()
        }}
        maxLength={300}
        placeholder={ADD_HINT[stage]}
        aria-label={ADD_HINT[stage]}
        className="-mx-1 min-w-0 flex-1 rounded-chip bg-transparent px-1 py-0.5 text-small text-fg-1 outline-none placeholder:text-fg-4 focus-visible:bg-surface-2 focus-visible:ring-1 focus-visible:ring-accent/50"
      />
    </div>
  )
}
