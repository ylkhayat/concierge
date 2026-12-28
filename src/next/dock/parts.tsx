// The parts of the chat box's toolbar (components/NextSteps.tsx lays them out; dock.css draws them). One row under the
// words:  [ where the words go ▾ ] [ model ▾ ] [ publish ]    one line of status    [ ? ] [ Send ]
// Every control is 28px (--ctl-md) and quiet; the status line is the only place the box says what happened to your words
// (sent, moved, being placed, held, failed) and what the agent of this page is doing. Colour is a 6px dot, never a border.
import { K } from '../../design/shortcuts.ts'
import {
  ArrowUp,
  BookOpen,
  Bot,
  ChevronDown,
  CircleHelp,
  Compass,
  Ellipsis,
  FilePen,
  FolderGit2,
  GitPullRequest,
  Layers,
  Palette,
  SquareKanban,
  Sparkles,
  Waypoints,
  PenLine,
  Reply,
  Split,
  Target,
  Workflow,
  type LucideIcon,
  Plus,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { Routed, RouteTo } from '../../../server/handover.ts'
import type { Lane } from '../../../server/lanes.ts'
import type { Act } from '../../act.ts'
import { Button } from '../../design/Button.tsx'
import { Chip } from '../../design/Chip.tsx'
import { Dot } from '../../design/Dot.tsx'
import { Kbd } from '../../design/Kbd.tsx'
import { Menu, type MenuItem } from '../../design/Menu.tsx'
import { Tip } from '../../design/Tip.tsx'
import { useNow } from '../../lib.ts'
import {
  leftOf,
  live,
  placesFor,
  receiptOf,
  type Journey,
  type Routed as Desked,
  type Target as Place,
} from './desk.ts'
import type { DockHooks } from './hooks.ts'
import type { Kind } from './subject.ts'
import { clockOf } from './watch.ts'

/** Where words can go on a PR or a ticket: the pick's name, its icon and one short line (a menu row is one line). */
export type Pin = Lane | 'auto'
const LANES: Lane[] = ['ship', 'intent', 'understanding']
export const TO: Record<Pin, { label: string; icon: LucideIcon; hint: string }> = {
  auto: { label: 'Pick for me', icon: Split, hint: 'Found from your words' },
  ship: { label: 'The agent', icon: Bot, hint: 'An instruction it acts on' },
  intent: { label: 'Intent', icon: Target, hint: 'What it is meant to do, read-only' },
  understanding: { label: 'Understanding', icon: BookOpen, hint: 'What it does, read-only' },
}
/** As a sentence says it: "Sent to the agent". */
export const WHERE: Record<Lane, string> = { ship: 'the agent', intent: 'Intent', understanding: 'Understanding' }

/** The agent's question the box can answer (ChatFrame.tsx gives it): while `on` the box is its answer. */
export type Asked = { q: string; on: boolean; set: (on: boolean) => void }

/**
 * Where your words go, as one chip at the left of the toolbar: the pick alone ("Pick for me", "The agent", "Conductor";
 * on a list "Ask or go"), its choices one menu away. While the box is the answer to the agent's question the chip says
 * so ("Answering", with the waiting dot; the question in full is its tip) and the menu holds the way out. Where there
 * is nothing to choose it is plain words, not a button.
 */
export function SendTo({
  pin,
  onPin,
  lanes,
  conductor,
  to,
  ask,
  subject,
}: {
  pin: Pin
  onPin: (l: Pin) => void
  /** the page has the agent's lanes (a PR or a ticket); else the box is the shell's own, or a page's one listener */
  lanes: boolean
  conductor?: NonNullable<DockHooks['conductor']>
  /** where plain words go on a page that says it (Plans: "The planner"), in place of "Ask or go" */
  to?: string
  ask?: Asked
  /** the dock's: what the box talks to (subject.ts), named on the chip, and the way back to the page in general */
  subject?: DockHooks['subject']
}) {
  const chip = { variant: 'chip' as const, 'data-size': 'md', 'data-look': 'ghost', side: 'top' as const }
  if (ask?.on)
    return (
      <Menu
        {...chip}
        align="start"
        className="dock-to"
        data-subject={subject ? 'answering' : undefined}
        tip={ask.q}
        tipSide="top"
        items={[
          { heading: 'The agent asked you a question' },
          {
            id: 'tell',
            label: 'Tell it something else',
            icon: PenLine,
            hint: 'Your words go as an instruction',
            onSelect: () => ask.set(false),
          },
        ]}
      >
        <Dot tone="wait" />
        <span className="chip-text">Answering</span>
        <Chevron />
      </Menu>
    )
  const pick = (f: () => void) => () => {
    conductor?.set(false)
    f()
  }
  const here = conductor?.on
    ? { label: 'Conductor', icon: Workflow }
    : lanes
      ? TO[pin]
      : { label: to ?? 'Ask or go', icon: to ? Bot : Compass }
  const items: MenuItem[] = [
    ...(ask
      ? [
          {
            id: 'answer',
            label: 'Answer its question',
            icon: Reply,
            hint: 'The agent waits on you',
            onSelect: () => ask.set(true),
          },
          { separator: true as const },
        ]
      : []),
    ...(lanes
      ? (['auto', ...LANES] as Pin[]).map((l) => ({
          id: l,
          label: TO[l].label,
          icon: TO[l].icon,
          hint: TO[l].hint,
          onSelect: pick(() => onPin(l)),
        }))
      : [
          {
            id: 'ask',
            label: to ?? 'Ask or go',
            icon: to ? Bot : Compass,
            hint: to ? `Your words go to ${to.toLowerCase()}` : 'The assistant answers or takes you there',
            onSelect: pick(() => undefined),
          },
        ]),
    ...(conductor
      ? [
          {
            id: 'conductor',
            label: 'Conductor',
            icon: Workflow,
            hint: 'A goal, drafted as a plan you approve',
            onSelect: () => conductor.set(true),
          },
        ]
      : []),
  ]
  // the dock: the chip names what the box talks to (what a click selected, else General); its menu has the subject, the page
  // in general, then how the words go (the lanes) and Conductor. Its width is kept whatever it names (dock.css)
  if (subject) {
    const s = subject.said
    const how = lanes && pin !== 'auto' ? ` · ${TO[pin].label}` : ''
    // (on the chip the kind is its icon: "Change: Split out crit" is "Split out crit" there, whole in its menu and its label)
    const label = conductor?.on ? 'Conductor' : `${s.label.replace(/^(Change|Plan|Design): /, '')}${how}`
    const Icon = conductor?.on ? Workflow : lanes && pin !== 'auto' ? TO[pin].icon : KIND_ICON[s.kind]
    const where = to
      ? `Your words go to ${to.toLowerCase()}`
      : lanes
        ? 'Your words go to its agent'
        : s.kind === 'general'
          ? 'The assistant answers or takes you there'
          : `Your words are about ${s.label}`
    const rows: MenuItem[] = [
      { heading: 'Talk to' },
      { id: 'subject', label: s.label, icon: KIND_ICON[s.kind], hint: where, onSelect: pick(() => undefined) },
      ...(s.kind !== 'general' && subject.general
        ? [
            {
              id: 'general',
              label: 'General',
              icon: Compass,
              hint: 'The page in general: ask, or go somewhere',
              onSelect: pick(subject.general),
            },
          ]
        : []),
      ...(lanes
        ? [
            { heading: 'How' },
            ...(['auto', ...LANES] as Pin[]).map((l) => ({
              id: l,
              label: TO[l].label,
              icon: TO[l].icon,
              hint: TO[l].hint,
              onSelect: pick(() => onPin(l)),
            })),
          ]
        : []),
      ...(ask
        ? [
            {
              id: 'answer',
              label: 'Answer its question',
              icon: Reply,
              hint: 'The agent waits on you',
              onSelect: () => ask.set(true),
            },
          ]
        : []),
      ...(conductor
        ? [
            { separator: true as const },
            {
              id: 'conductor',
              label: 'Conductor',
              icon: Workflow,
              hint: 'A goal, drafted as a plan you approve',
              onSelect: () => conductor.set(true),
            },
          ]
        : []),
    ]
    return (
      <Menu
        {...chip}
        align="start"
        label={`Talk to: ${conductor?.on ? 'Conductor' : s.label}${how}`}
        className="dock-to"
        data-subject={conductor?.on ? 'conductor' : s.kind}
        items={rows}
      >
        <Icon aria-hidden />
        <span className="chip-text">{label}</span>
        <Chevron />
      </Menu>
    )
  }
  // (one row is no choice: the words alone)
  if (items.length < 2)
    return (
      <Chip size="md" look="ghost" icon={here.icon} label={`Send to: ${here.label}`} className="dock-to">
        {here.label}
      </Chip>
    )
  return (
    <Menu {...chip} align="start" label={`Send to: ${here.label}`} className="dock-to" items={items}>
      <here.icon aria-hidden />
      <span className="chip-text">{here.label}</span>
      <Chevron />
    </Menu>
  )
}
const KIND_ICON: Record<Kind, LucideIcon> = {
  general: Compass,
  pr: GitPullRequest,
  ticket: SquareKanban,
  stack: Layers,
  source: FolderGit2,
  skill: Sparkles,
  change: FilePen,
  plan: Waypoints,
  design: Palette,
}
const Chevron = () => <ChevronDown aria-hidden className="text-fg-4" />

/** What the agent of this page is doing: "Working · reading the diff  0:42". One line; the clock keeps the right end. */
export function Working({ words, since }: { words: string; since?: string }) {
  const now = useNow(1000)
  return (
    <span className="work-working" role="status">
      <Dot tone="run" live />
      {/* (the words are a node of their own, new for each: a changed word is a new thing, not an old one that grew) */}
      <span className="dock-say">
        Working · <span key={words}>{words}</span>
      </span>
      {since && <time className="dock-clock">{clockOf(now - Date.parse(since))}</time>}
    </span>
  )
}

/** Where your last words went, and the other places one menu away if that was wrong (only where words are routed). */
export function SentNote({
  to,
  unsettled,
  busy,
  onMove,
}: {
  to: { lane: Lane; text: string; how?: string }
  unsettled?: string
  busy?: boolean
  onMove?: (l: Lane) => void
}) {
  const how = [to.how, to.lane === 'ship' && unsettled].filter(Boolean).join(' · ')
  return (
    <span className="work-sent" role="status">
      <Tip text={how} off={!how} focusable className="dock-say">
        <span>Sent to {WHERE[to.lane]}</span>
      </Tip>
      {onMove && (
        <Menu
          variant="ghost"
          size="sm"
          side="top"
          align="end"
          busy={busy}
          tip="Not right? Send it elsewhere"
          items={LANES.filter((l) => l !== to.lane).map((l) => ({
            id: l,
            label: `Send to ${WHERE[l]}`,
            icon: TO[l].icon,
            hint: TO[l].hint,
            onSelect: () => onMove(l),
          }))}
        >
          Change
        </Menu>
      )}
    </span>
  )
}

/**
 * Where a handed ticket's words are about to go (its PR's agent, or a new PR stacked on it), for the moment before they
 * do: the place, Send now with the seconds left, and the other ways one menu away.
 */
export function RouteNote({
  d,
  open,
  onGo,
  onKeep,
}: {
  d: Routed
  open: boolean
  onGo: (to: RouteTo) => void
  onKeep: () => void
}) {
  const other: RouteTo = d.to === 'pr' ? 'stack' : 'pr'
  // (the seconds left, read off the app's one clock: no timer of its own)
  const [born] = useState(Date.now)
  const left = Math.max(0, 5 - Math.floor((useNow(1000) - born) / 1000))
  const say = (to: RouteTo) => (to === 'pr' ? `#${d.pr}’s agent` : open ? `a new PR stacked on #${d.pr}` : 'a new PR')
  return (
    <span className="work-sent" role="status">
      <Tip text={d.why} focusable className="dock-say">
        <span>{d.to === 'pr' ? `Goes to #${d.pr}’s agent` : 'Starts a new PR'}</span>
      </Tip>
      <Button variant="ghost" size="sm" onClick={() => onGo(d.to)}>
        Send now <span className="dock-clock">{left}s</span>
      </Button>
      <Menu
        variant="ghost"
        size="sm"
        side="top"
        align="end"
        icon={Ellipsis}
        label="Other ways"
        items={[
          ...(!(other === 'pr' && d.fixed)
            ? [{ id: 'other', label: `To ${say(other)} instead`, onSelect: () => onGo(other) }]
            : []),
          { id: 'keep', label: 'Keep editing', onSelect: onKeep },
        ]}
      />
    </span>
  )
}

/** Where a routed message can go instead, as the rows of a menu: each place and what sending there does; then the way to drop it. */
export function placeItems(
  r: Desked,
  desk: { ledger: Journey[]; repos?: string[]; move: (r: Desked, to: Place) => void; cancel: (r: Desked) => void },
): MenuItem[] {
  const at = new Map(desk.ledger.filter(live).map((j) => [j.key, j.state]))
  const places = placesFor(r, desk.ledger, 6, desk.repos)
  return [
    { heading: 'Send it to' },
    // nowhere to send it is said, never an empty list: what to do is the only thing left to read
    ...(places.length
      ? []
      : [
          {
            id: 'nowhere',
            label: 'No work matches these words',
            hint: 'Open a plan, pull request or ticket and say it there',
            disabled: true,
            onSelect: () => {},
          },
        ]),
    ...places.map((t) => ({
      id: `${t.key}|${t.part ?? ''}`,
      label: t.part ? `PR #${t.part.split('#').pop()} of ${t.label}` : t.label,
      icon: t.kind === 'new' ? Plus : t.kind === 'task' ? Compass : KIND_ICON[t.kind], // (a task is never a place for words)
      hint:
        t.kind === 'new'
          ? 'Makes a ticket, starts an agent'
          : at.get(t.key) === 'running'
            ? 'Held until its agent stops'
            : at.has(t.key)
              ? 'Continues its run'
              : 'Starts its agent',
      onSelect: () => desk.move(r, t),
    })),
    { separator: true as const },
    { id: 'drop', label: 'Drop it', hint: 'Nothing is sent', danger: true, onSelect: () => desk.cancel(r) },
  ]
}

/**
 * What the front desk decided for the words just sent, for the seconds before the server sends them: where they go
 * ("→ PR #102 · continues its run"; why is its tip), Undo with the seconds left (the words come back into the box), and
 * the other places one menu away. One line of the status slot, as "Moved to Board · Back" is.
 */
export function DeskNote({
  r,
  items,
  busy,
  onUndo,
}: {
  r: Desked
  items: MenuItem[]
  busy?: boolean
  onUndo: () => void
}) {
  const left = leftOf(r, useNow(250))
  return (
    <span className="work-sent" role="status">
      <Tip text={r.why} focusable className="dock-say">
        <span className="desk-say">{receiptOf(r)}</span>
      </Tip>
      <Button variant="ghost" size="sm" onClick={onUndo}>
        Undo <span className="dock-clock">{left}s</span>
      </Button>
      <Menu
        variant="ghost"
        size="sm"
        side="top"
        align="end"
        busy={busy}
        tip="Not right? Send it elsewhere"
        items={items}
      >
        Change
      </Menu>
    </span>
  )
}

/** Where the page itself sent the words when its rules were not sure (wheel.ts: a question typed with an item open is
 *  taken for the guide's): what was done, and the other doors one menu away. The same line as the front desk's receipt. */
export function GuessNote({
  said,
  why,
  items,
  busy,
}: {
  said: string
  why: string
  items: MenuItem[]
  busy?: boolean
}) {
  return (
    <span className="work-sent" role="status">
      <Tip text={why} focusable className="dock-say">
        <span className="desk-say">{said}</span>
      </Tip>
      <Menu
        variant="ghost"
        size="sm"
        side="top"
        align="end"
        busy={busy}
        tip="Not right? Send it elsewhere"
        items={items}
      >
        Change
      </Menu>
    </span>
  )
}

/** A message the front desk could not place: it stays here, with where it could go, until the person picks or drops it. */
export function HeldNote({ r, more, items, busy }: { r: Desked; more: number; items: MenuItem[]; busy?: boolean }) {
  return (
    <span className="work-sent" role="status">
      <Dot tone="wait" />
      <Tip text={`“${r.text}” · ${r.why}`} focusable className="dock-say">
        <span className="desk-say">
          {receiptOf(r)}
          {more > 0 && ` · +${more}`}
        </span>
      </Tip>
      <Menu variant="ghost" size="sm" side="top" align="end" busy={busy} items={items}>
        Send to
      </Menu>
    </span>
  )
}

const KEY_SAYS: Record<string, string> = {
  c: 'Write here',
  '/': 'Actions and places',
  '@': 'Link a ticket or PR',
  Enter: 'Send',
}
/** The box's keys behind one "?": each a line with its key chip. */
export function KeysHelp({ keys }: { keys: string[] }) {
  const rows = [
    ...keys.map((k) => [KEY_SAYS[k] ?? k, k]),
    ['New line', 'shift+Enter'],
    ['Ask the assistant', '?'],
    ['Back, then leave the box', 'Escape'],
  ]
  return (
    <Tip
      focusable
      side="top"
      align="end"
      className="dock-help"
      text={
        <span className="dock-keys">
          {rows.map(([say, k]) => (
            <span key={k}>
              {say}
              <Kbd keys={k} />
            </span>
          ))}
        </span>
      }
    >
      <CircleHelp aria-label="Keys" />
    </Tip>
  )
}

/** Send: one 28px square at the toolbar's right end. Filled (the accent) when there is something to send, quiet when not. */
export function SendButton({
  act,
  ready,
  label,
  onClick,
}: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  act: Act<any, any>
  ready: boolean
  label: string
  onClick: () => void
}) {
  return (
    <Button
      variant={ready ? 'primary' : 'quiet'}
      size="md"
      icon={ArrowUp}
      iconClass="size-4"
      className="work-send"
      act={act}
      why="none"
      disabled={!ready}
      onClick={onClick}
      label={label}
      tipSide="top"
      keys={K.chatSend}
    />
  )
}

/** One line of the status slot: an icon or dot, words that are cut short, and at most one action after them. */
export const Note = ({
  lead,
  children,
  action,
  moved,
}: {
  lead?: ReactNode
  children: ReactNode
  action?: ReactNode
  moved?: boolean
}) => (
  <span className="work-note" data-moved={moved ? '' : undefined}>
    {lead}
    <span className="dock-say">{children}</span>
    {action}
  </span>
)
