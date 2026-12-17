// Over the panel, always in sight: the three things a PR or ticket stands on. Shipping (what the work waits on), Intent
// (why it was built this way) and Understanding (what it does). Each is a tile that names itself and says, in one line,
// where it stands; a click opens its card under the row. An Intent or Understanding tile is in one of five states (not
// written, being written, ready, out of date, failed: cards.ts), each said on the tile and nowhere else.
import { AlertCircle, CheckCircle2, Copy, Compass, History, RotateCcw, Send, Sparkles } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Action, CardView as D, Topic } from '../../server/discussions.ts'
import { CardPage, type CardFacts } from './CardPage.tsx'
import { COST, pairAction, tileOf, type Tile } from './cards.ts'
import { useAct, type Act } from '../act.ts'
import { ArmBar, ArmLabel, armedCls, useArm } from '../arm.tsx'
import { Btn } from '../design/Btn.tsx'
import { Sheet } from '../design/Dialog.tsx'
import { api, type Activity } from '../lib.ts'
import { ago } from '../time.ts'
import { Tabs } from '../components/Tabs.tsx'
import { usePhone } from '../components/NextPanel.tsx'
import { TOPIC, type Discussions, type View } from './Discussion.tsx'
import type { Tone } from '../ui/Thread.tsx'
import { Spinner } from '../design/Spinner.tsx'

type Toast = (m: string, tone?: 'ok' | 'error') => void

/** A vital: a quiet tile that always names itself (its colour dot and name) and says in one line what is going on now.
 *  A faint tint of its colour drifts across it while something works on it. What more there is to know at a glance
 *  (`more`) floats under it on hover or focus; a click (or Enter, or Space) opens what it holds, under the row.
 *  `mark`: its state, in a word, at the end of its line (the line gives it room; the tile never changes size). */
export function Vital({
  name,
  status,
  lane,
  busy,
  idle,
  open,
  onOpen,
  more,
  mark,
  said,
  side = 'left',
  loading,
}: {
  name: string
  status: string
  lane: string
  busy?: boolean
  idle?: boolean
  open?: boolean
  onOpen?: () => void
  more?: ReactNode
  mark?: ReactNode
  said?: string /* the mark, in words, for who can't see it */
  side?: 'left' | 'right'
  loading?: boolean
}) {
  // its status fades in when it changes, not when the page opens or its data first lands
  const settled = useRef(0)
  useEffect(() => {
    settled.current = Date.now()
  }, [])
  return (
    // (the float is beside the tile, not inside it: the tile clips what is inside it, and the float was never seen)
    <div className="group/v @container/tile relative min-w-0" style={{ '--lane': lane } as React.CSSProperties}>
      <section
        tabIndex={0}
        role={onOpen ? 'button' : undefined}
        aria-label={`${name}: ${loading ? 'loading' : status}${said ? `, ${said}` : ''}`}
        aria-expanded={onOpen ? !!open : undefined}
        onClick={() => onOpen?.()}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget && onOpen) {
            e.preventDefault()
            onOpen()
          }
        }}
        className={`vital flex h-12 min-w-0 flex-col justify-center gap-0.5 max-sm:h-16 ${onOpen ? 'cursor-pointer' : ''} ${busy ? 'vital-busy' : ''} ${idle ? 'vital-idle' : ''} ${open ? 'vital-open' : ''}`}
      >
        {/* its name over what is going on now: beside the name, the status had half the tile and was cut mid-sentence */}
        <span className="flex min-w-0 items-center gap-1.5 leading-none">
          <span className={`size-1.5 shrink-0 rounded-full bg-[var(--lane)] ${busy ? 'animate-pulse' : ''}`} />
          <span className="label min-w-0 truncate !tracking-[0.03em] text-fg-3 max-sm:normal-case max-sm:!tracking-normal">
            {name}
          </span>
          {mark && (
            <span
              title={said}
              className="ml-auto inline-flex shrink-0 items-center gap-1 text-micro font-medium text-fg-3"
            >
              {mark}
            </span>
          )}
        </span>
        {loading ? (
          <span className="ml-3 h-3 w-2/3 animate-pulse rounded-chip bg-fill-strong" aria-hidden />
        ) : (
          <span
            key={status}
            className={`block min-w-0 truncate pl-3 text-small font-medium leading-tight text-fg-1 max-sm:line-clamp-2 max-sm:whitespace-normal max-sm:pl-0 ${settled.current && Date.now() - settled.current > 1500 ? 'animate-[fade-in_400ms_var(--ease-out)]' : ''}`}
          >
            {status}
          </span>
        )}
      </section>
      {more && !open && (
        <div
          role="tooltip"
          className={`pointer-events-none invisible absolute ${side === 'right' ? 'right-0' : 'left-0'} top-full z-40 mt-2 w-[min(380px,85vw)] translate-y-1 rounded-card bg-surface-1 p-3 text-left opacity-0 shadow-e3 ring-1 ring-[color-mix(in_oklch,var(--lane)_35%,transparent)] transition-all delay-150 duration-200 group-hover/v:visible group-hover/v:translate-y-0 group-hover/v:opacity-100 group-focus-within/v:visible group-focus-within/v:translate-y-0 group-focus-within/v:opacity-100`}
        >
          {more}
        </div>
      )}
    </div>
  )
}
/** What a discussion's suggestion does, whatever shows it (its floating card, the chips in the chat): a steer goes to
 *  the coding agent, a question for someone is copied, a part of Explain opens (or, where there is no Explain, is asked
 *  for in words). Each says what it did. */
export function actOn(
  a: Action,
  {
    target,
    topic,
    onChange,
    onSteer,
    onView,
    toast,
  }: {
    target: string
    topic: Topic
    onChange: (all: Discussions) => void
    onSteer: (text: string) => Promise<unknown>
    onView?: (v: View) => void
    toast: Toast
  },
) {
  const fail = (e: Error) => toast(e.message, 'error')
  if (a.kind === 'steer') return a.text && onSteer(a.text).then(() => toast('Sent to the agent'), fail)
  // a task for another agent: onto the ticket it names, or a new one in the workspace's tracker, and its own run starts
  if (a.kind === 'handover') {
    const prId = target.startsWith('pr:') ? target.slice(3) : undefined
    if (!prId) return toast('Open the PR itself to hand a task over from it', 'error')
    return api('/handover/new', { prId, label: a.label, brief: a.text ?? a.label, ticket: a.ticket }).then(
      (r: { id: string; started: boolean }) =>
        toast(
          r.started
            ? `Handed over to ${r.id}: its run started`
            : `Handed over to ${r.id}: it already has a run, the brief waits there`,
        ),
      fail,
    )
  }
  if (a.kind === 'ask-author' || a.kind === 'ask-community')
    return navigator.clipboard
      .writeText(a.text ?? a.label)
      .then(() => toast(`Copied: paste it to ${a.kind === 'ask-author' ? 'the author' : 'your team'}`), fail)
  if (onView) {
    onView(a.kind)
    toast(`Opened ${a.kind === 'tour' ? 'the tour' : `the ${a.kind} view`} in Explain`)
    return
  }
  return api('/discussions/say', { target, topic, text: a.label }).then(onChange, fail)
}

/** What the box sends along with your words (NextSteps' `attach`): the suggestions you picked. */
export type Attach = {
  count: number
  chips: ReactNode
  words: () => string
  /** the message when it is built with your words (answers to questions: "Q: … A: …" then "Notes: …"); none: the words after them */
  merge?: (words: string) => string
  run: () => Promise<unknown>
  done: () => void
}

/**
 * The discussions' suggestions, as chips over the box in their lane's colour: pick any number of them, write your own
 * words too, and one Send does all of it. Steers for the agent go in your message to it; a question for someone is
 * copied; a part of Explain opens (where there is none, it is asked for in words).
 */
const SHOWN = 3
export function useLaneActions({
  d,
  target,
  onChange,
  onSteer,
  onView,
  toast,
  mine,
}: {
  mine?: boolean
  d?: Discussions
  target: string
  onChange: (all: Discussions) => void
  onSteer: (text: string) => Promise<unknown>
  onView?: (v: View) => void
  toast: Toast
}): Attach | undefined {
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [more, setMore] = useState(false)
  const items = (['intent', 'understanding'] as const).flatMap((topic) => {
    const x = d?.[topic]
    if (!x || x.busy || !x.messages.length) return []
    const steer =
      x.steer && !x.sentAt
        ? [{ key: `${topic}:steer`, topic, a: { kind: 'steer' as const, label: x.steer, text: x.steer }, own: true }]
        : []
    return [
      ...steer,
      ...(x.actions ?? [])
        .filter((a) => !(a.kind === 'steer' && a.text === x.steer))
        .map((a, i) => ({ key: `${topic}:${i}:${a.label}`, topic, a, own: false })),
    ]
  })
  const chosen = items.filter((x) => picked.has(x.key))
  if (!items.length) return undefined
  const toggle = (k: string) =>
    setPicked((p) => {
      const n = new Set(p)
      if (!n.delete(k)) n.add(k)
      return n
    })
  const chips = (
    <div className="mb-2 flex flex-wrap gap-1.5" aria-label="Suggested: pick any, then Send">
      {/* three at most, the agent's own steer first: more of them crowded out the box; the rest one click away (a picked one always shows) */}
      {items
        .filter((x, i) => more || i < SHOWN || picked.has(x.key))
        .map(({ key, topic, a }) => {
          const on = picked.has(key)
          return (
            <button
              key={key}
              type="button"
              aria-pressed={on}
              title={a.text ?? a.label}
              onClick={() => toggle(key)}
              style={{ '--lane': `var(--vital-${topic})` } as React.CSSProperties}
              className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-left text-small transition-colors ${on ? 'bg-[color-mix(in_oklch,var(--lane)_22%,transparent)] text-fg-1 ring-1 ring-[var(--lane)]' : 'bg-[color-mix(in_oklch,var(--lane)_8%,transparent)] text-fg-2 ring-1 ring-[color-mix(in_oklch,var(--lane)_25%,transparent)] hover:text-fg-1'}`}
            >
              {on ? (
                <CheckCircle2 className="size-3.5 shrink-0" />
              ) : a.kind === 'steer' ? (
                <Send className="size-3.5 shrink-0" />
              ) : a.kind.startsWith('ask') ? (
                <Copy className="size-3.5 shrink-0" />
              ) : (
                <Compass className="size-3.5 shrink-0" />
              )}
              <span className="truncate">
                {a.kind === 'steer'
                  ? `${mine === undefined ? 'For the agent' : mine ? 'Revise' : 'Review again'}: ${a.label}`
                  : a.kind === 'handover'
                    ? `Hand over: ${a.label}${a.ticket ? ` (${a.ticket})` : ''}`
                    : a.label}
              </span>
            </button>
          )
        })}
      {items.length > SHOWN && (
        <button
          type="button"
          onClick={() => setMore(!more)}
          className="rounded-full px-2.5 py-1 text-small font-medium text-fg-3 transition-colors hover:text-fg-1"
        >
          {more ? 'Fewer' : `+${items.length - SHOWN} more`}
        </button>
      )}
    </div>
  )
  return {
    count: chosen.length,
    chips,
    // a different approach the discussion settled on: on your PR its agent revises to it; on someone else's, its review
    // runs another round with it, left as a finding for the author
    words: () =>
      chosen
        .filter((x) => x.a.kind === 'steer')
        .map((x) =>
          mine === undefined
            ? x.a.text!
            : mine
              ? `Revise this PR to this, then /revise it again: ${x.a.text}`
              : `Review this PR again with this in mind, and leave it as a finding for the author (not a blocker unless it is one): ${x.a.text}`,
        )
        .join('\n\n'),
    run: async () => {
      const fail = (e: Error) => toast(e.message, 'error')
      // the steers went in the message: the discussions they came from mark theirs sent
      for (const tp of new Set(chosen.filter((x) => x.own).map((x) => x.topic)))
        await api('/discussions/sent', { target, topic: tp }).then(onChange, fail)
      const asks = chosen.filter((x) => x.a.kind.startsWith('ask'))
      if (asks.length)
        await navigator.clipboard
          .writeText(asks.map((x) => x.a.text ?? x.a.label).join('\n\n'))
          .then(
            () =>
              toast(
                `Copied ${asks.length === 1 ? 'the question' : `${asks.length} questions`} to paste to whom they are for`,
              ),
            fail,
          )
      for (const x of chosen.filter((y) => y.a.kind !== 'steer' && !y.a.kind.startsWith('ask')))
        await actOn(x.a, { target, topic: x.topic, onChange, onSteer, onView, toast })
    },
    done: () => setPicked(new Set()),
  }
}

/** The latest thing that happened in a conversation, for Shipping's foot: an event, your words, a run's start or end. */
export function lastUpdate(feed: Activity[]): { text: string; at: string } | undefined {
  const a = [...feed]
    .reverse()
    .find(
      (x) =>
        x.kind === 'event' || x.kind === 'section' || x.kind === 'result' || x.kind === 'you' || x.kind === 'error',
    )
  if (!a) return undefined
  const line =
    a.text
      .replace(/[#*_`>]/g, '')
      .split('\n')
      .map((l) => l.trim())
      .find(Boolean) ?? ''
  return { at: a.at, text: a.kind === 'you' ? `you: ${line}` : a.kind === 'result' ? `done: ${line}` : line }
}
/** A vital's foot: the latest thing that happened to it, and how long ago. */
function Update({ at, text }: { at?: string; text: string }) {
  return (
    <p className="flex min-w-0 items-center gap-1 text-micro text-fg-3" title={text}>
      {at && <span className="shrink-0 tabular-nums text-fg-4">{ago(at)}</span>}
      {at && <span className="text-fg-4">·</span>}
      <span className="truncate">{text}</span>
    </p>
  )
}

/** Shipping: what the work waits on, from its flow; on hover, why, and the latest thing that happened. */
export function ShippingVital({
  title,
  tone,
  why,
  busy,
  update,
}: {
  title: string
  tone: Tone
  why?: ReactNode
  at?: number
  of?: number
  busy?: boolean
  update?: { text: string; at: string }
}) {
  return (
    <Vital
      name="Shipping"
      status={title}
      lane={tone === 'fail' ? 'var(--st-fail)' : tone === 'ok' ? 'var(--st-ok)' : 'var(--vital-ship)'}
      busy={busy}
      more={
        why || update ? (
          <div className="space-y-1">
            {why && <p className="text-meta leading-snug text-fg-2">{why}</p>}
            {update && <Update at={update.at} text={update.text} />}
          </div>
        ) : undefined
      }
    />
  )
}

// what each card holds, said before it is written and on its tile's float
const HOLDS: Record<Topic, string> = {
  intent: 'Why it was built this way: what was wrong, what was decided, what was set aside, and what is still open.',
  understanding:
    'What it does now: what changes for people, how it works step by step, and what to check before you approve.',
}

/** The state of a card, in a word, at the end of its tile's line. */
function Mark({ tile }: { tile: Tile }) {
  // its word shows where the tile has room for it; on a narrow tile the sign alone, and the word on hover and to a screen reader
  const word = tile.mark && <span className="hidden @[250px]/tile:inline">{tile.mark}</span>
  if (tile.state === 'writing')
    return (
      <>
        <Spinner size="xs" />
        {word}
      </>
    )
  if (tile.state === 'failed')
    return (
      <span className="inline-flex items-center gap-1 text-fail-text">
        <AlertCircle className="size-3" />
        {word}
      </span>
    )
  return (
    <span className="inline-flex items-center gap-1 text-wait-text">
      <History className="size-3" />
      {word}
    </span>
  )
}

/** Intent's or Understanding's tile: its few words, its state, and (on hover or focus) its gist. A click opens the card. */
function TopicTile({
  topic,
  d,
  loading,
  open,
  onOpen,
}: {
  topic: Topic
  d?: D
  loading: boolean
  open: boolean
  onOpen: () => void
}) {
  const t = TOPIC[topic],
    tile = tileOf(d),
    b = d?.brief
  const gist = tile.state === 'writing' && !b ? d?.draft?.short : b?.short
  return (
    <Vital
      name={t.label}
      status={tile.text}
      loading={loading}
      lane={tile.state === 'failed' ? 'var(--st-fail)' : `var(--vital-${topic})`}
      busy={tile.state === 'writing'}
      idle={tile.state === 'unwritten' && !loading}
      open={open}
      onOpen={onOpen}
      side={topic === 'understanding' ? 'right' : 'left'}
      said={tile.state === 'failed' ? (tile.mark ?? 'failed') : tile.mark}
      mark={tile.mark || tile.state === 'failed' ? <Mark tile={tile} /> : undefined}
      more={
        loading ? undefined : tile.state === 'unwritten' ? (
          <>
            <p className="text-small font-medium text-fg-1">{t.question}</p>
            <p className="mt-1 text-meta leading-snug text-fg-3">
              {HOLDS[topic]} Not written yet: open it to have both cards written ({COST}).
            </p>
          </>
        ) : (
          <>
            {gist && <p className="whitespace-pre-line text-small leading-snug text-fg-1">{gist}</p>}
            {tile.why && (
              <p
                className={`text-meta leading-snug ${gist ? 'mt-1.5' : ''} ${tile.state === 'failed' ? 'text-fail-text' : 'text-fg-3'}`}
              >
                {tile.why}
              </p>
            )}
          </>
        )
      }
    />
  )
}

type CardProps = {
  target: string
  onChange: (all: Discussions) => void
  onSteer: (text: string) => Promise<unknown>
  onSteerPr?: (number: number, text: string) => Promise<unknown>
  toast: Toast
  here?: number
  prId?: string
  explainPath?: string
  facts?: CardFacts // what the page already knows is open (threads waiting on you): listed in the cards as facts
}
/** The whole card, under the row: one page read top to bottom. What it shows follows its state: an offer to write it
 *  (what it will hold, and that it costs), its first words while it is written, the story, or why it failed. */
export function TopicCard({
  topic,
  d,
  other,
  write,
  pair,
  fill,
  quiet,
  sub,
  target,
  onChange,
  onSteer,
  onSteerPr,
  toast,
  here,
  prId,
  explainPath,
  facts,
}: CardProps & {
  sub?: string /* (the next design) one line under the heading: what the card is for */
  topic: Topic
  d?: D
  other?: D
  write: Act<[fresh?: boolean], unknown>
  pair: ReturnType<typeof useArm>
  fill?: boolean /* it takes its container's height and scrolls inside */
  quiet?: boolean /* the page around it says why it failed and offers the retry: the card keeps to one line about it */
}) {
  const t = TOPIC[topic],
    tile = tileOf(d),
    b = d?.brief,
    lane = `var(--vital-${topic})`
  // both cards are written (or caught up) together: whoever wants one wants the other. One button says which it is
  const can = pairAction(d, other)
  const sendPr = (n: number, text: string) =>
    onSteerPr?.(n, text)
      .then(() => api('/discussions/sent', { target, topic, number: n }).then(onChange))
      .then(
        () => toast(`Sent to #${n}'s agent`),
        (e: Error) => toast(e.message, 'error'),
      )
  // what it decided for each PR of the work
  const per = d?.perPr ?? []
  return (
    <div
      className={`card flex ${fill ? 'h-full' : ''} flex-col gap-3 p-4`}
      style={{ '--lane': lane } as React.CSSProperties}
    >
      <div className="flex min-h-6 flex-wrap items-center gap-2">
        <t.icon className="size-4" style={{ color: lane }} />
        <h2 className="text-small font-semibold text-fg-1">{t.label}</h2>
        {tile.state === 'stale' && <span className="text-meta text-fg-3">{tile.why}</span>}
        <span className="ml-auto inline-flex items-center gap-3 text-meta text-fg-3">
          {d && d.costUsd > 0 && (
            <span className="tabular-nums text-fg-4" title="What this card has cost so far">
              ${d.costUsd.toFixed(2)}
            </span>
          )}
          {!quiet && (can === 'refresh' || can === 'retry') && b && (
            <Btn
              variant="ghost"
              size="sm"
              icon={RotateCcw}
              act={write}
              onClick={() => void write.run()}
              title={`Writes Intent and Understanding again from the latest work, together: ${COST}`}
            >
              {can === 'retry' ? 'Try again' : 'Refresh both'} · {COST}
            </Btn>
          )}
          {can === 'over' && !quiet && (
            <button
              onClick={() => pair.arm('start-over', () => void write.run(true))}
              title={`Both are up to date: forget them and what was asked, and write both from scratch (${COST}). Your remarks stay.`}
              className={`relative inline-flex items-center gap-1 rounded-chip px-1 hover:text-fg-1 ${pair.armed === 'start-over' ? `${armedCls} font-medium text-fail-text` : ''}`}
            >
              {pair.armed === 'start-over' && <ArmBar on="plain" />}
              <RotateCcw className="size-3" />
              <ArmLabel>{pair.armed === 'start-over' ? `Confirm: start both over (${COST})` : 'Start over'}</ArmLabel>
            </button>
          )}
        </span>
      </div>
      {sub && <p className="-mt-1.5 text-small text-fg-3">{sub}</p>}
      {/* why it failed, with the card it had (if any) kept under it */}
      {tile.state === 'failed' && !quiet && (
        <div role="alert" className="space-y-2 rounded-ctl bg-fail/10 px-3 py-2.5">
          <p className="text-small text-fail-text">{tile.why}</p>
          {!b && (
            <Btn variant="outline" size="sm" icon={RotateCcw} act={write} onClick={() => void write.run()}>
              Try again · {COST}
            </Btn>
          )}
        </div>
      )}
      {/* the card as one page, read top to bottom: on a PR it scrolls inside the card's full height */}
      <div className={fill ? '-mx-4 min-h-0 flex-1 overflow-y-auto px-4' : ''}>
        {quiet && tile.state === 'failed' ? (
          <p className="text-small text-fg-3">
            {b
              ? 'The version it had is out of date and stays hidden until it is written again.'
              : 'Nothing has been written yet.'}
          </p>
        ) : b ? (
          <CardPage
            d={{ ...d!, brief: b }}
            prId={prId}
            explainPath={explainPath}
            facts={facts}
            onChange={onChange}
            onRemarks={onSteer}
          />
        ) : tile.state === 'writing' ? (
          <div className="max-w-[712px] space-y-3" aria-live="polite">
            <div className="min-h-[4.5rem]">
              {d?.draft?.short ? (
                <p className="whitespace-pre-line text-body leading-relaxed text-fg-1">{d.draft.short}</p>
              ) : (
                <div className="space-y-2.5 pt-1" aria-hidden>
                  {['w-11/12', 'w-4/5', 'w-2/3'].map((w) => (
                    <span key={w} className={`block h-3.5 animate-pulse rounded-chip bg-fill-strong ${w}`} />
                  ))}
                </div>
              )}
            </div>
            <p className="text-small text-fg-3">
              Its first words, as they are written. The whole card follows in a few seconds.
            </p>
          </div>
        ) : tile.state === 'unwritten' ? (
          <div className="max-w-[60ch] space-y-3">
            <p className="text-body font-medium text-fg-1">{t.question}</p>
            <p className="text-small leading-relaxed text-fg-2">{HOLDS[topic]}</p>
            <p className="text-small leading-relaxed text-fg-3">
              Intent and Understanding are written together, from the description, the tickets and the{' '}
              {prId ? 'diff' : 'work so far'}. It takes a few seconds and costs {COST}.
            </p>
            <Btn variant="primary" size="sm" icon={Sparkles} act={write} onClick={() => void write.run()}>
              Write both · {COST}
            </Btn>
          </div>
        ) : null}
        {!!per.length && (
          <section className="mt-5 space-y-1.5">
            <p className="label text-fg-4">Each PR</p>
            <ul className="divide-y divide-line overflow-hidden rounded-ctl ring-1 ring-line">
              {per.map((x) => (
                <li
                  key={x.number}
                  className={`flex items-start gap-2.5 px-2.5 py-1.5 text-small ${x.number === here ? 'bg-accent-soft' : ''}`}
                >
                  <span className="shrink-0 font-mono font-medium text-fg-1">#{x.number}</span>
                  <span className="min-w-0 flex-1 text-fg-2">
                    {x.decision}
                    {x.steer && (
                      <span className="mt-0.5 block text-meta text-fg-3">
                        <b className="font-medium text-fg-1">Its agent:</b> {x.steer}
                      </span>
                    )}
                  </span>
                  {x.steer &&
                    (x.sentAt ? (
                      <span className="shrink-0 text-meta text-fg-4">Sent</span>
                    ) : (
                      <button
                        onClick={() => sendPr(x.number, x.steer!)}
                        className="shrink-0 rounded-chip px-2 py-0.5 text-meta font-medium text-accent-text ring-1 ring-accent/30 hover:bg-accent-soft"
                      >
                        Send
                      </button>
                    ))}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  )
}

type TopicProps = CardProps & { d?: Discussions; member?: string; onView?: (v: View) => void; explaining?: boolean }
const TOPICS = ['intent', 'understanding'] as const
/** The row over the panel: the three tiles; under them the card of the one you opened, and (a PR in a stack) whether
 *  Intent and Understanding are about this PR or all of them. Opening a card is free: one not written yet says what it
 *  will hold and what writing it costs, and writes on its button (a click on the tile used to start the writing). */
export function Vitals({
  shipping,
  topics,
  scope,
  inline,
}: {
  shipping: ReactNode
  topics: TopicProps
  scope?: { size: number; stack: boolean; set: (stack: boolean) => void }
  inline?: boolean
}) {
  const [open, setOpen] = useState<Topic>()
  // a phone: an open card is a screen of its own, over the thread, with a way back (not a box squeezed under the row)
  const sheet = usePhone()
  const box = useRef<HTMLDivElement>(null),
    panel = useRef<HTMLDivElement>(null)
  // the card closes on Esc or a click anywhere else; the keyboard goes into it when it opens, and back to its tile after
  const from = useRef<HTMLElement | null>(null)
  const close = () => {
    setOpen(undefined)
    from.current?.focus({ preventScroll: true })
  }
  const toggle = (tp: Topic) => {
    if (open === tp) return close()
    if (!open) from.current = document.activeElement as HTMLElement | null
    setOpen(tp)
  }
  useEffect(() => {
    if (open) panel.current?.focus({ preventScroll: true })
  }, [open])
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => {
      if (!inline && !sheet && !box.current?.contains(e.target as Node) && !panel.current?.contains(e.target as Node))
        setOpen(undefined)
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !sheet) close()
    }
    addEventListener('pointerdown', away)
    addEventListener('keydown', esc)
    return () => {
      removeEventListener('pointerdown', away)
      removeEventListener('keydown', esc)
    }
  }, [open, inline, sheet])
  // an open card takes the chat's whole height: from under the row to the bottom of the window
  const [room, setRoom] = useState(480)
  useLayoutEffect(() => {
    if (!open || inline) return
    // to the bottom of the chat's own column (measured in the same units as the row: the app zooms on wide screens, and
    // the window's height counts the status bar under it)
    const el = box.current,
      col = el?.closest('[data-chat-column]')
    const fit = () => {
      const r = el?.getBoundingClientRect(),
        c = (col ?? document.body).getBoundingClientRect()
      const z = Number(getComputedStyle(document.documentElement).getPropertyValue('--z')) || 1
      if (r) setRoom(Math.max(280, (c.bottom - r.bottom) / z - 12))
    }
    fit()
    const ro = new ResizeObserver(fit)
    if (col) ro.observe(col)
    addEventListener('resize', fit)
    return () => {
      ro.disconnect()
      removeEventListener('resize', fit)
    }
  }, [open, inline])
  // one card to the other: the overlay stays and the card it leaves stays drawn (under the new one, still whole) until
  // the new one has faded in, so the chat under it never shows. Set while rendering, so the old card never unmounts
  const [was, setWas] = useState<{ now?: Topic; was?: Topic }>({})
  if (was.now !== open) setWas({ now: open, was: open && was.now ? was.now : undefined })
  useEffect(() => {
    if (!was.was) return
    const t = setTimeout(() => setWas((x) => ({ now: x.now })), 220)
    return () => clearTimeout(t)
  }, [was])
  const { d, member, onView: _view, explaining: _explaining, ...card } = topics
  const pair = useArm()
  // both cards, written together: where the work moved on, or (fresh: Start over) from scratch, forgetting what was asked
  const write = useAct((fresh?: boolean) =>
    (api('/discussions/refresh', { target: card.target, member, fresh: !!fresh }) as Promise<Discussions>).then(
      card.onChange,
    ),
  )
  // a PR's story takes the chat's whole height and scrolls inside it; an offer to write, or a failure, is as tall as it is
  const shown = open && d?.[open],
    tall = !inline && !!card.prId && !!shown && (!!shown.brief || tileOf(shown).state === 'writing')
  const cards = TOPICS.map(
    (tp) =>
      (open === tp || was.was === tp) && (
        <div
          key={tp}
          inert={tp !== open}
          aria-hidden={tp !== open || undefined}
          className={`col-start-1 row-start-1 min-h-0 min-w-0 ${tp === open ? `relative z-[1] ${was.was && !sheet ? 'animate-[fade-in_180ms_var(--ease-out)]' : ''}` : 'pointer-events-none opacity-0'}`}
        >
          <TopicCard
            {...card}
            fill={tall || (sheet && !!card.prId)}
            topic={tp}
            d={d?.[tp]}
            other={d?.[tp === 'intent' ? 'understanding' : 'intent']}
            write={write}
            pair={pair}
          />
        </div>
      ),
  )
  return (
    <div ref={box} className={`relative space-y-2.5 ${inline ? '' : 'px-3 py-2'}`}>
      <div className="grid grid-cols-3 gap-2 max-sm:grid-cols-1 max-sm:gap-1.5">
        {shipping}
        {TOPICS.map((tp) => (
          <TopicTile key={tp} topic={tp} d={d?.[tp]} loading={!d} open={open === tp} onOpen={() => toggle(tp)} />
        ))}
      </div>
      {scope && (
        <div className="flex items-center gap-2 px-1 text-small">
          <span className="text-fg-3">Intent and Understanding of</span>
          <Tabs
            size="sm"
            label="Scope"
            value={scope.stack ? 'stack' : 'pr'}
            onChange={(v) => scope.set(v === 'stack')}
            options={[
              { id: 'pr', label: 'This PR' },
              { id: 'stack', label: `The stack (${scope.size})` },
            ]}
          />
        </div>
      )}
      {/* a phone: a screen of its own (the kit's Sheet: the page behind is inert, Back and a pull down close it), over the
          tab bar and the status bar, so nothing behind it is reachable while it is open */}
      <Sheet open={!!open && sheet} tall back onClose={close} title={open ? TOPIC[open].label : ''}>
        {/* one scroll for the card; a PR's takes the height that is left and scrolls inside itself */}
        <div className={`-mx-2 grid min-h-0 ${card.prId ? 'h-full grid-rows-[minmax(0,1fr)]' : ''}`}>
          {open && sheet && cards}
        </div>
      </Sheet>
      {/* wider: floating over the panel under the row, so nothing below it moves. One container for both cards: it
          rises in when one opens and stays while you switch, the two cards stacked in its one cell */}
      {open && !sheet && (
        <div
          ref={panel}
          tabIndex={-1}
          role="dialog"
          aria-label={`${TOPIC[open].label} card`}
          className={`grid outline-none animate-[detail-in_200ms_var(--ease-snappy)] ${inline ? '' : `absolute inset-x-3 top-full z-30 -mt-1 overflow-hidden rounded-card bg-surface-1 shadow-e3 ${tall ? 'grid-rows-[minmax(0,1fr)]' : 'max-h-[min(70vh,560px)] overflow-y-auto'}`}`}
          style={tall ? { height: room } : undefined}
        >
          {cards}
        </div>
      )}
    </div>
  )
}
