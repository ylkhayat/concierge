// A watch an agent leaves: something to check later (a CI run finishing, a deploy, a job) and what to do once it holds.
// Concierge checks it on a timer, so no agent sleeps, polls or asks you to "retry later"; when the check holds (or the
// watch runs out of time) the agent that set it is woken with what it said to do. Set by a deck-watch block in its
// final message, so it works wherever the run ran (a fleet worker too). Only your own runs set one: the check is a
// command Concierge runs, and a review of someone else's PR mustn't get to choose that.
import { exec } from 'node:child_process'
import { randomUUID } from 'node:crypto'

export type Watch = {
  id: string
  key: string // the run it wakes: a PR's id, or exec:<run>
  repo: string // where the check runs (its clone)
  check: string // a shell command: exit 0 means it holds
  then: string // what the agent said it will do once it holds
  every: number // seconds between checks
  until: string // when it gives up
  at: string
  lastAt?: string
  out?: string // the last check's output, a few lines
}

export const WATCH_NOTE = '\n\nWhen something must finish before you can act (a CI run, a deploy, a job in progress), never ask me to wait or retry later, never sleep or poll yourself, and never leave a step like "rerun after it completes" for me. Leave a watch instead and end your run: Concierge checks it and wakes you when it holds. In your final message, one fenced block tagged deck-watch holding a JSON array: `[{"check": "<a shell command that exits 0 once it holds, e.g. gh run view 123 -R owner/repo --json status -q .status | grep -qx completed>", "then": "<what you will do then, e.g. rerun the failed jobs: gh run rerun 123 --failed>", "every": <seconds between checks, 60 or more>, "for": <minutes before giving up, at most 720>}]`. The check runs in the repository\'s clone, with gh signed in. Say in your message what you are watching for.'

const BLOCK = /```deck-watch[^\n]*\n([\s\S]*?)\n```/g
export type Asked = { check: string; then: string; every?: number; for?: number }
/** The watches a message asks for (its last deck-watch block); none when there is none or it doesn't parse. */
export function watchesIn(text: string): Asked[] {
  const last = [...text.matchAll(BLOCK)].at(-1)?.[1]
  if (!last) return []
  try {
    const v = JSON.parse(last)
    return (Array.isArray(v) ? v : [v]).filter((x) => x && typeof x.check === 'string' && x.check.trim() && typeof x.then === 'string' && x.then.trim())
      .slice(0, 5).map((x) => ({ check: x.check.trim().slice(0, 1000), then: x.then.trim().slice(0, 2000), every: Number(x.every) || undefined, for: Number(x.for) || undefined }))
  } catch { return [] }
}
/** A message without its deck-watch block: what the chat shows. */
export const withoutWatch = (text: string) => text.replace(/\n?```deck-watch[^\n]*\n[\s\S]*?\n```/g, '')

/** Record what a run asked for. The same check from the same run replaces the one before (a run says it again). */
export function addWatches(all: Record<string, Watch>, key: string, repo: string, asked: Asked[], now = Date.now()): Watch[] {
  return asked.map((a) => {
    for (const [id, w] of Object.entries(all)) if (w.key === key && w.check === a.check) delete all[id]
    const every = Math.min(3600, Math.max(30, a.every ?? 60)), mins = Math.min(720, Math.max(1, a.for ?? 360))
    const w: Watch = { id: randomUUID().slice(0, 8), key, repo, check: a.check, then: a.then, every, until: new Date(now + mins * 60_000).toISOString(), at: new Date(now).toISOString() }
    return (all[w.id] = w)
  })
}

/** Run a check: exit 0 holds. Off the thread (a child process), with a time limit; a check that hangs counts as not yet. */
export const runCheck = (cmd: string, cwd: string | undefined, env?: NodeJS.ProcessEnv) => new Promise<{ ok: boolean; out: string }>((done) => {
  exec(cmd, { cwd, env, timeout: 60_000, maxBuffer: 1 << 20, shell: '/bin/sh' }, (e, stdout, stderr) =>
    done({ ok: !e, out: `${stdout}${stderr}`.trim().split('\n').slice(-5).join('\n').slice(0, 600) }))
})

/**
 * One pass over the watches due now: each checked at most once per its interval, one at a time. Met or out of time:
 * removed and its agent woken (wake decides how; it says false when that run can't take it now, and the watch stays to
 * try again on the next pass). Returns whether anything changed.
 */
export async function tickWatches(all: Record<string, Watch>, check: (w: Watch) => Promise<{ ok: boolean; out: string }>, wake: (w: Watch, met: boolean) => boolean, now = () => Date.now()): Promise<boolean> {
  let changed = false
  for (const w of Object.values(all)) {
    if (!all[w.id]) continue
    if (w.lastAt && now() - Date.parse(w.lastAt) < w.every * 1000) continue
    const r = await check(w)
    w.lastAt = new Date(now()).toISOString(); w.out = r.out; changed = true
    const expired = now() > Date.parse(w.until)
    if ((r.ok || expired) && wake(w, r.ok)) delete all[w.id]
  }
  return changed
}

/** What the woken agent is told. */
export const wakeText = (w: Watch, met: boolean) => met
  ? `The watch you left holds now (\`${w.check}\`${w.out ? `, it printed: ${w.out}` : ''}). Do what you said you would: ${w.then}`
  : `The watch you left never held: \`${w.check}\` still fails after ${Math.round((Date.parse(w.until) - Date.parse(w.at)) / 60_000)} minutes${w.out ? ` (last output: ${w.out})` : ''}. You meant to: ${w.then}. Find out why it didn't happen, and either do what you can now, leave a new watch, or say what needs me.`
