// Agents: what they are doing now (a row swipes left to Stop), what they told you, and their runs of the last two days.
import { CircleEllipsis } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { RunEvent } from '../../server/lifecycle.ts'
import { statusTone } from '../../shared/alerts.ts'
import { short } from '../time.ts'
import { api, type PrView, type TicketView, useDeck } from '../lib.ts'
import { ticketState } from '../components/ExecList.tsx'
import { entriesOf, inList } from '../../shared/inbox.ts'
import { stateOfPr } from '../../shared/workState.ts'
import { Count } from '../design/Count.tsx'
import { useSignal } from '../signals.ts'
import { Empty } from '../design/Empty.tsx'
import { Cell, Group, NavIcon, Screen, SkeletonGroup } from './kit.tsx'
import { usePrActs, useTicketActs, type Open, type Toast } from './parts.tsx'
import { on } from './TicketsTab.tsx'

const TONE = {
  done: 'bg-ok',
  failed: 'bg-fail',
  cancelled: 'bg-fg-4',
  interrupted: 'bg-wait',
  running: 'bg-run',
  queued: 'bg-fg-4',
} as const

function WorkingPr({ p, now, toast, onOpen }: { p: PrView; now: number; toast: Toast; onOpen: (o: Open) => void }) {
  const acts = usePrActs(p, toast)
  return (
    <Cell
      at={stateOfPr(p)}
      text={p.title}
      sub={[`#${p.number}`, p.job?.kind].filter(Boolean).join(' · ')}
      trail={p.job?.startedAt ? <span className="ios-num">{short(p.job.startedAt, now)}</span> : undefined}
      onClick={() => onOpen({ kind: 'pr', id: p.id })}
      acts={acts}
    />
  )
}
function WorkingTicket({ t, toast, onOpen }: { t: TicketView; toast: Toast; onOpen: (o: Open) => void }) {
  const acts = useTicketActs(t, toast)
  return (
    <Cell
      at={{ ...ticketState(t), note: t.run?.phase }}
      text={t.title}
      sub={t.id}
      onClick={() => onOpen({ kind: 'ticket', id: t.id })}
      acts={acts}
    />
  )
}

export function AgentsTab({
  prs,
  tickets,
  alerts,
  now,
  toast,
  onOpen,
  onMenu,
  onRefresh,
  machine,
  top,
}: {
  prs?: PrView[]
  tickets: TicketView[]
  alerts: ReturnType<typeof useDeck>['alerts']
  now: number
  toast: Toast
  onOpen: (o: Open) => void
  onMenu: () => void
  onRefresh: () => Promise<unknown>
  machine?: string
  top: number
}) {
  const [runs, setRuns] = useState<(RunEvent & { startedAt?: string })[]>()
  const get = useCallback(
    () =>
      api('/runs?days=2').then(
        (r: { runs: RunEvent[] }) => setRuns(r.runs.slice(0, 40)),
        () => setRuns([]),
      ),
    [],
  )
  useEffect(() => {
    void get()
    const t = setInterval(get, 30_000)
    return () => clearInterval(t)
  }, [get])
  // what stands under Working (shared/inbox.ts): what the signal counts, a stack's pull requests one by one
  const atWork = new Set(
    inList(entriesOf(prs ?? [], tickets))
      .filter((e) => e.group === 'Working')
      .map((e) => e.key),
  )
  const workingPrs = (prs ?? []).filter((p) => atWork.has(`pr:${p.id}`)),
    workingTickets = tickets.filter((t) => atWork.has(`ticket:${t.id}`))
  const news = alerts
    .filter((a) => !a.seen || a.at > a.seen)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 20)
  const at = useSignal('working')
  return (
    <Screen
      name="Agents"
      top={top}
      sub={
        prs ? (
          <>
            {at ? <Count name="working" words /> : 'Nothing working'}
            {` · ${news.length} update${news.length === 1 ? '' : 's'}${on(machine)}`}
          </>
        ) : (
          ' '
        )
      }
      trailing={<NavIcon icon={CircleEllipsis} label="More" onClick={onMenu} />}
      onRefresh={() => Promise.all([onRefresh(), get()])}
    >
      {!prs ? (
        <SkeletonGroup rows={2} />
      ) : (
        <>
          <Group head="Working" n={workingPrs.length + workingTickets.length} folded={false}>
            {workingPrs.map((p) => (
              <WorkingPr key={p.id} p={p} now={now} toast={toast} onOpen={onOpen} />
            ))}
            {workingTickets.map((t) => (
              <WorkingTicket key={t.id} t={t} toast={toast} onOpen={onOpen} />
            ))}
          </Group>
          <Group head="Updates" n={news.length} folded={false}>
            {news.map((a) => {
              const last = a.updates.at(-1)
              const tone = last && statusTone(last)
              return (
                <Cell
                  key={a.key}
                  dot={tone === 'wait' ? 'bg-wait' : tone === 'fail' ? 'bg-fail' : 'bg-ok'}
                  text={a.title}
                  sub={last?.text}
                  trail={<span className="ios-num">{short(a.at, now)}</span>}
                  onClick={((k) =>
                    k === 'pr' || k === 'ticket' ? () => onOpen({ kind: k, id: a.target }) : undefined)(a.kind)}
                />
              )
            })}
          </Group>
        </>
      )}
      {runs === undefined ? (
        <SkeletonGroup rows={4} />
      ) : (
        <Group head="Recent runs" n={runs.length} folded={false}>
          {runs.map((r) => {
            const pr = r.entity === 'job' || r.entity === 'explain' || r.entity === 'op'
            return (
              <Cell
                key={`${r.entity}${r.id}${r.run}`}
                dot={TONE[r.to as keyof typeof TONE] ?? 'bg-fg-4'}
                text={`${r.id.split('/').pop()} · ${r.kind ?? r.entity}`}
                sub={[
                  `${r.to}${r.cause && r.cause !== r.to ? ` · ${r.cause}` : ''}`,
                  r.costUsd ? `$${r.costUsd.toFixed(2)}` : '',
                  r.refused ? `${r.refused} refused` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
                trail={<span className="ios-num">{short(r.at, now)}</span>}
                onClick={pr ? () => onOpen({ kind: 'pr', id: r.id }) : undefined}
              />
            )
          })}
        </Group>
      )}
      {runs && !runs.length && prs && !at && !news.length && (
        <Empty
          className="py-16"
          title="No agents at work"
          hint="Agents you start on tickets and pull requests, and what they did, show up here."
        />
      )}
    </Screen>
  )
}
