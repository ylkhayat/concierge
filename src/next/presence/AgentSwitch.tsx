// Looking over the agents without leaving the page (dev/overhaul/presence.md). Two parts:
//   AgentPulse    one quiet line where the strip was ("2 need you · 91 working"): that agents are at work, and the way in
//   AgentSwitch   a dialog over the page: the agents as rows (the task, its domain and what it is doing now), the ones
//                 that need you first; the arrows walk them and the pane beside shows what that agent last said and
//                 did, live. Typing filters, so a hundred agents are a few letters away. Esc: you are where you were,
//                 nothing went anywhere. Enter: you go to that agent.
// The rows, the filter and the lines are presence/agentRows.ts (pure, tested); this draws them with the kit's parts.
import { useEffect, useRef, useState } from 'react'
import { Button } from '../../design/Button.tsx'
import { Dialog } from '../../design/Dialog.tsx'
import { Dot } from '../../design/Dot.tsx'
import { move, navKey } from '../../design/listNav.ts'
import { SearchField } from '../../design/SearchField.tsx'
import { K } from '../../design/shortcuts.ts'
import { useNow } from '../../lib.ts'
import { useFeed } from '../../live.ts'
import { wordsOf, type Journey } from '../dock/desk.ts'
import { clockOf } from '../dock/watch.ts'
import { ListRow } from '../kit/Row.tsx'
import { feedOf, findRows, peekOf, pulseOf, rowsOf, summaryOf, type AgentRow } from './agentRows.ts'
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
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title="Agents"
      description={pulseOf(summaryOf(all)) ?? 'No agent is at work.'}
      footer={
        <Button variant="primary" disabled={!cur} keys={K.listOpen} onClick={() => go(cur)}>
          Go to it
        </Button>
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

/** What that agent last said and did, live: a look over its shoulder. */
function Peek({ r }: { r: AgentRow }) {
  const now = useNow(1000)
  const feed = useFeed(feedOf(r.journey))
  const lines = peekOf(feed)
  const j = r.journey
  const end = useRef<HTMLDivElement>(null)
  // the newest line is the one in view
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' })
  }, [lines.length])
  return (
    <>
      <div className="asw-peek-head">
        <span className="asw-peek-task">{r.task}</span>
        <span className="asw-peek-meta">
          {[r.domain, wordsOf(j), j.since ? clockOf(now - Date.parse(j.since)) : '', j.machine ? `on ${j.machine}` : '']
            .filter(Boolean)
            .join(' · ')}
        </span>
      </div>
      <div className="asw-lines">
        {lines.map((l, i) => (
          <p key={`${l.at}:${i}`} className="asw-line" data-kind={l.kind}>
            {l.text}
          </p>
        ))}
        {!lines.length && <p className="asw-none">It has said nothing yet.</p>}
        <div ref={end} />
      </div>
    </>
  )
}
