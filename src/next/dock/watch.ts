// The agent watch: what the strip left of the dock shows, chosen from the runs the Agents page already reads (/running). Pure
// (watch.test.ts). One line per live run the person is NOT looking at (the page's own agent is the page's, never here), at most
// three, "+N more"; each says what it is doing in a few plain words. A side quest rolls up into the run it works for.
import { refOf } from '../agents/agentRows.ts'
import type { Run } from '../agents/agentRows.ts'

export const WATCH_MAX = 3
export const TRAIL_MAX = 3 // history lines kept per run (the strip shows them when one run is watched)

/** The dock's key for the page of a run (a page registers its subject: the PR's id, the ticket's id), and its short name; none for work with no page of its own. */
export function targetOf(
  r: Pick<Run, 'kind' | 'id' | 'label'>,
): { key: string; label: string; go: 'pr' | 'ticket' | 'plan'; id: string } | undefined {
  if (r.kind === 'plan') return { key: `plan:${r.id}`, label: r.label, go: 'plan', id: r.id }
  if (r.kind === 'other') return undefined // (it has no page of its own: Agents lists it)
  if (r.kind === 'pr') return { key: r.id, label: `PR ${r.id.split('#').pop()}`, go: 'pr', id: r.id }
  const first = refOf(r)
    .ref.split(', ')
    .find((x) => /^[A-Z][A-Z0-9]*-\d+$/.test(x))
  return first ? { key: first, label: first, go: 'ticket', id: first } : undefined
}

/** What a run is doing, in plain lower-case words (the server's `doing` is a verb for the owner: "Reviewing", "Running tests"). */
export function doingWords(r: Pick<Run, 'state' | 'doing' | 'watches'>, asks = false): string {
  if (asks) return 'waiting for you'
  if (r.state === 'queued') return 'waiting for a machine'
  const d = (r.doing ?? '').trim().toLowerCase()
  if (!d) return r.watches?.length ? 'waiting on a check' : 'working'
  if (/^review/.test(d)) return 'reading the diff'
  if (/^implement/.test(d)) return 'writing the change'
  if (/test|check|typecheck|lint/.test(d)) return 'running checks'
  if (/^push/.test(d)) return 'pushing'
  if (/^revis/.test(d)) return 'revising'
  return d.length > 32 ? `${d.slice(0, 31)}…` : d
}

export type Line = {
  run: string
  key: string
  label: string
  go: 'pr' | 'ticket' | 'plan'
  id: string
  words: string
  since?: string
  model?: string
  queued: boolean
}
const live = (r: Run) => r.state === 'running' || r.state === 'queued'

/** The runs to draw: live, with a page of their own, not the page you are on, side quests left out (the run they work for stands
 *  for them), the longest-running first (a new one lands at the end: nothing above it moves). */
export function watchOf(
  runs: Run[] | undefined,
  here: string | undefined,
  o: { asks?: ReadonlySet<string>; max?: number } = {},
): { lines: Line[]; more: number } {
  const max = o.max ?? WATCH_MAX
  const all: Line[] = []
  const seen = new Set<string>()
  for (const r of (runs ?? []).filter((x) => live(x) && !x.parent && x.role !== 'side')) {
    const t = targetOf(r)
    if (!t || t.key === here || seen.has(t.key)) continue
    seen.add(t.key)
    all.push({
      run: r.key,
      key: t.key,
      label: t.label,
      go: t.go,
      id: t.id,
      words: doingWords(r, o.asks?.has(t.key)),
      since: r.since,
      queued: r.state === 'queued',
      ...((r as Run & { model?: string }).model && { model: (r as Run & { model?: string }).model }),
    })
  }
  all.sort((a, b) => (a.since ?? '9').localeCompare(b.since ?? '9') || a.key.localeCompare(b.key))
  return { lines: all.slice(0, max), more: Math.max(0, all.length - max) }
}

/** The line of the page you are on (for the dock's status slot): its run's words and clock, when it has one running. */
export function hereOf(runs: Run[] | undefined, here: string | undefined): Line | undefined {
  if (!here) return undefined
  for (const r of (runs ?? []).filter((x) => live(x) && !x.parent && x.role !== 'side')) {
    const t = targetOf(r)
    if (t?.key === here)
      return {
        run: r.key,
        key: t.key,
        label: t.label,
        go: t.go,
        id: t.id,
        words: doingWords(r),
        since: r.since,
        queued: r.state === 'queued',
      }
  }
  return undefined
}

/** The words a run has said, newest last, the same word never twice in a row, at most TRAIL_MAX. */
export const trailAdd = (trail: string[] | undefined, words: string): string[] =>
  trail?.at(-1) === words ? trail : [...(trail ?? []), words].slice(-TRAIL_MAX)

/** "m:ss", or "h:mm:ss" past an hour (tabular, never wider than its slot). */
export function clockOf(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000)),
    h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    r = s % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`
}
