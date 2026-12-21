// The conductor's plan as a live checklist: a fixed block above the dock's box (the way AssistantCard is): an overlay on the dock
// row, so it taking no room, nothing moves when it comes, fills in or goes. One size always:
//   [ Conductor · the goal · Running 2/5 ............... plans · Approve / Stop everything · close ]
//   [ ● the step ........................................... its run · its one button / what it waits on ]   (five rows, then it scrolls)
//   [ one quiet line: what it does now, why it waits, the report, or what stop could not undo ...... caps (Advanced) ]
// Basic: a goal, "Ship it", Stop everything, the checklist. Advanced adds the plan's edit (move or take out a step that has not
// started), the caps (spent of allowed) and their edit. A follower (another machine holds the lease) shows it read-only.
// Nothing here calls a model; the server's plan and `line` are what is drawn (model.ts says how).
import { Swap } from '../../design/Swap.tsx'
import {
  ArrowDown,
  ArrowUp,
  Check,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleSlash,
  CircleX,
  Clock,
  ListTree,
  Octagon,
  Pencil,
  Trash2,
  Workflow,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useAct } from '../../act.ts'
import { Button } from '../../design/Button.tsx'
import { Confirm } from '../../design/Confirm.tsx'
import { Menu } from '../../design/Menu.tsx'
import { Tip } from '../../design/Tip.tsx'
import type { NavAction, NavCtx } from '../dock/nav.ts'
import { conductor, useConductors } from './data.ts'
import {
  capsBody,
  capsLine,
  current,
  editable,
  linkOf,
  move,
  noteOf,
  optionsOf,
  pressBody,
  pressOf,
  progress,
  sideOf,
  specsOf,
  statusWord,
  stoppable,
  stoppedLine,
  toneOf,
  whyKept,
  without,
  type Step,
  type Tone,
  type View,
} from './model.ts'
import type { ConductorTarget } from './useTarget.ts'
import './conductor.css'

const ICON: Record<Tone, { icon: LucideIcon; cls: string }> = {
  pending: { icon: CircleDashed, cls: 'text-fg-4' },
  running: { icon: CircleDot, cls: 'text-run-text animate-pulse motion-reduce:animate-none' },
  waiting: { icon: Clock, cls: 'text-fg-3' },
  needs: { icon: CircleAlert, cls: 'text-wait-text' },
  done: { icon: CircleCheck, cls: 'text-ok-text' },
  failed: { icon: CircleX, cls: 'text-fail-text' },
  skipped: { icon: CircleSlash, cls: 'text-fg-4' },
}
const TONE_WORD: Record<Tone, string> = {
  pending: 'Not started',
  running: 'Running',
  waiting: 'Waiting',
  needs: 'Needs you',
  done: 'Done',
  failed: 'Failed',
  skipped: 'Skipped',
}

export function ConductorCard({
  nav,
  go,
  advanced,
  target,
}: {
  nav: NavCtx
  go: (a: NavAction) => void
  advanced: boolean
  target: ConductorTarget
}) {
  const { list, ready, failed } = useConductors(true)
  const c = current(list, target.cid)
  const known = useMemo(() => ({ prs: nav.shell.prs, tickets: nav.shell.tickets }), [nav.shell.prs, nav.shell.tickets])
  const [err, setErr] = useState<string>()
  const [caps, setCaps] = useState<{ usd: string; runs: string } | undefined>()
  const [answer, setAnswer] = useState<string | undefined>() // the step being answered
  const shown = c?.id
  useEffect(() => {
    setErr(undefined)
    setCaps(undefined)
    setAnswer(undefined)
  }, [shown])
  /** A write that says its refusal in the foot (a line of the card), never beside the button: nothing moves. */
  const safe =
    <T,>(f: () => Promise<T>) =>
    async () => {
      try {
        const v = await f()
        setErr(undefined)
        return v
      } catch (e) {
        setErr((e as Error).message)
        return undefined
      }
    }

  // the card lies over the foot of the page: while it is open the pages' scroll regions (.dock-clear) end above it
  const card_ = useRef<HTMLElement>(null)
  useEffect(() => {
    const el = card_.current,
      root = document.documentElement
    if (!el) return
    const set = () =>
      root.style.setProperty('--dock-over', `${el.firstElementChild?.getBoundingClientRect().height ?? 0}px`)
    set()
    const ro = new ResizeObserver(set)
    ro.observe(el)
    return () => {
      ro.disconnect()
      root.style.removeProperty('--dock-over')
    }
  }, [])
  const list_ = useRef<HTMLDivElement>(null)
  const now = c?.steps.findIndex((s) => ['running', 'waiting', 'needs'].includes(toneOf(s)))
  useEffect(() => {
    // the step that moves is kept in view when the plan is longer than the rows
    const box = list_.current,
      row = box?.querySelector<HTMLElement>('[data-now]')
    if (box && row) box.scrollTop = Math.max(0, row.offsetTop - box.offsetTop - row.offsetHeight)
  }, [shown, now])

  const editing = !!c && advanced && c.canEdit && c.holder
  return (
    <section
      ref={card_}
      className="dock-card cond-card"
      data-conductor-card
      data-state={c?.status ?? (ready ? 'none' : 'loading')}
      aria-label="Conductor"
      aria-live="polite"
    >
      <div className="cond-in">
        <div className="cond-head">
          <Workflow aria-hidden className="size-3.5 shrink-0 text-accent-text" />
          <span className="cond-goal">{c ? c.goal : 'Conductor'}</span>
          {c && (
            <span className="cond-status" data-status={c.status}>
              {statusWord(c)}
              {c.steps.length > 0 && c.status !== 'draft' && ` ${progress(c).done}/${progress(c).total}`}
            </span>
          )}
          <div className="cond-keys">
            {list.length > 1 && (
              <Menu
                variant="ghost"
                size="sm"
                side="top"
                align="end"
                icon={ListTree}
                label="Other plans"
                items={list.map((x) => ({
                  id: x.id,
                  label: x.goal.length > 48 ? `${x.goal.slice(0, 47)}…` : x.goal,
                  hint: `${statusWord(x)} · ${progress(x).done}/${progress(x).total}`,
                  onSelect: () => target.pick(x.id),
                }))}
              />
            )}
            <span className="cond-act">
              {c?.holder && c.status === 'draft' && <ApproveBtn id={c.id} advanced={advanced} safe={safe} />}
              {c?.holder && stoppable(c) && (
                <Confirm
                  variant="ghost"
                  size="sm"
                  tone="danger"
                  icon={Octagon}
                  why="none"
                  confirm="Stop for sure"
                  detail="Ends its runs now. What already left your machine stays."
                  run={safe(() => conductor.stop(c.id))}
                  disabled={c.status === 'stopping'}
                >
                  Stop everything
                </Confirm>
              )}
            </span>
            <Button variant="ghost" size="sm" icon={X} label="Close (Esc)" onClick={target.close} />
          </div>
        </div>

        <div ref={list_} className="cond-list" data-empty={c ? undefined : ''}>
          {c ? (
            c.steps.map((s, i) => (
              <StepRow
                key={s.id}
                c={c}
                s={s}
                now={i === now}
                known={known}
                go={go}
                edit={editing}
                safe={safe}
                answering={answer === s.id}
                onAnswer={setAnswer}
              />
            ))
          ) : (
            <p className="cond-none">
              {failed
                ? 'Could not read the plans'
                : ready
                  ? 'Say what to get done below, for example “ship AI-1659”. A plan comes first; nothing runs until you approve it.'
                  : 'Reading…'}
            </p>
          )}
        </div>

        <div className="cond-foot">
          <Foot c={c} err={err} advanced={advanced} editing={!!caps} />
          {c && advanced && c.holder && <CapsEditor c={c} caps={caps} set={setCaps} safe={safe} />}
        </div>
      </div>
    </section>
  )
}

function ApproveBtn({
  id,
  advanced,
  safe,
}: {
  id: string
  advanced: boolean
  safe: <T>(f: () => Promise<T>) => () => Promise<T | undefined>
}) {
  const act = useAct(safe(() => conductor.approve(id)))
  return (
    <Button
      variant="primary"
      size="sm"
      icon={Check}
      act={act}
      why="none"
      tip={advanced ? 'Start the plan as it is' : 'Approve the plan: it starts, and stops at what needs your press'}
    >
      <Swap on={advanced} alt="Approve plan">
        Ship it
      </Swap>
    </Button>
  )
}

type Safe = <T>(f: () => Promise<T>) => () => Promise<T | undefined>

function StepRow({
  c,
  s,
  now,
  known,
  go,
  edit,
  safe,
  answering,
  onAnswer,
}: {
  c: View
  s: Step
  now: boolean
  known: { prs: { id: string }[]; tickets: { id: string }[] }
  go: (a: NavAction) => void
  edit: boolean
  safe: Safe
  answering: boolean
  onAnswer: (id: string | undefined) => void
}) {
  const tone = toneOf(s),
    I = ICON[tone],
    press = pressOf(s, c.caps),
    link = linkOf(s, known),
    side = sideOf(s),
    note = noteOf(s)
  const movable = edit && editable(s)
  const act = (steps: Step[] | undefined) => safe(() => conductor.editPlan(c.id, specsOf(steps ?? c.steps)))
  const label = (
    <span className="cond-label">
      {link ? (
        <Button
          variant="ghost"
          size="sm"
          className="cond-link"
          tip={`Open ${link.kind === 'pr' ? 'PR' : 'ticket'} ${link.id.split('#').pop()}`}
          onClick={() => go({ kind: link.kind, id: link.id })}
        >
          {s.label}
        </Button>
      ) : (
        <span>{s.label}</span>
      )}
    </span>
  )
  return (
    <div className="cond-row" data-tone={tone} data-now={now ? '' : undefined}>
      <Tip
        focusable
        text={`${TONE_WORD[tone]}${s.attempt > 1 ? ` · try ${s.attempt}` : ''}`}
        side="top"
        align="start"
        className="cond-ico"
      >
        <I.icon aria-label={TONE_WORD[tone]} role="img" className={`size-3.5 ${I.cls}`} />
      </Tip>
      {note ? (
        <Tip focusable text={note} side="top" align="start" className="cond-lead">
          {label}
        </Tip>
      ) : (
        label
      )}
      <span className="cond-side">
        {answering && press?.kind === 'answer' ? (
          <AnswerField
            onSend={(a) => safe(() => conductor.press(c.id, s.id, pressBody(s, c.caps, a)))()}
            onCancel={() => onAnswer(undefined)}
          />
        ) : press && c.holder ? (
          press.kind === 'choose' ? (
            optionsOf(s).map((o) => (
              <PressBtn
                key={o.value}
                press={{ label: o.label, tip: `${o.label}: ${s.needs?.text ?? ''}` }}
                run={safe(() => conductor.press(c.id, s.id, pressBody(s, c.caps, undefined, o.value)))}
                ghost
              />
            ))
          ) : press.kind === 'answer' ? (
            <Button variant="ghost" size="sm" tip={press.tip} onClick={() => onAnswer(s.id)}>
              {press.label}
            </Button>
          ) : (
            <PressBtn press={press} run={safe(() => conductor.press(c.id, s.id, pressBody(s, c.caps)))} />
          )
        ) : (
          side && <span className="cond-text">{side}</span>
        )}
        {movable && (
          <span className="cond-edit">
            <EditBtn icon={ArrowUp} label="Move up" off={!move(c.steps, s.id, -1)} run={act(move(c.steps, s.id, -1))} />
            <EditBtn
              icon={ArrowDown}
              label="Move down"
              off={!move(c.steps, s.id, 1)}
              run={act(move(c.steps, s.id, 1))}
            />
            <EditBtn
              icon={Trash2}
              label={whyKept(c.steps, s.id) ?? 'Take out'}
              off={!!whyKept(c.steps, s.id)}
              run={act(without(c.steps, s.id))}
            />
          </span>
        )}
      </span>
    </div>
  )
}

function PressBtn({
  press,
  run,
  ghost,
}: {
  press: { label: string; tip: string }
  run: () => Promise<unknown>
  ghost?: boolean
}) {
  const act = useAct(run)
  return (
    <Button variant={ghost ? 'ghost' : 'quiet'} size="sm" act={act} why="none" tip={press.tip}>
      {press.label}
    </Button>
  )
}
function EditBtn({
  icon,
  label,
  off,
  run,
}: {
  icon: LucideIcon
  label: string
  off: boolean
  run: () => Promise<unknown>
}) {
  const act = useAct(run)
  return <Button variant="ghost" size="sm" icon={icon} label={label} act={act} why="none" disabled={off} />
}

/** The answer to a question the plan asked: in the row, Enter sends, Esc leaves it (the dock's Esc waits for the next one). */
function AnswerField({ onSend, onCancel }: { onSend: (a: string) => Promise<unknown>; onCancel: () => void }) {
  const [v, setV] = useState('')
  const act = useAct((a: string) => onSend(a))
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => ref.current?.focus(), [])
  return (
    <>
      <input
        ref={ref}
        className="cond-answer"
        aria-label="Your answer"
        value={v}
        maxLength={500}
        placeholder="Your answer"
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            onCancel()
          } else if (e.key === 'Enter' && v.trim()) {
            e.preventDefault()
            void act.run(v)
          }
        }}
      />
      <Button variant="quiet" size="sm" act={act} why="none" disabled={!v.trim()} onClick={() => void act.run(v)}>
        Answer
      </Button>
    </>
  )
}

/** The one quiet line under the plan, in the order of what matters most. */
function Foot({
  c,
  err,
  advanced,
  editing,
}: {
  c: View | undefined
  err?: string
  advanced: boolean
  editing: boolean
}) {
  if (editing) return <span className="cond-line">Money and runs it may use in all</span>
  let text: ReactNode = ''
  let full: string | undefined
  if (err)
    return (
      <span className="cond-line" role="alert" data-bad>
        {err}
      </span>
    )
  if (!c) return <span className="cond-line" />
  if (!c.holder) text = 'Read-only here: another machine runs this'
  else if (c.stopped) {
    text = stoppedLine(c)
    full = c.stopped.notUndone.length ? `Could not be undone: ${c.stopped.notUndone.join('; ')}` : undefined
  } else if (c.status === 'done' && c.report) {
    text = c.report.replace(/\s+/g, ' ')
    full = c.report
  } else if (c.status === 'draft')
    text =
      c.planner === 'fallback'
        ? 'A basic plan: the planner could not be reached'
        : advanced
          ? c.line
          : `Up to $${c.caps.usd.toFixed(2)} · ${c.caps.runs} runs · nothing leaves without your press`
  else text = c.line
  return full ? (
    <Tip focusable text={full} side="top" align="start" className="cond-line">
      <span>{text}</span>
    </Tip>
  ) : (
    <span className="cond-line">{text}</span>
  )
}

/** Advanced: what it has spent of what it may, and a click to change what it may. */
function CapsEditor({
  c,
  caps,
  set,
  safe,
}: {
  c: View
  caps: { usd: string; runs: string } | undefined
  set: (v: { usd: string; runs: string } | undefined) => void
  safe: Safe
}) {
  const body = caps ? capsBody(caps.usd, caps.runs) : undefined
  const act = useAct(
    safe(async () => {
      if (!body || 'error' in body) return
      const v = await conductor.setCaps(c.id, body)
      set(undefined)
      return v
    }),
  )
  if (!caps)
    return (
      <>
        <span className="cond-caps">{capsLine(c.caps)}</span>
        {c.canEdit ? (
          <Button
            variant="ghost"
            size="sm"
            icon={Pencil}
            label="Change caps"
            onClick={() => set({ usd: String(c.caps.usd), runs: String(c.caps.runs) })}
          />
        ) : (
          <span aria-hidden className="size-6 flex-none" /> // (the button's room, kept: the caps stay where they were)
        )}
      </>
    )
  return (
    <>
      <label className="cond-cap">
        $
        <input
          className="cond-num"
          inputMode="decimal"
          aria-label="Most it may spend, in dollars"
          value={caps.usd}
          onChange={(e) => set({ ...caps, usd: e.target.value })}
        />
      </label>
      <label className="cond-cap">
        <input
          className="cond-num"
          inputMode="numeric"
          aria-label="Most runs it may start"
          value={caps.runs}
          onChange={(e) => set({ ...caps, runs: e.target.value })}
        />
        runs
      </label>
      <Button
        variant="quiet"
        size="sm"
        act={act}
        why="none"
        disabled={!body || 'error' in body}
        tip={body && 'error' in body ? body.error : undefined}
      >
        Save
      </Button>
      <Button variant="ghost" size="sm" icon={X} label="Leave as it was" onClick={() => set(undefined)} />
    </>
  )
}
