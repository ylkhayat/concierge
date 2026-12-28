// Standup: the desktop's facts (useStandup) as three lists to read out, under the desktop's own titles, Copy in the bar, a tap
// opens the ticket; your own notes and the written summary under them.
import { Check, CircleEllipsis, Copy } from 'lucide-react'
import { useState } from 'react'
import type { TicketView } from '../lib.ts'
import { lastWorkday, Own, planOf, progressOf, useStandup, WrittenPanel } from '../components/Standup.tsx'
import { Empty } from '../design/Empty.tsx'
import { Cell, Group, NavIcon, Screen, SkeletonGroup } from './kit.tsx'
import { planTitle, spanTitle } from '../next/standup/standupDays.ts'
import type { Toast } from './parts.tsx'

export function StandupTab({
  tickets,
  toast,
  onOpen,
  onMenu,
  top,
}: {
  tickets: TicketView[]
  toast: Toast
  onOpen: (id: string) => void
  onMenu: () => void
  top: number
}) {
  const [from] = useState(lastWorkday) // the last working day; the desktop picks another day and teams
  const {
    s,
    copied,
    copy,
    copyWritten,
    write,
    writing,
    notes,
    setNotes,
    done,
    blockers,
    plan,
    titles,
    since,
    day,
    empty,
  } = useStandup(from, [], toast, tickets)
  const did = spanTitle(day),
    next = planTitle(day, day)
  const line = (id: string, project: string | undefined, rest: string) =>
    [id, project, rest].filter(Boolean).join(' · ')
  return (
    <Screen
      name="Standup"
      top={top}
      sub={since ? `What changed since ${since}` : ' '}
      trailing={
        <>
          <NavIcon icon={copied ? Check : Copy} label="Copy the facts" onClick={() => s && copy()} />
          <NavIcon icon={CircleEllipsis} label="More" onClick={onMenu} />
        </>
      }
    >
      {!s ? (
        <>
          <SkeletonGroup rows={3} />
          <SkeletonGroup rows={2} />
        </>
      ) : (
        <>
          {empty && <Empty className="py-16" title="Nothing on your tickets for this standup yet" />}
          <Group head={did} n={done.length} folded={false}>
            {done.map((d) => (
              <Cell
                key={d.id}
                dot="bg-ok"
                text={d.title}
                sub={line(d.id, d.project, progressOf(d))}
                onClick={() => onOpen(d.id)}
              />
            ))}
          </Group>
          <Group head="Blocked" n={blockers.length} folded={false}>
            {blockers.map((b) => (
              <Cell
                key={b.id}
                dot="bg-fail"
                text={b.title}
                sub={<span className="text-fail-text">{line(b.id, b.project, b.why)}</span>}
                onClick={() => onOpen(b.id)}
              />
            ))}
          </Group>
          <Group head={next} n={plan.length} folded={false}>
            {plan.map((n) => (
              <Cell
                key={n.id}
                dot="bg-accent"
                text={n.title}
                sub={line(n.id, n.project, planOf(n))}
                onClick={() => onOpen(n.id)}
              />
            ))}
          </Group>
          <section className="ios-group space-y-2">
            <h3 className="ios-group-h ios-foot">Your notes</h3>
            <Own
              title={did}
              own={notes.did}
              onOwn={(l) => setNotes('did', l)}
              placeholder="Something you did (a call, a spike)"
            />
            <Own
              title="Blocked"
              own={notes.blockers}
              onOwn={(l) => setNotes('blockers', l)}
              placeholder="A blocker (design, an answer, access)"
            />
            <Own title={next} own={notes.next} onOwn={(l) => setNotes('next', l)} placeholder="A plan for today" />
          </section>
          <div className="ios-group">
            <WrittenPanel
              w={s.written}
              day={day}
              writing={writing}
              onWrite={write}
              onCopy={copyWritten}
              onOpen={onOpen}
              titles={titles}
              empty={empty}
            />
          </div>
        </>
      )}
    </Screen>
  )
}
