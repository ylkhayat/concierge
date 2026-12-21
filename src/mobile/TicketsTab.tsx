// Tickets: by team and repo, in the board's groups (the rare ones folded). A row swipes left for Stop, Run and Linear.
import { CircleEllipsis } from 'lucide-react'
import { useState } from 'react'
import { short } from '../time.ts'
import type { TicketView } from '../lib.ts'
import { groupOf, GROUPS } from '../components/ExecList.tsx'
import { Empty } from '../design/Empty.tsx'
import { Cell, Chips, Group, NavIcon, Screen, SkeletonGroup } from './kit.tsx'
import { keep, kept, ticketWaits, useTicketActs, type Toast } from './parts.tsx'

/** What a ticket's row says under its title: its id, its repo when there is a choice, and what it waits on. */
export function ticketLine(t: TicketView, manyRepos: boolean) {
  const state = t.queued
    ? 'queued'
    : t.busy
      ? `agent at work${t.run?.phase ? ` · ${t.run.phase}` : ''}`
      : t.bucket === 'needs-you'
        ? 'asked you'
        : t.bucket === 'tend'
          ? 'needs fixing'
          : /^(to ?do|in progress|backlog|triage)$/i.test(t.state)
            ? undefined
            : t.state
  return [t.id, manyRepos && t.repo ? t.repo.split('/')[1] : undefined, state].filter(Boolean).join(' · ')
}

function TicketRow({
  t,
  dot,
  manyRepos,
  now,
  toast,
  onOpen,
}: {
  t: TicketView
  dot: string
  manyRepos: boolean
  now: number
  toast: Toast
  onOpen: (id: string) => void
}) {
  const acts = useTicketActs(t, toast)
  return (
    <Cell
      dot={t.busy ? `${dot} animate-pulse` : dot}
      text={t.title}
      sub={ticketLine(t, manyRepos)}
      trail={<span className="ios-num">{short(t.updatedAt, now)}</span>}
      onClick={() => onOpen(t.id)}
      acts={acts}
    />
  )
}

export function TicketsTab({
  tickets: all,
  now,
  toast,
  onOpen,
  onMenu,
  onRefresh,
  machine,
  top,
}: {
  tickets?: TicketView[]
  now: number
  toast: Toast
  onOpen: (id: string) => void
  onMenu: () => void
  onRefresh: () => Promise<unknown>
  machine?: string
  top: number
}) {
  const tickets = (all ?? []).filter((t) => t.bucket !== 'closed') // kept only so what names them still opens
  const manyRepos = new Set(tickets.map((t) => t.repo).filter(Boolean)).size > 1
  const teams = [...new Set(tickets.map((t) => t.team))].sort()
  const [team, setTeamState] = useState<string>(() => kept('m-team', 'all'))
  const [repo, setRepo] = useState('all')
  const setTeam = (v: string) => {
    setTeamState(v)
    keep('m-team', v)
    setRepo('all')
  }
  const inTeam = team === 'all' ? tickets : tickets.filter((t) => t.team === team)
  const repos = [...new Set(inTeam.map((t) => t.repo).filter((r): r is string => !!r))].sort()
  const list = repo === 'all' ? inTeam : inTeam.filter((t) => t.repo === repo)
  const asks = list.filter(ticketWaits).length
  return (
    <Screen
      name="Tickets"
      top={top}
      sub={
        all
          ? `${list.length} ticket${list.length === 1 ? '' : 's'}${asks ? ` · ${asks} waiting on you` : ''}${on(machine)}`
          : ' '
      }
      trailing={<NavIcon icon={CircleEllipsis} label="More" onClick={onMenu} />}
      onRefresh={onRefresh}
    >
      <Chips
        groups={[
          {
            value: team,
            onChange: setTeam,
            options: [
              { id: 'all', label: 'All teams', n: tickets.length },
              ...teams.map((x) => ({ id: x, label: x, n: tickets.filter((t) => t.team === x).length })),
            ],
          },
          {
            value: repo,
            onChange: setRepo,
            options: [
              { id: 'all', label: 'All repos' },
              ...repos.map((r) => ({
                id: r,
                label: r.split('/')[1] ?? r,
                n: inTeam.filter((t) => t.repo === r).length,
              })),
            ],
          },
        ]}
      />
      {!all ? (
        <>
          <SkeletonGroup rows={3} />
          <SkeletonGroup rows={5} />
        </>
      ) : !list.length ? (
        all.length ? (
          <Empty className="py-16" title="No tickets here" hint="Try another team or repo." />
        ) : (
          <Empty className="py-16" title="No tickets yet" hint="Tickets assigned to you in Linear show up here." />
        )
      ) : (
        GROUPS.map((g) => {
          const rows = list.filter((t) => groupOf(t).id === g.id)
          return (
            <Group
              key={g.id}
              head={g.title}
              n={rows.length}
              folded={['backlog', 'shipped', 'triage', 'handed'].includes(g.id)}
            >
              {rows.map((t) => (
                <TicketRow
                  key={t.id}
                  t={t}
                  dot={g.dot ?? 'bg-fg-4'}
                  manyRepos={manyRepos}
                  now={now}
                  toast={toast}
                  onOpen={onOpen}
                />
              ))}
            </Group>
          )
        })
      )}
    </Screen>
  )
}

/** " · on Mac": which machine this is, when the server says. */
export const on = (machine?: string) => (machine ? ` · on ${machine[0].toUpperCase() + machine.slice(1)}` : '')
