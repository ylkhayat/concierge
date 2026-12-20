// The work page's layout in the next design, for a PR and a ticket alike. It says its state once and offers one action:
//   row 1  back · id · the name on one line · the one action (a slot of one width) · "more"
//   row 2  one status chip · one sentence (who has the move and why) · the run's steps while an agent works · quiet details
//   row 3  one strip of tabs, the page's modes: Activity · Board, then its panes (Check, Stack, Domain), each
//          with its count or dot on its own mark. A pane that opens from a menu or a link (the description) joins the strip
//          while it is open
//   stage  the body of the mode you are on, filling the same area: two slides on one track (the one you are on takes the
//          width, the other stays at its edge as a peek, in a minimal live form) and a pane, one layer over the track
//   floor  the chat frame (ChatFrame.tsx): ONE box, the same in every mode, under the whole stage; a mode changes only its
//          tint, label, placeholder and which controls are lit (chatModes.ts)
// Every row has its height whatever it holds; going from one mode to another moves the track or the layer and nothing else.
// It draws; what goes in each slot is the page's (PrPage.tsx, TicketPage.tsx).
import {
  Activity as ActivityIcon,
  ArrowLeft,
  ChevronDown,
  LayoutDashboard,
  ListChecks,
  MessageSquareText,
  MoreHorizontal,
  X,
  type LucideIcon,
} from 'lucide-react'
import {
  Children,
  cloneElement,
  Fragment,
  isValidElement,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react'
import { Button } from '../../design/Button.tsx'
import { Menu, type MenuItem } from '../../design/Menu.tsx'
import { anchorTo, hide, placeNow } from '../../design/pop.ts'
import { StateBadge, type StatusTone } from '../../design/StateBadge.tsx'
import { Tip } from '../../design/Tip.tsx'
import { isTyping, type Activity } from '../../lib.ts'
import { Quotable, StopAbove, Transcript } from '../../ui/Thread.tsx'
import { Chat } from './Chat.tsx'
import { composer } from '../dock/dom.ts'
import { useRegisterDock } from '../dock/register.ts'
import { MODES, modeOf, type ModeId } from './chatModes.ts'
import { newSince, nextSlide, type Slide } from './slides.ts'
import { useBasic } from '../../level.ts'
import { PUBLISH_KEY } from '../../components/PublishSwitch.tsx'
import './work.css'

export type Size = 'narrow' | 'mid' | 'wide'
const NARROW = 700,
  WIDE = 1500
const sizeOf = (w: number): Size => (w < NARROW ? 'narrow' : w >= WIDE ? 'wide' : 'mid')

/** The page's own width as one of its three arrangements, known before the first paint (so nothing is drawn in one and
 *  redrawn in another). The stylesheet reads the same thresholds as container queries; this is for what a stylesheet
 *  can't decide: what the menu lists. */
export function useFrame(): [RefObject<HTMLDivElement | null>, Size] {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<Size>('mid')
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const read = () =>
      setSize((was) => {
        const now = sizeOf(el.clientWidth)
        return was === now ? was : now
      })
    read()
    const o = new ResizeObserver(read)
    o.observe(el)
    return () => o.disconnect()
  }, [])
  return [ref, size]
}

/** A look at something the user was sent to once: its border pulses (box-shadow and opacity only; the stylesheet stills it
 *  for those who asked for less motion), then goes back to rest. */
export function pulse(el: HTMLElement | null | undefined) {
  if (!el) return
  el.removeAttribute('data-pulse')
  void el.offsetWidth // (so a second press starts the pulse again)
  el.setAttribute('data-pulse', '')
  el.addEventListener('animationend', () => el.removeAttribute('data-pulse'), { once: true })
}

/** "Answer": brings the answer box into view, puts the cursor in it (with its ring) and pulses its border once. */
export function answerBox(frame: RefObject<HTMLElement | null>) {
  const box = frame.current?.querySelector<HTMLElement>('.work-box'),
    field = frame.current?.querySelector<HTMLTextAreaElement>('textarea[data-composer]')
  box?.scrollIntoView({
    block: 'nearest',
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
  })
  field?.focus({ preventScroll: true })
  pulse(box)
}

/** The slide a key goes to: 1 2 by name, ← → [ ] to the one beside. */
const slideOf = (key: string, at: Slide): Slide | undefined =>
  key === '1'
    ? 'activity'
    : key === '2'
      ? 'board'
      : key === 'ArrowLeft' || key === '['
        ? nextSlide(at, -1)
        : key === 'ArrowRight' || key === ']'
          ? nextSlide(at, 1)
          : undefined
/** The page's own keys, said in the controls' tips (a kbd) and in the ? sheet (src/shortcuts.ts): 1 and 2, ← and →, [ and ]
 *  go to a slide; a pane's key opens it (k Check, s Stack; again: back to the slide); c writes in the box, . opens the "more" menu, Enter presses
 *  the one button of the header (only where nothing has the focus: a focused control keeps its own Enter). Not while
 *  typing, with a modifier, with a dialog or anything else open over the page, or right after "g" (the chord's second key,
 *  "g c", is the codebase's). The slide keys are taken before anything else hears them ([ and ] stepped a stack before). */
const TOUR_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'h', 'l', 'Home', 'End', 'Escape'])
function usePageKeys(
  frame: RefObject<HTMLDivElement | null>,
  slide: Slide,
  onSlide: (s: Slide) => void,
  panes: { key?: string; id: string }[],
  onPane: (id: string) => void,
  open: string | undefined,
  close: () => void,
) {
  const latest = useRef({ slide, onSlide, panes, onPane, open, close })
  latest.current = { slide, onSlide, panes, onPane, open, close }
  useEffect(() => {
    let g = 0
    const on = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'g') g = Date.now()
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.shiftKey ||
        e.repeat ||
        isTyping(e) ||
        document.querySelector('dialog[open], :popover-open:not([popover=manual])')
      )
        return // (a tooltip is not over the page)
      const root = frame.current
      if (!root || !root.isConnected || !root.checkVisibility()) return
      // Esc on a pane goes back to the slide under it (not while a tour on the Board holds it, below)
      if (e.key === 'Escape' && latest.current.open && !root.querySelector('[data-touring]')) {
        e.preventDefault()
        e.stopImmediatePropagation()
        latest.current.close()
        return
      }
      // a tour on the Board, under the pointer or holding the focus, takes its keys (Board.tsx)
      if (TOUR_KEYS.has(e.key) && root.querySelector('[data-touring]')) return
      const target = e.target as HTMLElement | null
      const to = slideOf(e.key, latest.current.slide)
      // (the arrows of what has the focus and moves with them are its own: a row of tabs, a menu, a list)
      if (
        to &&
        !(
          e.key.startsWith('Arrow') &&
          target?.closest?.(
            '[role=tablist], [role=radiogroup], [role=menu], [role=listbox], [role=slider], [data-board-keys]',
          )
        )
      ) {
        e.preventDefault()
        e.stopImmediatePropagation()
        latest.current.onSlide(to)
        return
      }
      const pane = latest.current.panes.find((s) => s.key === e.key)
      if (pane) {
        e.preventDefault()
        e.stopImmediatePropagation()
        latest.current.onPane(pane.id)
        return
      }
      if (e.key === 'c' && Date.now() - g > 1000) {
        const field = composer() // the dock's box, under the whole app
        if (field) {
          e.preventDefault()
          field.focus({ preventScroll: true })
        }
      } else if (e.key === PUBLISH_KEY) {
        // the publishing switch beside Send: off at once; on arms it, and p again turns it on (the kit's Confirm)
        const sw = document.querySelector<HTMLButtonElement>('.dock .work-publish:not(:disabled)')
        if (sw) {
          e.preventDefault()
          sw.focus()
          sw.click()
        }
      } else if (e.key === '.') {
        const more = root.querySelector<HTMLElement>('.work-row1 [aria-label="More actions"]')
        if (more) {
          e.preventDefault()
          more.click()
        }
      } else if (
        e.key === 'Enter' &&
        !target?.closest?.('a, button, input, textarea, select, summary, [role=tab], [role=menuitem], [role=option]')
      ) {
        const go = root.querySelector<HTMLButtonElement>('.work-primary button:not(:disabled):not(.btn-danger)')
        if (go) {
          e.preventDefault()
          go.click()
        }
      }
    }
    window.addEventListener('keydown', on, true)
    return () => window.removeEventListener('keydown', on, true)
  }, [frame])
}

/** The header's one button, with its key said in its tip. Not Stop (an Enter must never end a run). */
function withKey(n: ReactNode): ReactNode {
  if (!isValidElement(n)) return n
  const el = n as ReactElement<{ variant?: string; tone?: string; children?: ReactNode; keys?: string }>
  if (el.props.variant) return el.props.tone === 'danger' ? n : cloneElement(el, { keys: '↵' })
  if (el.type === Fragment || el.type === 'fieldset')
    return cloneElement(el, undefined, ...Children.toArray(el.props.children).map(withKey))
  return n
}

/** What a slide's name shows beside it: a dot in its tone, and how many (open questions, new lines). */
export type Mark = { dot?: StatusTone; count?: number; word?: string; tip?: string }
const DOT: Record<StatusTone, string> = {
  idle: 'var(--fg-4)',
  run: 'var(--st-run)',
  wait: 'var(--st-wait)',
  ok: 'var(--st-ok)',
  fail: 'var(--st-fail)',
}
const Dot = ({ m, live }: { m?: Mark; live?: boolean }) => (
  // every name keeps the dot's room (a dot, or a dot and a count), so nothing moves when a mark arrives
  <span
    className="work-dot"
    data-live={live ? '' : undefined}
    style={{ '--dot': DOT[m?.dot ?? 'wait'] } as React.CSSProperties}
  >
    {(m?.dot || !!m?.count) && <i aria-hidden />}
    {!!m?.count && <span aria-hidden>{m.count > 9 ? '9+' : m.count}</span>}
    {(m?.dot || !!m?.count) && <span className="sr-only"> {m?.word ?? m?.tip ?? 'open'}</span>}
  </span>
)

/** A pane of the page, a mode beside the slides: what its tab says, its key, and what it holds. `button`: it has a tab in the
 *  strip (others open from the menu or from a link, the description, the ticket, and join the strip while they are open). */
export type PaneDef = {
  id: string
  label: string
  title?: string
  icon?: LucideIcon
  keys?: string
  tip?: string
  mark?: Mark
  button?: boolean
  fill?: boolean
  body: ReactNode
}

/** What floats beside a button of the header (the run's steps): the kit's popover, opened by a kit button. */
export function Pop({
  label,
  icon,
  tip,
  children,
}: {
  label: string
  icon?: typeof ListChecks
  tip?: string
  children: ReactNode
}) {
  const id = 'wp' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const button = useRef<HTMLButtonElement>(null),
    pop = useRef<HTMLDivElement>(null)
  const place = { side: 'bottom', align: 'start' } as const
  // it hangs from its button, below the row of slides (the stylesheet's margin): it covers the page, never that row
  const anchor = () => button.current
  useLayoutEffect(() => {
    const a = anchor()
    if (pop.current && a) anchorTo(pop.current, a, place)
  })
  const toggle = () => {
    const p = pop.current,
      a = anchor()
    if (!p || !a) return
    if (p.matches(':popover-open')) return hide(p)
    try {
      p.showPopover()
    } catch {
      return
    }
    placeNow(p, a, place)
  }
  return (
    <>
      <Button
        ref={button}
        variant="outline"
        size="sm"
        icon={icon}
        tip={tip}
        popoverTarget={id}
        aria-haspopup="dialog"
        className="shrink-0 tabular-nums"
        onClick={(e) => {
          e.preventDefault()
          toggle()
        }}
      >
        {label}
        {/^\d+ of \d+$/.test(label) && <span className="sr-only"> steps</span>}
        <ChevronDown aria-hidden className="size-3 shrink-0 text-fg-4" />
      </Button>
      <div ref={pop} id={id} popover="auto" role="dialog" aria-label={label} className="pop work-pop work-under">
        {children}
      </div>
    </>
  )
}

export type Live = {
  feed: Activity[]
  working: boolean
  since?: string
  tone: StatusTone
  label: string
  line?: string // where its start stands, in the server's words, until the agent's first word (startLine.ts)
  detail?: string
}

/** The Activity at one chapter: the slide moves there, the chapter opens and comes into view (ActivityFeed listens). */
export function goToChapter(frame: RefObject<HTMLDivElement | null>, chapter?: string) {
  setTimeout(() => {
    const box = frame.current?.querySelector<HTMLElement>('.work-slide-act .work-full')
    if (!box) return
    if (!chapter) {
      box.querySelector<HTMLElement>('[data-follow], .overflow-y-auto')?.scrollTo({ top: 1e9 })
      return
    }
    window.dispatchEvent(new CustomEvent('feed-go', { detail: { chapter } }))
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const el = [...box.querySelectorAll<HTMLElement>('[data-chapter]')].find((x) => x.dataset.chapter === chapter)
        el?.scrollIntoView({
          block: 'start',
          behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        })
        if (el) pulse(el)
      }),
    )
  }, 300)
}

export function WorkLayout({
  frame,
  subject,
  back,
  crumb,
  name,
  primary,
  primaryWait,
  more,
  chip,
  say,
  sayTip,
  ledger,
  canStop,
  stop,
  meta,
  slide,
  onSlide,
  pictureMark,
  picture,
  picturePeek,
  live,
  panes,
  pane,
  onPane,
  children,
  ask,
  box,
  held,
  loading,
  follow,
  onAsk,
}: {
  frame: RefObject<HTMLDivElement | null>
  subject: string // the PR or ticket shown: another one simply appears
  back?: { label: string; go: () => void } // to the list, where the list is not beside the page
  crumb: { text: string; href: string; tip: string }
  name: string
  primary?: ReactNode // the one action, chosen by state; none when nothing waits
  primaryWait?: boolean // who has the move isn't read yet: the slot holds its place
  more: MenuItem[]
  chip: { tone: StatusTone; label: string; hint?: string }
  say: { lead: string; rest: string; time: string }
  sayTip: string // the sentence, and the same in full for the pointer and the keyboard
  ledger?: { label: string; body: ReactNode } // while an agent works: its plan and steps, one click away
  canStop?: boolean // Stop is already on the page: the ledger doesn't offer a second
  stop?: ReactNode // Stop, where Send is while the box is empty (the agent is running)
  meta?: ReactNode // quiet details, on one line
  slide: Slide
  onSlide: (s: Slide) => void
  pictureMark?: Mark // the picture's open questions, on its name and its peek
  picture: ReactNode // the picture: Intent and Understanding side by side, under where it stands
  picturePeek: ReactNode // the same, in a few words, for its peek
  live: Live // the activity, for its peek
  panes: PaneDef[]
  pane?: string // the pane open over the slide you are on, or none
  onPane: (id?: string) => void
  children: ReactNode // the activity: the timeline
  ask?: { q: string; on: boolean; set: (on: boolean) => void } // what the agent asked: while `on` the box is its answer box (the question is its label); one link tells the agent something else instead, and back
  box: ReactNode // the composer
  held?: string // why no machine can work on its application now: the box says so instead
  loading?: boolean
  follow?: unknown
  onAsk?: (quote: string) => void // a passage selected in the picture or a sheet, quoted into the box
}) {
  const togglePane = (id: string) => onPane(pane === id ? undefined : id)
  // a slide's tab closes the pane that is open (the slide is under it)
  const goSlide = (s: Slide) => {
    if (pane) onPane(undefined)
    onSlide(s)
  }
  usePageKeys(
    frame,
    slide,
    goSlide,
    panes.map((s) => ({ id: s.id, key: s.keys })),
    togglePane,
    pane,
    () => onPane(undefined),
  )
  const ids = 'wk' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const onPicture = slide === 'board'
  const at = (s: Slide) => (slide === s ? '' : undefined)
  // what arrived while you were on the picture: counted from what was there when you left the activity
  const lines = live.feed.filter((a) => a.kind !== 'section').length
  // (opened on the picture: from when its activity was first read)
  const [left, setLeft] = useState<{ of: string; n: number }>()
  useEffect(() => {
    setLeft((l) => (!onPicture || loading ? undefined : l?.of === subject ? l : { of: subject, n: lines }))
  }, [onPicture, subject, loading]) // eslint-disable-line react-hooks/exhaustive-deps
  const fresh = left?.of === subject ? newSince(live.feed, left.n) : 0
  const activityMark: Mark | undefined = fresh
    ? { dot: 'run', count: fresh, word: `${fresh} new`, tip: `${fresh} new since you left it` }
    : live.working
      ? { dot: 'run', word: 'working' }
      : undefined
  // a finger: a sideways swipe on the stage goes to the other slide
  const touch = useRef<{ x: number; y: number }>(undefined)
  const basic = useBasic()
  const [chatOpen, setChatOpen] = useState(false) // a narrow page: the conversation as a sheet over the map
  const open = panes.find((s) => s.id === pane)
  const mode = modeOf(slide, pane)
  // the strip: the slides, then the panes that have a tab; a pane opened from a menu or a link is the last, while it is open
  const tabbed = panes.filter((s) => s.button)
  const temp = open && !open.button ? open : undefined
  const order: { id: string; go: () => void }[] = [
    { id: 'activity', go: () => goSlide('activity') },
    { id: 'board', go: () => goSlide('board') },
    ...tabbed.map((p) => ({ id: p.id, go: () => onPane(p.id) })),
    ...(temp ? [{ id: temp.id, go: () => onPane(temp.id) }] : []),
  ]
  const here = pane ?? slide
  // the one chat box (the dock, mounted in the shell) is bound to this page while it is shown: what it is for this target,
  // and the tabs "/board" or "open the check tab" can go to
  const labelOf = (id: string) => panes.find((p) => p.id === id)?.label ?? MODES[id as ModeId]?.label ?? id
  useRegisterDock({
    id: `work:${subject}`,
    key: subject,
    mode,
    label: open?.label,
    basic,
    ask,
    stop,
    held,
    box,
    place: `${slide}:${pane ?? ''}`,
    nav: {
      panes: order.map((o) => ({ id: o.id, label: labelOf(o.id) })),
      mode: here,
      go: (id) => order.find((o) => o.id === id)?.go(),
    },
  })
  // what the open pane shows, kept while it fades out
  const [kept, setKept] = useState<PaneDef>()
  if (open && (kept?.id !== open.id || kept.body !== open.body)) setKept(open)
  useEffect(() => {
    if (open) return
    const t = setTimeout(() => setKept(undefined), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220)
    return () => clearTimeout(t)
  }, [open])
  return (
    <div ref={frame} className="work" data-work={subject} data-slide={slide}>
      <header className="work-head">
        <div className="work-row1">
          {back && (
            <Button
              variant="ghost"
              size="sm"
              icon={ArrowLeft}
              label={back.label}
              tipSide="bottom"
              className="work-back"
              onClick={back.go}
            />
          )}
          <Tip text={crumb.tip} side="bottom">
            <a href={crumb.href} target="_blank" rel="noreferrer" className="work-crumb">
              {crumb.text}
            </a>
          </Tip>
          <Tip focusable text={name} side="bottom" align="start" className="work-name">
            <h1>{name}</h1>
          </Tip>
          <div className="work-primary">
            {primaryWait ? <span aria-hidden className="work-skel" /> : withKey(primary)}
          </div>
          <Menu
            variant="ghost"
            size="sm"
            icon={MoreHorizontal}
            label="More actions"
            keys="."
            tipSide="bottom"
            align="end"
            items={more}
          />
        </div>
        <div className="work-row2">
          <StateBadge tone={chip.tone} label={chip.label} hint={chip.hint} className="work-chip" />
          <Tip focusable text={sayTip} side="bottom" align="start" className="work-say">
            <p role="status">
              <b>{say.lead}</b>
              {say.rest && ` · ${say.rest}`}
            </p>
          </Tip>
          {ledger && !basic && (
            <StopAbove.Provider value={!!canStop}>
              <Pop label={ledger.label} icon={ListChecks} tip="The run’s plan, its steps and what it left running">
                {ledger.body}
              </Pop>
            </StopAbove.Provider>
          )}
          <div className="work-meta">{meta}</div>
        </div>
      </header>

      <div className="work-switch">
        <div
          role="tablist"
          aria-label="Modes"
          className="work-slides"
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              e.preventDefault()
              const i = Math.max(
                  0,
                  order.findIndex((o) => o.id === here),
                ),
                to = order[Math.max(0, Math.min(order.length - 1, i + (e.key === 'ArrowLeft' ? -1 : 1)))]
              to.go()
              requestAnimationFrame(() =>
                frame.current?.querySelector<HTMLElement>('.work-slides [aria-selected="true"]')?.focus(),
              )
            }
          }}
        >
          <Button
            variant="ghost"
            role="tab"
            icon={ActivityIcon}
            id={`${ids}-ta`}
            aria-selected={here === 'activity'}
            aria-controls={`${ids}-a`}
            tabIndex={here === 'activity' ? 0 : -1}
            tip={fresh ? `${fresh} new since you left it` : 'What happened and is happening'}
            keys="1"
            tipSide="bottom"
            className="work-tab"
            onClick={() => goSlide('activity')}
          >
            <span className="work-tab-label">Activity</span>
            <Dot m={activityMark} live={live.working && !fresh} />
          </Button>
          <Button
            variant="ghost"
            role="tab"
            icon={LayoutDashboard}
            id={`${ids}-tp`}
            aria-selected={here === 'board'}
            aria-controls={`${ids}-p`}
            tabIndex={here === 'board' ? 0 : -1}
            tip={pictureMark?.tip ?? 'Talk with the agent on a board, with Intent and Understanding beside it'}
            keys="2"
            tipSide="bottom"
            className="work-tab"
            onClick={() => goSlide('board')}
          >
            <span className="work-tab-label">Board</span>
            <Dot m={pictureMark} />
          </Button>
          {[...tabbed, ...(temp ? [temp] : [])].map((p) => (
            <Button
              key={p.id}
              variant="ghost"
              role="tab"
              icon={p.icon}
              id={`${ids}-t-${p.id}`}
              aria-selected={here === p.id}
              aria-controls={`${ids}-pane`}
              tabIndex={here === p.id ? 0 : -1}
              tip={p.tip ?? p.title ?? p.label}
              keys={p.keys}
              tipSide="bottom"
              data-pane={p.id}
              data-temp={p.button ? undefined : ''}
              className="work-tab"
              onClick={() => onPane(p.id)}
            >
              <span className="work-tab-label">{p.label}</span>
              <Dot m={p.mark} />
            </Button>
          ))}
        </div>
      </div>

      <div
        className="work-stage"
        onTouchStart={(e) => {
          touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
        }}
        onTouchEnd={(e) => {
          const t0 = touch.current
          touch.current = undefined
          if (!t0 || (e.target as HTMLElement).closest('pre, input, textarea, [data-noswipe]')) return
          const dx = e.changedTouches[0].clientX - t0.x,
            dy = e.changedTouches[0].clientY - t0.y
          if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) onSlide(nextSlide(slide, dx < 0 ? 1 : -1))
        }}
      >
        <div className="work-track" data-at={slide} inert={!!open}>
          {/* the activity stays drawn while the picture is read, so it is where you left it when you come back */}
          <section
            id={`${ids}-a`}
            role="tabpanel"
            aria-labelledby={`${ids}-ta`}
            className="work-slide work-slide-act"
            data-on={at('activity')}
          >
            <div className="work-full" inert={slide !== 'activity'}>
              <Transcript follow={follow} subject={subject} loading={loading}>
                {children}
              </Transcript>
            </div>
            <div className="work-peek work-peek-act" inert={slide !== 'board'}>
              <Chat
                subject={subject}
                feed={live.feed}
                working={live.working}
                since={live.since}
                label={live.label}
                fresh={fresh}
              />
              <span className="work-rail" aria-hidden>
                <ActivityIcon className="size-4" />
                <Dot m={activityMark} live={live.working && !fresh} />
              </span>
              <Button
                variant="ghost"
                tip={fresh ? `Back to the activity: ${fresh} new` : 'Back to the activity'}
                keys="1"
                tipSide="right"
                className="work-peek-hit"
                onClick={() => onSlide('activity')}
              >
                <span className="sr-only">Activity</span>
              </Button>
            </div>
          </section>
          <section
            id={`${ids}-p`}
            role="tabpanel"
            aria-labelledby={`${ids}-tp`}
            className="work-slide work-slide-pic"
            data-on={at('board')}
          >
            <div className="work-full" inert={!onPicture}>
              <Quotable onAsk={onAsk} fill once={`${subject}:picture`}>
                {picture}
              </Quotable>
              {/* a narrow page has no room for the lane beside the map: the same conversation, a sheet over it */}
              <div className="work-chat-sheet" data-open={chatOpen ? '' : undefined} inert={!chatOpen}>
                <Chat
                  subject={subject}
                  feed={live.feed}
                  working={live.working}
                  since={live.since}
                  label={live.label}
                  fresh={fresh}
                />
              </div>
              <Button
                variant="ghost"
                size="sm"
                icon={chatOpen ? X : MessageSquareText}
                label={chatOpen ? 'Close the conversation' : 'The conversation'}
                tipSide="right"
                className="work-chat-toggle"
                onClick={() => setChatOpen(!chatOpen)}
              />
            </div>
            <div className="work-peek work-peek-pic" inert={slide !== 'activity'}>
              <div className="work-peek-in">{picturePeek}</div>
              <span className="work-rail" aria-hidden>
                <LayoutDashboard className="size-4" />
                <Dot m={pictureMark} />
              </span>
              <Button
                variant="ghost"
                tip="The Board: talk with the agent, Intent and Understanding beside it"
                keys="2"
                tipSide="left"
                className="work-peek-hit"
                onClick={() => onSlide('board')}
              >
                <span className="sr-only">Board</span>
              </Button>
            </div>
          </section>
        </div>
        {/* a pane: the body of its mode, one layer over the track, kept while it fades out; the track under it is inert */}
        <section
          id={`${ids}-pane`}
          role="tabpanel"
          aria-label={open?.title ?? open?.label}
          className="work-panel"
          data-on={open ? '' : undefined}
          inert={!open}
        >
          <div className="work-panel-body">
            {kept && (
              <Quotable key={kept.id} onAsk={onAsk} fill={kept.fill} once={`${subject}:${kept.id}`}>
                {kept.body}
              </Quotable>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
