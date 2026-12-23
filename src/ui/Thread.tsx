// The parts the app builds a PR or a ticket from. A thread: a pinned header; the chat (the conversation over its
// box) in a column that never moves; beside it a panel of tabs for everything else (its vitals: shipping, intent,
// understanding; Explain; the description); and under the panel the dock (thread/Dock.tsx: what is happening now and
// what comes next). The box and the dock each keep their place whatever the agent does: the dock used to move over to
// the chat's column, and the box to go, every time the agent asked something. Switching tabs changes only the panel,
// and a passage selected in it can be quoted into the composer, to ask the agent about that point.
import { CloudOff, LoaderCircle, MessageSquareQuote } from 'lucide-react'
import { createContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { usePhone } from '../components/NextPanel.tsx'
import { useOnce } from '../once.ts'
import { Badge } from '../design/Badge.tsx'

export type Tone = 'ok' | 'wait' | 'fail' | 'run' | 'quiet'

/** A short status, coloured by what it means: the kit's Badge (design/Badge.tsx), under the name the thread's parts use. */
export const Pill = ({ tone, children }: { tone: Tone; children: ReactNode }) => <Badge tone={tone}>{children}</Badge>

export type PaneTab<Id extends string = string> = {
  id: Id
  label: string
  badge?: ReactNode // a count or a status beside the name
  rail?: boolean // a rail of summaries beside the chat: the panel takes about a third
  fill?: boolean // its content scrolls itself (a graph, a column of its own); else the panel scrolls it
  off?: string // nothing to open now, and why: the tab keeps its place in the bar, dimmed (one that came and went moved the others)
}

// how much of the width the chat history takes, by the chat you are in: the conversation reads, Intent weighs both,
// Understanding is mostly Explain. Dragged widths are kept per chat; a double-click on the handle forgets them.
const SPLIT: Record<string, number> = { main: 0.58, 'main:fill': 0.42, 'main:rail': 0.62 } // rail: a supporting pane, about a third
const MIN = 360 // px, for either column
const savedSplits = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem('thread-split') ?? '{}')
  } catch {
    return {}
  }
}

/** Actions that can't run now (`why`: no machine can work on this application): dimmed, and every control in them off.
 *  `layout`: how it lays out what it holds, as the place it sits in expects (a fieldset is a box of its own: in the
 *  bottom row's flex column it has to shrink and let the next step scroll inside, or it spills over the panel above). */
export function Off({ why, layout = 'block', children }: { why?: string; layout?: string; children: ReactNode }) {
  if (!why) return <>{children}</>
  return (
    <fieldset
      disabled
      title={`Off: ${why}`}
      className={`m-0 min-w-0 border-0 p-0 opacity-45 [&_*]:cursor-not-allowed ${layout}`}
    >
      {children}
    </fieldset>
  )
}

export function ThreadLayout<Id extends string>({
  header,
  children,
  next,
  composer,
  follow,
  tabs,
  tab,
  onTab,
  pane,
  onAsk,
  subject,
  vitals,
  held,
  loading,
}: {
  loading?: boolean // the conversation is being read for the first time: it is shown once it is in, at its newest
  subject?: string // the PR or ticket shown: opening another one shows it at once, with nothing animating in
  header: ReactNode
  vitals?: ReactNode // its vitals (shipping, intent, understanding): always in sight, at the head of the chat
  children: ReactNode // the conversation
  next?: ReactNode // the dock: now and next, under the panel (narrow: between the conversation and the box)
  composer?: ReactNode // the chat's box: under the conversation, always
  follow?: unknown // changes as the conversation grows: it stays at the newest unless you scrolled up
  tabs: PaneTab<Id>[]
  tab: Id
  onTab: (t: Id) => void
  pane: ReactNode // the open tab's content
  onAsk?: (quote: string) => void // a passage selected in the panel, quoted into the composer
  held?: string // why no machine can work on its application now: its next step and box are off, and say so
}) {
  // another PR or ticket: everything in it simply appears (no fades, no sliding split) for a moment; changes made while
  // it is open (a new message, a filter, a tab) still animate
  const [still, setStill] = useState(true)
  useLayoutEffect(() => {
    setStill(true)
    const t = setTimeout(() => setStill(false), 500)
    return () => clearTimeout(t)
  }, [subject])
  // narrow: the chat takes the width and the panel slides over it while a tab is open; wide: both, side by side
  const [open, setOpen] = useState(false)
  // a phone: the whole thread is one page that scrolls (the header and the vitals scroll away, the tabs stay at the top
  // and the box at the bottom) instead of a chat squeezed into what four fixed bars leave of the screen
  const phone = usePhone()
  const page = useRef<HTMLDivElement>(null),
    tabsAt = useRef<HTMLDivElement>(null)
  // a tab opened further down the page starts at its top, under the tabs
  const toTabs = () =>
    requestAnimationFrame(() => {
      const el = page.current,
        at = tabsAt.current?.offsetTop ?? 0
      if (phone && el && el.scrollTop > at) el.scrollTop = at
    })
  const pick = (t: Id) => {
    onTab(t)
    setOpen(true)
    toTabs()
    setGlide(true)
  }
  const current = tabs.find((t) => t.id === tab) ?? tabs[0]
  const ask =
    onAsk &&
    ((q: string) => {
      onAsk(q)
      setOpen(false)
    })

  // the split: the body's width, the chat's share of it for the chat you are in, and a handle to drag it
  const body = useRef<HTMLDivElement>(null)
  // the split glides only when you change it (a tab that wants another share): never as a page shows or resizes
  const [glide, setGlide] = useState(false)
  // per chat, and per kind of tab: one that fills the panel (Explain's map) gets the larger share; each kept as dragged
  const key = `main${current.fill ? ':fill' : current.rail ? ':rail' : ''}`
  const [splits, setSplits] = useState(savedSplits)
  const [dragging, setDragging] = useState(false)
  const share = splits[key] ?? SPLIT[key] ?? 0.55
  // the split in CSS, a share of the row with room for both: the browser places it in the frame it draws the page in.
  // Measured in script, a page shown again (kept alive behind the open one) was drawn a frame at a stale width first,
  // and the panel jumped on every switch
  const split = `clamp(${MIN}px, ${(share * 100).toFixed(2)}%, calc(100% - ${MIN}px))`
  const drag = (e: React.PointerEvent) => {
    e.preventDefault()
    const { left, width } = body.current!.getBoundingClientRect()
    setDragging(true)
    let last = share
    const move = (m: PointerEvent) => {
      last = Math.min(Math.max((m.clientX - left) / width, MIN / width), 1 - MIN / width)
      setSplits((x) => ({ ...x, [key]: last }))
    }
    const up = () => {
      setDragging(false)
      removeEventListener('pointermove', move)
      removeEventListener('pointerup', up)
      try {
        localStorage.setItem('thread-split', JSON.stringify({ ...savedSplits(), [key]: last }))
      } catch {
        /* private window */
      }
    }
    addEventListener('pointermove', move)
    addEventListener('pointerup', up)
  }
  // the bottom row, two places that never trade: the box under the chat, the dock under the panel
  // held: the box says why instead, and the dock is shown but off
  const box = held ? (
    <p className="flex items-start gap-2 rounded-ctl bg-fill px-3 py-2.5 text-small text-fg-3">
      <CloudOff className="mt-0.5 size-3.5 shrink-0 text-wait-text" />
      <span>
        Actions are off here: no machine can work on this application now ({held}). Everything stays to read; they come
        back when a machine it is allowed on is online.
      </span>
    </p>
  ) : (
    composer || undefined
  )
  const under =
    held && next ? (
      <Off why={held} layout="flex min-h-0 flex-col justify-end">
        {next}
      </Off>
    ) : (
      next || undefined
    )
  const reset = () => {
    const { [key]: _, ...rest } = savedSplits()
    setSplits(rest)
    try {
      localStorage.setItem('thread-split', JSON.stringify(rest))
    } catch {
      /* private window */
    }
  }

  return (
    <div
      ref={page}
      data-still={still ? '' : undefined}
      className={`@container/thread flex h-full flex-col ${phone ? 'overflow-y-auto overscroll-contain' : 'min-h-0'}`}
    >
      <div className="shrink-0 border-b border-line">{header}</div>
      {/* narrow: the vitals in a slim row, then the tabs above the chat; picking one opens the panel over it */}
      {vitals && <div className="relative z-30 shrink-0 border-b border-line @[1100px]/thread:hidden">{vitals}</div>}
      <div ref={tabsAt} aria-hidden />
      <div
        className={`shrink-0 border-b border-line px-3 @mid/thread:px-5 @[1100px]/thread:hidden ${phone ? 'sticky top-0 z-20 bg-bg-app' : ''}`}
      >
        <TabBar
          tabs={tabs}
          tab={open ? tab : undefined}
          onTab={pick}
          chat
          onChat={() => {
            setOpen(false)
            toTabs()
          }}
        />
      </div>
      {/* wide: a grid, the chat and the panel side by side and under each its own part of the bottom row (the box under
          the chat, the dock under the panel); the panel runs to the bottom when nothing sits under it. Narrow: one
          column in a fixed order (the conversation, the dock, the box), the panel over the chat while a tab is open */}
      <div
        ref={body}
        style={{ '--split': split } as React.CSSProperties}
        className={`relative flex ${phone ? 'flex-1' : 'min-h-0 flex-1'} flex-col @[1100px]/thread:grid @[1100px]/thread:[grid-template-columns:var(--split)_1px_minmax(0,1fr)] @[1100px]/thread:[grid-template-rows:minmax(0,1fr)_auto] ${glide && !dragging ? 'transition-[grid-template-columns] duration-300 ease-[var(--ease-snappy)]' : ''}`}
        onTransitionEnd={() => setGlide(false)}
      >
        {/* the chat's own column, top to bottom: the conversation, then its box on the floor. One piece, so the height of
            what sits under the panel (the next step can be tall) never pushes the box up or takes room from the chat */}
        <div
          data-chat-column
          className="contents @[1100px]/thread:col-start-1 @[1100px]/thread:row-span-2 @[1100px]/thread:row-start-1 @[1100px]/thread:flex @[1100px]/thread:min-h-0 @[1100px]/thread:min-w-0 @[1100px]/thread:flex-col"
        >
          {/* wide: the vitals head the chat, the frame for reading it (narrow: they are above, for both) */}
          {vitals && (
            <div className="relative z-30 hidden shrink-0 border-b border-line @[1100px]/thread:block">{vitals}</div>
          )}
          <section
            aria-label="Chat"
            className={
              phone ? `order-1 flex-1 ${open ? 'hidden' : ''}` : 'order-1 flex min-h-0 min-w-0 flex-1 flex-col'
            }
          >
            <Transcript follow={follow} subject={subject} outer={phone ? page : undefined} loading={loading}>
              {children}
            </Transcript>
          </section>
          {/* its box: at most about half the height, scrolling inside. Narrow, a share of the column (not of the
              screen) under the dock, whose line parts them there; a phone keeps it at the bottom while the chat shows */}
          {box && (
            <div
              className={`order-3 flex min-h-0 shrink-0 flex-col justify-end border-line bg-bg-app px-3 pb-3 pt-2 @mid/thread:px-5 @mid/thread:pb-4 @[1100px]/thread:max-h-[min(46vh,560px)] @[1100px]/thread:border-t ${under ? '' : 'border-t'} ${!phone ? 'max-h-[min(55%,560px)]' : open ? '' : 'sticky bottom-0 z-20'}`}
            >
              {box}
            </div>
          )}
        </div>
        {/* the handle between the two: drag to share the width, double-click to go back to this chat's own split */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize the chat and the panel"
          title="Drag to resize · double-click to reset"
          onPointerDown={drag}
          onDoubleClick={reset}
          className={`group relative hidden w-px cursor-col-resize bg-line @[1100px]/thread:col-start-2 @[1100px]/thread:row-span-2 @[1100px]/thread:row-start-1 @[1100px]/thread:block ${dragging ? 'bg-accent' : ''}`}
        >
          <span className="absolute inset-y-0 -left-1.5 -right-1.5 group-hover:bg-accent/20" />
        </div>
        <section
          aria-label={current.label}
          className={`${open ? 'flex' : 'hidden'} ${phone ? 'relative order-1 flex-1' : 'absolute inset-0 z-20'} min-h-0 min-w-0 flex-col bg-bg-app @[1100px]/thread:static @[1100px]/thread:z-auto @[1100px]/thread:col-start-3 @[1100px]/thread:row-start-1 @[1100px]/thread:flex @[1100px]/thread:bg-surface-2/40 ${under ? '' : '@[1100px]/thread:row-span-2'}`}
        >
          <div className="hidden shrink-0 border-b border-line px-4 @[1100px]/thread:block">
            <TabBar tabs={tabs} tab={tab} onTab={onTab} />
          </div>
          <Quotable
            onAsk={ask}
            fill={current.fill}
            key={current.id}
            once={`${subject ?? ''}:${current.id}`}
            page={phone}
          >
            {pane}
          </Quotable>
        </section>
        {/* under the panel: the dock, beside the box. Narrow, between the conversation and the box: one line (its Next card folds,
            Dock.tsx) until opened, then at most three fifths of the height, scrolling inside */}
        {under && (
          <div
            className={`order-2 flex min-h-0 shrink-0 flex-col overflow-y-auto border-t border-line bg-bg-app px-3 pb-3 pt-2 @mid/thread:px-4 @mid/thread:pb-4 ${phone ? (open ? 'hidden' : '') : 'max-h-[min(60%,560px)]'} @[1100px]/thread:col-start-3 @[1100px]/thread:row-start-2 @[1100px]/thread:max-h-[min(46vh,560px)]`}
          >
            <div className="mt-auto">{under}</div>
          </div>
        )}
      </div>
    </div>
  )
}

/** The panel's tabs; narrow, "Chat" first, which closes the panel. */
function TabBar<Id extends string>({
  tabs,
  tab,
  onTab,
  chat,
  onChat,
}: {
  tabs: PaneTab<Id>[]
  tab?: Id
  onTab: (t: Id) => void
  chat?: boolean
  onChat?: () => void
}) {
  const cls = (on: boolean) =>
    `flex shrink-0 items-center gap-1.5 border-b-2 px-2.5 py-2.5 text-small font-medium transition-colors duration-150 ${on ? 'border-accent text-fg-1' : 'border-transparent text-fg-3 hover:text-fg-1'}`
  return (
    <div role="tablist" className="-mb-px flex gap-1 overflow-x-auto">
      {chat && (
        <button role="tab" aria-selected={tab === undefined} onClick={onChat} className={cls(tab === undefined)}>
          Chat
        </button>
      )}
      {tabs.map((t) => (
        // off: not `disabled`, which hides the title that says why on some browsers
        <button
          key={t.id}
          role="tab"
          aria-selected={tab === t.id}
          aria-disabled={!!t.off || undefined}
          title={t.off}
          onClick={() => {
            if (!t.off) onTab(t.id)
          }}
          className={`${cls(tab === t.id)} ${t.off ? 'cursor-default opacity-40 hover:!text-fg-3' : ''}`}
        >
          {t.label}
          {t.badge}
        </button>
      ))}
    </div>
  )
}

/** The open tab's content, faded in; select a passage in it and a button quotes it into the composer. */
export function Quotable({
  children,
  onAsk,
  fill,
  page,
  once,
}: {
  children: ReactNode
  onAsk?: (q: string) => void
  fill?: boolean
  page?: boolean
  once: string
}) {
  // a tab fades in the first time it is opened on this PR or ticket; going back and forth between tabs replays nothing
  const first = useOnce(`tab:${once}`)
  const ref = useRef<HTMLDivElement>(null)
  const [sel, setSel] = useState<{ text: string; top: number; left: number }>()
  const read = () => {
    const s = getSelection(),
      el = ref.current
    const text = s && !s.isCollapsed ? s.toString().trim() : ''
    if (!onAsk || !el || !text || !s!.rangeCount || !el.contains(s!.anchorNode)) return setSel(undefined)
    const r = s!.getRangeAt(0).getBoundingClientRect(),
      box = el.getBoundingClientRect()
    setSel({
      text: text.slice(0, 1200),
      top: r.bottom - box.top + 6,
      left: Math.min(Math.max(r.left - box.left, 8), box.width - 200),
    })
  }
  const quote = () => {
    onAsk!(
      `${sel!.text
        .split('\n')
        .map((l) => `> ${l}`)
        .join('\n')}\n\n`,
    )
    getSelection()?.removeAllRanges()
    setSel(undefined)
    requestAnimationFrame(() =>
      [...document.querySelectorAll<HTMLTextAreaElement>('textarea[data-composer]')]
        .find((el) => el.offsetParent)
        ?.focus(),
    ) // the shown page's box (others are kept hidden)
  }
  return (
    // page (a phone): it reads in the thread's own scroll; one that fills (a graph) gets most of the screen to pan in
    <div
      ref={ref}
      onMouseUp={read}
      onKeyUp={read}
      className={`relative min-h-0 flex-1 ${first ? 'animate-[detail-in_180ms_var(--ease-snappy)]' : ''} ${fill ? `flex flex-col overflow-hidden ${page ? 'h-[70dvh] flex-none' : ''}` : page ? '' : 'overflow-y-auto'}`}
    >
      {children}
      {sel && (
        <button
          onMouseDown={(e) => e.preventDefault()}
          onClick={quote}
          style={{ top: sel.top, left: sel.left }}
          className="absolute z-30 flex items-center gap-1.5 btn-primary btn-sm shadow-e3"
        >
          <MessageSquareQuote aria-hidden className="size-3.5" />
          Ask the agent about this
        </button>
      )}
    </div>
  )
}

/** The scrolling conversation: oldest at the top, following what arrives while you are at the bottom; scrolled up,
 *  it stays where you are. */
export function Transcript({
  children,
  follow,
  subject,
  outer,
  loading,
  col,
  stage,
}: {
  children: ReactNode
  follow?: unknown
  subject?: string
  outer?: React.RefObject<HTMLDivElement | null>
  loading?: boolean
  /** work page: its lines stand on the chat box's column (.dock-col), and while it is read still
   *  bars stand in at the heights its lines will have */
  col?: boolean
  /** the chat box's stage (place.ts): the box stands on this scroll region's column while it is the page's */
  stage?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  // what scrolls: the conversation itself, or (outer, a phone) the whole thread it reads in
  const box = () => outer?.current ?? ref.current
  const pinned = useRef(true)
  const onScroll = () => {
    const el = box()
    if (el && inner.current?.offsetParent) pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
  }
  // hidden (a tab open over it on a phone): the page is the tab's, it isn't moved
  const end = () => {
    const el = box()
    if (el && pinned.current && inner.current?.offsetParent) el.scrollTop = el.scrollHeight
  }
  // another PR or ticket opens at its newest, wherever you had scrolled to in the last one
  useLayoutEffect(() => {
    pinned.current = true
  }, [subject])
  useLayoutEffect(end, [follow, subject])
  // what renders late (markdown, a folded chapter opening) grows it after the fact, and the docks under it growing
  // (a working bar opened, background tasks listed) make it shorter: still at the newest, it follows
  const inner = useRef<HTMLDivElement>(null)
  // A conversation opens already at its newest, whole: it is drawn but not shown while it is read, and until its
  // height has stopped changing (its runs off screen stand in at a guessed height until laid out, so it is scrolled to
  // its end more than once). Shown as it arrived, its heading sat at the top for a moment and everything then ran
  // upward. Not on a phone, where the conversation reads in the page's own scroll
  const [shown, setShown] = useState(!!outer)
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined),
    waiting = useRef(loading)
  waiting.current = loading
  const settled = () => {
    clearTimeout(settle.current)
    if (!waiting.current) settle.current = setTimeout(() => setShown(true), 80)
  }
  useLayoutEffect(() => {
    if (outer) return setShown(true)
    setShown(false)
    if (loading) return
    settled()
    const most = setTimeout(() => setShown(true), 600) // (never held back for long: late markdown may still grow it)
    return () => {
      clearTimeout(most)
      clearTimeout(settle.current)
    }
  }, [subject, loading, outer]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const o = new ResizeObserver(() => {
        end()
        settled()
      }),
      el = box()
    if (inner.current) o.observe(inner.current)
    if (el) {
      o.observe(el)
      el.addEventListener('scroll', onScroll, { passive: true })
    }
    return () => {
      o.disconnect()
      el?.removeEventListener('scroll', onScroll)
    }
  }, [outer]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div
      ref={ref}
      className={outer ? '' : `flex min-h-0 flex-1 flex-col overflow-y-auto ${col ? 'work-scroll' : ''}`}
      data-dock-stage={col && stage && !outer ? '' : undefined}
      aria-busy={!shown || undefined}
    >
      {/* read for a while: said, in place (it takes no room, so nothing moves when the conversation is shown) */}
      {!shown && col && <TranscriptSkeleton />}
      {!shown && loading && !col && (
        <p className="pointer-events-none sticky top-0 flex h-0 animate-[fade-in_200ms_250ms_both] justify-center overflow-visible text-body text-fg-3">
          <span className="mt-8 flex h-5 items-center gap-2">
            <LoaderCircle className="size-4 animate-spin" />
            Loading the activity…
          </span>
        </p>
      )}
      {/* as in any chat, a short conversation sits on the box, its newest line just above it; a long one scrolls */}
      <div
        ref={inner}
        className={
          col
            ? `dock-col work-thread mt-auto ${shown ? '' : 'invisible'}`
            : `mx-auto flex w-full max-w-[760px] shrink-0 flex-col gap-4 px-3 py-5 @mid/thread:px-5 ${outer ? '' : 'mt-auto'} ${shown ? '' : 'invisible'}`
        }
      >
        {children}
      </div>
    </div>
  )
}

/** A conversation on its way, in its own column from the top: turns of a run's line and two lines of text,
 *  as still bars (work.css). It is over the page, so the conversation that arrives moves nothing. */
const SKEL = ['88%', '72%', '94%', '61%', '80%', '90%', '68%', '84%', '76%']
const TranscriptSkeleton = () => (
  <div aria-hidden className="work-thread-skel">
    <div className="dock-col">
      {SKEL.map((w, i) => (
        <div key={i}>
          <span className="skel-bar w-40" />
          <span className="skel-bar" style={{ width: w }} />
          <span className="skel-bar" style={{ width: SKEL[(i + 2) % SKEL.length] }} />
        </div>
      ))}
    </div>
  </div>
)

/** What it is, where it stands, and what it is linked to; its tools sit top right. */
export function ThreadHeader({
  crumb,
  title,
  status,
  meta,
  links,
  nav,
  actions,
  back,
}: {
  crumb: ReactNode
  title: string
  status?: ReactNode
  meta?: ReactNode
  links?: ReactNode
  nav?: ReactNode
  actions?: ReactNode
  back?: ReactNode
}) {
  return (
    // two rows that hold still: the crumb and the title (one line; the whole title under the pointer), then where it
    // stands, its chips and its links on one line. Neither wraps: a chip arriving used to push the whole thread down
    <header className="space-y-1.5 px-3 pb-2 pt-2 @mid/thread:px-5 @wide/thread:px-7">
      {back}
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-meta text-fg-3">{crumb}</div>
          <h1 className="truncate text-title font-semibold leading-snug tracking-tight text-fg-1" title={title}>
            {title}
          </h1>
        </div>
        {actions && <div className="flex shrink-0 items-center gap-0.5">{actions}</div>}
      </div>
      {/* a phone keeps the wrap: three groups don't fit its width, and there the header scrolls with the page */}
      {(status || meta || links || nav) && (
        <div className="flex min-w-0 items-center gap-x-2.5 gap-y-1 @max-mid/thread:flex-wrap">
          {status && <div className="flex shrink-0 items-center gap-x-2.5">{status}</div>}
          {meta ? <div className="flex min-w-0 flex-1 items-center">{meta}</div> : <span className="flex-1" />}
          {(links || nav) && (
            <div className="flex shrink-0 items-center gap-x-2.5">
              {links}
              {nav}
            </div>
          )}
        </div>
      )}
    </header>
  )
}

/** Inside the dock's Now line, which already has Stop: the run's ledger it opens doesn't offer a second one. */
export const StopAbove = createContext(false)

/** The composer's frame: the box to steer the agent, docked under the conversation. */
export const Composer = ({ children }: { children: ReactNode }) => (
  <div className="max-h-[45vh] overflow-y-auto rounded-card bg-surface-1 p-3 shadow-[var(--e1),0_12px_40px_-16px_rgb(0_0_0/0.35)]">
    {children}
  </div>
)
