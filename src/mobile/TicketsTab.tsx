// Tickets: by team and repo, under the desktop list's headings (the rare ones folded). A row swipes left for Stop, Run and Linear.
import { CircleEllipsis } from 'lucide-react'
import { useState } from 'react'
import { short } from '../time.ts'
import type { TicketView } from '../lib.ts'
import { tierOf, TIERS } from '../components/ExecList.tsx'
import type { Scope } from '../../shared/signals.ts'
import { Count } from '../design/Count.tsx'
import { useSignal } from '../signals.ts'
import { ticketWhy } from '../next/shell/workRows.ts'
import { Empty } from '../design/Empty.tsx'
import { Cell, Chips, Group, NavIcon, Screen, SkeletonGroup } from './kit.tsx'
import { keep, kept, RULES, useTicketActs, type Toast } from './parts.tsx'

function TicketRow({
  t,
  manyRepos,
  now,
  toast,
  onOpen,
}: {
  t: TicketView
  manyRepos: boolean
  now: number
  toast: Toast
  onOpen: (id: string) => void
}) {
  const acts = useTicketActs(t, toast)
  return (
    <Cell
      at={ticketWhy(t, RULES).state}
      text={t.title}
      sub={[t.id, manyRepos && t.repo ? t.repo.split('/')[1] : undefined].filter(Boolean).join(' · ')}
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
  const scope: Scope = { list: 'ticket', ...(repo !== 'all' && { repo }) }
  const needs = useSignal('needs-you', scope)
  const list = repo === 'all' ? inTeam : inTeam.filter((t) => t.repo === repo)
  return (
    <Screen
      name="Tickets"
      top={top}
      sub={
        all ? (
          <>
            {`${list.length} ticket${list.length === 1 ? '' : 's'}`}
            {/* (a team is no scope of the signals: under one, the headings say it) */}
            {team === 'all' && !!needs && (
              <>
                {' · '}
                <Count name="needs-you" scope={scope} words />
              </>
            )}
            {on(machine)}
          </>
        ) : (
          ' '
        )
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
        TIERS.map((g) => {
          const rows = list.filter((t) => tierOf(t) === g.id)
          return (
            <Group
              key={g.id}
              head={g.title}
              n={rows.length}
              folded={['review', 'clear', 'later', 'handed'].includes(g.id)}
            >
              {rows.map((t) => (
                <TicketRow key={t.id} t={t} manyRepos={manyRepos} now={now} toast={toast} onOpen={onOpen} />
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
