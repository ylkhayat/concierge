// Every version of each skill, as the checks saw it: its content hash, the commit of its place when it was read, its
// scores, where it came from (upstream, a change you approved, a revert), and what was proposed against it and what
// happened to that (committed with its sha or PR, patched, skipped, reverted, or stale because the skill moved on).
// Pure: the store keeps the lists (skillHealthStore.ts), the texts of each version live as blobs (skillHealthRun.ts).
import type { Proposal } from './skillHealthStore.ts'
import type { AxisId, SkillScore } from './skillScore.ts'

export const MAX_VERSIONS = 20 // per skill; the oldest go first (the first one's number stays: n counts on)
const MAX_EVENTS = 8 // proposals remembered per version

export type CommitRef = { sha: string; branch: string; pr?: string; repo?: string }
export type Outcome = 'pending' | 'committed' | 'overridden' | 'rejected' | 'reverted' | 'stale' | 'failed' | 'dropped'
export type ProposalEvent = {
  id: string // the proposal's `at`
  at: string
  origin: Proposal['origin']
  edits: number
  tokensAfter: number
  overallAfter?: number
  outcome: Outcome
  commit?: CommitRef
  resultHash?: string // what the skill reads once the change lands
  done?: string // when it got its outcome
}
export type VersionFrom = 'first' | 'upstream' | 'approved' | 'reverted'
export type Version = {
  n: number
  hash: string
  commit: string // its place's commit (a git sha, a plugin's version) when first read
  at: string // first seen
  seen: string // last seen
  from: VersionFrom
  by?: CommitRef // the approved change that made it (from approved), or the one it undid (reverted)
  same?: number // the same text as this earlier version
  tokens: number
  overall?: number // none for a skill that isn't yours: it is never scored
  axes: Partial<Record<AxisId, number>>
  proposals: ProposalEvent[]
}

const axesOf = (s: SkillScore) => Object.fromEntries(s.axes.map((a) => [a.id, a.score])) as Version['axes']

/**
 * What a check read for one skill, folded into its history: the same text as the last version only refreshes it (its
 * scores may move with the rules or the set around it); new text is a new version, named for where it came from.
 */
export function recordVersion(
  list: Version[] | undefined,
  read: { hash: string; commit: string; tokens: number; score?: SkillScore; at: string },
  proposals: Proposal[] = [], // every proposal of this skill that is remembered (for what an approval would make)
): { list: Version[]; changed: boolean } {
  const out = [...(list ?? [])]
  const last = out[out.length - 1]
  const facts = { tokens: read.tokens, overall: read.score?.overall, axes: read.score ? axesOf(read.score) : {} }
  if (last?.hash === read.hash) {
    out[out.length - 1] = { ...last, ...facts, seen: read.at }
    return { list: out, changed: false }
  }
  // an approved change lands as the text it was expected to make; a revert brings back the text it was made against
  const events = out.flatMap((v) => v.proposals.map((e) => ({ ...e, made: v.hash })))
  const approved =
    proposals.find((p) => p.resultHash === read.hash && p.commit && p.status === 'committed')?.commit ??
    events.find((e) => e.resultHash === read.hash && e.commit && e.outcome === 'committed')?.commit
  const earlier = [...out].reverse().find((v) => v.hash === read.hash)
  const undone =
    proposals.find((p) => p.status === 'reverted' && p.commit && p.skillHash === read.hash)?.commit ??
    events.find((e) => e.outcome === 'reverted' && e.commit && e.made === read.hash)?.commit
  const from: VersionFrom = !last ? 'first' : approved ? 'approved' : undone && earlier ? 'reverted' : 'upstream'
  const by = approved ?? (from === 'reverted' ? undone : undefined)
  out.push({
    n: (last?.n ?? 0) + 1,
    hash: read.hash,
    commit: read.commit,
    at: read.at,
    seen: read.at,
    from,
    ...(by && { by: { sha: by.sha, branch: by.branch, pr: by.pr, repo: by.repo } }),
    ...(earlier && { same: earlier.n }),
    ...facts,
    proposals: [],
  })
  return { list: out.slice(-MAX_VERSIONS), changed: true }
}

const outcomeOf = (p: Proposal): Outcome => (p.status === 'pending' && p.stale ? 'stale' : p.status)

/** A proposal's event on the version it was made against (its `skillHash`, else the newest version), kept current. */
export function noteProposal(list: Version[], p: Proposal): Version[] {
  if (!list.length) return list
  const at = list.findLastIndex((v) => v.hash === p.skillHash)
  const i = at >= 0 ? at : list.length - 1
  const v = list[i]
  const live = p.hunks.filter((h) => h.tag !== 'keep')
  const was = v.proposals.find((e) => e.id === p.at)
  const outcome = outcomeOf(p)
  const ev: ProposalEvent = {
    id: p.at,
    at: p.at,
    origin: p.origin,
    edits: live.filter((h) => h.decision !== 'reject').length,
    tokensAfter: p.tokensAfter,
    ...(p.after && { overallAfter: p.after.overall }),
    outcome,
    ...(p.commit && { commit: { sha: p.commit.sha, branch: p.commit.branch, pr: p.commit.pr, repo: p.commit.repo } }),
    ...(p.resultHash && { resultHash: p.resultHash }),
    ...(outcome !== 'pending' && { done: was?.outcome === outcome ? (was.done ?? p.at) : new Date().toISOString() }),
  }
  const proposals = [...v.proposals.filter((e) => e.id !== p.at), ev]
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(-MAX_EVENTS)
  const out = [...list]
  out[i] = { ...v, proposals }
  return out
}

/** A pending proposal made against text that is no longer the skill's: stale (it can't apply; it is made again). */
export const isStale = (p: Proposal, hashNow: string, filesNow: Record<string, string>) =>
  p.status === 'pending' &&
  (p.skillHash ? p.skillHash !== hashNow : Object.entries(p.base).some(([f, h]) => (filesNow[f] ?? '') !== h))

/** The blobs a history still needs (every version's hash), for the store to drop the rest. */
export const blobsIn = (all: Record<string, Version[]>) =>
  new Set(Object.values(all).flatMap((l) => l.map((v) => v.hash)))
