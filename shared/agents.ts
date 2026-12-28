// How an agent stands, said once: the server counts agents by it (server/signals.ts) and the Agents page lists them by
// it (src/next/agents/agentRows.ts), so a heading there and the number beside it are one set. One agent is one run at
// the top: what a run started to help it is a row under it, never one more. Pure (agents.test.ts).

/** What is read of a run: fields GET /running gives it. */
export type AgentRun = {
  key: string
  kind: 'pr' | 'exec' | 'plan' | 'other'
  id: string
  label: string
  state: string
  tasks: number
  watches?: { run?: string; error?: string }[]
  parent?: string
  repo?: string
  quiet?: unknown // it says nothing in the middle of its turn
}

/** `stuck`: it can't go on by itself. It asked you something, it or its job failed, or it says nothing. */
export type AgentSection = 'stuck' | 'working' | 'waiting' | 'queued' | 'finished'

const TICKETS = /^((?:[A-Z][A-Z0-9]*-\d+)(?:,\s*[A-Z][A-Z0-9]*-\d+)*)(?::\s*|$)([\s\S]*)$/
/** The tickets a run's label opens with, and the words after them: "AC-1, AC-2: Export the invoices". */
export const ticketsIn = (label: string): { ids: string; rest: string } | undefined => {
  const m = TICKETS.exec(label)
  return m ? { ids: m[1].replace(/\s+/g, ' '), rest: m[2] } : undefined
}
/** The Inbox's keys (inbox.ts) of the work a run is on: a pull request's, or each ticket's. */
export const workOf = (r: Pick<AgentRun, 'kind' | 'id' | 'label'>): string[] => {
  if (r.kind === 'pr') return [`pr:${r.id}`]
  if (r.kind !== 'exec') return []
  const ids = ticketsIn(r.label)?.ids ?? r.id
  return ids
    .split(', ')
    .filter((x) => /^[A-Z][A-Z0-9]*-\d+$/.test(x))
    .map((x) => `ticket:${x}`)
}

/** `owed`: its work is in the Inbox for a question or a failed run (inbox.ts Entry.rank). */
export function agentSection(r: AgentRun, owed: boolean): AgentSection {
  if (owed || r.quiet || r.watches?.some((w) => w.run && w.error)) return 'stuck'
  if (r.state === 'running') return 'working'
  if (r.state === 'queued') return 'queued'
  return r.watches?.length || r.tasks > 0 ? 'waiting' : 'finished'
}

/** The agents of these runs: every run but the ones listed under the run they work for. */
export function agentsIn<T extends Pick<AgentRun, 'key' | 'parent'>>(runs: readonly T[]): T[] {
  const keys = new Set(runs.map((r) => r.key))
  return runs.filter((r) => !r.parent || r.parent === r.key || !keys.has(r.parent))
}
