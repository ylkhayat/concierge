// Looking over the agents without leaving the page (dev/overhaul/presence.md). Two parts:
//   AgentPulse    one quiet line where the strip was ("2 need you · 91 working"): that agents are at work, and the way in
//   AgentSwitch   a dialog over the page: the agents as rows (the task, its domain and what it is doing now), the ones
//                 that need you first; the arrows walk them and the pane beside says what that agent is doing as
//                 facts and counts, live (the skill it follows or its own way, the round, its steps, its plan). Typing filters, so a hundred agents are a few letters away. Esc: you are where you were,
//                 nothing went anywhere. Enter: you go to that agent. "End this agent" stops its run, on a
//                 second press.
// The rows, the filter and the lines are presence/agentRows.ts (pure, tested); this draws them with the kit's parts.
import { BookOpen, Bot, Square } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Badge } from '../../design/Badge.tsx'
import { StepMeter } from '../../design/Meter.tsx'
import { Button } from '../../design/Button.tsx'
import { Dialog } from '../../design/Dialog.tsx'
import { Dot } from '../../design/Dot.tsx'
import { move, navKey } from '../../design/listNav.ts'
import { SearchField } from '../../design/SearchField.tsx'
import { K } from '../../design/shortcuts.ts'
import { useAct } from '../../act.ts'
import { useArm } from '../../arm.tsx'
import { api, useNow } from '../../lib.ts'
import { useFeed } from '../../live.ts'
import { wordsOf, type Journey } from '../dock/desk.ts'
import { clockOf } from '../dock/watch.ts'
import { ListRow } from '../kit/Row.tsx'
import { feedOf, findRows, gaugeOf, pulseOf, rowsOf, stopOf, summaryOf, type AgentRow } from './agentRows.ts'
import { LOOK } from './presence.ts'
import './presence.css'

export function AgentPulse({ ledger, onOpen }: { ledger: readonly Journey[]; onOpen: () => void }) {
  const s = summaryOf(rowsOf(ledger))
  const words = pulseOf(s)
  if (!words) return null
  return (
    <Button
      variant="ghost"
      size="sm"
      className="agent-pulse"
      label={`Agents: ${words}. Look over them`}
      tip="Look over the agents"
      tipSide="top"
      keys={K.agentSwitch}
      onClick={onOpen}
    >
      <Dot tone={s.needs ? 'wait' : 'run'} live={!s.needs && s.working > 0} />
      <span className="nums">{words}</span>
    </Button>
  )
}

export function AgentSwitch({
  open,
  onClose,
  ledger,
  here,
  onGo,
}: {
  open: boolean
  onClose: () => void
  ledger: readonly Journey[]
  /** the agent you are on (its journey's key): the look starts on the next one */
  here?: string
  /** go to that agent: its item opens */
  onGo: (j: Journey) => void
}) {
  const [typed, setTyped] = useState('')
  const [sel, setSel] = useState<string>()
  const all = rowsOf(ledger)
  const rows = findRows(all, typed)
  // where the keys are: the row chosen, else the first agent that is not the one you are already on
  const chosen = rows.findIndex((r) => r.key === sel)
  const at =
    chosen >= 0
      ? chosen
      : Math.max(
          0,
          rows.findIndex((r) => r.key !== here),
        )
  const cur = rows[at] as AgentRow | undefined
  const list = useRef<HTMLDivElement>(null)
  // opened: nothing typed, nothing chosen
  const was = useRef(false)
  if (open && !was.current) {
    was.current = true
    if (typed) setTyped('')
    if (sel) setSel(undefined)
  } else if (!open && was.current) was.current = false
  // the row the keys are on stays in view
  useEffect(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [cur?.key])
  const go = (r: AgentRow | undefined) => {
    if (!r) return
    onClose()
    onGo(r.journey)
  }
  // ending an agent asks twice (the arm): the first press arms the button for a moment, the second stops the run
  const { armed, arm } = useArm()
  const stopUrl = cur && stopOf(cur.journey)
  const stop = useAct(() => api(stopUrl!, {}))
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title="Agents"
      description={pulseOf(summaryOf(all)) ?? 'No agent is at work.'}
      footer={
        <>
          <Button
            variant="ghost"
            tone="danger"
            icon={Square}
            disabled={!stopUrl}
            act={stop}
            armed={armed === cur?.key}
            onClick={() => cur && arm(cur.key, () => void stop.run())}
          >
            {armed === cur?.key ? 'Confirm' : 'End this agent'}
          </Button>
          <Button variant="primary" disabled={!cur} keys={K.listOpen} onClick={() => go(cur)}>
            Go to it
          </Button>
        </>
      }
    >
      <div
        className="asw"
        onKeyDown={(e) => {
          const nav = navKey(e.key)
          if (nav && rows.length) {
            e.preventDefault()
            setSel(rows[move(nav, at, rows.length)].key)
          } else if (e.key === 'Enter' && !(e.target as HTMLElement).closest('button')) {
            e.preventDefault()
            go(cur)
          }
        }}
      >
        <SearchField value={typed} onChange={setTyped} label="Find an agent" data-autofocus />
        <div className="asw-body">
          <div ref={list} className="asw-list" role="group" aria-label="Agents">
            {rows.map((r) => (
              <ListRow
                key={r.key}
                size="2"
                current={r.key === cur?.key}
                lead={
                  <Dot
                    tone={LOOK[r.phase].tone}
                    live={LOOK[r.phase].motion === 'breathe'}
                    hollow={r.phase === 'queued'}
                  />
                }
                title={r.task}
                sub={`${r.domain} · ${wordsOf(r.journey)}`}
                label={`${r.task}, ${r.domain}: ${wordsOf(r.journey)}`}
                onClick={() => (r.key === cur?.key ? go(r) : setSel(r.key))}
              />
            ))}
            {!rows.length && <p className="asw-none">No agent matches “{typed}”.</p>}
          </div>
          <div className="asw-peek" aria-live="off">
            {cur && <Peek key={cur.key} r={cur} />}
          </div>
        </div>
      </div>
    </Dialog>
  )
}

/** What that agent is doing, as facts and counts, live: whether it waits for you, follows a skill or works on its own,
 *  which round it is in, how far its plan is. No prose of its own: the conversation is one Enter away. */
function Peek({ r }: { r: AgentRow }) {
  const now = useNow(1000)
  const g = gaugeOf(useFeed(feedOf(r.journey)))
  const j = r.journey
  const look = LOOK[r.phase]
  return (
    <>
      <div className="asw-peek-head">
        <span className="asw-peek-task">{r.task}</span>
        <span className="asw-peek-meta">
          {[r.domain, j.since ? clockOf(now - Date.parse(j.since)) : '', j.machine ? `on ${j.machine}` : '']
            .filter(Boolean)
            .join(' · ')}
        </span>
      </div>
      <dl className="asw-facts">
        <Fact name="Now">
          <Badge tone={look.tone} dot form={r.phase === 'asks' ? 'soft' : 'plain'}>
            {r.phase === 'asks' ? 'Waiting for your input' : capital(wordsOf(j))}
          </Badge>
        </Fact>
        <Fact name="Following">
          {g.skill ? (
            <Badge tone="accent" icon={BookOpen}>
              {g.skill}
            </Badge>
          ) : (
            <Badge tone="idle" form="plain" icon={Bot}>
              Its own way
            </Badge>
          )}
        </Fact>
        <Fact name="Round">
          <span className="asw-num">{g.rounds ? `${g.rounds}${g.more ? '+' : ''}` : '–'}</span>
          {g.job && <span className="asw-unit">{g.job}</span>}
        </Fact>
        <Fact name="Steps this round">
          <span className="asw-num">{g.steps}</span>
          {g.refused > 0 && <span className="asw-unit">{g.refused} refused</span>}
          {g.steers > 0 && <span className="asw-unit">you spoke {g.steers}×</span>}
        </Fact>
        <Fact name="Plan" wide>
          {g.plan ? (
            <>
              <StepMeter
                className="asw-meter"
                label="Plan"
                value={g.plan.done + (g.plan.on ? 1 : 0)}
                steps={g.plan.of}
                busy={!!g.plan.on && look.motion === 'breathe'}
                valueText={`${g.plan.done} of ${g.plan.of} done`}
              />
              <span className="asw-unit">
                {g.plan.done} of {g.plan.of}
                {g.plan.on ? ` · ${g.plan.on}` : ''}
              </span>
            </>
          ) : (
            <span className="asw-unit">None written</span>
          )}
        </Fact>
        <Fact name="Skills used" wide>
          {g.skills.length ? (
            g.skills.map((x) => (
              <Badge key={x.name} tone="idle" icon={BookOpen}>
                {x.name}
                {x.times > 1 ? ` ×${x.times}` : ''}
              </Badge>
            ))
          ) : (
            <span className="asw-unit">None</span>
          )}
        </Fact>
      </dl>
    </>
  )
}
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
function Fact({ name, wide, children }: { name: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className="asw-fact" data-wide={wide ? '' : undefined}>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </div>
  )
}
