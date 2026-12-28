// Looking over the agents without leaving the page (dev/overhaul/presence.md). Two parts:
//   AgentPulse    one quiet line at the foot of the list ("1 held · 2 agents running · 1 queued"): that agents are at work,
//                 and the way in. A switch made with the keys (Alt+↓ / ↑) says where it went there, for a moment.
//   AgentSwitch   a dialog over the page: the agents as rows (the task, its domain and what it is doing now), the ones
//                 that need you first; the arrows walk them and the pane beside says what that agent is doing as
//                 facts and counts, live (the skill it follows or its own way, the round, its steps, its plan).
//                 Typing filters, so a hundred agents are a few letters away. Esc: you are where you were, nothing
//                 went anywhere. Enter: you go to that agent. "End this agent" stops its run, on a second press.
//                 Over the rows: your words held at the front desk, each one menu from where it goes.
// The rows and the filter are presence/agentRows.ts (pure, tested), the counts are signals (shared/signals.ts); this draws them with the kit's parts.
import { ArrowLeft, BookOpen, Bot, Square } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useArm } from '../../arm.tsx'
import { Badge } from '../../design/Badge.tsx'
import { Button } from '../../design/Button.tsx'
import { Count } from '../../design/Count.tsx'
import { Dialog } from '../../design/Dialog.tsx'
import { Dot } from '../../design/Dot.tsx'
import { move, navKey } from '../../design/listNav.ts'
import { Menu } from '../../design/Menu.tsx'
import { StepMeter } from '../../design/Meter.tsx'
import { SearchField } from '../../design/SearchField.tsx'
import { K } from '../../design/shortcuts.ts'
import { useNow } from '../../lib.ts'
import { useFeed } from '../../live.ts'
import { useSignal } from '../../signals.ts'
import { saySignal } from '../../../shared/signals.ts'
import { costOf, DESK, rateOf, wordsOf, type Focus, type Journey, type Routed } from '../dock/desk.ts'
import { placeItems } from '../dock/parts.tsx'
import { useAnnounced, type Desk } from '../dock/useDesk.ts'
import { ListRow } from '../kit/Row.tsx'
import { feedOf, findRows, gaugeOf, rowsOf, spanOf, type AgentRow } from './agentRows.ts'
import { LOOK } from './presence.ts'
import './presence.css'

export function AgentPulse({ desk, onOpen }: { desk: Desk; onOpen: () => void }) {
  const rows = rowsOf(desk.ledger)
  const words = usePulse()
  const held = useSignal('held')
  const working = useSignal('agents-working')
  // where the keys just went, for a moment, in the line's own place (nothing moves)
  const told = useAnnounced()
  const toldRow = told && told !== 'desk' ? rows.find((r) => r.key === told) : undefined
  const said = told === 'desk' ? 'Front desk' : toldRow && `${toldRow.task} · ${toldRow.domain}`
  // until the server has said the numbers, the line says nothing about them: "No agent at work" would be a guess
  const known = working !== undefined
  if (!words && !rows.length) return null
  return (
    <Button
      variant="ghost"
      size="sm"
      className="agent-pulse"
      label={known ? `Agents: ${words || NO_AGENT}. Look over them` : 'Agents. Look over them'}
      tip="Look over the agents"
      tipSide="top"
      keys={K.agentSwitch}
      onClick={onOpen}
    >
      <Dot tone={held ? 'wait' : working ? 'run' : 'idle'} live={!held && !!working} />
      <span className="nums" role={said ? 'status' : undefined}>
        {said ?? (known ? words ? <Pulse /> : NO_AGENT : UNREAD)}
      </span>
    </Button>
  )
}

/** The agents' line, signal by signal. An agent that asks is not in it: its work needs you, and is counted there. */
const PULSE = ['held', 'agents-working', 'agents-queued'] as const
const NO_AGENT = 'No agent at work'
/** Before the server has said them: the line's name, which claims nothing. */
const UNREAD = 'Agents'
/** Its words, for a screen reader; empty when none of them has a number. */
function usePulse(): string {
  const n = [useSignal(PULSE[0]), useSignal(PULSE[1]), useSignal(PULSE[2])]
  return PULSE.flatMap((name, i) => (n[i] ? [after(name, n[1]) ? `${n[i]} queued` : saySignal(name, n[i])] : [])).join(
    ' · ',
  )
}
/** "2 agents running · 1 queued": the second does not say "agent" again. */
const after = (name: (typeof PULSE)[number], working?: number) => name === 'agents-queued' && !!working
function Pulse() {
  const working = useSignal('agents-working'),
    queued = useSignal('agents-queued')
  return PULSE.map((name) =>
    after(name, working) ? (
      !!queued && (
        <span key={name} className="agent-count">
          <Count name={name} /> queued
        </span>
      )
    ) : (
      <Count key={name} name={name} words className="agent-count" />
    ),
  )
}

export function AgentSwitch({
  open,
  onClose,
  desk,
  onGo,
}: {
  open: boolean
  onClose: () => void
  desk: Desk
  /** go to that agent (its item opens), or back to the front desk */
  onGo: (to: Journey | Focus) => void
}) {
  const [typed, setTyped] = useState('')
  const [sel, setSel] = useState<string>()
  const here = desk.focus.at === 'agent' ? desk.focus.key : undefined
  const all = rowsOf(desk.ledger)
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
  const go = (to: Journey | Focus | undefined) => {
    if (!to) return
    onClose()
    onGo(to)
  }
  // ending an agent asks twice (the arm): the first press arms the button for a moment, the second stops the run
  const { armed, arm } = useArm()
  const cost = costOf(desk.rate?.usdPerHour)
  const words = usePulse()
  const says = (
    <>
      {words ? <Pulse /> : NO_AGENT}
      {[desk.rate ? `${rateOf(desk.rate.tokensPerMin)} tokens a minute` : '', cost ?? '']
        .filter(Boolean)
        .map((x) => ` · ${x}`)
        .join('')}
    </>
  )
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title="Agents"
      description={says}
      footer={
        <>
          {here && (
            <Button variant="ghost" icon={ArrowLeft} keys={K.chatOut} onClick={() => go(DESK)}>
              Front desk
            </Button>
          )}
          <Button
            variant="ghost"
            tone="danger"
            icon={Square}
            disabled={!cur?.journey.run}
            busy={!!cur && desk.stopping === cur.key}
            armed={armed === cur?.key}
            onClick={() => cur && arm(cur.key, () => desk.stop(cur.journey))}
          >
            {armed === cur?.key ? 'Confirm' : 'End this agent'}
          </Button>
          <Button variant="primary" disabled={!cur} keys={K.listOpen} onClick={() => go(cur?.journey)}>
            Go to it
          </Button>
        </>
      }
    >
      <div
        className="asw"
        onKeyDown={(e) => {
          const nav = navKey(e.key)
          if ((e.target as HTMLElement).closest('.asw-held')) return
          if (nav && rows.length) {
            e.preventDefault()
            setSel(rows[move(nav, at, rows.length)].key)
          } else if (e.key === 'Enter' && !(e.target as HTMLElement).closest('button')) {
            e.preventDefault()
            go(cur?.journey)
          }
        }}
      >
        <SearchField value={typed} onChange={setTyped} label="Find an agent" data-autofocus />
        {desk.held.length > 0 && (
          <div className="asw-held" role="group" aria-label="Held at the front desk">
            {desk.held.map((r) => (
              <HeldRow key={r.id} r={r} desk={desk} />
            ))}
          </div>
        )}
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
                onClick={() => (r.key === cur?.key ? go(r.journey) : setSel(r.key))}
              />
            ))}
            {!rows.length && (
              <p className="asw-none">{typed ? `No agent matches “${typed}”.` : 'No agent is at work.'}</p>
            )}
          </div>
          <div className="asw-peek" aria-live="off">
            {cur && <Peek key={cur.key} r={cur} />}
          </div>
        </div>
      </div>
    </Dialog>
  )
}

/** Your words held at the front desk: what you said, and where they could go one menu away. */
function HeldRow({ r, desk }: { r: Routed; desk: Desk }) {
  return (
    <div className="asw-held-row">
      <Dot tone="wait" />
      <span className="asw-held-text">“{r.text}”</span>
      <Menu variant="ghost" size="sm" side="bottom" align="end" busy={desk.busy} items={placeItems(r, desk)}>
        Send to
      </Menu>
    </div>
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
          {[r.domain, j.since ? spanOf(r.phase, now - Date.parse(j.since)) : '', j.machine ? `on ${j.machine}` : '']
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
