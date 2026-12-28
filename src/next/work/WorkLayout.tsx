// The work page's layout in the next design, for a PR, a ticket and a stack alike: the kit's page (design/frame.css).
//   head   48px  back · id · the name on one line · the one action (a slot of one width) · "more"
//   bar    40px  the tabs (the page's modes: Activity · Board, then its panes, each with its count or dot on its mark; a
//                pane that opens from a menu or a link joins the strip while it is open), and at its right the page's ONE
//                statement of how the work stands: a chip and a sentence. Under 1100px that statement has its own row
//   body   panes side by side, by the page's own width (a container: narrow, mid, wide from 1100, ultra from 1700):
//          Activity  the conversation on the chat box's column (.dock-col), centred in the main region
//          Board     the board; the conversation is opened over it from its button (a strip at its left from wide)
//          a pane    one layer over the main region (Check, Stack, the description…), on the same column
//          ultra     the context pane at the right on every tab: the quiet details, and where the Board stands
//   The chat box is the shell's (the dock, at one place on every page): the page registers what it is for it, and
//   centres its conversation over it. The main region is what the context pane leaves.
// Every bar has its height whatever it holds; a tab changes which pane shows (visibility and opacity) and nothing moves.
// It draws; what goes in each slot is the page's (PrPage.tsx, TicketPage.tsx, StackLayout.tsx).
import { K } from '../../design/shortcuts.ts'
import {
  Activity as ActivityIcon,
  ArrowLeft,
  ArrowUpRight,
  ChevronDown,
  LayoutDashboard,
  ListChecks,
  Maximize2,
  Minimize2,
  MessageSquareText,
  MoreHorizontal,
  X,
  type LucideIcon,
  Users,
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
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react'
import { atLeast, bandOf, type Band } from '../../design/bands.ts'
import { Button, IconButton } from '../../design/Button.tsx'
import { PublishButton, PublishSay, type Pub } from '../../design/PublishButton.tsx'
import { StateChip } from '../../design/StateMark.tsx'
import type { Standing } from '../../../shared/workState.ts'
import { Menu, type MenuItem } from '../../design/Menu.tsx'
import { Slot } from '../../design/Slot.tsx'
import { anchorTo, hide, placeNow } from '../../design/pop.ts'
import type { StatusTone } from '../../design/StateBadge.tsx'
import type { SignalAt } from '../../design/Count.tsx'
import { TabBar, type TabItem } from '../../design/TabBar.tsx'
import { Tip } from '../../design/Tip.tsx'
import { ListRow, SectionLabel } from '../kit/Row.tsx'
import { Dot } from '../../design/Dot.tsx'
import { useApi } from '../../query.ts'
import { isTyping, type Activity } from '../../lib.ts'
import { Quotable, StopAbove, Transcript } from '../../ui/Thread.tsx'
import { Chat } from './Chat.tsx'
import { composer } from '../dock/dom.ts'
import { useRegisterDock } from '../dock/register.ts'
import { MODES, modeOf, type ModeId } from './chatModes.ts'
import { newSince, nextSlide, type Slide } from './slides.ts'
import { swipeOf } from './boardPages.ts'
import type { Pager } from './useBoardPage.ts'
import { useBasic } from '../../level.ts'
import { PUBLISH_KEY } from '../../components/PublishSwitch.tsx'
import { DetailList, type MetaItem } from './Meta.tsx'
import { DOCK_GUTTER, DOCK_W } from '../dock/place.ts'
import { FOCUS_KEY, paneFocus, usePaneFocus } from './paneFocus.ts'
import '../kit/kit.css'
import './work.css'

export type Size = Band
/** The conversation's column and its two gutters: the chat box's measure (dock/place.ts). */
const READ_W = DOCK_W + 2 * DOCK_GUTTER

/** The context pane's width for a page `w` wide: none under ultra (1700), then three tenths of the page between 352 and
 *  640px, and never so wide that it reaches the conversation: that column is centred on the page, over the chat box. */
export const asideOf = (w: number): number =>
  bandOf(w) === 'ultra' ? Math.min(640, Math.max(352, Math.round(w * 0.3)), Math.floor((w - READ_W) / 2)) : 0

/** The width of the page's main region: the page's own, less what a pane in focus gained at its left (the shell's
 *  --focus-lead, a registered length: shell.css). What is read with the chat box, and the context pane beside it, are
 *  arranged for this width in focus and out of it, so giving a pane the room re-arranges nothing else. */
const mainWidth = (el: HTMLElement) =>
  Math.max(0, el.clientWidth - (parseFloat(getComputedStyle(el).getPropertyValue('--focus-lead')) || 0))

/** The page's main region as one of its four arrangements, known before the first paint (so nothing is drawn in one
 *  and redrawn in another). The stylesheet reads the same thresholds as container queries; this is for what a
 *  stylesheet can't decide: what the menu lists. It also says the context pane's width to the page (--work-aside). */
export function useFrame(): [RefObject<HTMLDivElement | null>, Size] {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<Size>('mid')
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const read = () => {
      if (!el.clientWidth) return // (not shown: the list stands in its place)
      const w = mainWidth(el)
      el.style.setProperty('--work-aside', `${asideOf(w)}px`)
      el.dataset.main = bandOf(w) // (the header's arrangement: work.css)
      setSize(bandOf(w))
      if (sizes.get(el) !== bandOf(w)) {
        sizes.set(el, bandOf(w))
        sizeSubs.forEach((f) => f())
      }
    }
    read()
    const o = new ResizeObserver(read)
    o.observe(el)
    // (--focus-lead is the shell's, and changes with its arrangement and its focus while this box keeps its width: a
    // window resized from a narrow arrangement to a very wide one, in focus, was read with the lead of the narrow one
    // and the page stood in the wrong arrangement, the conversation a 180px strip)
    const shell = el.closest('.shell')
    const m = shell && new MutationObserver(read)
    if (shell) m!.observe(shell, { attributes: true, attributeFilter: ['data-arr', 'data-focus'] })
    return () => {
      o.disconnect()
      m?.disconnect()
    }
  }, [])
  return [ref, size]
}
/** The same answer for the layout itself, which is handed the page's box and not its size: read from the one
 *  observer above (no second measure of the same box). */
const sizes = new WeakMap<HTMLElement, Size>(),
  sizeSubs = new Set<() => void>()
const onSize = (f: () => void) => {
  sizeSubs.add(f)
  return () => {
    sizeSubs.delete(f)
  }
}
const useMainSize = (frame: RefObject<HTMLElement | null>): Size | undefined =>
  useSyncExternalStore(onSize, () => (frame.current ? sizes.get(frame.current) : undefined))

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

/** Where a key goes: 1 2 to a slide by name, ← → [ ] to the page beside. */
const goOf = (key: string): Slide | 1 | -1 | undefined =>
  key === '1'
    ? 'activity'
    : key === '2'
      ? 'board'
      : key === 'ArrowLeft' || key === '['
        ? -1
        : key === 'ArrowRight' || key === ']'
          ? 1
          : undefined
/** The page's own keys, said in the controls' tips (a kbd) and in the ? sheet (src/shortcuts.ts): 1 and 2 go to a slide, ← and →, [ and ]
 *  to the page beside (the Activity, then each page of the Board: boardPages.ts); a pane's key opens it (k Check, s Stack; again: back to the slide); c writes in the box, z gives the
 *  pane the room or gives it back (focus: paneFocus.ts), . opens the "more" menu, Enter presses
 *  the one button of the header (only where nothing has the focus: a focused control keeps its own Enter). Not while
 *  typing, with a modifier, with a dialog or anything else open over the page, or right after "g" (the chord's second key,
 *  "g c", is the codebase's). The slide keys are taken before anything else hears them ([ and ] stepped a stack before). */
const TOUR_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'h', 'l', 'Home', 'End', 'Escape'])
function usePageKeys(
  frame: RefObject<HTMLDivElement | null>,
  onSlide: (s: Slide) => void,
  beside: (by: 1 | -1) => void,
  panes: { key?: string; id: string }[],
  onPane: (id: string) => void,
  open: string | undefined,
  close: () => void,
) {
  const latest = useRef({ onSlide, beside, panes, onPane, open, close })
  latest.current = { onSlide, beside, panes, onPane, open, close }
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
      const to = goOf(e.key)
      // (the arrows of what has the focus and moves with them are its own: a row of tabs, a menu, a list, the boxes of
      // the map while one is picked or holds the focus)
      if (
        to &&
        !(
          e.key.startsWith('Arrow') &&
          target?.closest?.(
            '[role=tablist], [role=radiogroup], [role=menu], [role=listbox], [role=slider], [data-board-keys=boxes], [data-board-keys] .xb-hit',
          )
        )
      ) {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (typeof to === 'number') latest.current.beside(to)
        else latest.current.onSlide(to)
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
      } else if (e.key === FOCUS_KEY) {
        // the pane has the room, or gives it back (only where the control is drawn: a window with a list column)
        if (root.querySelector<HTMLElement>('.work-focus')?.checkVisibility()) {
          e.preventDefault()
          paneFocus.toggle()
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
  if (el.props.variant) return el.props.tone === 'danger' ? n : cloneElement(el, { keys: K.itemPrimary })
  if (el.type === Fragment || el.type === 'fieldset')
    return cloneElement(el, undefined, ...Children.toArray(el.props.children).map(withKey))
  return n
}

/** What a slide's name shows beside it: a dot in its tone, and how many (open questions, new lines). */
export type Mark = { dot?: StatusTone; count?: number; signal?: SignalAt; word?: string; tip?: string }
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
  counts?: boolean // its mark may carry a count that arrives late: the tab keeps the room for it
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

type Mate = { key: string; label: string; title: string; state: 'running' | 'queued'; here: boolean }
/** Who is at work on this piece of work, when it is two agents or more: they work together (each was told of the
 *  other, server/work.ts teamNote), and this says so and lists them. One agent alone is the status beside it. */
function Team({ on }: { on: string }) {
  const q = useApi<{ team: Mate[] }>(`/works/team?on=${encodeURIComponent(on)}`, { retry: false })
  const team = q.data && Array.isArray(q.data.team) ? q.data.team : []
  if (team.length < 2) return null
  return (
    <span className="work-team">
      <Pop label={`${team.length} agents together`} icon={Users} tip="The agents at work on this piece of work">
        <div className="work-team-list">
          <p className="work-team-say">Each knows of the others and keeps to its own part.</p>
          {team.map((m) => (
            <ListRow
              key={m.key}
              size="2"
              lead={
                <Dot
                  tone={m.state === 'running' ? 'run' : 'idle'}
                  live={m.state === 'running'}
                  hollow={m.state === 'queued'}
                />
              }
              title={[m.label, m.title].filter(Boolean).join(' · ')}
              sub={`${m.state === 'running' ? 'Working' : 'Waiting for a machine'}${m.here ? ' · this page' : ''}`}
            />
          ))}
        </div>
      </Pop>
    </span>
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
    const box = frame.current?.querySelector<HTMLElement>('.work-read')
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
  publish,
  primaryWait,
  more,
  chip,
  say,
  sayTip,
  statusWait,
  primaryLong,
  also = [],
  ledger,
  canStop,
  stop,
  details,
  slide,
  onSlide,
  turn,
  pictureMark,
  boardCounts = true,
  picture,
  picturePeek,
  peekLabel = 'Board',
  peekSays,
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
  /** `href` absent: the work is nowhere else to open (a task held in Concierge), so the id is only said */
  crumb: { text: string; href?: string; tip: string }
  name: string
  primary?: ReactNode // the one action, chosen by state; none when nothing waits
  publish?: Pub // its Publish: while there is one it is the one action, with its words beside it
  primaryWait?: boolean // who has the move isn't read yet: the slot holds its place
  more: MenuItem[]
  chip: Standing
  say: { lead: ReactNode; rest: ReactNode; time: string }
  sayTip: string // the sentence, and the same in full for the pointer and the keyboard
  statusWait?: boolean // how it stands is not read yet: a still bar in the status's place, then the chip and the sentence once
  ledger?: { label: string; body: ReactNode } // while an agent works: its plan and steps, one click away
  canStop?: boolean // Stop is already on the page: the ledger doesn't offer a second
  stop?: ReactNode // Stop, with its word, before the box's controls (the agent is running)
  details?: MetaItem[] // the quiet details, a name and a value each: the context pane's first block (ultra); the menu's "Details" under it
  slide: Slide
  onSlide: (s: Slide) => void
  /** the Board's pages (useBoardPage.ts): turns to the one beside, false at the ends */
  turn?: Pager['turner']
  pictureMark?: Mark // the Board's open questions, on its tab
  boardCounts?: boolean // the Board's tab may carry a count that arrives late (a page with no such mark says false)
  picture: ReactNode // the Board, the whole pane
  picturePeek?: ReactNode // where it stands, in a few words, for the context pane (none when it has nothing to add)
  peekLabel?: string // its heading: "Board" unless the page says what it is
  peekSays?: string[] // the details (by name) its lines already say: not listed twice while it is shown
  live: Live // the activity, for the Board's conversation lane
  panes: PaneDef[]
  pane?: string // the pane open over the slide you are on, or none
  onPane: (id?: string) => void
  children: ReactNode // the activity: the timeline
  ask?: { q: string; on: boolean; set: (on: boolean) => void } // what the agent asked: while `on` the box is its answer box (the question is its label); one link tells the agent something else instead, and back
  box: ReactNode // the composer
  held?: string // why no machine can work on its application now: the box says so instead
  loading?: boolean
  follow?: unknown
  primaryLong?: boolean // the action says a number after its words: its slot is wider, from the start
  /** places on a page of the Board that the chat box ("/domain") and a key go to, as to a pane */
  also?: readonly { id: string; label: string; key?: string; go: () => void }[]
  onAsk?: (quote: string) => void // a passage selected in the picture or a sheet, quoted into the box
}) {
  const togglePane = (id: string) => onPane(pane === id ? undefined : id)
  // a slide's tab closes the pane that is open (the slide is under it)
  const goSlide = (s: Slide) => {
    if (pane) onPane(undefined)
    onSlide(s)
  }
  // the page beside: the Activity, then the Board's own pages (it says itself whether it has one that way)
  const goBeside = (by: 1 | -1) => {
    if (!pane && slide === 'board' && turn?.current?.(by)) return
    goSlide(nextSlide(slide, by))
  }
  usePageKeys(
    frame,
    goSlide,
    goBeside,
    [...panes.map((s) => ({ id: s.id, key: s.keys })), ...also.map((a) => ({ id: a.id, key: a.key }))],
    (id) => (also.find((a) => a.id === id)?.go ?? (() => togglePane(id)))(),
    pane,
    () => onPane(undefined),
  )
  const ids = 'wk' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const onPicture = slide === 'board'
  const peeking = !!picturePeek && !onPicture // the Board's lines stand in the context pane
  // ultra: the Board stands beside the column on Activity too (work.css), live unless a pane that fills the page is over it
  const main = useMainSize(frame),
    beside = !!main && atLeast(main, 'ultra')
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
  // a finger: a sideways swipe on the stage goes to the page beside
  const touch = useRef<{ x: number; y: number }>(undefined)
  const basic = useBasic()
  // how it stands is waited for once per subject: an answer that is read again later changes the words in place
  const [landed, setLanded] = useState<string>()
  if (!statusWait && landed !== subject) setLanded(subject)
  const waiting = !!statusWait && landed !== subject
  const [chatOpen, setChatOpen] = useState(false) // under 1100px, and in focus: the conversation as a sheet over the board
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
  // focus: the kind of pane on screen is said to the shell, which gives it the list's room when that kind asks for it
  // (the Board does by default) or was given it with the control below. Said before the paint: nothing is drawn twice
  const focused = usePaneFocus()
  // a mark on a tab: its count after the word, its state a dot on the icon (the tab keeps its width when a dot arrives)
  // (a count's room is kept on every tab that can have one: the read that brings it moves nothing; Activity has none, its
  // news is its dot and its tip)
  const marked = (m?: Mark, room = true) => ({
    count: room ? m?.count : undefined,
    signal: room ? m?.signal : undefined,
    reserve: room,
    tone: m?.dot && m.dot !== 'idle' ? m.dot : undefined,
  })
  const tabs: TabItem<string>[] = [
    {
      id: 'activity',
      label: 'Activity',
      icon: ActivityIcon,
      keys: K.paneActivity,
      tip: fresh ? `${fresh} new since you left it` : 'What happened and is happening',
      ...marked(activityMark, false),
    },
    {
      id: 'board',
      label: 'Board',
      icon: LayoutDashboard,
      keys: K.paneBoard,
      tip: pictureMark?.tip ?? 'Talk with the agent on a board',
      ...marked(pictureMark, boardCounts),
    },
    ...[...tabbed, ...(temp ? [temp] : [])].map((p) => ({
      id: p.id,
      label: p.label,
      icon: p.icon,
      keys: p.keys,
      tip: p.mark?.tip ?? p.tip,
      ...marked(p.mark, !!p.counts || p.mark?.count !== undefined),
    })),
  ]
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
      panes: [
        ...order.map((o) => ({ id: o.id, label: labelOf(o.id) })),
        ...also.map(({ id, label }) => ({ id, label })),
      ],
      mode: here,
      go: (id) => [...order, ...also].find((o) => o.id === id)?.go(),
    },
  })
  // what the open pane shows, kept while it fades out
  const [kept, setKept] = useState<PaneDef>()
  if (open && (kept?.id !== open.id || kept.body !== open.body)) setKept(open)
  useEffect(() => {
    if (open) return
    const t = setTimeout(() => setKept(undefined), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 160)
    return () => clearTimeout(t)
  }, [open])
  return (
    <div
      ref={frame}
      className="work page"
      data-work={subject}
      data-slide={slide}
      data-pane={open ? open.id : undefined}
      data-chat={chatOpen ? '' : undefined}
      data-focus={focused ? '' : undefined}
    >
      <div className="work-chrome">
        <header className="page-head work-row1">
          {back && (
            <Button
              variant="ghost"
              icon={ArrowLeft}
              label={back.label}
              tipSide="bottom"
              className="work-back"
              onClick={back.go}
            />
          )}
          <Tip text={crumb.tip} side="bottom" focusable={!crumb.href}>
            {crumb.href ? (
              <a href={crumb.href} target="_blank" rel="noreferrer" className="work-crumb">
                {crumb.text}
              </a>
            ) : (
              <span className="work-crumb">{crumb.text}</span>
            )}
          </Tip>
          <h1 className="work-name">{name}</h1>
          {publish?.on && <PublishSay pub={publish} className="work-beside" />}
          <div className="work-primary" data-room={primaryLong ? '' : undefined}>
            {primaryWait ? (
              <span aria-hidden className="work-skel" />
            ) : publish?.on ? (
              <PublishButton pub={publish} keys={K.itemPrimary} />
            ) : (
              withKey(primary)
            )}
          </div>
          <IconButton
            variant="ghost"
            icon={focused ? Minimize2 : Maximize2}
            label={focused ? 'Leave focus' : 'Focus'}
            keys={K.itemFocus}
            tipSide="bottom"
            aria-pressed={focused}
            className="work-focus"
            onClick={() => paneFocus.toggle()}
          />
          <Menu
            variant="ghost"
            icon={MoreHorizontal}
            label="More actions"
            keys={K.itemMenu}
            tipSide="bottom"
            align="end"
            items={more}
          />
        </header>
        <div className="work-status">
          {/* the status's whole row is one box in both states (Slot `fill`): a still bar until how it stands is read,
              then the chip and the sentence, drawn once where they stay */}
          <Slot
            fill
            hold={false}
            state={waiting ? 'loading' : 'ready'}
            loading={<span className="skel-bar work-status-skel" />}
            className="work-status-slot"
          >
            {ledger && !basic && (
              <StopAbove.Provider value={!!canStop}>
                <Pop label={ledger.label} icon={ListChecks} tip="The run’s plan, its steps and what it left running">
                  {ledger.body}
                </Pop>
              </StopAbove.Provider>
            )}
            <Team on={subject} />
            <StateChip at={chip} />
            <Tip text={sayTip} side="bottom">
              <p role="status" className="work-say">
                {publish?.stage === 'failed' && <span className="work-say-why">{publish.why}</span>}
                <span className="work-say-own">
                  <b>{say.lead}</b>
                  {say.rest && ' · '}
                  {say.rest}
                </span>
              </p>
            </Tip>
          </Slot>
        </div>
        <div className="bar work-bar">
          <TabBar
            label="Modes"
            value={here}
            tabs={tabs}
            onChange={(id) => order.find((o) => o.id === id)?.go()}
            className="work-tabs"
          />
        </div>
      </div>

      <div
        className="work-body"
        onTouchStart={(e) => {
          touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
        }}
        onTouchEnd={(e) => {
          const t0 = touch.current
          touch.current = undefined
          if (!t0 || (e.target as HTMLElement).closest('pre, input, textarea, [data-noswipe]')) return
          const dx = e.changedTouches[0].clientX - t0.x,
            dy = e.changedTouches[0].clientY - t0.y
          const by = swipeOf(dx, dy)
          if (by) goBeside(by)
        }}
      >
        {/* the activity stays drawn while the board is read, so it is where you left it when you come back */}
        <section
          id={`${ids}-a`}
          role="tabpanel"
          aria-label="Activity"
          className="work-read"
          inert={slide !== 'activity' || !!open}
        >
          <Transcript col follow={follow} subject={subject} loading={loading}>
            {children}
          </Transcript>
        </section>
        <section
          id={`${ids}-p`}
          role="tabpanel"
          aria-label="Board"
          className="work-canvas"
          inert={beside ? !!open?.fill : !onPicture || !!open}
        >
          <Quotable onAsk={onAsk} fill once={`${subject}:picture`}>
            {picture}
          </Quotable>
        </section>
        {/* the Board's conversation: not drawn until asked for. Its button (the board's corner; from 1100px a strip at
            its left) opens it over the board, and closes it */}
        <section
          aria-label="Conversation"
          className="work-lane"
          inert={!onPicture || !!open}
          data-open={chatOpen ? '' : undefined}
        >
          <Chat
            subject={subject}
            feed={live.feed}
            working={live.working}
            since={live.since}
            label={live.label}
            fresh={fresh}
            loading={loading}
          />
        </section>
        {onPicture && !open && (
          <IconButton
            variant="quiet"
            icon={chatOpen ? X : MessageSquareText}
            label={chatOpen ? 'Close the conversation' : fresh ? `The conversation: ${fresh} new` : 'The conversation'}
            tipSide="right"
            className="work-chat-toggle"
            onClick={() => setChatOpen(!chatOpen)}
          />
        )}
        {/* (the lane is a strip: how many lines are new stays in sight under its button) */}
        {onPicture && !open && !chatOpen && fresh > 0 && (
          <span aria-hidden className="work-new work-strip-new">
            {fresh > 99 ? '99+' : fresh}
          </span>
        )}
        {/* a pane: the body of its mode, one layer over the main region, kept while it fades out; what is under it is inert */}
        <section
          id={`${ids}-pane`}
          role="tabpanel"
          aria-label={open?.title ?? open?.label}
          className="work-panel"
          data-on={open ? '' : undefined}
          data-fill={kept?.fill ? '' : undefined}
          inert={!open}
        >
          {kept && (
            <Quotable key={kept.id} onAsk={onAsk} fill={kept.fill} once={`${subject}:${kept.id}`}>
              {kept.body}
            </Quotable>
          )}
        </section>
        {/* the context pane (ultra): one list under one heading. The quiet details, then where the Board stands as its
            last lines (no second heading: it read as a second pane), a detail the Board's lines already say left out */}
        <aside aria-label="Details" className="work-aside">
          {(!!details?.length || peeking) && (
            <SectionLabel
              end={
                peeking && (
                  <IconButton
                    size="sm"
                    icon={ArrowUpRight}
                    label="Open the Board"
                    keys={K.paneBoard}
                    tipSide="left"
                    onClick={() => goSlide('board')}
                  />
                )
              }
            >
              {details?.length ? 'Details' : peekLabel}
            </SectionLabel>
          )}
          {!!details?.length && (
            <DetailList items={peeking && peekSays ? details.filter((d) => !peekSays.includes(d.name)) : details} />
          )}
          {peeking && picturePeek}
          {/* the pane's lower half: the Board puts the review thread you are on here (Board.tsx ThreadFocus) */}
          {/* the pane's middle part: what is next for the work (the Board puts its lane here, Board.tsx) */}
          <div className="work-aside-next" data-next-slot="" />
          <div className="work-aside-thread" data-thread-slot="" />
        </aside>
      </div>
    </div>
  )
}
