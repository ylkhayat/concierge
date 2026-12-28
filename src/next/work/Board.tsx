import { Outdated } from '../kit/Rests.tsx'
import { Pin } from '../kit/Pin.tsx'
import { K } from '../../design/shortcuts.ts'
import { used as logUse } from '../kit/usage.ts'
// The Board slide's middle: the chat with the agent, drawn on the work. The board always holds the same few components
// (the change and its folders and files, its checks, its review, the open questions; a ticket and its agent), each a
// region of nested boxes. Each exchange goes where it is about: the board focuses that component, opens the way down to
// the box, and the agent's pointer glides there; its words land in the box at the right. What the agent draws to explain
// (boxes inside a component or a box, notes on a box, links between boxes; temporary ones dashed, gone once the talk
// moved on) comes from its own ```board block when you ask from here (shared/board.ts), and always from what its words
// name (whiteboard.ts autoOps). Every exchange is a pin on its box; many on one box are one pill with a count.
// Keys on the board: a click opens or closes a box, a double click or f focuses it, Esc steps back out, 0 fits all,
// the arrows move between boxes and Enter opens the exchange on the one you are on.
// The board is moved and scaled like any map (useBoardView.ts, view.ts): drag the empty field or scroll to pan, pinch
// or ctrl/cmd + wheel to zoom toward the pointer, + and - step the scale, Shift + an arrow pans, 0 or a double click on
// the empty field fits; the same three (out, in, fit) are in the board's head. Everything laid out in the map's own
// coordinates is in ONE layer (.xb-view) that carries the view; the agent's pointer and what it says stand over the
// board's head, outside that layer, and are given the same place and scale on every frame, so they go where the map goes.
// Under the map (a PR) is its lane: ONE line folded (the default: what is picked, or where the work stands and the one next
// action), open on `d` or its chevron to what the map does not already say (a picked box open on the map with its Given /
// Does / Gives: its threads, proof, links, iterations; with none of those the toggle is off). The choice is remembered per
// kind; the map takes the lane's height at once and only the lane's own edge slides.
// The arithmetic (the fold, the layout, the words) is whiteboard.ts's and board.ts's, tested there.
import {
  ArrowUpRight,
  Bot,
  ChevronDown,
  ChevronUp,
  Code,
  Repeat2,
  Shield,
  ThumbsUp,
  X,
  ChevronRight,
  CornerLeftUp,
  CircleCheck,
  CircleX,
  Compass,
  FileCode,
  Folder,
  FolderOpen,
  GitPullRequest,
  MessageCircleQuestion,
  MessageSquare,
  Box,
  Boxes,
  CircleAlert,
  CircleDot,
  Activity as ActivityIcon,
  Clock,
  Flag,
  Footprints,
  ImageIcon,
  Map as MapIcon,
  Scale,
  Split,
  UserRound,
  Zap,
  MessageCircle,
  PenLine,
  Reply,
  RotateCcw,
  Upload,
  Wrench,
  MessagesSquare,
  StickyNote,
  MoreHorizontal,
  Pause,
  Play,
  Square,
  SquareDashed,
  SquareKanban,
  Target,
  ZoomIn,
  ZoomOut,
  Scan,
  type LucideIcon,
} from 'lucide-react'
import {
  useEffect,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { Md } from '../../components/Md.tsx'
import { ActBtn, Btn, Button, IconButton, Why } from '../../design/Button.tsx'
import { useAct } from '../../act.ts'
import { useDraft } from '../../draft.ts'
import { Swap } from '../../design/Swap.tsx'
import { Menu } from '../../design/Menu.tsx'
import { Spinner } from '../../design/Spinner.tsx'
import { useBasic } from '../../level.ts'
import { createPortal } from 'react-dom'
import { api, calm, isTyping, param, setParam, useNow, type Activity } from '../../lib.ts'
import { clock as ticking } from './slides.ts'
import { clock } from '../../time.ts'
import {
  exchangesOf,
  firstQuestion,
  gist,
  nodeAnswer,
  type Answer,
  type Exchange,
  type Known,
  type Question,
} from './board.ts'
import type { RunRecord } from '../../../server/runRecord.ts'
import { Tip } from '../../design/Tip.tsx'
import { Tabs } from '../../components/Tabs.tsx'
import { BoardHead } from './BoardHead.tsx'
import { DOMAIN, MAP, pageAt, pageBeside, pagesOf, sideOf } from './boardPages.ts'
import type { Pager } from './useBoardPage.ts'
import {
  autoOps,
  BEAT_MS,
  drawingMs,
  tagPlace,
  foldBoard,
  isDrawn,
  layoutBoard,
  focusedVisual,
  makerAt,
  nearest,
  PAD,
  pathTo,
  pointerOf,
  rootOf,
  routeLink,
  treeOf,
  type Event as BoardEvent,
  type Local,
  type Placed,
  type View,
  type WNode,
} from './whiteboard.ts'
import { ROLE_WORD } from './stackRoles.ts'
import { layoutMap, MAP_HEAD, SETTLED, TILE_HEAD, TILE_LH, TILE_PAD } from './mapLayout.ts'
import { mayMove } from '../dock/desk.ts'
import { dock } from '../dock/store.ts'
import { stack, useStackShown } from '../dock/stack.ts'
import { cameras, type Camera } from '../cursor/camera.ts'
import { endOf, follows, FOLLOW_MS, frameAt, movesOf, nextAt, planOf, type Frame, type Plan } from './choreo.ts'
import { chipsOfExchange, touchedBy, type Chip } from './chat.ts'
import {
  holdsOf,
  lensOf,
  resolveKey,
  tileMore,
  tileOf,
  type Lens,
  type Proved,
  type Term,
  type TermKind,
} from './mindmap.ts'
import {
  beatsOf,
  bubbleAt,
  depthOf,
  seenBeats,
  travelMs,
  wordMs,
  wordsOf,
  MAX_TOUR,
  tourFrom,
  type Place,
  type TourStep,
} from './tour.ts'
import { TOUR_CAP } from '../../../shared/board.ts'
import {
  anchorOf,
  dwellMs,
  dwells,
  glideAt,
  nextLive,
  playOn,
  replayOf,
  stepKey,
  stepTarget,
  tripMs,
  wantInView,
  type Mode,
  PAD as TOUR_PAD,
  type PlayEvent,
  type Rect,
} from './tourPlayer.ts'
import { addressesOf, attrsOf, type Address } from '../../../shared/boardAddress.ts'
import { foldOf, settlesOf, summaryOf } from './reviews.ts'
import { LaneFoldCtx, LaneReviewsCtx, type LaneReviews } from './Next.tsx'
import { CONCLUDED, TurnsCtx } from './turns.ts'
import { RefsCtx } from './refs.ts'
import { NOTE_WORD, NotesCtx, NotesOpenCtx, notesAt, roomFor } from './notes.ts'
import { ROUND_WORD, settled, UPDATE_WORD, WORD, type ConcernState, type Update } from './feedback.ts'
import { needsOf, wrongOf } from './brief.ts'
import { Maker, Visual, type VisualState } from './Visual.tsx'
import { boundsOf, HOME, K_MAX, K_STEP, PAN_STEP, toField, type View as MapView } from './view.ts'
import { useBoardView } from './useBoardView.ts'
import './board.css'

const SIDE_W = 320 // the lane as a panel on the board's right
const BOARD_MAX = 960
const LANE_LISTS: boolean = false // the lane as a list of the review threads (before they were cards on the board)
const FOLD_H = 36 /* the lane folded */,
  BOX_MAX = 420,
  DOCK = 640,
  THINK_MS = 90_000,
  LONG = 380,
  FLIP_MS = 200 // a box moving to its new place, a zoom, a focus: transform only, one length, one easing (easeOut)
/** The motion tokens' easing (tokens.css --ease-out), read once: the animations played from script use the same curve as CSS. */
let ease: string | undefined
const easeOut = () =>
  (ease ??= getComputedStyle(document.documentElement).getPropertyValue('--ease-out').trim() || 'ease-out')
/** Where an element is drawn now: mid-slide, where its running slide has it (so a new move starts from there, never from
 *  where the last one was going); else undefined. */
const drawnAt = (el: HTMLElement) => {
  const sliding = el
    .getAnimations()
    .some((a) => a.effect instanceof KeyframeEffect && a.effect.getKeyframes().some((k) => k.transform))
  if (!sliding) return undefined
  const m = new DOMMatrixReadOnly(getComputedStyle(el).transform)
  return { x: m.m41, y: m.m42 }
}
const LENS = 'lens:switch' // where the tour's pointer goes to change the lens (not a box)
type MapStep = TourStep // (a step's key may be one only the other lens draws: the pointer then switches the lens first, whichever way the tour goes)
/** A drawn line as thin rectangles, one per stretch between its corners (what the pointer's tag keeps off). */
const wireRects = (d: string) => {
  const n = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number),
    pts: [number, number][] = []
  for (let i = 0; i + 1 < n.length; i += 2) pts.push([n[i], n[i + 1]])
  return pts.slice(1).map(([x, y], i) => {
    const [px, py] = pts[i]
    return { x: Math.min(x, px) - 3, y: Math.min(y, py) - 3, w: Math.abs(x - px) + 6, h: Math.abs(y - py) + 6 }
  })
}
/** A list said in one line ("Go ahead with: - a - b") as the list it is. */
const listed = (t: string) =>
  /\n\s*[-*]\s/.test(t) ? t : t.replace(/:\s+-\s+(?=\S)/, ':\n\n- ').replace(/\s+-\s+(?=[A-Z])/g, '\n- ')
const QUESTIONS: [Question, string][] = [
  ['what', 'What is this?'],
  ['changed', 'What changed here?'],
  ['why', 'Why?'],
]

// --- the strip beside the board talks to it: a row hovered lights its pin, a row clicked opens its exchange here --------
const bus = new EventTarget()
export const boardHover = (exchange?: string) => bus.dispatchEvent(new CustomEvent('hover', { detail: exchange }))
export const boardOpen = (exchange: string) => bus.dispatchEvent(new CustomEvent('open', { detail: exchange }))
/** A component (or box) of the board, focused: the page's menu and links bring you to it (the review's feedback). */
export const boardFocus = (key: string) => bus.dispatchEvent(new CustomEvent('focus', { detail: key }))
/** A file's box, opened from elsewhere on the page. */
export const boardShow = (path: string) => bus.dispatchEvent(new CustomEvent('show', { detail: path }))
// ...and the conversation beside it (Chat.tsx) talks to the map about what an agent message changed: a chip hovered or
// focused lights those boxes (a fill, nothing moves); the chips themselves are published here, where the boxes' titles are
/** Changes arrived while you are not on the Board: nothing moves; the dock offers the way there (its quiet chip), on this page only. */
function offerBoard(subject: string) {
  const d = dock.get()
  const go = d.ctx?.nav?.go
  if (!d.ctx || !go || d.ctx.key !== subject || d.ctx.nav?.mode === 'board') return
  dock.offer({
    label: 'Open Board?',
    go: () => go('board'),
    routeId: `board:${subject}`,
    why: 'The agent changed the Board',
  })
}
/** Whether this board's agent is the focused one: the item the chat box is bound to (desk.ts). Only that agent may move the
 *  page (play its changes at you, start its tour); another's work is applied in silence and its seat in the strip says it. */
const focusedHere = (subject: string) => {
  const here = dock.get().ctx?.key
  return here === undefined || mayMove(here, subject) // (no page has the box: nothing else is focused either)
}
export const boardTouch = (keys?: string[]) => bus.dispatchEvent(new CustomEvent('touch', { detail: keys }))
const chipStore = new Map<string, Map<string, Chip[]>>()
export const boardChips = (subject: string) => chipStore.get(subject)
export function onBoardChips(f: () => void) {
  bus.addEventListener('chips', f)
  return () => bus.removeEventListener('chips', f)
}
// what is drawn now, per item: the keys the agent may name when you ask from the board (the page sends them)
const drawnKeys = new Map<string, string[]>()
export const boardKeys = (subject: string) => drawnKeys.get(subject) ?? []
const drawnNodes = new Map<string, { k: string; t?: string }[]>()
/** The boxes the agent may name in a tour (their keys and titles; the server turns the keys into addresses). */
export const boardNodes = (subject: string) => drawnNodes.get(subject) ?? []

const STATE_ICON: Record<ConcernState, LucideIcon> = {
  open: CircleDot,
  reopened: RotateCcw,
  marked: Wrench,
  published: Upload,
  answered: Reply,
  resolved: CircleCheck,
  outdated: Clock,
}
const UPD_ICON: Record<Update['kind'], LucideIcon> = {
  asked: MessageSquare,
  replied: Reply,
  drafted: PenLine,
  marked: Wrench,
  published: Upload,
  resolved: CircleCheck,
  reviewer: MessageCircle,
}
/** A reviewer: their picture, or their initial when there is none. */
/** Your stance on a thread (Accept / Push back / Ask), kept per thread until its state changes. */
export type Stance = 'accept' | 'push' | 'ask'
export const stanceOf = (key: string, state: string): Stance | undefined => {
  try {
    const v = JSON.parse(localStorage.getItem(`thread-stance:${key}`) ?? 'null') as { s: Stance; at: string } | null
    return v && v.at === state ? v.s : undefined
  } catch {
    return undefined
  }
}
export const setStance = (key: string, state: string, s: Stance) => {
  try {
    localStorage.setItem(`thread-stance:${key}`, JSON.stringify({ s, at: state }))
  } catch {
    /* kept for this visit only */
  }
}
/** "Thread invoice.ts:48 by dev2": how a steer names the thread it is about. */
const threadRef = (n: WNode) =>
  `Thread ${[n.paths?.[0]?.split('/').pop(), /L([\d–]+)/.exec(n.sub ?? '')?.[1]].filter(Boolean).join(':') || (n.thread ? `#${n.thread}` : 'on the PR')}${n.who ? ` by ${n.who.login}` : ''}`
/** Your turn on a review card: a row like the others, to type in; Enter adds it to the thread. */
/** Your own turn on a thread: the same row as the others, to type in. Enter holds it on the thread; the turns of the
 *  pull request go to its agent together, by the one button beside it (never one by one). */
function MyTurn({ thread }: { thread?: number }) {
  const t = useContext(TurnsCtx)
  const [v, setV] = useDraft(`turn:${t?.at}/${thread}`)
  const add = useAct(async (text: string) => api(`${t!.at}/${thread}/turns`, { text }), { onDone: () => setV('') })
  if (!t || !thread) return null
  return (
    <form
      className="xb-thread-mine"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onSubmit={(e) => {
        e.preventDefault()
        if (v.trim() && !add.pending) void add.run(v.trim())
      }}
    >
      {/* why it was not kept, on a line over the field: your words stay in it, and it stays where it is */}
      <Why className="basis-full">{add.error && `Not saved: ${add.error}`}</Why>
      <span className="xb-face" data-v="me" aria-hidden>
        Y
      </span>
      <input
        value={v}
        onChange={(e) => setV(e.target.value)}
        className="field min-w-0 flex-1"
        aria-label="Your turn on this thread"
        aria-busy={add.pending || undefined}
        placeholder="Your turn…"
      />
      {t.held > 0 && (
        <ActBtn size="sm" variant="primary" run={() => api(`${t.at}/send`, {})}>
          Send {t.held} to the agent
        </ActBtn>
      )}
    </form>
  )
}
/** The review thread you are on, whole, in the Details pane's lower half: its state, what it means (never its diff),
 *  every turn in one shape (who, then what), the agent's conclusion, then your own turn to type in. */
/** A turn's words. A peer's long comment (often an agent's, pages long) reads as its one-sentence summary, the
 *  comment itself one press away; everything else reads as it was written. */
function TurnWords({ gist, text }: { gist?: string; text: string }) {
  const [whole, setWhole] = useState(false)
  // (a comment is written in Markdown: more than one plain line of it is drawn as such, on lines of its own)
  const said = /\n|\*\*|^#{1,6} |`/.test(text) ? <Md text={text} className="xb-md xb-turn-md" /> : text
  if (!gist) return <>{said}</>
  return (
    <>
      {whole ? said : gist}{' '}
      <Button variant="ghost" size="sm" aria-expanded={whole} onClick={() => setWhole(!whole)}>
        <Swap on={whole} alt="Summary">
          Whole comment
        </Swap>
      </Button>
    </>
  )
}
/** What a box of the Board is drawn as, whatever its kind: where its notes belong, and what a press is "off". */
const BOX = '.xb-line, .xb-row, .xb-region, .xb-card'
/** The notes on the box you are on, in the Details pane's lower part (or the lane, where that pane is hidden): yours
 *  and the agent's in one shape, each to take off, then your own to type in. Yours are held until sent together. */
function BoxNotes({ n, onClose, focus }: { n: WNode; onClose?: () => void; focus?: boolean }) {
  const c = useContext(NotesCtx)
  const [v, setV] = useDraft(`note:${c?.at}/${n.key}`)
  const add = useAct(async (text: string) => api(c!.at, { text, box: n.key, title: n.title }), {
    onDone: () => setV(''),
  })
  const send = useAct(() => api(`${c!.at}/send`, {}))
  const ask = useAct(() => api(`${c!.at}/ask`, { box: n.key, title: n.title }))
  // a press anywhere off its box while nothing is typed: the notes close, as they opened, by a press. With words in
  // the field they stay (several boxes can have theirs open at once), and so does what you typed
  const form = useRef<HTMLFormElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  const empty = !v.trim()
  useEffect(() => {
    if (!empty) return
    const away = (e: PointerEvent) => {
      const box = form.current?.closest(BOX)
      if (box && e.target instanceof Node && !box.contains(e.target)) close.current?.()
    }
    document.addEventListener('pointerdown', away, true)
    return () => document.removeEventListener('pointerdown', away, true)
  }, [empty])
  if (!c) return null
  const failed = add.error ? `Not saved: ${add.error}` : (send.error ?? ask.error)
  const here = c.list.filter((x) => x.box === n.key),
    inside = notesAt(c.list, n.key) - here.length
  return (
    <>
      {(here.length > 0 || inside > 0) && (
        <ol className="xb-tf-turns" aria-label={`Notes on ${n.title}`}>
          {here.map((x) => (
            <li key={x.id} className="xb-tf-turn xb-boxnote" data-by={x.by}>
              <span className="xb-face" data-v={x.by === 'you' ? 'me' : 'agent'} aria-hidden>
                {x.by === 'you' ? 'Y' : 'A'}
              </span>
              <span>
                <b>{x.by === 'you' ? 'You' : 'Agent'}</b>
                {x.text} {x.held && <em>held</em>}
                {x.answer && (
                  <span className="xb-note-answer">
                    <b>{NOTE_WORD[x.answer.state] ?? x.answer.state}</b>
                    {x.answer.text}
                  </span>
                )}{' '}
                <ActBtn size="sm" variant="ghost" run={() => api(`${c.at}/${x.id}/drop`, {})}>
                  {x.held ? 'Take back' : 'Remove'}
                </ActBtn>
              </span>
            </li>
          ))}
          {inside > 0 && <li className="xb-note-none">{inside} more on the boxes inside it.</li>}
        </ol>
      )}
      <form
        ref={form}
        className="xb-note-write"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault()
          if (v.trim() && !add.pending) void add.run(v.trim())
        }}
      >
        <input
          value={v}
          onChange={(e) => setV(e.target.value)}
          className="field min-w-24 flex-1"
          ref={
            focus
              ? (el) => void (el && !el.dataset.met && ((el.dataset.met = '1'), el.focus({ preventScroll: true })))
              : undefined
          }
          onKeyDown={(e) => {
            // (Esc closes these notes, and nothing else: the box stays picked, the page stays open)
            if (e.key !== 'Escape' || !onClose) return
            e.stopPropagation()
            e.nativeEvent.stopImmediatePropagation()
            onClose()
          }}
          aria-label={`Your note on ${n.title}`}
          aria-busy={add.pending || undefined}
          placeholder="Add a note…"
        />
        {c.agent && c.held > 0 && (
          <Btn size="sm" variant="primary" act={send} why="none" className="shrink-0">
            Send {c.held}
          </Btn>
        )}
        {onClose && <IconButton size="sm" icon={X} label="Close (Esc)" onClick={onClose} />}
      </form>
      {/* what the agent can add, and why a press of any of these failed: a line that is always there, so a reason moves
          nothing and takes no room from the field */}
      <div className="xb-note-foot">
        {c.agent && (
          <Btn
            size="sm"
            variant="ghost"
            tip="The agent writes what to know about this part: a risk, an assumption, what is left to check"
            act={ask}
            why="none"
            className="shrink-0"
          >
            Ask the agent
          </Btn>
        )}
        {failed && (
          <Tip text={failed}>
            <span role="alert" className="xb-note-why">
              {failed}
            </span>
          </Tip>
        )}
      </div>
    </>
  )
}
/** A box's notes, as a pin on it (kit/Pin.tsx): the note icon, with how many when there are some. Pressed, the notes
 *  open beside the box with the focus in "Note on this box…"; several boxes' notes stay open at once, Esc closes one. */
function NotePin({ n, inCard }: { n: WNode; inCard?: boolean }) {
  const c = useContext(NotesCtx),
    o = useContext(NotesOpenCtx)
  if (!c) return null
  const count = notesAt(c.list, n.key)
  // (a card holds its notes in itself, mapLayout makes the room: the pin only opens and closes them)
  if (inCard && o) {
    const on = o.open.has(n.key)
    return (
      <span className="xb-pin" data-kept={count ? '' : undefined}>
        <Button
          variant="ghost"
          size="sm"
          icon={StickyNote}
          label={count ? `${count} note${count === 1 ? '' : 's'} on ${n.title}` : `Add a note on ${n.title}`}
          aria-expanded={on}
          data-pin={on ? 'open' : count ? 'kept' : ''}
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            o.set(n.key, !on)
          }}
        >
          {count || undefined}
        </Button>
      </span>
    )
  }
  return (
    <span className="xb-pin" data-kept={count ? '' : undefined}>
      <Pin
        icon={StickyNote}
        label={count ? `${count} note${count === 1 ? '' : 's'} on ${n.title}` : `Add a note on ${n.title}`}
        name={`Notes on ${n.title}`}
        count={count || undefined}
        open={o ? o.open.has(n.key) : undefined}
        onOpen={o ? (on) => o.set(n.key, on) : undefined}
        by={BOX}
        close={!o}
      >
        <BoxNotes n={n} onClose={o ? () => o.set(n.key, false) : undefined} />
      </Pin>
    </span>
  )
}
function ThreadFocus({ n, state }: { n: WNode; state: string }) {
  const t = useContext(TurnsCtx)
  const later = (n.log ?? []).filter((u) => u.kind !== 'asked')
  const name = n.who?.login ?? 'Reviewer'
  // (read whole: the brief above the turns is the summary, so a turn is never cut here)
  const said = n.full ?? n.said ?? n.title,
    need = needsOf(said, { draft: n.draft })
  const wrong = wrongOf(said, { gist: n.title, need: need?.from === 'reviewer' ? need.text : undefined }) || n.title,
    asks = /\?/.test(said) && !need
  const mine = n.turns?.turns ?? [],
    c = n.turns?.concluded
  const turnRow = (m: (typeof mine)[number]) => (
    <li key={m.id} className="xb-tf-turn">
      <span className="xb-face" data-v="me" aria-hidden>
        Y
      </span>
      <span>
        <b>You</b>
        {m.text}{' '}
        {m.held && (
          <>
            <em>held</em>{' '}
            {t && n.thread && (
              <ActBtn size="sm" variant="ghost" run={() => api(`${t.at}/${n.thread}/turns/${m.id}/drop`, {})}>
                Take back
              </ActBtn>
            )}
          </>
        )}
      </span>
    </li>
  )
  return (
    <>
      <p className="xb-tf-head">
        <span className="xb-tf-state" data-state={n.state}>
          {state}
        </span>
        {n.sub && <span>{n.sub}</span>}
      </p>
      <dl className="xb-tf-brief">
        <dt>{asks ? 'Asks' : 'Wrong'}</dt>
        <dd>{wrong}</dd>
        {need && need.text !== wrong && (
          <>
            <dt>Needs</dt>
            <dd>{need.text}</dd>
          </>
        )}
      </dl>
      <ol className="xb-tf-turns" aria-label="Turns">
        <li className="xb-tf-turn">
          {n.who && <Face who={n.who} />}
          <span>
            <b>{name}</b>
            <TurnWords gist={n.gist} text={said} />
          </span>
        </li>
        {later.map((u, i) => (
          <li key={i} className="xb-tf-turn">
            {u.kind === 'reviewer' ? (
              n.who && <Face who={n.who} />
            ) : (
              <span className="xb-face" data-v="me" aria-hidden>
                Y
              </span>
            )}
            <span>
              <b>{u.kind === 'reviewer' ? (u.by ?? name) : 'You'}</b>
              {u.kind === 'drafted' && n.draft ? (
                `Reply drafted: ${n.draft}`
              ) : (
                <TurnWords gist={u.gist} text={u.said ?? UPDATE_WORD[u.kind]} />
              )}
            </span>
          </li>
        ))}
        {/* in the order they were said: your turns the agent answered, its conclusion, then what you said since */}
        {mine.filter((m) => !c || m.at <= c.at).map(turnRow)}
        {/* what the agent concluded: its word, never set on the page; made before a turn of yours, it says so */}
        {c && (
          <li className="xb-tf-turn" data-agent="">
            <span className="xb-face" data-v="agent" aria-hidden>
              A
            </span>
            <span>
              <b>Agent</b>
              {CONCLUDED[c.state] ?? c.state}
              {c.summary ? `: ${c.summary}` : ''}
              {c.follows ? ` (follows from thread ${c.follows})` : ''} {c.stale && <em>before your turn</em>}
            </span>
          </li>
        )}
        {mine.filter((m) => c && m.at > c.at).map(turnRow)}
      </ol>
      <MyTurn thread={n.thread} />
    </>
  )
}
const Face = ({ who, mark }: { who: { login: string; avatar?: string }; mark?: string }) => (
  <span className="xb-face" data-v={mark} aria-hidden>
    {who.avatar ? <img src={who.avatar} alt="" /> : who.login.slice(0, 1).toUpperCase()}
  </span>
)
const TERM_ICON: Record<TermKind, LucideIcon> = {
  work: MapIcon,
  problem: CircleAlert,
  actor: UserRound,
  context: Boxes,
  entity: Box,
  rule: Scale,
  step: Footprints,
  event: Zap,
  check: CircleCheck,
  file: FileCode,
  outcome: Flag,
  way: Split,
  pr: GitPullRequest,
  missing: SquareDashed,
}
function iconOf(n: WNode, open: boolean): LucideIcon {
  if (n.term) return n.term.kind === 'check' && n.tone === 'fail' ? CircleX : TERM_ICON[n.term.kind]
  if (n.kind === 'component')
    return n.key === 'change'
      ? GitPullRequest
      : n.key === 'ticket'
        ? SquareKanban
        : n.key === 'checks'
          ? n.tone === 'fail'
            ? CircleX
            : CircleCheck
          : n.key === 'review'
            ? MessagesSquare
            : n.key === 'agent'
              ? Bot
              : Target
  if (n.kind === 'folder') return open ? FolderOpen : Folder
  if (n.kind === 'file') return FileCode
  if (n.kind === 'check') return n.tone === 'fail' ? CircleX : CircleCheck
  if (n.kind === 'thread') return n.state ? STATE_ICON[n.state] : MessageSquare
  if (n.upd) return UPD_ICON[n.upd]
  if (n.kind === 'question') return n.key.includes('understanding') ? Compass : MessageCircleQuestion
  if (n.kind === 'drawn') return n.keep ? Square : SquareDashed
  if (n.kind === 'visual') return ImageIcon
  return n.parent === 'ticket' ? GitPullRequest : Square
}

const readLocal = (s: string): Local => {
  try {
    const v = JSON.parse(localStorage.getItem(`board:${s}`) ?? '')
    return { kept: v.kept ?? [], removed: v.removed ?? [] }
  } catch {
    return { kept: [], removed: [] }
  }
}

type Pick = { at: 'node'; key: string; q: Question } | { at: 'talk'; key: string }
type Hand = { focus?: string | null; open: Set<string>; closed: Set<string> } // yours: a null focus is "fit all"

// a past run's tour, by the address (tourPlayer.ts replayOf)
const REPLAY = 'replay:'
// how long a page takes to slide in (--dur-slow): the pointer waits for it
const SLIDE_MS = 280
const isReplay = (key: string) => key.startsWith(REPLAY)

export function Board({
  nodes,
  known,
  feed,
  working,
  since: runSince,
  subject,
  onAbout,
  onGo,
  onAddress,
  onCompose,
  rest,
  restKey,
  map,
  looking = true,
  loading = false,
  updating,
  pager,
  domain,
}: {
  pager: Pager // the page on screen: the map, the domain, a picture (useBoardPage.ts)
  domain?: ReactNode // the work in the words of the business: a page of its own beside the map
  updating?: { words: string; tip?: string } // what the Board shows is being written again right now (the page says): said in its head, never silent
  loading?: boolean // the page's reads have not all landed: the board's frame stands, no box is drawn (and none moves when they do)
  looking?: boolean // this Board is the pane on screen (the page says): only then may the agent's changes be played at you
  map?: { lens: Lens; setLens: (l: Lens) => void } // the nodes are a map of terms (mindmap.ts): its layout, its way back, its lens
  rest?: ReactNode // the map's lane when nothing is picked: the Next panel (Next.tsx); Esc and Close come back to it
  restKey?: string // the box that stands for it on the map (the Outcome's "N ways forward"): a click shows it
  onCompose?: (text: string) => void // words put in the composer (focused, not sent): a thread's Accept / Push back
  onAddress?: (n: WNode) => void // a review concern: have the agent address it (the page sends it through its reply route)
  nodes: WNode[] // the components and their boxes (the page's facts)
  known?: Known // the explanation's facts, when there is one: a folder or file answers from them
  feed: Activity[] // the conversation (your words included the moment you send them)
  working: boolean // the agent is at work now: a question without a reply yet is being thought about
  since?: string // when the run at work started (the pointer's clock, the same as the header's)
  subject: string // the item: what you keep and take off is remembered per item
  onAbout?: (name?: string) => void // the box you are on, for the box's "Ask about …"
  onGo?: (chapter?: string) => void // to the Activity, at that chapter
}) {
  const root = useRef<HTMLDivElement>(null)
  const [area, setArea] = useState({ w: 0, h: 0 })
  // the Details pane's lower half, when that pane shows: the thread you are on is read there and no card opens
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const [nextSlot, setNextSlot] = useState<HTMLElement | null>(null) // (its middle part: the lane, off the map)
  useLayoutEffect(() => {
    const el = document.querySelector<HTMLElement>('[data-thread-slot]')
    setSlot(el && el.parentElement && getComputedStyle(el.parentElement).display !== 'none' ? el : null)
    const shown = !!(el && el.parentElement && getComputedStyle(el.parentElement).display !== 'none')
    setNextSlot(shown ? document.querySelector<HTMLElement>('[data-next-slot]') : null)
  }, [area.w, area.h])
  // where the field's left edge is on the page, read with its size: when the field itself was moved (the pane took or
  // gave back the list's room) the boxes are laid out anew where they stand, not slid from places measured off the old edge
  const edge = useRef(0),
    edgeWas = useRef(0)
  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    const read = () => {
      edge.current = Math.round(el.getBoundingClientRect().left)
      setArea((a) =>
        a.w === el.clientWidth && a.h === el.clientHeight ? a : { w: el.clientWidth, h: el.clientHeight },
      )
    }
    read()
    const o = new ResizeObserver(read)
    o.observe(el)
    return () => o.disconnect()
  }, [])
  const docked = area.w > 0 && (area.w < DOCK || !!map) // (the map takes the whole width; its answer sits under it)
  const lane = docked ? 0 : area.w >= 980 ? 360 : 300
  // (a board that is not the map is a column of boxes: no wider than a row reads, the agent's box right beside it)
  const boardH = area.h,
    fieldW = map ? area.w - lane : Math.min(area.w - lane, BOARD_MAX)

  // --- the board after every exchange: its own facts, then what each exchange drew, then yours ----------------------------
  const base = useMemo(() => treeOf(nodes), [nodes])
  const talks = useMemo(() => exchangesOf(feed), [feed])
  const [local, setLocal] = useState(() => readLocal(subject))
  useEffect(() => setLocal(readLocal(subject)), [subject])
  const saveLocal = (l: Local) => {
    setLocal(l)
    try {
      localStorage.setItem(`board:${subject}`, JSON.stringify(l))
    } catch {
      /* full: kept for this visit */
    }
  }
  // (on the map, every key an op names resolves by its longest existing prefix: old runs' ops and pins keep their place)
  const events = useMemo<BoardEvent[]>(() => {
    const keys = new Set(base.nodes.keys()),
      to = (k: string) => (map ? (resolveKey(k, keys) ?? k) : k)
    return talks.map((x) => ({
      key: x.key,
      ...(x.visuals && { visuals: x.visuals }),
      ops: [...(x.ops ?? []), ...autoOps(x, base)].map(
        (o) =>
          ({
            ...o,
            ...('at' in o && o.at && { at: to(o.at) }),
            ...('from' in o && o.from && { from: to(o.from) }),
            ...('to' in o && o.to && { to: to(o.to) }),
            ...('in' in o && typeof o.in === 'string' && { in: to(o.in) }),
          }) as typeof o,
      ),
    }))
  }, [talks, base, !!map]) // eslint-disable-line react-hooks/exhaustive-deps
  // a reply arrives: the pointer says so first (a beat, the board as it was), then it moves and draws, each drawn thing in
  // turn, and says "Drawing" until the last one has appeared
  const lastTalk = talks.at(-1)
  const sig = lastTalk ? `${subject}|${lastTalk.key}|${lastTalk.reply ? 1 : 0}|${lastTalk.ops?.length ?? 0}` : subject
  // held in the render itself (no frame of the new layout before the beat): the board as it was until the beat ends
  const [shownSig, setShownSig] = useState(sig)
  // (what a page that was still loading read in is not an answer that has just come: nothing is played for it)
  const wasLoading = useRef(loading)
  useLayoutEffect(() => {
    wasLoading.current = loading
  })
  // (nor is what the page reads in during its first seconds on this piece of work: a cached feed, then the fresh one)
  const openedAt = useRef({ subject, t: Date.now() })
  if (openedAt.current.subject !== subject) openedAt.current = { subject, t: Date.now() }
  const arriving =
    !loading &&
    !wasLoading.current &&
    Date.now() - openedAt.current.t > SETTLE_MS &&
    sig !== shownSig &&
    !!lastTalk?.reply &&
    shownSig.startsWith(`${subject}|`)
  const held = useRef(events)
  if (!arriving) held.current = events
  // the agent's changes played one after another (choreo.ts): `base` is the board as it was, `ch` the sequence being played or just played
  const baseEvents = useRef(events)
  const [ch, setCh] = useState<{ plan: Plan; sig: string; frame: Frame; ops: number } | undefined>()
  const playing = !!ch && !ch.frame.done
  const used = useMemo(() => {
    if (!ch || ch.sig !== sig || (ch.frame.done && !arriving)) return arriving ? held.current : events
    const last = events.at(-1)
    if (!last) return events
    const part = { key: last.key, ops: last.ops.slice(0, ch.frame.applied) }
    const base = baseEvents.current
    return base.some((e) => e.key === last.key) ? base.map((e) => (e.key === last.key ? part : e)) : [...base, part]
  }, [ch, arriving, events, sig]) // eslint-disable-line react-hooks/exhaustive-deps
  const [drawing, setDrawing] = useState(false)
  const drawEnd = useRef<ReturnType<typeof setTimeout>>(undefined)
  const chT = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [trailOn, setTrailOn] = useState(false)
  const trailEnd = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(
    () => () => {
      clearTimeout(drawEnd.current)
      clearTimeout(chT.current)
      clearTimeout(trailEnd.current)
    },
    [],
  )
  // whether you are looking at this board, and since when (the follow rule: choreo.ts follows)
  const lookingSince = useRef<number | undefined>(looking ? Date.now() : undefined)
  const followUntil = useRef(0)
  useEffect(() => {
    const on = () => {
      const l = looking && document.visibilityState === 'visible'
      if (!l) lookingSince.current = undefined
      else lookingSince.current ??= Date.now()
    }
    on()
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [looking])
  const play = (plan: Plan, forSig: string, ops: number) => {
    clearTimeout(chT.current)
    clearTimeout(trailEnd.current)
    const t0 = performance.now()
    setTrailOn(true)
    const step = () => {
      const t = performance.now() - t0,
        frame = frameAt(plan, t)
      setCh({ plan, sig: forSig, frame, ops })
      if (frame.done) return end(forSig)
      const nx = nextAt(plan, t)
      chT.current = setTimeout(step, Math.max(16, (nx ?? plan.total) - t))
    }
    step()
  }
  const replay = () => {
    if (ch) play(ch.plan, ch.sig, ch.ops)
  }
  const end = (forSig: string) => {
    clearTimeout(chT.current)
    followUntil.current = Date.now() + FOLLOW_MS
    setShownSig(forSig)
    setDrawing(false)
    const hit = touchedBy(exChipsNow.current.get(lastTalk?.key ?? '') ?? [])
    if (hit.length) {
      setPulse(hit)
      clearTimeout(pulseEnd.current)
      pulseEnd.current = setTimeout(() => setPulse([]), 1800)
    }
    clearTimeout(trailEnd.current)
    trailEnd.current = setTimeout(() => setTrailOn(false), 6000)
  }
  // any key or click while it plays: to the end at once
  useEffect(() => {
    if (!playing) return
    const skip = () => {
      if (!ch) return
      setCh({ ...ch, frame: endOf(ch.plan) })
      end(ch.sig)
    }
    addEventListener('keydown', skip, true)
    addEventListener('pointerdown', skip, true)
    return () => {
      removeEventListener('keydown', skip, true)
      removeEventListener('pointerdown', skip, true)
    }
  }, [playing, ch]) // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (!arriving) {
      setShownSig(sig)
      return
    }
    const ops = events.at(-1)?.ops ?? []
    const mine = lastTalk?.kind === 'you' ? Date.parse(lastTalk.at) : undefined
    const go =
      ops.length > 0 &&
      follows({
        now: Date.now(),
        looking: looking && focusedHere(subject) && document.visibilityState === 'visible',
        askedAt: mine,
        lookingSince: lookingSince.current,
        following: Date.now() < followUntil.current,
      })
    setDrawing(true)
    clearTimeout(drawEnd.current)
    if (go) {
      // (the sequence's own end says "done": the pointer says Drawing until then)
      baseEvents.current = held.current
      const title = (k: string) => (tree.nodes.get(k) ?? base.nodes.get(k))?.title
      const plan = planOf(movesOf(ops, title), {
        reduced: calm(),
        dist: (a, b) => {
          const x = a ? laidNow.current?.rectOf(a) : undefined,
            y = b ? laidNow.current?.rectOf(b) : undefined
          return x && y ? Math.hypot(y.x - x.x, y.y - x.y) : undefined
        },
      })
      const t = setTimeout(() => play(plan, sig, ops.length), BEAT_MS)
      return () => clearTimeout(t)
    }
    drawEnd.current = setTimeout(() => setDrawing(false), drawingMs(events.at(-1)?.ops.length ?? 0))
    const t = setTimeout(() => {
      setShownSig(sig)
      const hit = touchedBy(exChipsNow.current.get(lastTalk?.key ?? '') ?? [])
      if (hit.length) {
        setPulse(hit)
        clearTimeout(pulseEnd.current)
        pulseEnd.current = setTimeout(() => setPulse([]), 1800)
      }
      // not looking: nothing moved for you; the dock offers the way there, quietly
      // (and only for an answer that has just come: not for what a page that was still loading read in)
      const said = feed.findLast((a) => a.board?.length)?.at
      if (ops.length > 0 && !looking && said && Date.now() - Date.parse(said) < 60_000) offerBoard(subject)
    }, BEAT_MS)
    return () => clearTimeout(t)
  }, [sig]) // eslint-disable-line react-hooks/exhaustive-deps
  const folded = useMemo(() => foldBoard(base, used, local), [base, used, local])
  const tree = useMemo(() => treeOf([...nodes, ...folded.drawn]), [nodes, folded.drawn])
  // the pages: the map, the domain, then each picture (shown alone and large, never as a box of the map)
  const pictures = useMemo(() => [...tree.nodes.values()].filter((n) => n.kind === 'visual'), [tree])
  const pages = useMemo(
    () => pagesOf({ map: map ? 'Map' : 'Board', domain: !!domain, pictures }),
    [!!map, !!domain, pictures],
  )
  const page = pageAt(pager.at, pages).id
  const pageNow = useRef(page)
  pageNow.current = page
  const turnTo = (id: string) => {
    if (pageAt(id, pages).id !== pageNow.current) pager.go(id)
  }
  // the page a box is read on: its own for a picture, the domain's for one of its cards, else the map
  const pageOf = (k?: string) =>
    k && tree.nodes.get(k)?.kind === 'visual' ? k : k === DOMAIN || k?.startsWith(`${DOMAIN}/`) ? DOMAIN : MAP
  useLayoutEffect(() => {
    pager.turner.current = (by) => {
      const to = pageBeside(pageNow.current, by, pages)
      if (to) pager.go(to.id)
      return !!to
    }
    return () => {
      pager.turner.current = undefined
    }
  })
  const onMap = page === MAP
  // (what the boxes of the map are laid out from: the pictures left out)
  const mapTree = useMemo(
    () => (map || !pictures.length ? tree : treeOf([...tree.nodes.values()].filter((n) => n.kind !== 'visual'))),
    [tree, !!map, pictures],
  )
  // every box's address (shared/boardAddress.ts): its id and place, the same for the server, the DOM and the tour
  const addrs = useMemo(
    () => addressesOf([...tree.nodes.values()].map((n) => ({ key: n.key, parent: n.parent, title: n.title }))),
    [tree],
  )
  const addrOf = useMemo(() => new Map<string, Address>(addrs.map((a) => [a.key, a])), [addrs])
  useEffect(() => {
    drawnKeys.set(subject, [...tree.nodes.keys()])
    drawnNodes.set(
      subject,
      addrs.map((a) => ({ k: a.key, t: a.title })),
    )
  }, [subject, tree, addrs])
  // what each agent message changed on the board, as chips (chat.ts): its own drawing, else what its words name
  const exChips = useMemo(() => {
    const keys = new Set(tree.nodes.keys()),
      title = (k: string) => tree.nodes.get(map ? (resolveKey(k, keys) ?? k) : k)?.title
    return new Map(
      talks
        .filter((x) => x.reply)
        .map((x) => [x.key, chipsOfExchange(x, x.ops?.length ? [] : autoOps(x, base), title)]),
    )
  }, [talks, tree, base, !!map]) // eslint-disable-line react-hooks/exhaustive-deps
  const exChipsNow = useRef(exChips)
  exChipsNow.current = exChips
  useEffect(() => {
    // (keyed by when the exchange began: the page's feed and the Board's are two arrays, their indexes differ)
    chipStore.set(subject, new Map([...exChips].map(([k, v]) => [talks.find((x) => x.key === k)?.at ?? k, v])))
    bus.dispatchEvent(new Event('chips'))
  }, [subject, exChips]) // eslint-disable-line react-hooks/exhaustive-deps
  // a change made live pulses its boxes once (a fill that fades), as its chip appears; a chip hovered or focused lights them
  const [pulse, setPulse] = useState<string[]>([])
  const [touch, setTouch] = useState<string[]>()
  const pulseEnd = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(pulseEnd.current), [])
  useEffect(() => {
    const on = (e: Event) => setTouch((e as CustomEvent<string[] | undefined>).detail)
    bus.addEventListener('touch', on)
    return () => bus.removeEventListener('touch', on)
  }, [])

  // --- where you are: the exchange shown (the newest, until you pick another), or a box you clicked; your own opening
  const last = talks.at(-1)
  // (on the map an old exchange is not shown at rest: its lane is for what comes next; a fresh one, under two minutes old, is)
  const fresh = (x?: Exchange) => !!x && (!map || Date.now() - Date.parse(x.at) < 120_000)
  const notesCtx = useContext(NotesCtx)
  const notesKept = !!notesCtx
  const [noteKeys, setNoteKeys] = useState<ReadonlySet<string>>(() => new Set())
  const notesOpen = useMemo(
    () => ({
      open: noteKeys,
      set: (k: string, on: boolean) =>
        setNoteKeys((was) => {
          if (was.has(k) === on) return was
          const next = new Set(was)
          if (on) next.add(k)
          else next.delete(k)
          return next
        }),
    }),
    [noteKeys],
  )
  // (the room each open card's notes need in it: the layout makes it)
  const noteRoom = useMemo(
    () => new Map([...noteKeys].map((k) => [k, roomFor(notesCtx?.list ?? [], k)] as const)),
    [noteKeys, notesCtx?.list],
  )
  const [pick, setPick] = useState<Pick | undefined>(() =>
    last && fresh(last) && !(map && last.reply) ? { at: 'talk', key: last.key } : undefined,
  )
  // the answers already read when the page opened: only one that arrives after starts its tour by itself
  const seenReply = useRef(new Set(talks.filter((x) => x.reply).map((x) => x.key)))
  const replayed = useRef<string>(undefined) // the last thing said when a past run's tour began
  const startRef = useRef<(x: Omit<Exchange, 'n' | 'at' | 'index'>) => void>(() => {})
  const [hand, setHand] = useState<Hand>({ open: new Set(), closed: new Set() })
  const [cur, setCur] = useState<string>()
  const was0 = useRef(subject)
  useEffect(() => {
    if (was0.current !== subject) {
      was0.current = subject
      setHand({ open: new Set(), closed: new Set() })
      setCur(undefined)
    }
    // (a tour ends when another exchange comes; one that is showing its own exchange stays through the effect's other triggers)
    // (a tour of a run that ended, walked again, ends the same way: when something new is said)
    if (was0.current === subject && map)
      setTour((t) =>
        t && (t.key === last?.key || (isReplay(t.key) && replayed.current === last?.key)) ? t : undefined,
      )
    if (!last || (map && !fresh(last))) {
      // (the thread a link opened the page on stays picked: nothing was said that takes its place)
      setPick((p) => (p?.at === 'node' && p.key === `thread:${param('thread')}` ? p : undefined))
      return
    }
    // on the map an answer is a tour (tour.ts): it starts by itself when it arrives, whole; while it is written, Working
    if (map && last.reply) {
      // (whole: not while the run still writes, nor on a lane's placeholder)
      // (an answer that changed the board waits for its changes to be played first: one thing moves at a time)
      const drew = (last.ops?.length ?? 0) > 0 && (playing || arriving)
      if (
        !drew &&
        focusedHere(subject) &&
        !seenReply.current.has(last.key) &&
        !working &&
        !/^\s*(answering|thinking)…?\s*$/i.test(last.reply)
      ) {
        seenReply.current.add(last.key)
        startRef.current(last)
      }
      return
    }
    setPick({ at: 'talk', key: last.key }) // a new question, or its reply: the agent turns to it, and your zoom gives way
    setHand((h) => ({ ...h, focus: undefined }))
  }, [subject, last?.key, last?.reply, last?.ops?.length, working, playing, arriving]) // eslint-disable-line react-hooks/exhaustive-deps
  const talk = pick?.at === 'talk' ? talks.find((x) => x.key === pick.key) : undefined
  const step = talk ? folded.steps.find((s) => s.key === talk.key) : undefined
  // --- the answer as a tour: at most four steps, each a place and a short text the pointer carries there --------------------
  const [tour, setTour] = useState<{
    key: string
    i: number
    steps: MapStep[]
    ask: string
    chapter?: string
    mode: Mode // playing on by itself, paused under your hand, or done (the replay shows): tourPlayer.ts playOn
  }>()
  const places = useMemo<Place[]>(
    () =>
      [...tree.nodes.values()].map((n) => {
        const m = /L(\d+)(?:–(\d+))?/.exec(n.sub ?? '')
        return {
          key: n.key,
          name: n.title,
          files: n.paths ?? n.term?.proof?.map((x) => x.file),
          thread: n.kind === 'thread',
          ...(m && (m[2] ? { start: +m[1], line: +m[2] } : { line: +m[1] })),
        }
      }),
    [tree],
  )
  const startTour = (x: Omit<Exchange, 'n' | 'at' | 'index'>) => {
    if (!x.reply || !map) return
    const keys = new Set(tree.nodes.keys()),
      top = tree.roots[0]
    // the agent's own tour (a board-2 server) as it is, each place the nearest box there is; an old answer that only drew
    // (its ops) one step at what it drew on; else the tour is derived from the words (tour.ts)
    const drawnAt = x.ops
      ?.map((o) => ('at' in o ? o.at : 'in' in o ? o.in : 'from' in o ? o.from : undefined))
      .find((k) => k && resolveKey(k, keys))
    // (a box drawn only under the other lens keeps its key and its lens: the pointer switches the lens, then goes on)
    const there = (k: string): { at: string } | undefined => {
      const l = lensOf(k)
      if (keys.has(k) || (map && l && l !== map.lens)) return { at: k }
      const at = resolveKey(k, keys)
      return at ? { at } : undefined
    }
    const steps: MapStep[] = x.tour?.length
      ? x.tour
          .flatMap((s) => {
            // (a step names a node by its address, or as an older tour did by its key; one that names none is not shown)
            const k = stepTarget(s, addrs, tree),
              a =
                (typeof k === 'string' && typeof s.say === 'string' ? there(k) : undefined) ??
                // (the map has changed since a run that ended showed it: what was said there is said over the whole)
                (isReplay(x.key) && typeof s.say === 'string' ? { at: top } : undefined)
            return a ? [{ ...s, ...a }] : []
          })
          .slice(0, TOUR_CAP)
      : drawnAt
        ? [{ at: resolveKey(drawnAt, keys)!, say: x.reply }]
        : tourFrom(x.reply, places, top, x.kind === 'you' ? depthOf(x.ask) : MAX_TOUR).map((s) => ({
            ...s,
            at: resolveKey(s.at, keys) ?? top,
          }))
    if (!steps.length) return
    setTour({ key: x.key, i: 0, steps, ask: x.ask, chapter: x.chapter, mode: 'playing' })
    setPick(undefined)
  }
  startRef.current = startTour
  // a tour a run that ended showed, asked for from its page (Agents, Earlier): it plays here once the map stands
  const [pastTour, setPastTour] = useState(() => (map ? replayOf(param('replay')) : undefined))
  useEffect(() => {
    if (!pastTour || !looking || loading || !tree.roots.length) return
    let gone = false
    const done = () => {
      setPastTour(undefined)
      setParam('replay')
    }
    api(`/runs/${encodeURIComponent(pastTour.run)}`).then(
      (r: RunRecord) => {
        if (gone) return
        const s = r.showed?.[pastTour.n]
        done()
        if (s?.kind !== 'tour') return
        replayed.current = last?.key
        startRef.current({
          key: `${REPLAY}${pastTour.run}~${pastTour.n}`,
          ask: s.title,
          reply: s.title,
          kind: 'you',
          tour: s.steps,
        })
      },
      () => !gone && done(),
    )
    return () => {
      gone = true
    }
  }, [pastTour, looking, loading, !tree.roots.length])
  const stepOn = tour?.steps[tour.i]
  // its keys: → ← (l h) to move, Home End, Esc to leave; while the board has the focus or the pointer, and nothing is being
  // written in the composer (WorkLayout leaves these keys to the tour then)
  useEffect(() => {
    if (!tour) return
    const on = (e: globalThis.KeyboardEvent) => {
      const st = root.current?.parentElement,
        t = e.target as HTMLElement | null
      if (!st || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
      // (whenever a tour shows, even with the focus still in the composer after asking: an empty field has no caret to
      // move; one with text keeps its keys, and a letter there is always the text's. The focus stays where it is.)
      const field =
        t && (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.tagName === 'SELECT')
      if (field && (e.key.length === 1 || t.isContentEditable || (t as HTMLInputElement).value !== '')) return
      if (!field && t?.closest?.('[role=menu], [role=listbox], [role=tablist], [role=dialog], dialog')) return
      const ev: PlayEvent | undefined =
        e.key === 'ArrowRight' || e.key === 'l'
          ? { do: 'next' }
          : e.key === 'ArrowLeft' || e.key === 'h'
            ? { do: 'prev' }
            : e.key === 'Home'
              ? { do: 'first' }
              : e.key === 'End'
                ? { do: 'last' }
                : e.key === ' ' && !field
                  ? { do: 'toggle' }
                  : undefined
      if (e.key === 'Escape') setTour(undefined)
      else if (ev) act(ev)
      else {
        // (any other key while it plays pauses it: never a step lost under your hand; the key itself does what it does)
        if (!field && !['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(e.key)) act({ do: 'input' })
        return
      }
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    // (a click anywhere but on the tour's own controls pauses it the same way)
    const down = (e: PointerEvent) => {
      if (!(e.target as HTMLElement | null)?.closest?.('.xb-tourline, .xb-say')) act({ do: 'input' })
    }
    window.addEventListener('keydown', on, true)
    window.addEventListener('pointerdown', down, true)
    return () => {
      window.removeEventListener('keydown', on, true)
      window.removeEventListener('pointerdown', down, true)
    }
  }, [!!tour]) // eslint-disable-line react-hooks/exhaustive-deps
  // the step written out as the agent does, word by word, fast (wordMs); a step already read shows at once
  const [shown, setShown] = useState(0)
  const seen = useRef<{ key?: string; at: Set<number> }>({ at: new Set() })
  // --- a step change is the agent using the map (beatsOf): it travels to a box, clicks it (a press and a ring), the box
  // opens or the section closes (the board's FLIP), and on, until the step's box shows; then it rests there and talks.
  // A key pressed during a change ends it at once (its end state) and starts the next: never queued, never out of step.
  const [tv, setTv] = useState<{
    open: string[]
    at: string
    focus?: string
    click?: string
    busy?: boolean
    ms?: number
  }>()
  const tvNow = useRef(tv)
  tvNow.current = tv
  const keySet = useMemo(() => new Set(tree.nodes.keys()), [tree])
  // (a step's box as the map has it now: its nearest existing ancestor when the key is not drawn, so the agent lights that)
  const stepAt = (st: MapStep) => (keySet.has(st.at) ? st.at : (resolveKey(st.at, keySet) ?? tree.roots[0]))
  const [lensR, setLensR] = useState<{ x: number; y: number; w: number; h: number }>()
  // (the step's box may already say all of itself as a card on this board: then the tour stops at the card, tourPlayer.ts wantInView)
  const wantOf = (st0: MapStep) =>
    wantInView(tree, { ...st0, at: stepAt(st0) }, !!rest, (open, focus) => {
      const l = layoutMap(
        tree,
        { focus, open: new Set(open), closed: new Set() },
        { w: fieldW, h: boardH },
        { roomy: true },
      )
      return (k) => {
        const tm = tree.nodes.get(k)?.term,
          b = tm && tileOf(tm)
        return !!b && !b.steps && !b.flow && !b.more && !!l.items.find((i) => i.node === k)?.tile?.whole
      }
    })
  const [turned, setTurned] = useState(0)
  const laidNow = useRef<{ rectOf: (k: string) => { x: number; y: number } | undefined }>(undefined)
  useEffect(() => {
    if (!map || !tour) {
      if (tvNow.current) setTv(undefined)
      return
    }
    const st = tour.steps[tour.i]
    if (!st) return
    // a step under the other lens: the pointer goes to the lens switch, clicks it, and the step goes on under it (the box may
    // arrive a moment later: the Business lens is fetched; until then the nearest box there is is lit)
    const target = pageOf(stepAt(st))
    if (pageNow.current !== target) {
      // the step is on another page: the page turns first, then the pointer goes on in it
      turnTo(target)
      if (!calm()) {
        const was = tvNow.current ?? { open: [], at: tree.roots[0] }
        setTv({
          ...was,
          at: target === MAP ? (pageOf(was.at) === MAP ? was.at : tree.roots[0]) : stepAt(st),
          click: undefined,
          busy: true,
          ms: SLIDE_MS,
        })
        const t = setTimeout(() => setTurned((n) => n + 1), SLIDE_MS)
        return () => clearTimeout(t)
      }
    }
    if (target !== MAP) {
      setTv({ open: tvNow.current?.open ?? [], at: stepAt(st) })
      return
    }
    const need = lensOf(st.at)
    if (need && need !== map.lens && !tree.nodes.has(st.at)) {
      const sw = root.current,
        b = [...(sw?.querySelectorAll<HTMLElement>('.xb-maphead [data-tab]') ?? [])].find(
          (e) => e.textContent?.trim().toLowerCase() === need,
        ),
        a = sw?.getBoundingClientRect(),
        r = b?.getBoundingClientRect()
      if (calm() || !a || !r) {
        map.setLens(need)
        return
      }
      // (the switch is in the head, in the field's pixels: the pointer goes there in the map's own)
      const to = pan.pageToMap(r),
        was = tvNow.current ?? { open: [], at: tree.roots[0] },
        here = laidNow.current?.rectOf(was.at)
      setLensR(to)
      const ms = Math.max(340, travelMs(here ? Math.hypot(to.x - here.x, to.y - here.y) : 380))
      let t: ReturnType<typeof setTimeout> | undefined = undefined
      setTv({ ...was, at: LENS, busy: true, click: undefined, ms })
      t = setTimeout(() => {
        setTv((v) => ({ ...(v ?? was), click: LENS, busy: true }))
        t = setTimeout(() => {
          setTv((v) => ({
            ...(v ?? was),
            open: (v ?? was).open.filter((k) => lensOf(k) !== map.lens),
            click: undefined,
            busy: true,
          }))
          map.setLens(need)
        }, 180)
      }, ms)
      return () => clearTimeout(t)
    }
    const want = wantOf(st),
      from0 = tvNow.current ?? { open: [], at: tree.roots[0] }
    const from = { ...from0, open: from0.open.filter((k) => tree.nodes.has(k)) } // (what the other lens had open is not there to close)
    const beats: { click: string; open: string[]; out?: boolean }[] = beatsOf(
      from.open,
      want.open,
      (k) => tree.nodes.get(k)?.parent,
    )
    // (zoomed in: first a click on the zoomed part's title steps out, so the clicks that follow are on the whole map)
    if (from.focus && from.focus !== want.focus) beats.unshift({ click: from.focus, open: from.open, out: true })
    // no click without an effect: one that leaves the map as it was (open already, a leaf) is not made; the pointer arrives and the box lights
    const look = (open: readonly string[], focus?: string) =>
      layoutMap(tree, { focus, open: new Set(open), closed: new Set() }, { w: fieldW, h: boardH }, { roomy: true })
        .items.map(
          (i) =>
            `${i.id}:${i.type}:${i.open ? 1 : 0}:${Math.round(i.x)},${Math.round(i.y)},${Math.round(i.w)},${Math.round(i.h)}`,
        )
        .join('|')
    const shown = seenBeats(beats, from, look)
    beats.splice(0, beats.length, ...shown)
    if (calm() || (!beats.length && from.focus === want.focus)) {
      setTv(want)
      return
    }
    // about 3s at most for the whole change: the moves and waits shrink together when there are many clicks, but a move
    // is never shorter than a glide the eye can follow
    const squeeze = Math.min(1, 3000 / Math.max(1, beats.length * (560 + 180 + FLIP_MS)))
    let done = false,
      t: ReturnType<typeof setTimeout> | undefined,
      k = 0,
      at = from.at
    const later = (ms: number, f: () => void) => {
      t = setTimeout(f, ms)
    }
    const travel = (to: string) => {
      const a = laidNow.current?.rectOf(at),
        b = laidNow.current?.rectOf(to)
      at = to
      return a && b ? travelMs(Math.hypot(b.x - a.x, b.y - a.y)) : 380
    }
    const next = () => {
      if (k >= beats.length) {
        done = true
        setTv(want)
        return
      }
      const b = beats[k++],
        ms = Math.max(340, Math.round(travel(b.click) * squeeze))
      setTv((v) => ({ ...(v ?? from), at: b.click, busy: true, click: undefined, ms }))
      later(ms, () => {
        setTv((v) => ({ ...(v ?? from), click: b.click, busy: true })) // the click beat
        later(Math.round(180 * Math.max(0.7, squeeze)), () => {
          setTv((v) => ({
            ...(v ?? from),
            open: b.open,
            ...(b.out && { focus: undefined }),
            click: undefined,
            busy: true,
          }))
          later(Math.round(FLIP_MS * Math.max(0.8, squeeze)), next)
        })
      })
    }
    next()
    return () => {
      clearTimeout(t)
      if (!done) tvNow.current = want
    }
  }, [tour?.key, tour?.i, !!map, map?.lens, turned, !!tour && tree.nodes.has(tour.steps[tour.i]?.at ?? '')])
  // (you turned the page while it was paused: played on, it goes back to its step's page)
  useEffect(() => {
    if (tour?.mode === 'playing' && tour.steps[tour.i]) turnTo(pageOf(stepAt(tour.steps[tour.i])))
  }, [tour?.mode])
  // (usage, kept on this machine: a tour started, and whether its last step was reached)
  useEffect(() => {
    if (tour) logUse('tour:start')
  }, [tour?.key]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (tour && tour.steps.length > 1 && tour.i === tour.steps.length - 1) logUse('tour:end')
  }, [tour?.key, tour?.i]) // eslint-disable-line react-hooks/exhaustive-deps
  // (a step whose node is gone by the time its turn comes is passed over, in the direction going: never a pointer on nothing;
  // said once, quietly, to a screen reader)
  const lensNow = useRef({ tree, lens: map?.lens })
  lensNow.current = { tree, lens: map?.lens }
  const [skipNote, setSkipNote] = useState('')
  // every change of step or mode goes through the one state machine (tourPlayer.ts playOn)
  const act = (e: PlayEvent) =>
    setTour((t) => {
      if (!t) return t
      const p = playOn({ i: t.i, n: t.steps.length, mode: t.mode }, e)
      if (p.i === t.i) return p.mode === t.mode ? t : { ...t, mode: p.mode }
      const to = p.i,
        { tree: tr, lens } = lensNow.current
      if (!lens || stepKey(tr, t.steps[to].at, lens)) return { ...t, i: to, mode: p.mode }
      const dir = to >= t.i ? 1 : -1,
        ok = nextLive(t.steps, to, dir, tr, lens) ?? nextLive(t.steps, to, dir === 1 ? -1 : 1, tr, lens)
      queueMicrotask(() => setSkipNote('A step was skipped: its place is no longer on the board.'))
      return ok === undefined ? { ...t, mode: p.mode } : { ...t, i: ok, mode: p.mode }
    })
  const goStep = (i: number) => act({ do: 'go', i })
  const thinking =
    !!talk && !talk.reply && !talk.failed && talk === last && (working || Date.now() - Date.parse(talk.at) < THINK_MS)
  const lastItem = useMemo(() => feed.findLast((a) => a.kind !== 'event'), [feed])
  const since = working ? (runSince ?? feed.findLast((a) => a.kind === 'section')?.at) : undefined
  const ptr = pointerOf({ working, last: lastItem }, { thinking: thinking && !arriving, drawing: drawing || arriving })

  const chAt = playing ? ch!.frame.at : undefined // (the pointer goes where the sequence is: choreo.ts)
  const view: View = useMemo(() => {
    // a tour's step: the path to its place opened; deeper than the top, the map zooms to its part (the box and its
    // siblings fill the board); a thread card or a look out: the whole map, fitted
    // a tour: the map as the agent's clicks have left it (tv: the choreography below), the pointer where it is now
    if (map && tour && tv) return { focus: tv.focus, at: tv.at, open: new Set(tv.open), closed: new Set() }
    // (on the map: the term the exchange is about, opened inside its parent)
    const mapAuto =
      map && step?.focus && tree.nodes.has(step.focus) && tree.nodes.get(step.focus)!.parent ? step.focus : undefined
    const auto = map
      ? mapAuto && tree.nodes.get(mapAuto)!.parent !== tree.roots[0]
        ? tree.nodes.get(mapAuto)!.parent
        : undefined
      : step?.focus && tree.nodes.has(step.focus)
        ? rootOf(tree, step.focus)
        : undefined
    const focus0 = hand.focus === null ? undefined : (hand.focus ?? auto),
      focus = focus0 && tree.nodes.get(focus0)?.kind === 'visual' ? undefined : focus0 // (a picture is a page of its own)
    const at = chAt && tree.nodes.has(chAt) ? chAt : pick?.at === 'node' ? pick.key : step?.at
    return {
      focus,
      at: at && tree.nodes.has(at) ? at : undefined,
      open: new Set(
        [...(step?.open ?? []), ...(map && hand.focus === undefined && mapAuto ? [mapAuto] : []), ...hand.open].filter(
          (k) => !hand.closed.has(k),
        ),
      ),
      closed: new Set([...(step?.closed ?? []).filter((k) => !hand.open.has(k)), ...hand.closed]),
    }
  }, [step, hand, pick, tree, !!map, tour ? tv : undefined, chAt]) // eslint-disable-line react-hooks/exhaustive-deps
  const laid = useMemo(
    () =>
      map
        ? layoutMap(
            tree,
            view,
            { w: fieldW, h: boardH },
            {
              roomy: true,
              flat: !!slot,
              caption: tour ? 116 : 0,
              notes: noteRoom,
            },
          )
        : layoutBoard(mapTree, folded.notes, view, { w: fieldW, h: boardH }),
    [tree, mapTree, folded.notes, view, fieldW, boardH, !!map, !!rest, !!slot, noteRoom],
  )
  laidNow.current = laid
  // a picture's page: its card alone, as large as the field lets it be (under the map's head and a tour's caption)
  const pictureAt = (key: string): Placed => {
    const top = map ? MAP_HEAD + (tour ? 116 : 0) : 0
    return focusedVisual(key, Math.max(0, fieldW - 2 * PAD), Math.max(0, boardH - 2 * PAD - top), top)
  }
  // what is laid out on the page on screen: what the pointer and its words are placed among
  const shownLaid = useMemo<typeof laid>(() => {
    if (onMap) return laid
    if (page === DOMAIN) return { items: [], rectOf: () => undefined, wires: [] }
    const p = pictureAt(page)
    return { items: [p], rectOf: (k) => (k === page ? p : undefined), zoom: page, wires: [] }
  }, [laid, page, fieldW, boardH, !!tour, !!map])
  // a review concern you are on or over: a link to the box of the change it is about (the nearest one drawn)
  const [over, setOver] = useState<string>()
  // (only a concern hovered changes the links: hovering any other box re-routes nothing)
  const overThread = over && tree.nodes.get(over)?.kind === 'thread' ? over : undefined
  const concernLinks = useMemo(
    () =>
      [...new Set([view.at, overThread])].flatMap((k) => {
        const n = k ? tree.nodes.get(k) : undefined
        if (n?.kind !== 'thread' || !n.pointsAt) return []
        let to: string | undefined = n.pointsAt
        while (to && !laid.rectOf(to)) to = tree.nodes.get(to)?.parent
        return to ? [{ id: `about:${n.key}`, from: n.key, to, label: n.lines, keep: true, touched: 0 }] : []
      }),
    [view.at, overThread, tree, laid],
  )
  // (preview, ?cards=board) a review card picked: the box it critiques, and everything else steps back
  // ?thread=<id>: the page opens on that review thread (a link to it, a screen of the checks), once its card is there
  const linked = useRef(false)
  useEffect(() => {
    const k = map && !linked.current && param('thread') ? `thread:${param('thread')}` : undefined
    if (!k || !tree.nodes.has(k)) return
    linked.current = true
    setCur(k)
    setPick({ at: 'node', key: k, q: 'what' })
  }) // (every render until it is found: the threads arrive after the map does)
  // Esc lets go of what is picked on the map first, wherever the keys are (the Details pane, the page): only with
  // nothing picked does it reach the app's own rule, which closes the pull request or ticket
  useEffect(() => {
    if (!map || !pick) return
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || isTyping(e) || document.querySelector('dialog[open], :popover-open')) return
      e.preventDefault()
      e.stopImmediatePropagation()
      setPick(undefined)
    }
    addEventListener('keydown', esc, true)
    return () => removeEventListener('keydown', esc, true)
  }, [map, pick])
  const aboutBox = useMemo(() => {
    const k = pick?.at === 'node' ? pick.key : view.at
    const n = k ? tree.nodes.get(k) : undefined
    if (n?.kind !== 'thread') return undefined
    // (a comment on the pull request as a whole is about no box: nothing is lit for it, the rest only dims)
    if (!n.pointsAt && !n.paths?.length) return ''
    // (the box its wire ends at: the nearest box drawn above it, mapLayout's own rule)
    const drawn = new Set(laid.items.filter((i) => i.node && i.type !== 'card').map((i) => i.node!))
    let to: string | undefined = n.parent
    while (to && !drawn.has(to)) to = tree.nodes.get(to)?.parent
    return to
  }, [pick, view.at, tree, laid])
  // (between two cards the selection is empty for a moment: the focus is held over it, so nothing flashes back to full)
  const [focusBox, setFocusBox] = useState(aboutBox)
  useEffect(() => {
    if (aboutBox !== undefined) return setFocusBox(aboutBox)
    const t = setTimeout(() => setFocusBox(undefined), 500)
    return () => clearTimeout(t)
  }, [aboutBox])
  const routed = useMemo(() => {
    const boxes = laid.items.filter((p) => p.type !== 'region').map((p) => ({ x: p.x, y: p.y, w: p.w, h: p.h }))
    for (const p of laid.items) if (p.type === 'region') boxes.push({ x: p.x, y: p.y, w: p.w, h: 34 })
    return [...folded.links, ...concernLinks].flatMap((l) => {
      const a = laid.rectOf(l.from),
        b = laid.rectOf(l.to)
      if (!a || !b || a === b) return []
      const own = (r: { x: number; y: number; w: number; h: number }) =>
        (r.x === a.x && r.y === a.y) || (r.x === b.x && r.y === b.y)
      return [
        {
          l,
          r: routeLink(
            a,
            b,
            l.label,
            boxes.filter((r) => !own(r)),
            { x: 0, y: 0, w: fieldW, h: boardH },
          ),
        },
      ]
    })
  }, [laid, folded.links, concernLinks, fieldW, boardH])

  // the pins: each exchange on the box it was about, gathered on the drawn box that stands for it
  const pins = useMemo(() => {
    const m = new Map<string, Exchange[]>()
    for (const [k, keys] of folded.pins) {
      const p = laid.rectOf(k) as Placed | undefined
      if (!p?.node) continue
      m.set(p.node, [
        ...(m.get(p.node) ?? []),
        ...keys.map((x) => talks.find((t) => t.key === x)).filter((x): x is Exchange => !!x),
      ])
    }
    return m
  }, [folded.pins, laid, talks])
  const [hot, setHot] = useState<string>()
  const treeNow = useRef(tree)
  treeNow.current = tree
  const talksNow = useRef(talks)
  talksNow.current = talks
  useEffect(() => {
    const over = (e: Event) => setHot((e as CustomEvent<string | undefined>).detail)
    // a row of the strip about the review's comments opens the feedback, focused
    const open = (e: Event) => {
      const k = (e as CustomEvent<string>).detail,
        x = talksNow.current.find((t) => t.key === k)
      if (map && x?.reply) {
        startRef.current(x)
        return
      }
      setPick({ at: 'talk', key: k })
      setHand((h) => ({
        ...h,
        focus:
          x &&
          /\breview\b[^.\n]{0,40}\b(comments?|threads?)\b/i.test(`${x.ask} ${x.reply ?? ''}`.slice(0, 400)) &&
          treeNow.current.nodes.has('review')
            ? 'review'
            : undefined,
      }))
    }
    const focus = (e: Event) => {
      const k = (e as CustomEvent<string>).detail
      if (treeNow.current.nodes.has(k)) {
        turnTo(pageOf(k))
        if (pageOf(k) !== MAP) return
        setHand((h) => ({ ...h, focus: k }))
        setCur(k)
        setPick({ at: 'node', key: k, q: 'what' })
      }
    }
    bus.addEventListener('hover', over)
    bus.addEventListener('open', open)
    bus.addEventListener('focus', focus)
    return () => {
      bus.removeEventListener('hover', over)
      bus.removeEventListener('open', open)
      bus.removeEventListener('focus', focus)
    }
  }, [])
  const hotNode = hot ? [...pins].find(([, xs]) => xs.some((x) => x.key === hot))?.[0] : undefined
  // a step of the picture beside, pointed at: the deepest box on the board that holds its file
  const [marked, setMarked] = useState<string>()
  useEffect(() => {
    const mark = (e: Event) => setMarked((e as CustomEvent<string | undefined>).detail)
    const show = (e: Event) => {
      const path = (e as CustomEvent<string>).detail
      if (!goFile.current(path) && mapNow.current && mapNow.current.lens !== 'technical') {
        pendingFile.current = path
        mapNow.current.setLens('technical')
      }
    }
    bus.addEventListener('mark', mark)
    bus.addEventListener('show', show)
    return () => {
      bus.removeEventListener('mark', mark)
      bus.removeEventListener('show', show)
    }
  }, [])
  // "On the board" from a step beside: the box that holds its file (by key, or by the files a box stands for), its
  // ancestors opened so it is in sight, picked. Under the other lens (files live in Technical): the lens turns first.
  const mapNow = useRef(map)
  mapNow.current = map
  const pendingFile = useRef<string | undefined>(undefined)
  const goFile = useRef<(path: string) => boolean>(() => false)
  goFile.current = (path) => {
    const base = path.split('/').pop()!
    let best: string | undefined,
      score = 0
    for (const n of tree.nodes.values()) {
      if (n.kind === 'thread') continue
      const files = n.key === path ? [path] : (n.paths ?? n.term?.proof?.map((x) => x.file) ?? [])
      const hit = files.some((f) => f === path)
        ? 3
        : files.some((f) => f.endsWith(`/${path}`) || path.endsWith(`/${f}`))
          ? 2
          : files.some((f) => f.split('/').pop() === base)
            ? 1
            : 0
      const sc = hit * 1000 + (hit ? 500 - Math.min(499, files.length * 10) + n.key.length / 100 : 0) // (the box that stands for the fewest files: the most exact)
      if (sc > score) {
        score = sc
        best = n.key
      }
    }
    if (!best) return false
    turnTo(MAP)
    const up: string[] = []
    for (let k = tree.nodes.get(best)?.parent; k; k = tree.nodes.get(k)?.parent) up.push(k)
    const key = best
    setHand((h) => ({
      ...h,
      focus: h.focus && key.startsWith(`${h.focus}/`) ? h.focus : null,
      open: new Set([...h.open, ...up]),
      closed: new Set([...h.closed].filter((k) => !up.includes(k))),
    }))
    setCur(key)
    setPick({ at: 'node', key, q: 'what' })
    root.current?.focus({ preventScroll: true })
    return true
  }
  useEffect(() => {
    const p = pendingFile.current
    if (p && map?.lens === 'technical') {
      pendingFile.current = undefined
      goFile.current(p)
    }
  }, [map?.lens, tree]) // eslint-disable-line react-hooks/exhaustive-deps
  const markNode = useMemo(
    () =>
      !marked
        ? undefined
        : laid.items
            .filter(
              (i) =>
                i.node &&
                (i.node === marked ||
                  marked.startsWith(`${i.node}/`) ||
                  (tree.nodes.get(i.node)?.paths ?? tree.nodes.get(i.node)?.term?.proof?.map((x) => x.file))?.some(
                    (f) => f === marked || f.endsWith(`/${marked}`) || marked.endsWith(`/${f}`),
                  )),
            )
            .sort((a, b) => b.node!.length - a.node!.length)[0]?.node,
    [marked, laid],
  )
  // the boxes a chip (hovered) or a live change (pulsing) is about: each key's own box if it is on the map now, else the
  // nearest box above it that is (a change inside a folded box lights the box that holds it)
  const touchNodes = useMemo(() => {
    const on = new Set(laid.items.flatMap((i) => (i.node ? [i.node] : []))),
      keys = new Set(tree.nodes.keys()),
      out = new Set<string>()
    for (const k0 of [...(touch ?? []), ...pulse]) {
      const k = keys.has(k0) ? k0 : (resolveKey(k0, keys) ?? k0)
      if (!keys.has(k)) continue
      const up = pathTo(tree, k)
        .reverse()
        .find((a) => on.has(a))
      if (up) out.add(up)
    }
    return out
  }, [touch, pulse, laid, tree])

  // a review row that holds the focus (the lane): the pointer goes to its box. A row only pointed at moves nothing: it
  // is a tint under the mouse, and a press picks it (hovering down the list used to send the pointer across the board)
  const [revHot, setRevHot] = useState<string>()
  const on = (map && revHot) || view.at || view.focus || tree.roots[0]
  const onFile = (() => {
    const k = cur ?? (pick?.at === 'node' ? pick.key : undefined),
      n = k ? tree.nodes.get(k) : undefined
    return n && (n.kind === 'file' || n.kind === 'folder') ? n.key : undefined
  })()
  useEffect(() => {
    bus.dispatchEvent(new CustomEvent('file', { detail: onFile }))
  }, [onFile])
  useEffect(
    () => () => {
      bus.dispatchEvent(new CustomEvent('file', { detail: undefined }))
    },
    [],
  )
  const onNode = on ? tree.nodes.get(on) : undefined
  useEffect(() => {
    onAbout?.(pick?.at === 'node' && onNode && onNode.kind !== 'component' ? onNode.title : undefined)
  }, [pick?.at, onNode?.key]) // eslint-disable-line react-hooks/exhaustive-deps

  // --- your hand: open and close, focus, step back out, fit all ---------------------------------------------------------
  // (a box has parts when something other than a review thread is inside it)
  const p0 = (k: string) => (tree.kids.get(k) ?? []).some((c) => tree.nodes.get(c)?.kind !== 'thread')
  const toggle = (k: string) => {
    const n = tree.nodes.get(k)
    // a card with nothing inside, clicked: its notes open beside it (the place to write about it), and stay open
    if (map && notesKept && n && n.kind !== 'thread' && n.kind !== 'visual' && !p0(k)) notesOpen.set(k, true)
    if (tour) setTour(undefined) // a box clicked during a tour: the tour ends, the box is yours
    setCur(k)
    if (map) {
      // one rule at every depth: a box with parts opens inside its parent (its siblings step aside); the open one, clicked
      // again, closes: its parent is opened inside its own parent instead
      if (rest && k === restKey) {
        setPick(undefined)
        return
      }
      setPick({ at: 'node', key: k, q: 'what' })
      if (k === SETTLED) {
        setHand((h) => {
          const open = new Set(h.open)
          if (open.has(k)) open.delete(k)
          else open.add(k)
          return { ...h, open }
        })
        return
      }
      if (!n || n.kind === 'thread' || !(tree.kids.get(k) ?? []).length) return
      const top = tree.roots[0],
        up = (x?: string) => (x && x !== top ? tree.nodes.get(x)?.parent : undefined)
      const isOpen = view.open.has(k) || laid.zoom === k // (open at rest is not opened: a click opens it)
      if (isOpen) {
        const p = n.parent
        setHand({
          focus: up(p) === top || !up(p) ? undefined : up(p),
          open: new Set(p && p !== top ? [p] : []),
          closed: new Set(),
        })
      } else setHand({ focus: n.parent === top ? undefined : n.parent, open: new Set([k]), closed: new Set() })
      return
    }
    if (n)
      setPick({
        at: 'node',
        key: k,
        q:
          (n.kind === 'folder' || n.kind === 'file') && known
            ? firstQuestion({ name: n.title, paths: n.paths ?? [] }, known)
            : 'what',
      })
    // the part in focus stays in focus (a click opens a box, it does not take the board back to the overview)
    const keepZoom = (h: Hand) => (h.focus === undefined && laid.zoom ? { ...h, focus: laid.zoom } : h)
    if (!tree.kids.get(k)?.length || laid.zoom === k) {
      setHand(keepZoom)
      return
    }
    const open = laid.items.find((i) => i.node === k)?.open
    setHand((h0) => {
      const h = keepZoom(h0),
        o = new Set(h.open),
        c = new Set(h.closed)
      if (open) {
        o.delete(k)
        c.add(k)
      } else {
        c.delete(k)
        o.add(k)
      }
      return { ...h, open: o, closed: c }
    })
  }
  // a box that changes its shape is drawn anew: the keys stay with it (or with the board)
  const refocus = (k?: string) =>
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const st = root.current
        if (
          st &&
          (!document.activeElement || document.activeElement === document.body || st.contains(document.activeElement))
        )
          (st.querySelector<HTMLElement>(`[data-key="${CSS.escape(k ?? '')}"] > .xb-hit`) ?? st).focus({
            preventScroll: true,
          })
      }),
    )
  const focusOn = (k: string) => {
    if (pageOf(k) !== MAP) return turnTo(k)
    setCur(k)
    setHand((h) => ({ ...h, focus: k }))
    refocus(k)
  }
  const back = () => {
    const z = laid.zoom
    if (!z) return
    setHand((h) => ({ ...h, focus: tree.nodes.get(z)?.parent ?? null }))
    setCur(z)
    refocus(z)
  }
  const fitAll = () => {
    setHand({ focus: null, open: new Set(), closed: new Set() })
    refocus(cur ?? on)
  }
  const openTalk = (k: string) => {
    const xs = pins.get(k)
    if (!xs?.length) return
    const x = xs.at(-1)!
    if (map && x.reply) startTour(x)
    else setPick({ at: 'talk', key: x.key })
  }
  const picking = onMap && pick?.at === 'node'
  const onKey = (e: KeyboardEvent) => {
    // (words typed in a field on the board, a card's own turn row, are words: no key of the board's answers them)
    if ((e.target as HTMLElement).closest('input, textarea, [contenteditable]')) return
    if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest('[role=menu], .xb-box, .xb-dock'))
      return
    if (!onMap) {
      // a page that is not the map: Esc is the way back to the map (the arrows turn the pages: WorkLayout.tsx)
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      turnTo(MAP)
      return
    }
    const placed = laid.items.filter((i) => i.node && i.type !== 'note')
    const from = placed.find((i) => i.node === cur) ?? placed.find((i) => i.node === on)
    const dir = (
      { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' } as Record<
        string,
        'up' | 'down' | 'left' | 'right'
      >
    )[e.key]
    if (dir && e.shiftKey) {
      // Shift + an arrow: the map goes that way (you look further that way)
      e.preventDefault()
      e.stopPropagation()
      pan.panBy(
        dir === 'left' ? PAN_STEP : dir === 'right' ? -PAN_STEP : 0,
        dir === 'up' ? PAN_STEP : dir === 'down' ? -PAN_STEP : 0,
      )
    } else if (dir) {
      // ← and → are the boxes' while one is picked or holds the focus, else they turn the page (WorkLayout.tsx)
      if ((dir === 'left' || dir === 'right') && !picking && !(e.target as HTMLElement).closest('.xb-hit')) return
      e.preventDefault()
      e.stopPropagation()
      const to = from ? nearest(from, placed, dir) : placed[0]?.node
      if (to) {
        setCur(to)
        requestAnimationFrame(() => {
          const hit = root.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(to)}"] > .xb-hit`)
          hit?.focus({ preventScroll: true })
          if (hit) pan.reveal(pan.pageToMap(hit.getBoundingClientRect())) // (a box the keys reach out of view comes into it)
        })
      }
    } else if (e.key === 'f' && (cur ?? on)) {
      e.preventDefault()
      focusOn(cur ?? on!)
    } else if (e.key === 'Escape' && map && pick) {
      e.preventDefault()
      e.stopPropagation()
      setPick(undefined)
      root.current?.focus({ preventScroll: true }) // (the arrows turn the pages again)
    } else if (e.key === 'Escape' && laid.zoom) {
      e.preventDefault()
      e.stopPropagation()
      back()
    } else if (e.key === '0') {
      e.preventDefault()
      fitAll()
      pan.fit()
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault()
      pan.zoomBy(K_STEP)
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault()
      pan.zoomBy(1 / K_STEP)
    } else if (e.key === 'd' && laneMode && canOpen) {
      e.preventDefault()
      setLane(!laneOpen)
    } else if (map && (e.key === 'b' || e.key === 't')) {
      e.preventDefault()
      map.setLens(e.key === 'b' ? 'business' : 'technical')
    } else if (e.key === 'Enter' && cur && pins.get(cur)?.length && (e.target as HTMLElement).closest('.xb-hit')) {
      e.preventDefault()
      openTalk(cur)
    }
  }

  const detailOf = (n: WNode): string | undefined => {
    const lines = (t?: string) => t && plain(t.replace(/```[\s\S]*?```/g, ' ')).slice(0, 220)
    if (isDrawn(n)) return undefined // its text is its sub line already
    if ((n.kind === 'file' || n.kind === 'folder') && known && !n.key.startsWith('review:')) {
      const t = lines(nodeAnswer(n, 'what', known).body)
      return t && !/no summary/i.test(t) ? t : undefined
    }
    if (n.kind === 'file' || n.kind === 'folder') return undefined
    return lines(n.body ?? n.points?.join(' · ')) || undefined
  }
  // --- what the box says ------------------------------------------------------------------------------------------------
  const head = (kicker: ReactNode, title: ReactNode) => (
    <header className="xb-head">
      <p className="xb-kicker">{kicker}</p>
      <h3 className="xb-title">{title}</h3>
    </header>
  )
  const answerOf = (a: Answer) => (
    <>
      {a.body && <Md text={a.body} className="xb-md" />}
      {a.points && (
        <ul className="xb-points">
          {a.points.map((p, i) => (
            <li key={i}>
              <Md text={p} className="xb-md" />
            </li>
          ))}
        </ul>
      )}
    </>
  )
  // a long reply: its first lines, fading out, the rest in the Activity
  const long = !!talk?.reply && (talk.reply.length > LONG || talk.reply.split('\n').filter((l) => l.trim()).length > 6)
  const own = useMemo(() => {
    const n = /#(\d+)$/.exec(subject ?? '')?.[1]
    return subject ? (n ? [subject, `#${n}`] : [subject]) : []
  }, [subject])
  const picked = pick?.at === 'node' ? tree.nodes.get(pick.key) : undefined
  const [lines, setLines] = useState(false),
    [, setStanceTick] = useState(0)
  useEffect(() => setLines(false), [pick?.key])
  const steer = (n: WNode, st: Stance) => {
    const ref = threadRef(n)
    onCompose?.(
      st === 'accept'
        ? `${ref}: they are right. Fix it as asked and draft the reply.`
        : st === 'push'
          ? `${ref}: I don't agree. Draft a reply that explains why we keep it, with the evidence; change no code for it.`
          : `${ref}: is the reviewer right? Give me both sides in three lines.`,
    )
    setStance(n.key, n.state!, st)
    setStanceTick((t) => t + 1)
  }
  const asked = pick?.at === 'node' ? pick.q : 'what'
  const body: ReactNode = talk ? (
    <>
      {head(
        <>
          <MessageCircleQuestion aria-hidden className="size-3.5" />
          {talk.kind === 'you' ? `You asked · ${talk.n}` : `Run · ${talk.n}`}
          <span className="xb-time">{clock(talk.at)}</span>
        </>,
        talk.kind === 'you' ? (
          <Tip text={plain(talk.ask)} side="top" align="start">
            <span className="xb-ask-text">{gist(talk.ask, 5, own)}</span>
          </Tip>
        ) : (
          <span className="xb-ask-text">{plain(talk.ask)}</span>
        ),
      )}
      {talk.reply ? (
        <div className="xb-reply" data-long={long ? '' : undefined}>
          <Md text={listed(talk.reply)} className="xb-md" />
        </div>
      ) : thinking ? (
        <p className="xb-p xb-wait">
          <Spinner size="sm" />
          The agent is on it…
        </p>
      ) : (
        <p className="xb-p text-fg-3">{talk.failed ? 'It stopped before it answered.' : 'No reply yet.'}</p>
      )}
    </>
  ) : picked?.kind === 'thread' && picked.state ? (
    (() => {
      // a thread as a brief: what is wrong, what would settle it, the rounds it took; the code only when asked for
      const said = picked.said ?? picked.title,
        need = needsOf(said, { draft: picked.draft }),
        rounds = picked.rounds ?? 1
      const log = (picked.log ?? []).filter((u) => u.kind !== 'drafted')
      return (
        <>
          {head(
            <>
              {picked.who && <Face who={picked.who} />}
              {picked.who?.login ?? 'On the PR'} · {WORD[picked.state]} · <Repeat2 aria-hidden className="size-3" />
              {rounds} round{rounds === 1 ? '' : 's'}
            </>,
            <>
              {picked.sev && (
                <span className="xb-sev" data-sev={picked.sev}>
                  {picked.sev[0].toUpperCase() + picked.sev.slice(1)}
                </span>
              )}
              {picked.title}
            </>,
          )}
          <dl className="xb-brief">
            <dt>What's wrong</dt>
            <dd>
              {wrongOf(said, { gist: picked.title, need: need?.from === 'reviewer' ? need.text : undefined }) ||
                picked.title}
            </dd>
            <dt>What it needs</dt>
            <dd>
              {need ? (
                <>
                  {need.text}
                  {need.from !== 'reviewer' && (
                    <span className="xb-from">
                      {need.from === 'draft' ? 'our draft' : need.from === 'fix' ? 'the fix' : 'their suggestion'}
                    </span>
                  )}
                </>
              ) : (
                <>
                  Not said.{' '}
                  {onCompose && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="xb-link"
                      onClick={() => onCompose(`${threadRef(picked)}: what would settle this thread?`)}
                    >
                      Ask the agent
                    </Button>
                  )}
                </>
              )}
            </dd>
          </dl>
          {log.length > 0 && (
            <ol className="xb-rounds-list" aria-label="Rounds">
              {log.map((u, i) => {
                const U = UPD_ICON[u.kind],
                  theirs = u.kind === 'asked' || u.kind === 'reviewer'
                const now = i === log.length - 1,
                  who = theirs && picked.who ? <Face who={picked.who} /> : <span className="xb-you">You</span>
                // the latest round in words; the earlier ones folded to their icon and who (the words in their tip)
                return now ? (
                  <li key={i} data-now="">
                    <U aria-hidden className="size-3" />
                    {who}
                    <span>{ROUND_WORD[u.kind]}</span>
                    {u.at && <span className="xb-time">{clock(u.at)}</span>}
                  </li>
                ) : (
                  <li key={i}>
                    <Tip
                      text={`${theirs ? (picked.who?.login ?? 'They') : 'You'} ${ROUND_WORD[u.kind]}${u.at ? ` · ${clock(u.at)}` : ''}`}
                      focusable
                    >
                      <span className="xb-round-dot">
                        <U aria-hidden className="size-3" />
                        {who}
                      </span>
                    </Tip>
                    {<ChevronRight aria-hidden className="size-3 text-fg-4" />}
                  </li>
                )
              })}
            </ol>
          )}
          {picked.draft && (
            <p className="xb-p xb-quiet">
              <PenLine aria-hidden className="size-3" /> Reply drafted: posted with Publish
            </p>
          )}
          {picked.hunk && lines && (
            <div className="xb-excerpt">
              <p className="xb-excerpt-at">
                {picked.paths?.[0]?.split('/').pop()} {picked.sub?.split(' · ').pop()}
              </p>
              <Md text={'```\n' + picked.hunk + '\n```'} className="xb-md" />
            </div>
          )}
        </>
      )
    })()
  ) : picked ? (
    <>
      {head(
        isDrawn(picked)
          ? picked.keep
            ? 'Drawn by the agent'
            : 'Drawn for now'
          : pathTo(tree, picked.key)
              .slice(0, -1)
              .map((k) => tree.nodes.get(k)!.title)
              .join(' › ') || 'This work',
        nodeAnswer(picked, asked, known).title,
      )}
      {isDrawn(picked)
        ? (picked.text ?? picked.visual?.brief) && <p className="xb-p">{picked.text ?? picked.visual?.brief}</p>
        : (() => {
            // never only a title: what the box says, and when it says nothing, what it is and what it holds ("4 rules, 2 changed")
            const a = nodeAnswer(picked, asked, known),
              says = !!a.body || !!a.points?.length
            return (
              <>
                {answerOf({ ...a, title: '' })}
                {picked.term && (!says || picked.term.parts.length > 0) && (
                  <p className={`xb-p${says ? ' xb-quiet' : ''}`}>{holdsOf(picked.term)}</p>
                )}
                {picked.term?.proved && <ProvedLines p={picked.term.proved} />}
              </>
            )
          })()}
      {folded.notes
        .filter((n) => n.at === picked.key)
        .map((n) => (
          <p key={n.id} className="xb-p xb-note-line">
            {n.text}
          </p>
        ))}
    </>
  ) : onNode ? (
    <>
      {head('This work', onNode.title)}
      <p className="xb-p text-fg-3">
        Click a box to open it, or write below: the answer lands here, on the part it is about.
      </p>
    </>
  ) : null
  const concernActs = picked?.kind === 'thread' && picked.state && pick?.at === 'node' && (
    <>
      {onCompose && !settled(picked.state) ? (
        <>
          <Button
            variant="outline"
            size="sm"
            icon={ThumbsUp}
            className="xb-chip"
            aria-pressed={stanceOf(picked.key, picked.state) === 'accept'}
            tip="Put in the box: fix it as asked and draft the reply. Sent with Enter"
            onClick={() => steer(picked, 'accept')}
          >
            Accept
          </Button>
          <Button
            variant="outline"
            size="sm"
            icon={Shield}
            className="xb-chip"
            aria-pressed={stanceOf(picked.key, picked.state) === 'push'}
            tip="Put in the box: draft a reply that explains why we keep it; no code change. Sent with Enter"
            onClick={() => steer(picked, 'push')}
          >
            Push back
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="xb-chip"
            tip="Put in the box: is the reviewer right? Both sides in three lines"
            onClick={() => steer(picked, 'ask')}
          >
            Ask the agent
          </Button>
        </>
      ) : (
        onAddress &&
        picked.state !== 'resolved' && (
          <Button
            variant="outline"
            size="sm"
            className="xb-chip"
            tip="Sends it to the agent: fix it if it asks for a change, draft the reply; nothing is pushed"
            onClick={() => onAddress(picked)}
          >
            Have the agent address it
          </Button>
        )
      )}
      {picked.hunk && (
        <Button
          variant="ghost"
          size="sm"
          icon={Code}
          label={lines ? 'Hide the lines' : 'Show the lines'}
          className="xb-chip"
          aria-pressed={lines}
          onClick={() => {
            setLines((v) => !v)
            requestAnimationFrame(() => {
              const sc = boxRef.current?.querySelector('.xb-scroll')
              sc?.scrollTo({ top: lines ? 0 : sc.scrollHeight, behavior: 'smooth' })
            })
          }}
        />
      )}
      {picked.url && (
        <Button
          variant="ghost"
          size="sm"
          icon={ArrowUpRight}
          label="Read on GitHub"
          className="xb-chip"
          onClick={() => window.open(picked.url, '_blank', 'noopener')}
        />
      )}
    </>
  )
  const chips =
    picked &&
    (picked.kind === 'folder' || picked.kind === 'file') &&
    known &&
    pick?.at === 'node' &&
    QUESTIONS.map(([k, label]) => (
      <Button
        key={k}
        variant="outline"
        size="sm"
        aria-pressed={pick.q === k}
        className="xb-chip"
        onClick={() => setPick({ ...pick, q: k })}
      >
        {label}
      </Button>
    ))
  const box = (
    <div className="xb-box-in">
      <div
        className="xb-scroll"
        key={pick ? (pick.at === 'talk' ? `${pick.key}:${!!talk?.reply}` : `${pick.key}:${pick.q}`) : 'start'}
      >
        {body}
      </div>
      {(chips || long || concernActs) && (
        <div className="xb-chips">
          {chips}
          {concernActs}
          {long && (
            <Button variant="ghost" size="sm" className="xb-chip" onClick={() => onGo?.(talk?.chapter)}>
              Read in Activity
            </Button>
          )}
        </div>
      )}
    </div>
  )

  // --- where the pointer and the box go ---------------------------------------------------------------------------------
  // --- the review threads as rows in the lane (Next.tsx, between the path and the ways): the most urgent that fit, the rest
  // folded beside the settled count; a row that holds the keyboard's focus sends the pointer to the box it is about
  const [litRows, setLitRows] = useState<Set<string>>()
  const revs = useMemo(() => {
    // (the threads are cards on the board, beside the box each is about: the lane lists none of them)
    if (!LANE_LISTS || !map || !rest) return undefined
    const all = [...tree.nodes.values()].filter((n) => n.kind === 'thread' && n.parent !== SETTLED)
    return { all, settled: (tree.kids.get(SETTLED) ?? []).length, ...foldOf(all, REVIEW_ROWS) }
  }, [tree, !!map, !!rest]) // eslint-disable-line react-hooks/exhaustive-deps
  const laneRevs: LaneReviews | undefined =
    revs && (revs.all.length || revs.settled)
      ? {
          count: revs.all.length,
          hot: !!revHot,
          light: (keys) => setLitRows(keys ? new Set(keys) : undefined),
          settles: (steps) => {
            const k = settlesOf(
              steps,
              revs.all.map((n) => ({ key: n.key, path: n.paths?.[0] })),
            )
            return k && { n: k.length, of: revs.all.length, keys: k }
          },
          rows: (
            <section className="nx-revs" aria-label="Reviews">
              {/* every open thread: six rows in sight, the rest by scrolling the list (nothing folds into a count) */}
              <ul
                className="nx-rev-list"
                data-scroll={revs.all.length > REVIEW_ROWS ? '' : undefined}
                tabIndex={revs.all.length > REVIEW_ROWS ? 0 : undefined}
              >
                {revs.all.map((n) => {
                  const S = n.state ? STATE_ICON[n.state as ConcernState] : MessageSquare,
                    rounds = n.rounds ?? 1
                  return (
                    <li
                      key={n.key}
                      className="nx-rev"
                      data-sev={n.sev}
                      data-lit={litRows?.has(n.key) || (stepOn && stepAt(stepOn) === n.key) ? '' : undefined}
                    >
                      <Button
                        variant="ghost"
                        size="sm"
                        className="nx-rev-hit"
                        aria-label={`${n.sev ? `${n.sev}: ` : ''}${summaryOf(n.said ?? n.title)}${n.state ? `, ${WORD[n.state]}` : ''}, ${rounds} round${rounds === 1 ? '' : 's'}`}
                        onFocus={(e) => e.currentTarget.matches(':focus-visible') && setRevHot(n.key)}
                        onBlur={() => setRevHot((h) => (h === n.key ? undefined : h))}
                        onClick={() => {
                          setRevHot(undefined)
                          setPick({ at: 'node', key: n.key, q: 'what' })
                          root.current?.focus({ preventScroll: true }) /* (Esc on the board brings the rows back) */
                        }}
                      >
                        <i className="nx-rev-dot" aria-hidden />
                        <span className="nx-rev-say">{summaryOf(n.said ?? n.title)}</span>
                        {rounds > 1 && (
                          <span className="nx-rev-rounds" aria-hidden>
                            <Repeat2 className="size-3" />
                            {rounds}
                          </span>
                        )}
                        {n.endorse && (
                          <span className="xb-faces" aria-hidden>
                            {n.endorse.slice(0, 2).map((w) => (
                              <Face key={w.login} who={w} />
                            ))}
                          </span>
                        )}
                        <S aria-hidden className="nx-rev-state size-3.5 shrink-0" data-state={n.state} />
                      </Button>
                    </li>
                  )
                })}
              </ul>
              {(revs.folded > 0 || revs.settled > 0) && (
                <p className="nx-rev-foot">
                  {revs.folded > 0 && <span>{revs.all.length} open</span>}
                  {revs.settled > 0 && (
                    <span>
                      <CircleCheck aria-hidden className="size-3" />
                      {revs.settled} settled
                    </span>
                  )}
                </p>
              )}
            </section>
          ),
        }
      : undefined
  // (a thread that is a row in the lane, not a card on the map: the box it is about)
  const boxOf = (k: string) => {
    if (!onMap) return shownLaid.rectOf(k)
    for (let p: string | undefined = k; p; p = tree.nodes.get(p)?.parent) {
      const x = laid.rectOf(p)
      if (x) return x
    }
  }
  const r = on === LENS ? lensR : on ? boxOf(on) : undefined
  const bw = lane - 16,
    [boxH, setBoxH] = useState(200)
  const boxRef = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const el = boxRef.current
    if (!el) return
    const o = new ResizeObserver(() => setBoxH(el.offsetHeight))
    o.observe(el)
    setBoxH(el.offsetHeight)
    return () => o.disconnect()
  }, [docked, loading])
  // --- the lane under the map: folded to one line (default), or open; remembered per kind (a PR, a ticket) ---------------
  const kind = /#\d+$/.test(subject) ? 'pr' : 'ticket'
  // (?lane=open on a link says it for that visit: a capture of the open lane; nothing is kept)
  const [laneOpen, setLaneOpen] = useState(() => {
    try {
      return param('lane') === 'open' || localStorage.getItem(`board:lane:${kind}`) === 'open'
    } catch {
      return false
    }
  })
  const setLane = (v: boolean) => {
    setLaneOpen(v)
    try {
      localStorage.setItem(`board:lane:${kind}`, v ? 'open' : 'folded')
    } catch {
      /* private window */
    }
  }
  const laneMode = !!map && docked
  // the lane sits exactly over the dock's box (its left edge and width), so the two read as one: the box is centred in the
  // main column, the lane is placed in the pane, and the two differ by the columns beside them
  useLayoutEffect(() => {
    const el = boxRef.current,
      box = document.querySelector<HTMLElement>('.dock-row .work-box')
    if (!laneMode || !el || !box) return
    const track = el.closest<HTMLElement>('.work-track')
    const fit = () => {
      // (as the panel on the board's right it is placed by its own rule, not over the box)
      if (el.hasAttribute('data-side')) {
        el.style.left = el.style.right = el.style.width = el.style.maxWidth = ''
        return
      }
      const host = el.offsetParent as HTMLElement | null,
        pane = host?.getBoundingClientRect()
      const b = box.getBoundingClientRect()
      if (!host || !pane?.width || !b.width) return
      // (a wide window draws the page larger: what is measured is in the screen's px, what is set is in the page's)
      const k = host.offsetWidth / pane.width
      // (the page's slides move by a transform: while one runs, the pane is read where the slide ends, not where it is)
      const left = pane.left + slideLeft(track) / k
      // (where the box reaches past the pane, the lane keeps to the pane, 8px inside its hairline at least)
      const l = Math.max(8, (b.left - left) * k),
        r = Math.min(host.offsetWidth - 8, (b.right - left) * k)
      el.style.left = `${Math.round(l)}px`
      el.style.right = 'auto'
      el.style.width = `${Math.round(Math.max(0, r - l))}px`
      el.style.maxWidth = 'none'
    }
    fit()
    // (an observer on the box, the pane and the window: the columns beside the map settle through them, no timer)
    const o = new ResizeObserver(fit)
    o.observe(box)
    if (el.parentElement) o.observe(el.parentElement)
    o.observe(document.documentElement)
    // (the row's placement changes by its style alone)
    const m = new MutationObserver(fit)
    const row = box.closest('.dock-row')
    if (row) m.observe(row, { attributes: true, attributeFilter: ['style'] })
    // (and when the page's slide ends or is turned back: a transform is seen by no observer)
    track?.addEventListener('transitionend', fit)
    track?.addEventListener('transitioncancel', fit)
    return () => {
      o.disconnect()
      m.disconnect()
      track?.removeEventListener('transitionend', fit)
      track?.removeEventListener('transitioncancel', fit)
    }
  }, [laneMode])
  // (what the lane would say more than the map already does: when the picked box is open with its Given / Does / Gives,
  // its threads, proof, links and iterations; none of those: nothing to open)
  const mapSays =
    !!picked &&
    picked.kind !== 'thread' &&
    laid.items.some((i) => i.type === 'text' && i.id.startsWith(`${picked.key}:`))
  const [dim, setDim] = useState({ total: 0, content: FOLD_H, w: 0 })
  const extras = useMemo(() => {
    if (!picked || !mapSays) return undefined
    const threads = [...tree.nodes.values()].filter(
      (n) =>
        n.kind === 'thread' &&
        n.parent !== SETTLED &&
        (n.parent === picked.key || !!n.parent?.startsWith(`${picked.key}/`)),
    )
    const proof = picked.term?.proof ?? [],
      links = picked.term?.links ?? [],
      log = picked.log ?? [],
      proved = picked.term?.proved
    return {
      threads,
      proof,
      links,
      log,
      proved,
      any: threads.length + proof.length + links.length + log.length > 0 || !!proved,
    }
  }, [picked, mapSays, tree]) // eslint-disable-line react-hooks/exhaustive-deps
  // (a review thread is read where it is: its card, or the Details pane's lower half; the lane never opens over it)
  const canOpen = laneMode && !tour && picked?.kind !== 'thread' && (!extras || extras.any)
  // a wide board: the lane is a panel on the board's right, always open, the board's whole height. It takes no height
  // from the map and never grows over it; under SIDE_MIN_W it is the strip at the foot, folded to a line
  const wide = false as boolean // (the review threads are cards on the board: the lane is one line under it, at every width)
  const side = wide && laneOpen && !tour && tree.nodes.get(view.focus ?? '')?.kind !== 'visual'
  const wantOpen = canOpen && laneOpen && !wide // (wide: it opens as the panel, never upward over the map)
  useLayoutEffect(() => {
    const el = boxRef.current
    if (side && el) el.style.left = el.style.right = el.style.width = el.style.maxWidth = ''
  }, [side])
  // the one stack above the dock (dock/stack.ts): the strip and the assistant's card never overlap; the older folds to its line
  const stacked = useStackShown()
  const open = side ? canOpen : wantOpen && stacked.strip !== 'line'
  const openSince = useRef(0)
  useEffect(() => {
    if (wantOpen) {
      openSince.current ||= Date.now()
      stack.want('strip', openSince.current)
    } else {
      openSince.current = 0
      stack.want('strip', undefined)
    }
    return () => stack.want('strip', undefined)
  }, [wantOpen])
  const outer = useRef<HTMLDivElement>(null),
    inner = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const a = outer.current,
      b = inner.current
    if (!a || !b || !laneMode) return
    const read = () =>
      setDim((d) =>
        d.total === a.clientHeight && d.content === b.offsetHeight && d.w === a.clientWidth
          ? d
          : { total: a.clientHeight, content: b.offsetHeight, w: a.clientWidth },
      )
    read()
    const o = new ResizeObserver(read)
    o.observe(a)
    o.observe(b)
    return () => o.disconnect()
  }, [laneMode, area.w > 0]) // eslint-disable-line react-hooks/exhaustive-deps
  // the lane's height is decided at once (the map takes the rest in one move); only the lane's own edge slides
  // (the Details pane shows: what is next is read there, in its middle part, and nothing lies over the map's foot;
  // an exchange you picked still has its line here)
  const lanePaned = !!nextSlot && !!rest && !tour && (!pick || picked?.kind === 'thread')
  const dockH = !laneMode
    ? undefined
    : side || lanePaned
      ? 0
      : !open
        ? FOLD_H
        : Math.max(FOLD_H, Math.min(dim.content + 1, Math.floor(dim.total * 0.32)))
  useEffect(() => {
    stack.setHeight(laneMode && dockH ? dockH : 0)
    return () => stack.setHeight(0)
  }, [laneMode, dockH])
  // (the pointer and what it says are drawn over the field, outside the map's layer (the pointer reaches the head's
  // lens switch): the view gives them their place and scale on every frame of a pan or a zoom)
  const viewNow = useRef<MapView>(HOME),
    rePut = useRef(() => {})
  // --- the view: the map moved and scaled (useBoardView.ts). Its field ends above the lane where the lane lies over the
  // map's foot, so a box picked or toured under it is brought up into view
  const layer = useRef<HTMLDivElement>(null)
  const bounds = useMemo(() => boundsOf(laid.items), [laid])
  // (and above a card open over the chat box: the shell says its height, --dock-over, and one hidden element of the
  // Board is that tall (board.css .xb-over), so the height is read off the Board's own element, never off the window)
  const overEl = useRef<HTMLElement>(null),
    [cardOver, setCardOver] = useState(0)
  useLayoutEffect(() => {
    const el = overEl.current
    if (!el) return
    const read = () => setCardOver(el.offsetHeight)
    read()
    const o = new ResizeObserver(read)
    o.observe(el)
    return () => o.disconnect()
  }, [])
  const laneOver = Math.max(
    laneMode && !side && dockH !== undefined ? Math.max(0, dockH - FOLD_H) : 0,
    Math.max(0, cardOver - (laneMode ? FOLD_H : 0)),
  )
  const pan = useBoardView({
    stage: root,
    layer,
    ground: outer,
    bounds,
    size: { w: area.w, h: Math.max(0, area.h - laneOver) },
    laid: { w: fieldW, h: boardH },
    top: map ? MAP_HEAD : 0,
    pad: PAD,
    resetKey: `${subject}|${laid.zoom ?? ''}`,
    ready: area.w > 0 && !loading,
    onView: (v) => {
      viewNow.current = v
      rePut.current()
    },
    onTake: () => camera.current && cameras.took(camera.current),
    measure: () => root.current?.getBoundingClientRect(),
  })
  // the map is a camera a guide's cursor may ask to show a box (cursor/camera.ts): it goes there as one move with the pointer
  const panNow = useRef(pan)
  panNow.current = pan
  const camera = useRef<Camera>(undefined)
  useEffect(() => {
    const el = root.current
    if (!el) return
    const c: Camera = {
      root: el,
      show: (box) => {
        const dock = document.querySelector('.dock-row .work-box')?.getBoundingClientRect(),
          f = el.getBoundingClientRect(),
          z = el.offsetWidth ? f.width / el.offsetWidth || 1 : 1
        // (the chat box stands over the field's foot: a step is shown above it)
        const foot = dock && dock.left < f.right && dock.right > f.left ? Math.max(0, (f.bottom - dock.top) / z) : 0
        panNow.current.frame(panNow.current.pageToMap(box.getBoundingClientRect()), { foot })
      },
      ahead: (r) => panNow.current.ahead(r),
      pace: (p) => panNow.current.pace(p),
      settle: () => panNow.current.settle(),
      moving: () => panNow.current.moving(),
    }
    camera.current = c
    const off = cameras.add(c)
    return () => {
      off()
      camera.current = undefined
    }
  }, [area.w > 0])
  const h = Math.min(boxH, BOX_MAX, boardH - 24)
  const placed = r && !docked ? { x: fieldW, y: Math.max(12, Math.min(boardH - 12 - h, r.y - 12)) } : undefined
  // the pointer rests inside the box it is on, near its right; its tag never reaches the answer's lane
  // (on the map: short of the box's right end, where its badges and faces are)
  // (on a tour the pointer rests at the foot of the box's title, so the bubble hanging from it leaves the title clear)
  const restT = map && tour && r ? (tree.nodes.get(on)?.title ?? '') : undefined
  // (on the map the pointer rests on the box's head row, just after its name, on the head's upper half: not on its sentences below)
  const tip0 =
    r && restT !== undefined
      ? { x: r.x + Math.min(r.w - 24, 30 + restT.length * 6.5), y: r.y + Math.min(r.h, 34) - 5 }
      : r
        ? {
            x: map
              ? r.x + Math.max(24, Math.min(r.w - 96, 44 + (tree.nodes.get(on)?.title.length ?? 8) * 7))
              : r.x + r.w - Math.min(28, r.w / 4),
            y: map ? r.y + 4 : r.y + Math.min(r.h * 0.55, 20),
          }
        : { x: fieldW / 2, y: boardH / 2 }
  const tip = { x: Math.max(4, Math.min(fieldW - 24, tip0.x)), y: Math.max(4, Math.min(boardH - 30, tip0.y)) }
  // its tag: on the side with room, over no text (tagPlace), inside the board and short of the answer's lane
  const tagRef = useRef<HTMLSpanElement>(null),
    [tagSize, setTagSize] = useState({ w: 56, h: 18 })
  useLayoutEffect(() => {
    const el = tagRef.current
    if (!el) return
    const read = () =>
      setTagSize((z) =>
        z.w === el.offsetWidth && z.h === el.offsetHeight ? z : { w: el.offsetWidth, h: el.offsetHeight },
      )
    read()
    const o = new ResizeObserver(read)
    o.observe(el)
    return () => o.disconnect()
  }, [area.w > 0]) // eslint-disable-line react-hooks/exhaustive-deps
  const zr0 = shownLaid.zoom ? shownLaid.items.find((i) => i.id === shownLaid.zoom) : undefined
  const texts = useMemo(
    () => [
      ...shownLaid.items.map((i) => (i.type === 'region' ? { x: i.x, y: i.y, w: i.w, h: 34 } : i)),
      ...(map ? [{ x: 0, y: 0, w: fieldW, h: PAD + MAP_HEAD }] : []), // the map's head: the way back and the lens
      ...(zr0 ? [{ x: zr0.x + zr0.w - 130, y: zr0.y, w: 130, h: 34 }] : []),
      ...routed.flatMap(({ l, r }) =>
        r.label && l.label
          ? [{ x: r.label.x - (l.label.length * 6.5 + 16) / 2, y: r.label.y - 9, w: l.label.length * 6.5 + 16, h: 18 }]
          : [],
      ), // the links' words
    ],
    [shownLaid, zr0, routed],
  )
  const onRect = r && (r as Placed).type === 'region' ? { ...r, h: 34 } : r
  const lineRects = useMemo(() => shownLaid.wires.flatMap((w) => wireRects(w.d)), [shownLaid]) // the structure lines: the tag keeps off them, once it has kept off the text
  const tagAt = tagPlace(
    tip,
    tagSize,
    onRect,
    texts,
    { x: PAD, y: PAD, w: fieldW - 2 * PAD, h: boardH - 2 * PAD },
    lineRects,
  ) // (inside the board's padding, never on its frame)
  // the tour's card: beside the pointer, on the side that covers neither its box nor the next step's (tagPlace)
  const cardRef = useRef<HTMLElement>(null),
    [cardSize, setCardSize] = useState({ w: 340, h: 150 })
  useLayoutEffect(() => {
    const el = cardRef.current
    if (!el) return
    const read = () => {
      if (el.dataset.travel == null)
        setCardSize((z) =>
          z.w === el.offsetWidth && z.h === el.offsetHeight ? z : { w: el.offsetWidth, h: el.offsetHeight },
        )
    }
    read()
    const o = new ResizeObserver(read)
    o.observe(el)
    return () => o.disconnect()
  }, [!!tour]) // eslint-disable-line react-hooks/exhaustive-deps
  const nextRect = tour?.steps[tour.i + 1] ? boxOf(stepAt(tour.steps[tour.i + 1])) : undefined
  // (what the bubble must not lie on: the whole box of the step when it is a card, its title row when it is an open
  // section holding half the board)
  const titleRect = onRect && { ...onRect, h: Math.min(onRect.h, onRect.h <= 180 ? onRect.h : 34) }
  // (what the bubble may cover, least first: free ground, then closed boxes elsewhere, then the step's own parts, then the
  // next step's box when nothing else is left; never the step's title nor off the board)
  // (the boxes the step is inside: their title rows and opened sentences are what the step is read with, so the bubble
  // keeps off them as it keeps off a picture)
  const above = new Set(tour && on ? pathTo(tree, on).slice(0, -1) : [])
  const covers = tour
    ? [
        ...shownLaid.items
          .filter((i) => i.node && (i.type === 'line' || i.type === 'region') && i.node !== on)
          .map((i) => ({
            x: i.x,
            y: i.y,
            w: i.w,
            h: i.type === 'region' ? 34 : i.h,
            weight: above.has(i.node!) ? 200 : 1,
          })),
        ...shownLaid.items
          .filter((i) => i.type === 'text' && [...above].some((k) => i.id.startsWith(`${k}:`)))
          .map((i) => ({ x: i.x, y: i.y, w: i.w, h: i.h, weight: 200 })),
        // (a picture is what the step is showing: the bubble goes beside it, never over it)
        ...shownLaid.items
          .filter((i) => i.node && tree.nodes.get(i.node)?.kind === 'visual')
          .map((i) => ({ x: i.x, y: i.y, w: i.w, h: i.h, weight: 200 })),
        // (the step's own sentences and parts: covered last of all)
        ...shownLaid.items
          .filter(
            (i) =>
              (i.node === on && i.type !== 'region' && i.type !== 'line') ||
              (i.type === 'text' && !!on && i.id.startsWith(`${on}:`)), // (its sentences carry its key in their id, not as their node)
          )
          .map((i) => ({ x: i.x, y: i.y, w: i.w, h: i.h, weight: 20 })),
      ]
    : []
  // (every box but the step's own: what the bubble keeps off whole when the board has a free band for it)
  const boxesElsewhere: Rect[] = tour
    ? shownLaid.items
        .filter((i) => i.node !== on && !(on && i.id.startsWith(`${on}:`)))
        .map((i) => ({ x: i.x, y: i.y, w: i.w, h: i.type === 'region' ? 34 : i.h }))
    : []
  // (where the bubble may be: on the ground, PAD inside the pane, under the map's head; never across the pane's hairline)
  const headH = map ? MAP_HEAD : 0
  const tourRoom = {
    x: TOUR_PAD,
    y: headH + TOUR_PAD,
    w: fieldW - 2 * TOUR_PAD,
    h: boardH - headH - 2 * TOUR_PAD,
  }
  // what lies over the board while a tour shows: the chat box (and a card standing on it), the lane; in the board's own
  // space, read from the page (zoom included) and again whenever one of them changes size or the board does, never on a timer
  const [obst, setObst] = useState<Rect[]>([])
  useLayoutEffect(() => {
    const st = root.current
    if (!tour || !st) {
      setObst((o) => (o.length ? [] : o))
      return
    }
    const row = document.querySelector<HTMLElement>('.dock-row')
    const els = () => {
      const top = row?.getBoundingClientRect().top ?? 0
      return [
        row?.querySelector<HTMLElement>('.work-box'),
        ...[...(row?.children ?? [])].filter(
          (c): c is HTMLElement => c instanceof HTMLElement && c.getBoundingClientRect().bottom <= top + 1,
        ),
        outer.current?.querySelector<HTMLElement>('.xb-dock[data-lane]'),
      ].filter((e): e is HTMLElement => !!e)
    }
    const ro = new ResizeObserver(() => read())
    const read = () => {
      const list = els()
      ro.disconnect()
      ro.observe(st)
      list.forEach((e) => ro.observe(e))
      const rs = list
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0)
        // (in the map's own coordinates: the page's zoom and the board's view are both taken out)
        .map((r) => pan.pageToMap(r))
        .map((r) => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) }))
      setObst((o) => (JSON.stringify(o) === JSON.stringify(rs) ? o : rs))
    }
    read()
    const mo = new MutationObserver(read)
    if (row) mo.observe(row, { childList: true })
    window.addEventListener('resize', read)
    return () => {
      ro.disconnect()
      mo.disconnect()
      window.removeEventListener('resize', read)
    }
  }, [!!tour, area.w, area.h, dockH, pan.rest]) // eslint-disable-line react-hooks/exhaustive-deps
  // the pointer's tip and the bubble from the node's ONE rectangle, in one call (tourPlayer.ts anchorOf): they cannot part
  const anchor =
    tour && map && onRect && restT !== undefined
      ? anchorOf({
          node: onRect,
          titleLen: restT.length,
          whole: tree.nodes.get(on ?? '')?.kind === 'visual',
          board: tourRoom,
          size: cardSize,
          next: nextRect,
          others: covers,
          obstacles: obst,
          blocks: boxesElsewhere,
        })
      : undefined
  // (a picture's page: what the guide says is a caption in the room kept above the picture, at its left edge; the
  // pointer rests before it. Never over the picture, never under the board's foot)
  const onPic = tree.nodes.get(on ?? '')?.kind === 'visual'
  if (anchor && onPic && onRect) {
    const y = Math.max(MAP_HEAD + 6, onRect.y - cardSize.h - 10)
    anchor.tip = { x: onRect.x + 2, y: y + 4 }
    anchor.bubble = { x: onRect.x + 18, y, side: 'br' }
  }
  const ptip = anchor?.tip ?? tip
  // (a bubble in a free band, away from the tip: no tail pointing at nothing)
  const far = !!anchor && !onPic && Math.hypot(anchor.bubble.x - anchor.tip.x, anchor.bubble.y - anchor.tip.y) > 48
  const cardAt = anchor
    ? { x: anchor.bubble.x - ptip.x, y: anchor.bubble.y - ptip.y, side: anchor.bubble.side }
    : bubbleAt(tip, cardSize, titleRect, tourRoom, [...(nextRect ? [{ ...nextRect, weight: 100 }] : []), ...covers])
  // the pointer travels: ONE trip when the place it is on changes (tripMs by distance, 280 to 700ms; a reveal's own move
  // keeps the time the reveal waits for), played by one requestAnimationFrame loop that writes the same transform to the
  // pointer and to its bubble's layer: they move as one. A hop under SNAP_PX, reduced motion: set at once. Between trips
  // the layer is set where the anchor says on every render (a relayout, a resize: re-anchored, never from a timer).
  const drawn = useRef<{ x: number; y: number }>(undefined),
    goal = useRef(ptip)
  goal.current = ptip
  const [gl, setGl] = useState({ on, ms: 0, n: 0 })
  if (gl.on !== on) {
    const from = drawn.current,
      d = from ? Math.hypot(ptip.x - from.x, ptip.y - from.y) : 0
    setGl({ on, ms: tripMs(d, calm()) && (tv?.busy && tv.ms ? tv.ms : tripMs(d)), n: gl.n + 1 })
  }
  const glide = gl.ms
  const ptrEl = useRef<HTMLDivElement>(null),
    followEl = useRef<HTMLDivElement>(null),
    tripOn = useRef(false)
  const put = (p: { x: number; y: number }) => {
    drawn.current = p
    const v = pageNow.current === MAP ? viewNow.current : HOME, // (only the map is moved and scaled)
      s = toField(v, p)
    // (at the map's own scale: what the pointer says was placed among the boxes in the map's coordinates)
    const t = `translate3d(${s.x}px, ${s.y}px, 0)${v.k === 1 ? '' : ` scale(${v.k})`}`
    if (ptrEl.current) ptrEl.current.style.transform = t
    if (followEl.current) followEl.current.style.transform = t
  }
  rePut.current = () => {
    if (drawn.current) put(drawn.current)
  }
  // the box the agent is on (a tour's step, the exchange it turned to, a change it plays), or the one you picked: out
  // of view, the view travels to it. The agent's move leaves a pan or zoom of yours made a moment ago where it is
  const agentOn = !!tour || pick?.at === 'talk' || playing
  // an agent at work on this item shows as its pointer too, saying what it does: but only once the page has stood a
  // moment (a reload never flashes one), and it comes and goes smoothly (board.css)
  const [stood, setStood] = useState(false)
  useEffect(() => {
    setStood(false)
    if (loading) return
    const t = setTimeout(() => setStood(true), STAND_MS)
    return () => clearTimeout(t)
  }, [subject, loading])
  // (on the page it is about: on another one it says nothing)
  const ptrOn = (agentOn || (stood && ptr.mode !== 'idle')) && pageOf(on) === page
  useEffect(() => {
    if (!r || loading || !area.w || !onMap) return
    if (agentOn) pan.reveal(r, { agent: true })
    else if (pick?.at === 'node') pan.reveal(r)
  }, [on, agentOn, pick?.at, pick?.key, r?.x, r?.y, r?.w, r?.h, area.w, area.h, laneOver, loading])
  // a tour is laid out for the map as it opens (its bubble's room is the field's): it starts from there
  useEffect(() => {
    if (tour) pan.home({ agent: true })
  }, [tour?.key])
  useLayoutEffect(() => {
    if (!tripOn.current) put(goal.current)
  })
  useLayoutEffect(() => {
    const from = drawn.current
    if (!gl.ms || !from) return
    tripOn.current = true
    const t0 = performance.now()
    let raf = requestAnimationFrame(function frame(now) {
      const k = Math.min(1, (now - t0) / gl.ms)
      put(glideAt(from, goal.current, k)) // (the goal is read each frame: a relayout mid-trip bends the end, never restarts it)
      if (k < 1) raf = requestAnimationFrame(frame)
      else {
        tripOn.current = false
        setGl((g) => (g.n === gl.n ? { ...g, ms: 0 } : g))
      }
    })
    return () => {
      cancelAnimationFrame(raf)
      tripOn.current = false
    }
  }, [gl.n]) // eslint-disable-line react-hooks/exhaustive-deps
  const travel = !!(glide || tv?.busy)
  const words = useMemo(() => (stepOn ? wordsOf(stepOn.say) : []), [stepOn])
  useEffect(() => {
    if (!tour || travel) return
    if (seen.current.key !== tour.key) seen.current = { key: tour.key, at: new Set() }
    if (calm() || seen.current.at.has(tour.i)) {
      setShown(words.length)
      return
    }
    let n = 0,
      t: ReturnType<typeof setTimeout> | undefined
    setShown(0)
    const ms = wordMs(words.length),
      tick = () => {
        n++
        setShown(n)
        if (n >= words.length) seen.current.at.add(tour.i)
        else t = setTimeout(tick, ms)
      }
    t = setTimeout(tick, ms)
    return () => clearTimeout(t)
  }, [tour?.key, tour?.i, travel, words]) // eslint-disable-line react-hooks/exhaustive-deps
  // playing: a step that has arrived and is written is read for its time (dwellMs), then the next comes by itself
  const stepRead = !!tour && !travel && shown >= words.length
  useEffect(() => {
    if (!tour || !stepOn || !dwells({ i: tour.i, n: tour.steps.length, mode: tour.mode }, stepRead)) return
    const t = setTimeout(() => act({ do: 'dwell' }), dwellMs(stepOn.say))
    return () => clearTimeout(t)
  }, [tour?.key, tour?.i, tour?.mode, stepRead]) // eslint-disable-line react-hooks/exhaustive-deps

  // --- every box moves to its new place (transform only); what is new fades in, what the agent drew in the order drawn ---
  const prev = useRef(new Map<string, Placed>())
  const first = useRef(true)
  const [ghosts, setGhosts] = useState<Placed[]>([])
  const movingT = useRef<ReturnType<typeof setTimeout>>(undefined),
    ghostT = useRef<ReturnType<typeof setTimeout>>(undefined)
  const prevPins = useRef(new Map<string, number>())
  useEffect(
    () => () => {
      clearTimeout(movingT.current)
      clearTimeout(ghostT.current)
    },
    [],
  )
  useLayoutEffect(() => {
    const stage = root.current
    if (!stage || !area.w) return
    const now = new Map(laid.items.map((i) => [i.id, i]))
    const fieldMoved = edgeWas.current !== edge.current
    edgeWas.current = edge.current
    if (!first.current && !calm() && !fieldMoved) {
      let k = 0,
        moved = false
      for (const el of stage.querySelectorAll<HTMLElement>('[data-id]')) {
        const id = el.dataset.id!,
          to = now.get(id),
          from = prev.current.get(id)
        if (!to) continue
        if (from && (from.x !== to.x || from.y !== to.y || from.w !== to.w || from.h !== to.h)) {
          // one motion: it slides from where it was (no scale: text never stretches); a new size cross-fades in. Moved
          // again mid-slide (the agent's changes come faster than a slide): from where it is now, never a jump back
          const resized = from.w !== to.w || from.h !== to.h,
            here = drawnAt(el) ?? from
          for (const a of el.getAnimations()) a.cancel()
          // (a review card that opens in place holds all it says, cut by its height: its edge moves with its place, in
          // the one motion, and it keeps the opacity it has, dimmed or not)
          const opens = el.dataset.opens != null
          el.animate(
            opens
              ? [
                  { transform: `translate(${here.x}px, ${here.y}px)`, height: `${from.h}px` },
                  { transform: `translate(${to.x}px, ${to.y}px)`, height: `${to.h}px` },
                ]
              : [
                  { transform: `translate(${here.x}px, ${here.y}px)`, ...(resized && { opacity: 0.55 }) },
                  { transform: `translate(${to.x}px, ${to.y}px)`, ...(resized && { opacity: 1 }) },
                ],
            { duration: FLIP_MS, easing: easeOut() },
          )
          moved = true
        } else if (!from) {
          const drawn = el.dataset.drawn != null
          el.animate([{ opacity: 0 }, { opacity: 1 }], {
            duration: drawn ? 320 : 200,
            delay: drawn ? 140 * k++ : 0,
            fill: 'backwards',
            easing: 'ease-out',
          })
        }
        // a pin new on a box that was there: its pill fades in once (never again when the box is drawn anew)
        const node = to.node,
          n = node ? (pins.get(node)?.length ?? 0) : 0
        if (from && node && n && prevPins.current.get(node) !== n)
          el.querySelector(':scope > .xb-side .xb-pill')?.animate([{ opacity: 0 }, { opacity: 1 }], {
            duration: 150,
            easing: easeOut(),
          })
      }
      const gone = [...prev.current.values()].filter(
        (p) => !now.has(p.id) && (p.type === 'note' || !tree.nodes.has(p.node ?? '')),
      )
      if (gone.length) {
        setGhosts(gone)
        clearTimeout(ghostT.current)
        ghostT.current = setTimeout(() => setGhosts([]), FLIP_MS)
      }
      // the lines are drawn for where the boxes end: hidden while they travel, back once they are there; the pointer, its
      // words and the box beside it travel with the boxes (the same length and curve) instead of jumping ahead of them
      if (moved) {
        stage.dataset.moving = ''
        if (outer.current) outer.current.dataset.moving = ''
        clearTimeout(movingT.current)
        movingT.current = setTimeout(() => {
          delete stage.dataset.moving
          if (outer.current) delete outer.current.dataset.moving
        }, FLIP_MS)
      }
    }
    first.current = false
    prev.current = now
    prevPins.current = new Map([...pins].map(([k, xs]) => [k, xs.length]))
  }, [laid, pins]) // eslint-disable-line react-hooks/exhaustive-deps

  const basic = useBasic()
  // each visual's state as its frame says it (Visual.tsx): the maker's cursor rests on one being made
  const [visual, setVisual] = useState<Record<string, VisualState>>({})
  const isVis = (p: Placed) => !!p.node && p.type !== 'note' && tree.nodes.get(p.node)?.kind === 'visual'
  const at = (p: Placed) => ({ transform: `translate(${p.x}px, ${p.y}px)`, width: p.w, height: p.h })
  const keepMenu = (n: WNode) => (
    <Menu
      variant="ghost"
      size="sm"
      icon={MoreHorizontal}
      label={`${n.title}: keep or take off`}
      className="xb-more"
      align="end"
      items={[
        ...(n.keep
          ? []
          : [
              {
                id: 'keep',
                label: 'Keep it',
                hint: 'It stays when the talk moves on',
                onSelect: () => saveLocal({ ...local, kept: [...new Set([...local.kept, n.key])] }),
              },
            ]),
        ...(local.kept.includes(n.key)
          ? [
              {
                id: 'unkeep',
                label: 'Let it go',
                hint: 'It goes with the talk again',
                onSelect: () => saveLocal({ ...local, kept: local.kept.filter((k) => k !== n.key) }),
              },
            ]
          : []),
        {
          id: 'remove',
          label: 'Take it off the board',
          danger: true,
          onSelect: () => saveLocal({ ...local, removed: [...new Set([...local.removed, n.key])] }),
        },
      ]}
    />
  )
  const pinPill = (k: string) => {
    const xs = pins.get(k)
    if (basic || !xs?.length) return null
    const current = !!talk && xs.some((x) => x.key === talk.key)
    if (xs.length === 1)
      return (
        <Btn
          variant="ghost"
          size="sm"
          className="xb-pill"
          aria-current={current}
          aria-label={`Exchange ${xs[0].n}: ${plain(xs[0].ask)}`}
          onClick={() => setPick({ at: 'talk', key: xs[0].key })}
        >
          {xs[0].n}
        </Btn>
      )
    return (
      <Menu
        variant="ghost"
        size="sm"
        className="xb-pill"
        aria-current={current}
        label={`${xs.length} exchanges about this`}
        align="end"
        items={[...xs]
          .reverse()
          .slice(0, 14)
          .map((x) => ({
            id: x.key,
            label: plain(x.ask).slice(0, 60) || 'A run',
            hint: `${x.kind === 'you' ? 'You asked' : 'Run'} · ${clock(x.at)}`,
            onSelect: () => setPick({ at: 'talk', key: x.key }),
          }))}
      >
        {xs.length}
      </Menu>
    )
  }
  // over a concern: the file box it is about lights; over a file box: its concerns
  const overN = over ? tree.nodes.get(over) : undefined
  const rel = (n: WNode) =>
    !!overN &&
    overN.key !== n.key &&
    (overN.kind === 'thread'
      ? !!overN.pointsAt && overN.pointsAt === n.key
      : n.kind === 'thread' && !!n.pointsAt && (n.pointsAt === overN.key || n.pointsAt.startsWith(`${overN.key}/`)))
  const pathOn = useMemo(() => new Set(view.at ? pathTo(tree, view.at) : []), [view.at, tree])
  const item = (p: Placed) => {
    if (p.type === 'note') {
      const n = folded.notes.find((x) => x.id === p.id)
      return (
        <div
          key={p.id}
          data-id={p.id}
          data-drawn
          className="xb-note"
          data-temp={n && !n.keep ? '' : undefined}
          style={at(p)}
        >
          <span>{p.text}</span>
        </div>
      )
    }
    if (p.type === 'text') {
      const [w0, ...rest] = (p.text ?? '').split(' ')
      return (
        <p key={p.id} data-id={p.id} className="xb-edge" style={at(p)}>
          <b>{w0}</b> {rest.join(' ')}
        </p>
      )
    }
    if (p.type === 'more')
      return (
        <div key={p.id} data-id={p.id} className="xb-moreline" style={at(p)}>
          {p.text}
        </div>
      )
    const n = tree.nodes.get(p.node!)!
    const vis = n.kind === 'visual'
    const I = iconOf(n, !!p.open),
      kids = p.count ?? 0
    const lit = view.at === n.key
    // a line, a card of the level or a group's head: its marks (concerns red, the pin's pill, how many inside, its tone) are ONE
    // right-aligned group in the head row, vertically centred; the title stops short of the room they take (--rs), never under them
    const grouped = p.type === 'line' || p.type === 'region'
    const redN = grouped && n.red ? n.red : 0
    const kids0 = (p.type === 'line' || (p.type === 'region' && laid.zoom !== n.key)) && !p.tile && kids > 0 ? kids : 0
    const pinN = grouped ? pins.get(n.key) : undefined
    const toneOn0 = grouped && !!n.tone && n.kind !== 'component' && !n.state
    const dg = (v: number) => String(v).length
    // (the widths in rem; where the box is too narrow to leave its name 3.75rem, the count and the dot give way, never the concerns or the pin)
    const wOf = (red: number, pin: boolean, cnt: number, tone: boolean) => {
      const m = [
        red ? 1 + 0.4 * (dg(red) - 1) : 0,
        pin ? Math.max(1.25, 0.65 + 0.45 * dg(pinN!.length === 1 ? pinN![0].n : pinN!.length)) : 0,
        cnt ? 0.5 + 0.45 * dg(cnt) : 0,
        tone ? 0.5 : 0,
      ].filter(Boolean)
      return m.length ? m.reduce((a, b) => a + b, 0) + (m.length - 1) * 0.25 + 0.625 : 0
    }
    const roomRem = p.w / 16 - 2.75 - 3.75 // (its padding and icon, then the name's least)
    const hasPin = !!pinN?.length
    let kidsN = kids0,
      toneOn = toneOn0
    if (wOf(redN, hasPin, kidsN, toneOn) > roomRem) kidsN = 0
    if (wOf(redN, hasPin, kidsN, toneOn) > roomRem) toneOn = false
    const rs = wOf(redN, hasPin, kidsN, toneOn)
    const detail = p.big ? detailOf(n) : undefined
    // a card of the level you are looking at: what it says by its kind (mindmap.ts tileOf), as many lines as its height holds
    const tile =
      p.tile && n.term
        ? tileBody(
            n.term,
            Math.max(1, Math.floor((p.h - TILE_HEAD - TILE_PAD) / TILE_LH)) - (p.tile.refs ? 2 : 0),
            !!p.tile.whole,
          )
        : undefined
    // a review thread: the whole card is the button; its severity and gist, then its state, its rounds and who stands by it
    const th = map && p.type === 'card' && n.kind === 'thread' && n.state ? n.state : undefined
    const onBoard = true
    const two = p.h >= 44,
      rounds = n.rounds ?? 1,
      st = th && stanceOf(n.key, th)
    const S = th ? STATE_ICON[th] : I
    const threadBody = th && (
      <>
        <span className="xb-top">
          <S aria-hidden className="size-3.5 shrink-0" />
          {n.sev && (
            <span className="xb-sev" data-sev={n.sev} data-dot={p.w < 230 ? '' : undefined}>
              {n.sev === 'blocker' ? 'Blocker' : n.sev === 'nit' ? 'Nit' : n.sev[0].toUpperCase() + n.sev.slice(1)}
            </span>
          )}
          <span className="xb-name">{n.title}</span>
          {!two && st && (
            <span
              className="xb-stance"
              data-s={st}
              aria-label={st === 'accept' ? 'Accepting' : st === 'push' ? 'Pushing back' : 'Asked the agent'}
            >
              {st === 'accept' ? (
                <ThumbsUp aria-hidden className="size-3" />
              ) : st === 'push' ? (
                <Shield aria-hidden className="size-3" />
              ) : (
                '?'
              )}
            </span>
          )}
          {!two && (
            <span className="xb-rounds">
              <Repeat2 aria-hidden className="size-3" />
              {rounds}
            </span>
          )}
        </span>
        {two && (
          <span className="xb-meta">
            <span className="xb-state">{WORD[th]}</span>
            <span className="xb-rounds">
              <Repeat2 aria-hidden className="size-3" />
              {rounds} round{rounds === 1 ? '' : 's'}
            </span>
            {st && (
              <span className="xb-stance" data-s={st}>
                {st === 'accept' ? 'Accepting' : st === 'push' ? 'Pushing back' : 'Asked the agent'}
              </span>
            )}
            {n.endorse && (
              <span className="xb-faces">
                {n.endorse.slice(0, p.w < 230 ? 1 : 3).map((w) => (
                  <Face key={w.login} who={w} />
                ))}
              </span>
            )}
          </span>
        )}
        {/* a card with the room for it (a tall board: mapLayout CARD_ROOMY) says its last turns: theirs, then ours */}
        {/* (always in a two-line card, cut by its height: opening and closing it only moves its edge, nothing pops) */}
        {two && onBoard && (
          <span className="xb-turns">
            <span className="xb-turn">
              {n.who && <Face who={n.who} />}
              <span>{summaryOf(n.said ?? n.title)}</span>
            </span>
            {/* its turns after the ask: the last two, what came before them folded into one count (a long thread stays
                one card high; the count opens the whole thread in Activity) */}
            {(() => {
              const later = (n.log ?? []).filter((u) => u.kind !== 'asked')
              const mine = (n.turns?.turns ?? []).map((t) => `${t.text}${t.held ? ' · held for the agent' : ''}`)
              const rows = [
                ...later.map((u) => ({
                  ours: u.kind !== 'reviewer',
                  text: u.kind === 'drafted' && n.draft ? `Reply drafted: ${summaryOf(n.draft)}` : UPDATE_WORD[u.kind],
                })),
                ...mine.map((text) => ({ ours: true, text })),
              ]
              const shown = rows.slice(-2),
                before = rows.length - shown.length
              return (
                <>
                  {before > 0 && (
                    <span className="xb-turn" data-fold="">
                      +{before} earlier turn{before === 1 ? '' : 's'}
                    </span>
                  )}
                  {shown.length ? (
                    shown.map((r, i) => (
                      <span key={i} className="xb-turn" data-ours={r.ours ? '' : undefined}>
                        {r.ours ? (
                          <span className="xb-face" data-v="me" aria-hidden>
                            Y
                          </span>
                        ) : (
                          n.who && <Face who={n.who} />
                        )}
                        <span>{r.text}</span>
                      </span>
                    ))
                  ) : (
                    <span className="xb-turn" data-ours="">
                      <span className="xb-face" data-v="me" aria-hidden>
                        Y
                      </span>
                      <span>Nothing from us yet</span>
                    </span>
                  )}
                </>
              )
            })()}
          </span>
        )}
      </>
    )
    return (
      <div
        key={p.id}
        data-id={p.id}
        data-key={n.key}
        {...(addrOf.get(n.key) ? attrsOf(addrOf.get(n.key)!) : {})}
        data-big={p.big ? '' : undefined}
        data-tile={p.tile ? '' : undefined}
        data-refs={p.tile?.refs || p.tile?.notes !== undefined ? '' : undefined}
        data-rows={p.type === 'card' && p.open ? '' : undefined}
        className={`xb-${p.type}${th ? ' xb-thread' : ''}`}
        data-kind={n.kind}
        data-tone={n.tone}
        data-zoom={laid.zoom === n.key && p.type === 'region' ? '' : undefined}
        data-lit={lit ? '' : undefined}
        data-path={!lit && pathOn.has(n.key) ? '' : undefined}
        data-press={tv?.click === n.key ? '' : undefined}
        data-hot={hotNode === n.key ? '' : undefined}
        data-mark={markNode === n.key ? '' : undefined}
        data-touch={touchNodes.has(n.key) ? (touch?.length ? 'hover' : 'pulse') : undefined}
        data-temp={isDrawn(n) && !n.keep ? '' : undefined}
        data-drawn={isDrawn(n) ? '' : undefined}
        data-live={vis && page === n.key ? '' : undefined}
        data-quiet={n.quiet ? '' : undefined}
        data-state={n.state}
        data-size={
          th ? (two ? 'm' : 's') : map && p.type === 'card' ? (p.h < 40 ? 's' : p.h < 60 ? 'm' : 'l') : undefined
        }
        data-map={map ? '' : undefined}
        data-rs={rs ? '' : undefined}
        data-tall={p.type === 'line' && !p.tile && p.h >= 44 ? '' : undefined}
        data-dim={p.dim ? '' : undefined}
        data-rel={rel(n) ? '' : undefined}
        data-about={focusBox === n.key ? '' : undefined}
        data-opens={th && two && onBoard ? '' : undefined}
        style={
          {
            ...at(p),
            ...(rs ? { '--rs': `${rs}rem` } : {}),
            '--b':
              (n.red && p.type !== 'card' ? 1 : 0) +
              ((p.type === 'line' || (p.type === 'region' && laid.zoom !== n.key)) && kids > 0 && !p.tile ? 1 : 0) +
              (n.tone && n.kind !== 'component' && !n.state && p.type !== 'row' ? 0.4 : 0),
          } as CSSProperties
        }
        onPointerEnter={
          map || n.kind === 'thread' || n.kind === 'file' || n.kind === 'folder' ? () => setOver(n.key) : undefined
        }
        onPointerLeave={() => setOver((o) => (o === n.key ? undefined : o))}
      >
        <Btn
          variant="bare"
          className="xb-hit"
          tabIndex={cur === n.key || (!cur && n.key === on) ? 0 : -1}
          aria-expanded={kids && laid.zoom !== n.key && !th ? !!p.open : undefined}
          tip={th ? [n.who?.login, n.sub].filter(Boolean).join(' · ') || undefined : undefined}
          aria-label={
            th
              ? `${n.sev ? `${n.sev}: ` : ''}${n.title}. ${WORD[th]}, ${rounds} round${rounds === 1 ? '' : 's'}${n.sub ? `, ${n.sub}` : ''}`
              : `${n.title}${n.sub ? `: ${n.sub}` : ''}${kids ? `, ${kids} inside` : ''}`
          }
          onClick={() => toggle(n.key)}
          onDoubleClick={() => focusOn(n.key)}
          onFocus={() => setCur(n.key)}
        >
          {threadBody || (
            <>
              <span className="xb-top">
                {p.tile?.n !== undefined && (
                  <span className="xb-tile-n" aria-hidden>
                    {p.tile.n}
                  </span>
                )}
                {p.type === 'row' &&
                  (kids > 0 ? (
                    <ChevronRight aria-hidden className="xb-chev size-3 shrink-0" data-open={p.open ? '' : undefined} />
                  ) : (
                    <i className="xb-chev-gap" aria-hidden />
                  ))}
                {p.tile?.n === undefined && <I aria-hidden className="size-3.5 shrink-0" />}
                {n.who && p.type !== 'row' && !(map && p.type === 'card') && <Face who={n.who} />}
                <span className="xb-name">{n.title}</span>
                {n.term?.proved && <ProvedMark r={n.term.proved.result} />}
                {n.term?.change && n.term.change !== 'same' && p.type !== 'region' && (
                  <span className="xb-change" data-c={n.term.change}>
                    {n.term.change}
                  </span>
                )}
                {!grouped && !!n.red && p.type !== 'card' && (
                  <span className="xb-red" aria-label={`${n.red} open concern${n.red === 1 ? '' : 's'}`}>
                    {n.red}
                  </span>
                )}
                {n.endorse &&
                  p.type === 'card' &&
                  (() => {
                    const most = map && p.w < 230 ? 1 : map && p.h < 40 ? 2 : 3
                    return (
                      <span className="xb-faces">
                        {n.endorse.slice(0, most).map((w) => (
                          <Face key={w.login} who={w} />
                        ))}
                        {n.endorse.length > most && <span className="xb-more-faces">+{n.endorse.length - most}</span>}
                      </span>
                    )
                  })()}
                {n.state && p.type === 'card' && p.h < 40 && !map && <span className="xb-state">{WORD[n.state]}</span>}
                {n.prs &&
                  n.prs.length > 0 &&
                  (() => {
                    // the PRs that serve it, each its number in its role's colour (as many as the box has room for)
                    const most = Math.max(1, Math.floor((p.w - 150) / 34))
                    return (
                      <span className="xb-prs">
                        {n.prs.slice(0, most).map((x) => (
                          <i key={x.n} data-role={x.role} aria-label={`#${x.n} ${ROLE_WORD[x.role].toLowerCase()}`}>
                            {x.n}
                          </i>
                        ))}
                        {n.prs.length > most && <span className="xb-more-faces">+{n.prs.length - most}</span>}
                      </span>
                    )
                  })()}
                {n.people && p.type !== 'row' && p.type !== 'line' && !(map && p.type === 'region') && p.w > 260 && (
                  <span className="xb-faces">
                    {n.people.slice(0, 4).map((w) => (
                      <Face key={w.login} who={w} mark={w.state} />
                    ))}
                  </span>
                )}
                {(p.type === 'row' || (p.type === 'region' && laid.zoom !== n.key)) &&
                  n.sub &&
                  n.kind !== 'drawn' &&
                  // (a status chip in front of the subtitle ("Todo · the agent read…") keeps its words; only the subtitle gives way)
                  (() => {
                    const cut = n.sub.indexOf(' · ')
                    return cut > 0 && cut <= 16 ? (
                      <>
                        <span className="xb-sub-lead">{n.sub.slice(0, cut)}</span>
                        <span className="xb-sub-inline">{n.sub.slice(cut + 3)}</span>
                      </>
                    ) : (
                      <span className="xb-sub-inline">{n.sub}</span>
                    )
                  })()}
                {!grouped && n.tone && n.kind !== 'component' && !n.state && p.type !== 'row' && (
                  <i className="xb-tone" aria-hidden />
                )}
              </span>
              {tile}
              {p.type === 'line' &&
                map &&
                !p.tile &&
                p.h >= 44 &&
                n.term?.proof?.[0] &&
                !(n.term.kind === 'file' && !n.term.proof[0].lines) && (
                  <span className="xb-sub">
                    <code className="xb-file">
                      {n.term.kind === 'file'
                        ? `lines ${n.term.proof[0].lines ?? ''}`
                        : `${n.term.proof[0].file.split('/').pop()}${n.term.proof[0].lines ? ` ${n.term.proof[0].lines}` : ''}`}
                    </code>
                  </span>
                )}
              {p.type === 'card' && n.state && p.h >= 40 && !(map && p.h < 60) && (
                <span className="xb-sub xb-sub-state">
                  <span>{n.sub}</span>
                  <span className="xb-state">{WORD[n.state]}</span>
                </span>
              )}
              {p.type === 'card' && map && p.h >= 60 && !!n.log?.length && (
                <span className="xb-iters" aria-label="What happened, in order">
                  {n.log.slice(-4).map((u, i) => {
                    const U = UPD_ICON[u.kind]
                    return (
                      <span key={i} className="xb-iter" data-kind={u.kind}>
                        {i > 0 && <ChevronRight aria-hidden className="size-2.5 text-fg-4" />}
                        <U aria-hidden className="size-3" />
                        {UPDATE_WORD[u.kind]}
                      </span>
                    )
                  })}
                </span>
              )}
              {p.type === 'card' &&
                !n.state &&
                (n.text ?? n.sub) &&
                !(p.big && detail && detail.toLowerCase().includes((n.text ?? n.sub)!.toLowerCase())) && (
                  <span className="xb-sub">{n.text ?? n.sub}</span>
                )}
              {detail && <span className="xb-detail">{detail}</span>}
              {p.type === 'row' && n.kind === 'drawn' && n.text && <span className="xb-sub">{n.text}</span>}
            </>
          )}
        </Btn>
        {p.tile?.refs && n.term && <TileRefs t={n.term} />}
        {/* its notes, open: in the card itself, in the room the layout made for them */}
        {p.tile?.notes !== undefined && (
          <div className="xb-tile-notes" style={{ height: p.tile.notes }}>
            <BoxNotes n={n} focus onClose={() => notesOpen.set(n.key, false)} />
          </div>
        )}
        {/* the thread you are on: whole in the Details pane's lower half when that pane shows, else the opened
            card's last row is your turn */}
        {th && view.at === n.key && slot
          ? createPortal(<ThreadFocus n={n} state={n.state ? WORD[n.state] : ''} />, slot)
          : th && p.h >= 150 && <MyTurn thread={n.thread} />}
        {vis && p.h >= 72 && (
          <Visual
            name={n.title}
            brief={n.visual?.brief}
            at={n.visual?.ref}
            live={page === n.key}
            onState={(st) => setVisual((v) => (v[n.key] === st ? v : { ...v, [n.key]: st }))}
          />
        )}
        <span className="xb-side">
          {map && n.kind !== 'thread' && n.kind !== 'visual' && n.key !== SETTLED && (
            <NotePin n={n} inCard={!!p.tile} />
          )}
          {!!redN && (
            <span className="xb-red" aria-label={`${redN} open concern${redN === 1 ? '' : 's'}`}>
              {redN}
            </span>
          )}
          {pinPill(n.key)}
          {!!kidsN && kidsN !== redN && (
            <span className="xb-count" aria-hidden>
              {kidsN}
            </span>
          )}
          {toneOn && <i className="xb-tone" aria-hidden />}
          {isDrawn(n) && !basic && keepMenu(n)}
          {n.open && p.type !== 'row' && (
            <Button
              variant="ghost"
              size="sm"
              icon={n.open.icon === 'run' ? Play : ArrowUpRight}
              label={n.open.label}
              onClick={n.open.go}
            />
          )}
        </span>
      </div>
    )
  }
  const cardIds = new Set(laid.items.filter((i) => i.type === 'card').map((i) => `wire:${i.node}`))
  const maker = !onMap ? makerAt(shownLaid.items, (k) => visual[k] === 'making') : undefined
  const zoomed = laid.zoom ? tree.nodes.get(laid.zoom) : undefined,
    zr = laid.zoom ? laid.items.find((i) => i.id === laid.zoom) : undefined
  // the view's three controls, in the board's head: out, in, the whole map (their keys in their tips)
  const viewCtl = (
    <div className="xb-zoom" role="group" aria-label="Zoom">
      <Button
        variant="ghost"
        size="sm"
        icon={ZoomOut}
        label="Zoom out"
        keys={K.boardZoomOut}
        tipSide="bottom"
        disabled={pan.rest.k <= pan.min + 0.001}
        onClick={() => pan.zoomBy(1 / K_STEP)}
      />
      <Button
        variant="ghost"
        size="sm"
        icon={ZoomIn}
        label="Zoom in"
        keys={K.boardZoomIn}
        tipSide="bottom"
        disabled={pan.rest.k >= K_MAX - 0.001}
        onClick={() => pan.zoomBy(K_STEP)}
      />
      <Button
        variant="ghost"
        size="sm"
        icon={Scan}
        label="Fit"
        keys={K.boardFit}
        tipSide="bottom"
        onClick={() => pan.fit()}
      />
    </div>
  )
  // the way back on the map: the whole work › the term in view › the part opened in it, each a click back to it
  const wayBack = () => {
    const top = tree.roots[0],
      F = laid.zoom ?? top
    const opened = [...view.open].find(
      (k) => tree.nodes.get(k)?.parent === F && laid.items.some((i) => i.node === k && i.type === 'region'),
    )
    const crumbs = [...pathTo(tree, F), ...(opened ? [opened] : [])]
    const show = (c: string) => {
      const p = tree.nodes.get(c)?.parent
      setHand(
        c === top
          ? { open: new Set(), closed: new Set() }
          : { focus: p === top ? undefined : p, open: new Set([c]), closed: new Set() },
      )
      setCur(c)
    }
    if (crumbs.length <= 1) return null
    // a narrow head has room for one step back
    if (fieldW < 1100) {
      const up = crumbs.at(-2)!
      return (
        <Button
          variant="ghost"
          size="sm"
          icon={CornerLeftUp}
          label={`Up to ${tree.nodes.get(up)?.title}`}
          onClick={() => show(up)}
        />
      )
    }
    // the middle of a long way back folds into one "…" menu before any word is cut
    const mid = crumbs.length > 2 ? crumbs.slice(0, -2) : [],
      shown = mid.length ? ['…', ...crumbs.slice(-2)] : crumbs
    return (
      <nav className="xb-crumbs" aria-label="Where you are on the map">
        {shown.map((c, i) => (
          <span key={c} className="xb-crumb">
            {i > 0 && <ChevronRight aria-hidden className="size-3 text-fg-4" />}
            {c === '…' ? (
              <Menu
                variant="ghost"
                size="sm"
                label={`${mid.length} more levels`}
                items={mid.map((m) => ({ id: m, label: tree.nodes.get(m)?.title ?? m, onSelect: () => show(m) }))}
              >
                …
              </Menu>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                aria-current={i === shown.length - 1 ? 'location' : undefined}
                onClick={() => show(c)}
              >
                <span className="truncate">{tree.nodes.get(c)?.title}</span>
              </Button>
            )}
          </span>
        ))}
      </nav>
    )
  }
  const boardHead = (
    <BoardHead
      pages={pages}
      at={page}
      go={turnTo}
      left={map && onMap && wayBack()}
      right={
        onMap && (
          <>
            {/* written from things that have since moved: said here, with the way to write it again (kit/Rests.tsx) */}
            {updating ? (
              <Tip text={updating.tip}>
                <span role="status" className="xb-updating">
                  <i aria-hidden />
                  {updating.words}
                </span>
              </Tip>
            ) : (
              map && <Outdated />
            )}
            {fieldW >= 1100 && viewCtl}
            {map && fieldW >= 1100 && (
              <Tabs
                size="sm"
                label="Lens"
                value={map.lens}
                onChange={(v) => map.setLens(v as Lens)}
                options={[
                  { id: 'business', label: 'Business' },
                  { id: 'technical', label: 'Technical' },
                ]}
              />
            )}
          </>
        )
      }
    />
  )
  return (
    <NotesOpenCtx.Provider value={notesOpen}>
      <div
        ref={outer}
        className="xb"
        data-docked={docked ? '' : undefined}
        data-touring={tour ? '' : undefined}
        data-map={map ? '' : undefined}
      >
        {/* (a ticket's head goes across the whole pane, its block is capped; the map's lies over the map) */}
        {!map && boardHead}
        <i ref={overEl} aria-hidden className="xb-over" />
        <div
          ref={root}
          className="xb-stage"
          tabIndex={-1}
          data-glide={glide ? '' : undefined}
          data-focus={focusBox !== undefined ? 'thread' : undefined}
          style={{
            ...(glide ? ({ '--glide-ms': `${glide}ms` } as CSSProperties) : {}),
            // (the map keeps the room the folded lane leaves it: the lane opened covers its foot, it never re-lays the map)
            ...(laneMode && dim.total > 0 && dockH !== undefined
              ? { flex: 'none', height: dim.total - Math.min(dockH, FOLD_H) }
              : {}),
            ...(side ? { marginRight: SIDE_W } : {}),
          }}
          data-board-keys={picking ? 'boxes' : ''}
          onKeyDown={onKey}
        >
          {area.w > 0 && (
            <>
              <div className="bp-pages">
                <div className="bp-page" data-side={sideOf(MAP, page, pages)} inert={!onMap}>
                  {/* the page's reads have not landed: said in the frame's middle after a beat (a fast load shows nothing) */}
                  {loading && (
                    <p role="status" className="xb-loading">
                      <i aria-hidden />
                      Loading the board
                    </p>
                  )}
                  {/* the map's own layer: everything laid out in its coordinates, moved and scaled as one (the view) */}
                  <div ref={layer} className="xb-view">
                    {!loading && (
                      <>
                        <svg className="xb-wires" width={Math.max(0, fieldW)} height={boardH} aria-hidden>
                          {laid.wires
                            .filter((w) => !cardIds.has(w.id))
                            .map((w) => (
                              <path
                                key={w.id}
                                d={w.d}
                                data-k={w.kind}
                                markerEnd={w.kind ? 'url(#xb-arrow)' : undefined}
                              />
                            ))}
                        </svg>
                        {laid.items
                          .filter((p) => !isVis(p) && (p.type === 'region' || p.type === 'line' || p.type === 'text'))
                          .map(item)}
                        <svg className="xb-wires" width={Math.max(0, fieldW)} height={boardH} aria-hidden>
                          {laid.wires
                            .filter((w) => cardIds.has(w.id))
                            .map((w) => (
                              <path
                                key={w.id}
                                d={w.d}
                                data-k={w.kind}
                                data-dim={w.dim ? '' : undefined}
                                data-on={
                                  w.id === `wire:${over}` ||
                                  (!!over &&
                                    !!tree.nodes.get(w.id.slice(5))?.parent &&
                                    (tree.nodes.get(w.id.slice(5))!.parent === over ||
                                      tree.nodes.get(w.id.slice(5))!.parent!.startsWith(`${over}/`))) ||
                                  w.id === `wire:${cur}` ||
                                  (pick?.at === 'node' && w.id === `wire:${pick.key}`)
                                    ? ''
                                    : undefined
                                }
                                markerStart={w.kind === 'red' ? 'url(#xb-dot-red)' : undefined}
                                markerEnd={
                                  w.kind === 'red' ? 'url(#xb-arrow-red)' : w.kind ? 'url(#xb-arrow)' : undefined
                                }
                              />
                            ))}
                        </svg>
                        {laid.items.filter((p) => !isVis(p) && p.type === 'card').map(item)}
                        {laid.items
                          .filter((p) => !isVis(p) && (p.type === 'row' || p.type === 'note' || p.type === 'more'))
                          .map(item)}
                        {ghosts.map((g) => (
                          <div key={`ghost:${g.id}`} aria-hidden className={`xb-${g.type} xb-ghost`} style={at(g)} />
                        ))}
                        <svg className="xb-edges" width={Math.max(0, fieldW)} height={boardH} aria-hidden>
                          <defs>
                            <marker
                              id="xb-arrow"
                              viewBox="0 0 8 8"
                              refX="7"
                              refY="4"
                              markerWidth="7"
                              markerHeight="7"
                              orient="auto-start-reverse"
                            >
                              <path d="M0 0 L8 4 L0 8 z" className="xb-arrowhead" />
                            </marker>
                            <marker
                              id="xb-arrow-red"
                              viewBox="0 0 8 8"
                              refX="7"
                              refY="4"
                              markerWidth="7"
                              markerHeight="7"
                              orient="auto-start-reverse"
                            >
                              <path d="M0 0 L8 4 L0 8 z" className="xb-arrowhead-red" />
                            </marker>
                            <marker
                              id="xb-dot-red"
                              viewBox="0 0 6 6"
                              refX="3"
                              refY="3"
                              markerWidth="5"
                              markerHeight="5"
                            >
                              <circle cx="3" cy="3" r="3" className="xb-arrowhead-red" />
                            </marker>
                          </defs>
                          {routed.map(({ l, r }) => (
                            <path
                              key={l.id}
                              d={r.d}
                              data-temp={l.keep ? undefined : ''}
                              data-on={view.at === l.from || view.at === l.to ? '' : undefined}
                              markerEnd="url(#xb-arrow)"
                            />
                          ))}
                        </svg>
                        {routed.map(({ l, r }) =>
                          !l.label ? null : r.label ? (
                            <span
                              key={`label:${l.id}`}
                              className="xb-link-label"
                              data-temp={l.keep ? undefined : ''}
                              style={{ transform: `translate(${r.label.x}px, ${r.label.y}px) translate(-50%, -50%)` }}
                            >
                              {l.label}
                            </span>
                          ) : (
                            <Tip key={`label:${l.id}`} text={l.label}>
                              <span
                                className="xb-link-hit"
                                style={{ transform: `translate(${r.hover.x}px, ${r.hover.y}px) translate(-50%, -50%)` }}
                              />
                            </Tip>
                          ),
                        )}
                      </>
                    )}
                    {zoomed && zr && !map && (
                      <Button
                        variant="ghost"
                        size="sm"
                        keys={K.boardOut}
                        tip="Back out: the whole board"
                        className="xb-back"
                        style={{ transform: `translate(${zr.x + zr.w - 8}px, ${zr.y + 4}px) translateX(-100%)` }}
                        onClick={back}
                      >
                        {zoomed.parent ? `Up to ${tree.nodes.get(zoomed.parent)?.title}` : 'All of it'}
                      </Button>
                    )}
                    {!docked && !loading && (
                      <section
                        ref={boxRef}
                        className="xb-box"
                        aria-label="The agent"
                        aria-live="polite"
                        style={{
                          width: bw,
                          maxHeight: Math.min(BOX_MAX, boardH - 24),
                          transform: `translate(${placed?.x ?? fieldW}px, ${placed?.y ?? 12}px)`,
                        }}
                      >
                        {box}
                      </section>
                    )}
                  </div>
                </div>
                {domain && (
                  <div className="bp-page" data-reads data-side={sideOf(DOMAIN, page, pages)} inert={page !== DOMAIN}>
                    {domain}
                  </div>
                )}
                {/* (each picture's frame stays mounted while its page waits beside, so it never loads twice) */}
                {pictures.map((n) => (
                  <div key={n.key} className="bp-page" data-side={sideOf(n.key, page, pages)} inert={page !== n.key}>
                    <div className="xb-view">
                      {item(pictureAt(n.key))}
                      {maker && page === n.key && <Maker x={maker.x} y={maker.y} />}
                    </div>
                  </div>
                ))}
              </div>
              {map && boardHead}
              <div
                className="xb-pointer"
                // (there to show something or while an agent works on this item; never in a page's first moment)
                data-away={ptrOn ? undefined : ''}
                data-click={tv?.click ? '' : undefined}
                data-mode={ptr.mode}
                data-thinking={thinking ? '' : undefined}
                data-near={ptip.x > fieldW - 280 ? '' : undefined}
                ref={ptrEl} // (its transform is the player's: written by the trip's frames or the anchor, never by React)
                aria-hidden
              >
                <svg viewBox="0 0 20 22" className="xb-cursor">
                  <path d="M2 1.5 L2 17.5 L6.4 13.6 L9.4 20.2 L12.4 18.9 L9.5 12.4 L15.6 12.2 Z" />
                </svg>
                <i className="xb-ring" aria-hidden />
                <span ref={tagRef} className="xb-tag" style={{ transform: `translate(${tagAt.x}px, ${tagAt.y}px)` }}>
                  {ptr.mode === 'idle' ? (
                    ptr.tag
                  ) : (
                    <>
                      <Spinner size="sm" />
                      {ptr.tag}
                      {ptr.mode === 'working' && since && <Ticking since={since} />}
                    </>
                  )}
                  {thinking && talk && (
                    // your words ride the tag, on the side away from the box the pointer is on: never over the tag, the box or the status pill
                    <span className="xb-say xb-say-mine" data-side="br" data-up={tagAt.y < 0 ? '' : undefined}>
                      <span className="xb-say-text">{plain(talk.ask).slice(0, 160)}</span>
                    </span>
                  )}
                </span>
              </div>
            </>
          )}
        </div>
        {tour && skipNote && (
          <span className="sr-only" role="status">
            {skipNote}
          </span>
        )}
        {area.w > 0 && tour && stepOn && (
          // the step's text beside the pointer, in the agent's voice: whole (it scrolls inside itself past its height)
          // the agent talking from its pointer: one layer that travels with it (the same move), its text when it is there
          <div
            ref={followEl}
            className="xb-tourfollow"
            data-shown={shown}
            data-words={words.length}
            data-step={tour.i + 1}
            data-steps={tour.steps.length}
            data-mode={tour.mode}
          >
            <section
              ref={cardRef}
              className="xb-say"
              data-side={cardAt.side}
              data-far={far ? '' : undefined}
              data-travel={travel ? '' : undefined}
              aria-label={`The agent, step ${tour.i + 1} of ${tour.steps.length}`}
              aria-live="polite"
              style={{
                maxWidth: Math.round(Math.max(200, Math.min(320, Math.max(ptip.x, fieldW - ptip.x) - 20))),
                transform: travel ? 'translate(12px, 12px)' : `translate(${cardAt.x}px, ${cardAt.y}px)`,
              }}
            >
              {travel ? (
                <span className="xb-say-wait" aria-hidden>
                  …
                </span>
              ) : (
                <>
                  {/* (every word is there from the first frame, those not written yet unseen: the bubble has its final size at once) */}
                  <p className="xb-say-text">
                    {words.map((w, i) => (
                      <span
                        key={i}
                        className={w.lead ? 'xb-say-lead' : undefined}
                        data-unseen={i >= shown ? '' : undefined}
                        data-caret={i === shown - 1 && shown < words.length ? '' : undefined}
                      >
                        {i > 0 && ' '}
                        {w.code ? <code>{w.text}</code> : w.text}
                      </span>
                    ))}
                  </p>
                </>
              )}
            </section>
          </div>
        )}
        {docked && !map && (
          <section ref={boxRef} className="xb-dock" aria-label="The agent" aria-live="polite">
            {box}
          </section>
        )}
        {ch && ch.sig === sig && !tour && (trailOn || !playing) && (
          // the step trail and the replay control: an overlay on the board's foot (absolute, nothing under it moves). The step now, the
          // last three faintly; once it has ended the lines fade and the replay icon stays until the next exchange
          <div
            className="xb-trail"
            data-state={playing ? 'playing' : 'done'}
            data-fade={!playing && !trailOn ? '' : undefined}
            style={{ bottom: (laneMode ? (dockH ?? 0) : 0) + 12 }}
          >
            <div className="xb-trail-lines" aria-live="polite" aria-label="What the agent is changing on the board">
              {[3, 2, 1, 0].map((age) => {
                const t = ch.frame.trail.find((x) => x.age === age)
                return (
                  <p key={age} className="xb-trail-line" data-age={age} data-on={t ? '' : undefined}>
                    {t && <span className="xb-trail-dot" aria-hidden />}
                    {t?.label ?? ''}
                  </p>
                )
              })}
            </div>
            <div className="xb-trail-foot">
              {!playing && (
                <Button variant="ghost" size="sm" icon={RotateCcw} label="Replay the changes" onClick={replay} />
              )}
            </div>
          </div>
        )}
        {lanePaned &&
          nextSlot &&
          createPortal(<LaneFoldCtx.Provider value={false}>{rest}</LaneFoldCtx.Provider>, nextSlot)}
        {laneMode && (
          <section
            ref={boxRef}
            className="xb-dock"
            data-lane
            data-open={open ? '' : undefined}
            data-map
            data-reviews={laneRevs ? '' : undefined}
            aria-label="The agent"
            aria-live="polite"
            data-side={side ? '' : undefined}
            hidden={lanePaned || undefined}
            style={side ? undefined : { height: dockH }}
          >
            <div ref={inner} className="xb-dock-in">
              {tour ? (
                <p className="xb-tourline">
                  <MessageCircleQuestion aria-hidden className="size-3.5 shrink-0" />
                  <span className="xb-tourline-ask">{plain(tour.ask)}</span>
                  {/* the tour's one status: where it is (dots, a click goes there; past seven "2 / 12"), and play, pause or replay */}
                  {tour.steps.length > 7 ? (
                    <span className="xb-tourline-n" aria-live="polite">
                      {tour.i + 1} / {tour.steps.length}
                    </span>
                  ) : (
                    <span className="xb-say-steps" role="group" aria-label="Steps">
                      {tour.steps.map((_, i) => (
                        <Button
                          key={i}
                          variant="ghost"
                          size="sm"
                          className="xb-say-step"
                          aria-label={`Step ${i + 1} of ${tour.steps.length}`}
                          aria-current={i === tour.i ? 'step' : undefined}
                          onClick={() => goStep(i)}
                        >
                          <i />
                        </Button>
                      ))}
                      <span className="cur-count">
                        {tour.i + 1} / {tour.steps.length}
                      </span>
                    </span>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="xb-tourline-play"
                    data-mode={tour.mode}
                    icon={tour.mode === 'playing' ? Pause : tour.mode === 'done' ? RotateCcw : Play}
                    label={
                      tour.mode === 'playing' ? 'Pause the tour' : tour.mode === 'done' ? 'Replay the tour' : 'Play on'
                    }
                    keys={K.boardPlay}
                    onClick={() => act({ do: 'toggle' })}
                  />
                  {onGo && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="xb-tourline-go"
                      icon={ActivityIcon}
                      tip="Read it in the Activity"
                      onClick={() => onGo(tour.chapter)}
                    >
                      Activity
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    label="Leave the tour"
                    keys={K.boardOut}
                    icon={X}
                    onClick={() => setTour(undefined)}
                  />
                </p>
              ) : lanePaned ? null : !pick && rest ? (
                <LaneFoldCtx.Provider value={!open}>
                  {laneRevs ? <LaneReviewsCtx.Provider value={laneRevs}>{rest}</LaneReviewsCtx.Provider> : rest}
                </LaneFoldCtx.Provider>
              ) : !open ? (
                <p className="xb-lane-line">
                  {pick?.at === 'talk' && talk ? (
                    <>
                      <MessageCircleQuestion aria-hidden className="size-3.5 shrink-0" />
                      <span className="xb-lane-path">
                        {talk.kind === 'you' ? 'You asked' : 'Run'} · {talk.n}
                      </span>
                      <b className="xb-lane-title">{plain(talk.ask)}</b>
                    </>
                  ) : picked ? (
                    <>
                      {(() => {
                        const I = iconOf(picked, true)
                        return <I aria-hidden className="size-3.5 shrink-0" />
                      })()}
                      {pathTo(tree, picked.key).length > 2 && (
                        <span className="xb-lane-path">
                          <span>
                            {pathTo(tree, picked.key)
                              .slice(1, -1)
                              .map((k) => tree.nodes.get(k)?.title)
                              .join(' › ')}
                          </span>
                          <ChevronRight aria-hidden className="size-3 text-fg-4" />
                        </span>
                      )}
                      <b className="xb-lane-title">{picked.title}</b>
                      {!!extras?.threads.length && (
                        <span className="nx-fold-n">
                          <MessagesSquare aria-hidden className="size-3" />
                          {extras.threads.length}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="xb-lane-path">{onNode?.title ?? 'This work'}</span>
                  )}
                </p>
              ) : extras ? (
                <div className="xb-extras" key={picked!.key}>
                  {extras.threads.length > 0 && (
                    <section>
                      <h4>
                        <MessagesSquare aria-hidden className="size-3.5" />
                        Threads on it
                      </h4>
                      <ul>
                        {extras.threads.slice(0, 6).map((n) => (
                          <li key={n.key}>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="nx-rev-hit"
                              onClick={() => setPick({ at: 'node', key: n.key, q: 'what' })}
                            >
                              <i className="nx-rev-dot" data-sev={n.sev} aria-hidden />
                              <span className="nx-rev-say">{summaryOf(n.said ?? n.title)}</span>
                            </Button>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                  {extras.proved && (
                    <section>
                      <h4>
                        <ProvedMark r={extras.proved.result} />
                        Check
                      </h4>
                      <ProvedLines p={extras.proved} />
                    </section>
                  )}
                  {extras.proof.length > 0 && (
                    <section>
                      <h4>
                        <FileCode aria-hidden className="size-3.5" />
                        Proof
                      </h4>
                      <ul>
                        {extras.proof.slice(0, 6).map((p, i) => (
                          <li key={i}>
                            <FileRef file={p.file} lines={p.lines} />
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                  {extras.links.length > 0 && (
                    <section>
                      <h4>
                        <ArrowUpRight aria-hidden className="size-3.5" />
                        Links
                      </h4>
                      <ul>
                        {extras.links.slice(0, 6).map((l, i) => (
                          <li key={i}>
                            {tree.nodes.get(l.to)?.title ?? l.to}
                            {l.label ? ` · ${l.label}` : ''}
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                  {extras.log.length > 0 && (
                    <section>
                      <h4>
                        <Repeat2 aria-hidden className="size-3.5" />
                        What happened
                      </h4>
                      <span className="xb-iters">
                        {extras.log.slice(-6).map((u, i) => {
                          const U = UPD_ICON[u.kind]
                          return (
                            <span key={i} className="xb-iter" data-kind={u.kind}>
                              {i > 0 && <ChevronRight aria-hidden className="size-2.5 text-fg-4" />}
                              <U aria-hidden className="size-3" />
                              {UPDATE_WORD[u.kind]}
                            </span>
                          )
                        })}
                      </span>
                    </section>
                  )}
                </div>
              ) : (
                box
              )}
            </div>
            {!tour && (
              <span className="xb-dock-acts">
                {pick && (
                  <Button
                    variant="ghost"
                    size="sm"
                    label={rest ? 'Back to Next' : 'Close'}
                    keys={K.boardOut}
                    icon={X}
                    onClick={() => setPick(undefined)}
                  />
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  icon={open ? ChevronDown : ChevronUp}
                  label={open ? 'Hide details' : 'Show details'}
                  keys={K.boardDiff}
                  tip={canOpen ? undefined : 'Nothing here the map does not already show'}
                  disabled={!canOpen}
                  aria-expanded={open}
                  onClick={() => setLane(!laneOpen)}
                />
              </span>
            )}
          </section>
        )}
      </div>
    </NotesOpenCtx.Provider>
  )
}

/** How far (px, along x) a sliding element still has to go: where its running transition ends, less where it is now. */
function slideLeft(el: HTMLElement | null): number {
  if (!el || typeof el.getAnimations !== 'function') return 0
  for (const a of el.getAnimations()) {
    const to = a.effect instanceof KeyframeEffect ? a.effect.getKeyframes().at(-1)?.transform : undefined
    if (typeof to !== 'string') continue
    const now = getComputedStyle(el).transform
    return (to === 'none' ? 0 : new DOMMatrix(to).m41) - (now === 'none' ? 0 : new DOMMatrix(now).m41)
  }
  return 0
}

/** The body of a card in `nl` lines: its steps (the rest as "+N"), what triggers it → what follows, its most changed parts as
 *  chips under its sentence, or its sentence and the file it is proved in. Never empty: a Term that says nothing says what it holds. */
/** A file a box rests on: a link to it where the page says where files are read (refs.ts), its name in any case. */
function FileRef({ file, lines }: { file: string; lines?: string }) {
  const href = useContext(RefsCtx)?.(file, lines)
  const words = `${file.split('/').pop()}${lines ? ` ${lines}` : ''}`
  return href ? (
    <Tip text={`Open ${file} on GitHub`} focusable={false}>
      <a
        className="xb-file xb-ref"
        href={href}
        target="_blank"
        rel="noreferrer"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <span className="min-w-0 truncate">{words}</span>
        <ArrowUpRight aria-hidden className="size-3 shrink-0" />
      </a>
    </Tip>
  ) : (
    <code className="xb-file">{words}</code>
  )
}
/** The foot of a card that is read whole: the files it rests on, each to open. */
const TileRefs = ({ t }: { t: Term }) => (
  <span className="xb-tile-refs">
    {tileMore(t).refs.map((r, i) => (
      <FileRef key={i} file={r.file} lines={r.lines} />
    ))}
  </span>
)
function tileBody(t: Term, nl: number, whole = false): ReactNode {
  const b = tileOf(t)
  if (whole && !b.steps && !b.flow) {
    // (the board has room: the card says all it knows, nothing to open to read it)
    const m = tileMore(t),
      chips = m.chips && (
        <span className="xb-tile-chips">
          {m.chips.map((c, i) => (
            <span key={i} className="xb-tile-chip" data-c={c.change && c.change !== 'same' ? c.change : undefined}>
              {c.term}
            </span>
          ))}
          {b.more ? (
            <span className="xb-tile-chip" data-more>
              +{b.more}
            </span>
          ) : null}
        </span>
      )
    return (
      <>
        {chips}
        <span
          className="xb-does"
          style={{ '--n': Math.max(1, nl - (chips ? 2 : 0)) } as CSSProperties}
          data-quiet={b.does ? undefined : ''}
        >
          {b.does ?? holdsOf(t)}
          {m.given && (
            <span className="xb-tile-more">
              <b>Given</b> {m.given}
            </span>
          )}
          {m.gives && (
            <span className="xb-tile-more">
              <b>Gives</b> {m.gives}
            </span>
          )}
        </span>
      </>
    )
  }
  if (b.steps) {
    const total = b.steps.length + (b.more ?? 0),
      can = total <= nl ? total : Math.max(1, nl - 1),
      rest = total - can
    return (
      <ol className="xb-run">
        {b.steps.slice(0, can).map((x, i) => (
          <li key={i}>
            <b>{i + 1}</b>
            {x}
          </li>
        ))}
        {rest > 0 && <li className="xb-run-more">+{rest} more</li>}
      </ol>
    )
  }
  if (b.flow)
    return (
      <span className="xb-does" style={{ '--n': Math.min(2, nl) } as CSSProperties}>
        {b.flow[0]} → {b.flow[1]}
      </span>
    )
  if (b.chips) {
    const chips = nl >= 2 && (
      <span className="xb-tile-chips">
        {b.chips.map((c, i) => (
          <span key={i} className="xb-tile-chip" data-c={c.change && c.change !== 'same' ? c.change : undefined}>
            {c.term}
          </span>
        ))}
        {b.more ? (
          <span className="xb-tile-chip" data-more>
            +{b.more}
          </span>
        ) : null}
      </span>
    )
    const rest = nl - (chips ? 2 : 0)
    return (
      <>
        {chips}
        {b.does && rest > 0 ? (
          <span className="xb-does" style={{ '--n': rest } as CSSProperties}>
            {b.does}
          </span>
        ) : !chips ? (
          <span className="xb-does" style={{ '--n': nl } as CSSProperties}>
            {b.does ?? holdsOf(t)}
          </span>
        ) : null}
      </>
    )
  }
  const file = b.file && nl >= 2
  return (
    <>
      <span
        className="xb-does"
        style={{ '--n': Math.max(1, nl - (file ? 1 : 0)) } as CSSProperties}
        data-quiet={b.does ? undefined : ''}
      >
        {b.does ?? holdsOf(t)}
      </span>
      {file && <code className="xb-file xb-tile-file">{b.file}</code>}
    </>
  )
}

/** A claim's check on its node's head: one icon, its colour the result (the words are in the node's opened body). */
const ProvedMark = ({ r }: { r: 'pass' | 'fail' }) => {
  const P = r === 'pass' ? CircleCheck : CircleX
  return (
    <P
      role="img"
      aria-label={r === 'pass' ? 'Its check passed' : 'Its check failed'}
      className="xb-proved size-3.5 shrink-0"
      data-r={r}
    />
  )
}
/** What was run and what it showed, in mono, one line each. */
const ProvedLines = ({ p }: { p: Proved }) => (
  <p className="xb-proved-lines" data-r={p.result}>
    <code>{p.run}</code>
    {p.evidence && <code>{p.evidence}</code>}
  </p>
)

const STAND_MS = 900 // a page stands this long before an agent's pointer may come in
const SETTLE_MS = 5000 // a page's first reads on a piece of work: what they bring in is not played as an answer
const REVIEW_ROWS = 6 // the rows the lane holds at 900px high (the least urgent fold into +N)
const plain = (s: string) =>
  s
    .replace(/[*_`>#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
function Ticking({ since }: { since: string }) {
  const now = useNow(1000)
  return <span className="xb-tick">{ticking(now - Date.parse(since))}</span>
}
