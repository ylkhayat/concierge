// The Board's conversation: the lane at the Board slide's left. Your words and the agent's answers, oldest at the top and
// the newest at the foot (it opens there and stays there as messages arrive, unless you scrolled up to read), grouped by
// turn, who and when said small. An answer that changed the board carries its changes as chips (chat.ts); a chip hovered or
// focused lights those boxes on the map, a click goes to the first. The composer is the foot of this column (WorkLayout).
import { Fragment, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  Activity as ActivityIcon,
  ArrowUpRight,
  Eye,
  EyeOff,
  Layers,
  Link2,
  MapPin,
  MessageSquareText,
  PanelTopOpen,
  Plus,
  StickyNote,
  Trash2,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '../../design/Button.tsx'
import { Empty } from '../../design/Empty.tsx'
import { Cluster } from '../../design/layout/Cluster.tsx'
import { Stack } from '../../design/layout/Stack.tsx'
import { Slot } from '../../design/Slot.tsx'
import { Md } from '../../components/Md.tsx'
import { type Activity } from '../../lib.ts'
import { clock as hhmm } from '../../time.ts'
import { checkpointsOf, exchangesOf } from './board.ts'
import { boardChips, boardFocus, boardHover, boardOpen, boardTouch, onBoardChips } from './Board.tsx'
import { laneOf, STATUS_ICONS, turnsOf, type Chip, type ChipIcon, type Msg } from './chat.ts'

const ICON: Record<ChipIcon, LucideIcon> = {
  moved: MapPin,
  opened: PanelTopOpen,
  closed: Layers,
  added: Plus,
  noted: StickyNote,
  linked: Link2,
  removed: Trash2,
  more: Layers,
}
const dayLabel = (iso: string) => {
  const d = new Date(iso),
    same = (a: Date, b: Date) => a.toDateString() === b.toDateString()
  return same(d, new Date())
    ? 'Today'
    : same(d, new Date(Date.now() - 864e5))
      ? 'Yesterday'
      : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
}
const LONG = 320

/** One chip: what the agent did to the board with this message. Hover and focus light the boxes; a click goes to the first. */
function ChipButton({ c }: { c: Chip }) {
  const I = ICON[c.icon]
  return (
    <Button
      variant="ghost"
      size="sm"
      className="chat-chip"
      data-real={c.real ? '' : undefined}
      tip={c.real ? 'It drew this with its answer' : 'Its words name these (not drawn by it)'}
      tipSide="top"
      onMouseEnter={() => boardTouch(c.keys)}
      onMouseLeave={() => boardTouch()}
      onFocus={() => boardTouch(c.keys)}
      onBlur={() => boardTouch()}
      onClick={() => c.keys[0] && boardFocus(c.keys[0])}
    >
      <I aria-hidden className="size-3 shrink-0" />
      <span className="chat-chip-text">{c.label}</span>
    </Button>
  )
}

function Message({ m, turn, chips, last }: { m: Msg; turn: string; chips: Chip[]; last: boolean }) {
  const [open, setOpen] = useState(false)
  const long = m.who === 'agent' && (m.text.length > LONG || m.text.split('\n').filter((l) => l.trim()).length > 5)
  return (
    <li
      className="chat-msg"
      data-who={m.who}
      data-failed={m.failed ? '' : undefined}
      data-last={last ? '' : undefined}
      onMouseEnter={() => boardHover(turn)}
      onMouseLeave={() => boardHover()}
    >
      <p className="chat-meta">
        <span>{m.who === 'you' ? 'You' : 'Agent'}</span>
        <time>{hhmm(m.at)}</time>
        {m.lead && <span className="chat-lead">{m.lead}</span>}
        {m.who === 'agent' && (
          <Button
            variant="ghost"
            size="sm"
            icon={ArrowUpRight}
            label="Show it on the board"
            tipSide="top"
            className="chat-show"
            onClick={() => boardOpen(turn)}
          />
        )}
      </p>
      {m.who === 'you' ? (
        <p className="chat-you">{m.text}</p>
      ) : (
        <div className="chat-text" data-open={open ? '' : undefined} data-long={long ? '' : undefined}>
          <Md text={m.text} className="xb-md" />
        </div>
      )}
      {long && (
        <Button
          variant="ghost"
          size="sm"
          icon={open ? EyeOff : Eye}
          className="chat-more"
          onClick={() => setOpen(!open)}
          label={open ? 'Less' : 'The whole answer'}
        />
      )}
      {chips.length > 0 && (
        <Cluster gap={1} className="chat-chips" role="group" aria-label="What it changed on the board">
          {chips.map((c) => (
            <ChipButton key={c.key} c={c} />
          ))}
        </Cluster>
      )}
    </li>
  )
}

export function Chat({
  subject,
  feed,
  working,
  since,
  label,
  fresh,
  loading,
}: {
  subject: string
  feed: Activity[]
  working: boolean
  since?: string
  label: string
  fresh: number
  /** the feed is still being read: nothing is said about what it holds yet */
  loading?: boolean
}) {
  const turns = useMemo(() => turnsOf(exchangesOf(feed)), [feed])
  // what happened outside the talk (a push, the checks, comments): quiet one-line status between the turns
  const rows = useMemo(
    () =>
      laneOf(
        turns,
        checkpointsOf(feed, undefined, [], 44)
          .filter((c) => STATUS_ICONS.has(c.icon) && !c.exchange)
          .map((c) => ({ key: c.key, at: c.at, icon: c.icon, label: c.label })),
      ),
    [feed, turns],
  )
  const chips = useSyncExternalStore(onBoardChips, () => boardChips(subject))
  // it opens at its foot, and stays there as messages arrive (unless you scrolled up to read)
  const box = useRef<HTMLDivElement>(null),
    atFoot = useRef(true)
  const count = rows.length + (working ? 1 : 0)
  useLayoutEffect(() => {
    const b = box.current
    if (b && atFoot.current) b.scrollTop = b.scrollHeight
  }, [count, chips])
  // (a message that grows after it is drawn, markdown, a chip: still at the foot if you were)
  const list = useRef<HTMLOListElement>(null)
  useLayoutEffect(() => {
    const l = list.current,
      b = box.current
    if (!l || !b) return
    const o = new ResizeObserver(() => {
      if (atFoot.current) b.scrollTop = b.scrollHeight
    })
    o.observe(l)
    o.observe(b)
    return () => o.disconnect()
  }, [])
  const lastKey = turns.at(-1)?.key
  return (
    <div className="chat">
      <div className="pane-head">
        <span className="min-w-0 flex-1 truncate">Conversation</span>
        {fresh > 0 && <span className="work-new">{fresh} new</span>}
      </div>
      <div
        ref={box}
        className="chat-lane"
        onScroll={(e) => {
          const b = e.currentTarget
          atFoot.current = b.scrollHeight - b.scrollTop - b.clientHeight < 24
        }}
      >
        <ol ref={list} className="chat-list" aria-live="polite">
          {rows.map((r) =>
            r.kind === 'event' ? (
              <li key={r.key} className="chat-event" data-icon={r.icon}>
                <span className="chat-event-row">
                  <ActivityIcon aria-hidden className="size-3 shrink-0" />
                  <span className="chat-event-text">{r.label}</span>
                  <time>{hhmm(r.at)}</time>
                </span>
              </li>
            ) : (
              <Fragment key={r.turn.key}>
                {/* the day, a line of its own over its first turn: when earlier turns land above, no turn's own box
                    changes. Not over the first turn while the feed is read: what is above it is not known yet */}
                {r.turn.newDay && r.turn.day && !(loading && r.turn.key === turns[0]?.key) && (
                  <li className="chat-day">{dayLabel(r.turn.at)}</li>
                )}
                <li className="chat-turn">
                  <Stack as="ol" gap={3}>
                    {r.turn.msgs.map((m) => (
                      <Message
                        key={m.key}
                        m={m}
                        turn={r.turn.exchange}
                        chips={m.who === 'agent' ? (chips?.get(r.turn.at) ?? []) : []}
                        last={r.turn.key === lastKey}
                      />
                    ))}
                  </Stack>
                </li>
              </Fragment>
            ),
          )}
          {/* (that the agent works is said once, in the box under the page: not here again) */}
          {!turns.length && !working && (
            <li>
              {/* (its place is the lane's foot, held by the lane: only the state shown takes room) */}
              <Slot
                hold={false}
                state={loading ? 'loading' : 'empty'}
                rows={3}
                size="sm"
                className="chat-none"
                empty={<Empty quiet icon={MessageSquareText} {...{ title: 'Say something below' }} className="px-0" />}
              />
            </li>
          )}
        </ol>
      </div>
    </div>
  )
}
