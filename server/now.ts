// Who has the move, in one sentence, from one place. The list badge, the header, the dock and mobile each worked it out
// their own way, so they disagreed: a watch Concierge ran showed as "The agent is working" with a Stop button that
// stopped nothing, and a running action showed "All clear". Now the first line that holds below is the answer, for all.
import type { Facts, Go, Now, Replan } from './contract.ts'

export type NowInput = {
  run?: {
    state: 'running' | 'queued' | 'done' | 'failed' | 'cancelled' | 'interrupted' | 'none'
    phase?: string
    plan?: { done: number; of: number }
    since?: string
    error?: string
    start?: 'preparing' | 'starting' | 'reading' // running, and not yet its first word (startTimes.ts stageOf)
    why?: string // queued: why it has not started, and how many are ahead (orchestrator.ts queuedWhy)
  }
  go?: Go
  op?: { label: string; state: 'running' | 'failed' | 'done'; error?: string }
  facts: Facts
  pr?: string
  asks?: string // the blocking question, if the answer has one
  offered: number // runnable directions
  replan?: Replan
  waits?: { what: string; since?: string } // what the agent left running when its run ended (a job, a watch): it is woken when that ends
}

const since = (at?: string) => (at ? { since: at } : {})

/** What a run says until its first word is in: where its start stands, so a page is never blank while it waits. */
export const STARTING = {
  preparing: 'Preparing the workspace',
  starting: 'Starting the agent',
  reading: 'The agent is reading the task',
} as const

export function nowOf(i: NowInput): Now {
  const { run, op, go, replan } = i
  if (run?.state === 'running' && run.start)
    return { who: 'agent', state: 'working', line: STARTING[run.start], ...since(run.since), stop: true, tone: 'run' }
  if (run?.state === 'running') {
    const step = run.plan && run.plan.of > 0 ? `step ${Math.min(run.plan.done + 1, run.plan.of)} of ${run.plan.of}` : ''
    const detail = [run.phase, step].filter(Boolean).join(' · ')
    return {
      who: 'agent',
      state: 'working',
      line: 'The agent is working',
      ...(detail && { detail }),
      ...since(run.since),
      stop: true,
      tone: 'run',
    }
  }
  if (run?.state === 'queued')
    return {
      who: 'agent',
      state: 'queued',
      line: 'Queued: an agent starts when one is free',
      ...(run.why && { detail: run.why }),
      ...since(run.since),
      stop: true,
      tone: 'run',
    }
  if (op?.state === 'running')
    return { who: 'concierge', state: 'running', line: `Concierge runs: ${op.label}`, stop: false, tone: 'run' }
  // what Concierge runs for a go is Concierge's, not the agent's: there is no agent run for Stop to end
  const live = (go?.steps ?? []).filter(
    (s) => (s.state === 'started' || s.state === 'running') && s.act !== 'agent' && s.act !== 'decide',
  )
  if (live.length) {
    const s = live[0],
      waits = s.act === 'job' || s.act === 'watch' || s.act === 'side'
    const line =
      s.act === 'job'
        ? `Concierge runs the job: ${s.text}`
        : s.act === 'watch'
          ? `Concierge watches: ${s.text}`
          : s.act === 'side'
            ? `A side quest runs: ${s.text}`
            : `Concierge runs: ${s.text}`
    const more = live.length > 1 ? `and ${live.length - 1} more` : ''
    const detail = [waits ? 'the agent is woken when it ends' : '', more].filter(Boolean).join(', ')
    return {
      who: 'concierge',
      state: 'running',
      line,
      ...(detail && { detail }),
      ...since(go!.at),
      stop: false,
      tone: 'run',
    }
  }
  // the agent's run ended, but it left something running and is woken when that ends: not your move yet. It read as
  // "Ready for you" with a Go, and each Go woke the agent only to wait on the same thing again
  if (i.waits)
    return {
      who: 'concierge',
      state: 'running',
      line: `Concierge runs ${i.waits.what} for the agent`,
      detail: 'the agent is woken when it ends',
      ...since(i.waits.since),
      stop: false,
      tone: 'run',
    }
  if (replan?.state === 'running' || replan?.state === 'due')
    return {
      who: 'concierge',
      state: 'replanning',
      line: `Re-planning: ${replan.why}`,
      ...(replan.state === 'due' && { detail: 'starts after a quiet spell' }),
      ...since(replan.at),
      stop: false,
      tone: 'run',
    }
  if (run?.state === 'failed')
    return {
      who: 'nobody',
      state: 'failed',
      line: `The agent's run failed${run.error ? `: ${run.error}` : ''}`,
      tone: 'fail',
    }
  if (run?.state === 'interrupted')
    return {
      who: 'nobody',
      state: 'failed',
      line: `The agent's run was interrupted${run.error ? `: ${run.error}` : ''}`,
      tone: 'fail',
    }
  if (op?.state === 'failed')
    return {
      who: 'nobody',
      state: 'failed',
      line: `${op.label} failed${op.error ? `: ${op.error}` : ''}`,
      tone: 'fail',
    }
  // ponytail: a view with no PR of its own (a ticket's) is merged only when every PR of the Work is. Ceiling: a Work
  // that is done with one PR merged and another closed reads as neither here.
  const p = i.pr ? i.facts.prs.find((x) => x.key === i.pr) : undefined
  const all = (state: 'merged' | 'closed') =>
    p ? p.state === state : i.facts.prs.length > 0 && i.facts.prs.every((x) => x.state === state)
  if (all('merged')) return { who: 'nobody', state: 'done', line: 'Merged', tone: 'ok' }
  if (all('closed')) return { who: 'nobody', state: 'done', line: 'Closed', tone: 'idle' }
  if (i.asks) return { who: 'you', state: 'asks', line: `Waits on you: ${i.asks}`, tone: 'wait' }
  if (i.offered > 0)
    return {
      who: 'you',
      state: 'ready',
      line: `Ready for you: ${i.offered} ${i.offered === 1 ? 'way' : 'ways'} forward`,
      tone: 'wait',
    }
  if (p?.mine && p.state === 'open' && p.waiting === 0 && p.review !== 'approved')
    return { who: 'reviewers', state: 'waiting', line: 'Waits on reviewers', tone: 'idle' }
  return { who: 'nobody', state: 'done', line: 'Nothing waits on you here', tone: 'ok' }
}
