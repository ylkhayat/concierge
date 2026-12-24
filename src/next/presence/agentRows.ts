// The list of agents, as rows: each agent's domain and its task and how it stands, the ones that need you first
// (dev/overhaul/presence.md). Read from the front desk's ledger (shared/frontDesk.ts). Pure (agentRows.test.ts);
// shell/AgentList.tsx draws it.
import type { Journey } from '../../../shared/frontDesk.ts'
import { LOOK, type Phase } from './presence.ts'

/** How a journey stands, as a phase. The ledger knows four states; done and failed have no source yet. */
export const phaseOf = (j: Pick<Journey, 'state' | 'doing'>): Phase =>
  j.state === 'asks' ? 'asks' : j.state === 'queued' ? 'queued' : j.state === 'running' ? 'working' : 'gone'

/**
 * The part of the product an agent is in. The server's word when it gives one (`domain`); until it has a source, the
 * nearest thing the ledger knows: a pull request's repository, a ticket's team.
 */
export function domainOf(j: Pick<Journey, 'kind' | 'id' | 'domain'>): string {
  if (j.domain?.trim()) return j.domain.trim()
  if (j.kind === 'ticket') return /^([A-Za-z]+)-\d+/.exec(j.id)?.[1] ?? j.id
  return /([^/#]+)#\d+$/.exec(j.id)?.[1] ?? j.id
}

/** What it does there: the work's title, without the number the title may end with ("Pause a seat (PR #110)"). */
export function taskOf(j: Pick<Journey, 'title' | 'label'>): string {
  const t = (j.title ?? '').replace(/\s*\((?:PR\s*)?[#\w-]*\d+\)\s*$/, '').trim()
  return t || j.label
}

export type AgentRow = { key: string; domain: string; task: string; phase: Phase; words: string; journey: Journey }

// the ones that need you first (a question, then a failure, then an ending to read); the rest in the order they came
const RANK: Partial<Record<Phase, number>> = { asks: 0, failed: 1, done: 2 }

/** The rows, in order. A known target with no agent on it has no row. */
export function rowsOf(ledger: readonly Journey[]): AgentRow[] {
  return ledger
    .filter((j) => !!j.run && j.state !== 'idle')
    .map((j) => ({ j, phase: phaseOf(j) }))
    .sort(
      (a, b) =>
        (RANK[a.phase] ?? 9) - (RANK[b.phase] ?? 9) ||
        (a.j.since ?? '9').localeCompare(b.j.since ?? '9') ||
        a.j.key.localeCompare(b.j.key),
    )
    .map(({ j, phase }) => ({
      key: j.key,
      domain: domainOf(j),
      task: taskOf(j),
      phase,
      words: LOOK[phase].words,
      journey: j,
    }))
}

/** How many rows a place that is always on screen may hold: it shows who needs you, never every agent. */
export const NEED_ROWS = 3

/**
 * What a place that is always on screen says of the agents, at the same height for four agents or four hundred: the
 * few that need you (a question, a failure, an ending to read), how many more need you, and the rest as two counts.
 */
export function summaryOf(rows: readonly AgentRow[], cap = NEED_ROWS) {
  const need = rows.filter((r) => RANK[r.phase] !== undefined)
  const queued = rows.filter((r) => r.phase === 'queued').length
  return {
    need: need.slice(0, cap),
    more: Math.max(0, need.length - cap),
    needs: need.length,
    working: rows.length - need.length - queued,
    queued,
  }
}

/** The rest in a few words: "97 working · 2 queued" (nothing at work and nothing queued: none). */
export function restOf(s: Pick<ReturnType<typeof summaryOf>, 'working' | 'queued'>): string | undefined {
  const parts = [s.working ? `${s.working} working` : '', s.queued ? `${s.queued} queued` : ''].filter(Boolean)
  return parts.length ? parts.join(' · ') : undefined
}
