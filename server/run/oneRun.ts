// --- one agent run, whatever it is for: spawn it, log and read its stream, end it after its result, say how it ended ---

export type Ended = {
  code: number | null
  signal: NodeJS.Signals | null
  resulted: boolean
  turns: number
  stderr: string
  cancelled: boolean
  hung?: boolean
  why?: string
} // why: the code its failure carried, when it had one (worker.ts: 'busy', 'lost'), read by outcome.ts before any wording
export const STALL_MS = 15 * 60_000 // no output at all for this long: said in the feed and alerted, once per silence
// silent this long mid-turn with nothing running under it: it waits on a model reply that never comes (a dropped
// connection). Stopped and continued in the same session, like a network drop (at most MAX_CONTINUES in a row)
export const HANG_MS = 20 * 60_000
// silent this long, even with a process under it: a command that hangs (a gh waiting on something, a tool that never
// answers) counts as busy for ever, and a run once sat "working" for 11 hours. Stopped and continued in the same session
export const HARD_HANG_MS = 90 * 60_000
export const HUNG =
  'The agent hung: no output for 20 minutes and nothing running under it (its connection to the AI likely dropped)'
export const WAIT_MS = 40 * 60_000 // a turn that ended on background work waits this long for it (a nested /revise is capped at 25)

/**
 * The part every agent run shares. The result event is the real end of a run: a background task the agent started
 * (like a crit wait) can keep the process alive afterwards, so it gets a moment and is then ended. On a resumed session
 * Claude may first answer a stale background-task notification with an empty 0-turn result, then start a fresh turn
 * for our prompt: only a result with turns counts, and any new turn after a result cancels the pending stop.
 */
