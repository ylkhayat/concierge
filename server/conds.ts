// A condition Concierge knows (moves.ts `cond`), read from the PR's facts, not from a shell exit code. Each one names
// every way it ends: it holds, it fails, or it can't happen as things are (blocked, with the reason). A CI watch on a
// PR whose checks never start (a conflict with its base, no workflow for it) waited six hours for a "no checks
// reported" that meant "never"; now it ends at once and its agent is told why. Pure, so every case has a test.
import { ciOf, type Check, type Ci } from './ci.ts'
import type { Move } from './moves.ts'

export type Cond = { kind: 'ci-green' | 'merged'; pr: number; head?: string; since?: string } // head, since: the head it watches, and since when (a new push resets both)
export type PrFacts = {
  state: 'OPEN' | 'CLOSED' | 'MERGED'
  mergeable: 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN'
  head: string
  ci?: Ci
}
export type Ending = { end?: 'held' | 'failed' | 'blocked'; why: string; action?: string } // action: the action (actions.ts) that gets past a blocked one

/** How long a pushed head may show no checks at all, GitHub saying it can merge, before "no checks will run" is the answer. */
export const NO_CHECKS_MS = 10 * 60_000

/** Where the condition stands. Mutates `c` only to follow a new head (a push since the watch started). */
export function condEnding(c: Cond, f: PrFacts, now = Date.now()): Ending {
  if (c.head !== f.head) {
    c.head = f.head
    c.since = new Date(now).toISOString()
  } // it watches the PR as it is now
  const n = `#${c.pr}`
  if (c.kind === 'merged') {
    if (f.state === 'MERGED') return { end: 'held', why: `${n} is merged` }
    if (f.state === 'CLOSED') return { end: 'blocked', why: `${n} was closed without merging` }
    return { why: `${n} is open` }
  }
  if (f.state === 'MERGED') return { end: 'held', why: `${n} is merged` }
  if (f.state === 'CLOSED') return { end: 'blocked', why: `${n} was closed: no CI will run on it` }
  if (f.ci?.state === 'success') return { end: 'held', why: `CI is green on ${n}` }
  if (f.ci?.state === 'failure')
    return { end: 'failed', why: `CI finished red on ${n}: ${f.ci.failing?.join(', ') || 'see its checks'}` }
  // nothing finished: a conflict means GitHub won't start the PR's checks at all
  if (f.mergeable === 'CONFLICTING')
    return {
      end: 'blocked',
      why: `${n} conflicts with its base, so GitHub runs no checks on it until it is rebased`,
      action: 'smart-rebase',
    }
  if (f.ci?.state === 'pending') return { why: `CI is running on ${n}` }
  const quiet = now - Date.parse(c.since ?? new Date(now).toISOString())
  // GitHub still working out mergeable gets three times as long, never for ever (UNKNOWN on a stacked PR waited six hours)
  if (quiet > NO_CHECKS_MS * (f.mergeable === 'MERGEABLE' ? 1 : 3))
    return {
      end: 'blocked',
      why: `no checks started on ${n} in ${Math.round(quiet / 60_000)} minutes since its push: no workflow runs for it (its base or its paths)`,
    }
  return { why: `no checks on ${n} yet` }
}

/**
 * An offer checked against the PR's facts before it is shown: a watch for CI on a PR that conflicts with its base can't
 * hold (GitHub runs no checks), so the step that gets past it is offered in its place, from the action registry, not
 * left for the agent to notice. The agent offers the watch again once the rebase is done (it is woken by it).
 */
export function pastBlocked<D extends { steps: Move[] }>(
  ds: D[],
  prOf: (n: number) => { mergeable?: PrFacts['mergeable']; ci?: Ci } | undefined,
  pr?: number,
): D[] {
  return ds.map((d) => ({
    ...d,
    steps: d.steps.map((m): Move => {
      const n = m.act === 'watch' && !m.check && m.cond === 'ci-green' ? (m.pr ?? pr) : undefined,
        f = n ? prOf(n) : undefined
      if (!n || f?.mergeable !== 'CONFLICTING' || f.ci?.state === 'success' || f.ci?.state === 'failure') return m
      return {
        act: 'action',
        action: 'smart-rebase',
        need: m.need,
        text: `Rebase #${n} onto its base: it conflicts, so no CI runs on it`,
        why: `"${m.text}" can't happen until then`,
      }
    }),
  }))
}

/** The facts, from `gh pr view --json state,mergeable,headRefOid,statusCheckRollup` (JSON as gh prints it). */
export function factsOf(json: string, gate?: string): PrFacts | undefined {
  try {
    const v = JSON.parse(json) as {
      state: PrFacts['state']
      mergeable: PrFacts['mergeable']
      headRefOid: string
      statusCheckRollup?: Check[]
    }
    return {
      state: v.state,
      mergeable: v.mergeable,
      head: v.headRefOid,
      ci: ciOf(v.headRefOid, v.statusCheckRollup ?? [], gate),
    }
  } catch {
    return undefined
  }
}

/** What a watch on a condition reads as on the card: what it waits for. */
export const condLabel = (c: Cond) =>
  c.kind === 'merged' ? `until #${c.pr} is merged` : `until CI is green on #${c.pr}`

/** A watch's check from before conditions were data (a shell one-liner around gh): what it stood for. */
export function condFromCheck(check: string): Cond | undefined {
  const ci = /^o=\$\(gh pr checks (\d+) -R \S+/.exec(check),
    merged = /^gh pr view (\d+) -R \S+ --json state -q \.state \| grep -qx MERGED$/.exec(check)
  return ci ? { kind: 'ci-green', pr: Number(ci[1]) } : merged ? { kind: 'merged', pr: Number(merged[1]) } : undefined
}
