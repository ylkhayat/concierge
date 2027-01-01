// What skill health keeps between runs, in one file of Concierge's state (STATE_DIR/skill-health/store.json): the
// findings per source commit, the proposals waiting on you, the local overrides, the skills held at install, and what you
// already allowed. Read once, written on every change.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { STATE_DIR } from './paths.ts'
import type { Finding, Hunk } from './skillHealth.ts'
import type { Analysis, Lever } from './skillAnalyse.ts'
import type { CostProfile, Effect } from './skillCost.ts'
import type { SkillScore } from './skillScore.ts'
import type { Plan } from './skillPlan.ts'
import type { Version } from './skillVersions.ts'
import type { Change } from './skillChangeCheck.ts'
import type { Tested } from './skillEval.ts'
import type { SetReview } from './skillSet.ts'

export const HEALTH_DIR = join(STATE_DIR, 'skill-health')
const FILE = join(HEALTH_DIR, 'store.json')

/** Where a skill comes from: a skill source (owned when we can push to it), your ~/.claude/skills, or a plugin. */
export type PlaceKind = 'source' | 'mine' | 'plugin'
export type Place = {
  key: string // the source's slug, 'mine', or 'plugin:<marketplace>/<name>'
  kind: PlaceKind
  label: string
  url?: string // a source's git link
  dir: string // the folder its skills are in (one folder per skill)
  commit: string // what was read: a git sha, a plugin's version, or a hash of the files
  owned: boolean
}
/** A skill of yours: of a source you can push to, or in your own ~/.claude. Any other is used as its author has it: never
 *  analysed, scored or given a change; only what it would break here is looked for when it comes in (holdNew). */
export const yours = (p: Pick<Place, 'kind' | 'owned'> | undefined) => !!p && (p.owned || p.kind === 'mine')
export const NOT_YOURS = "It is someone else's: used as it is, never analysed. Fork it into yours to change it"
export type SkillHealth = {
  key: string // `<place>/<name>`
  name: string
  place: string
  hash: string // of its files as read
  rel?: string // its folder inside the place, when not just its name (a plugin's skills/<group>/<name>)
  file?: string // a command: its one file in that folder (commands/<name>.md, rel '../commands')
  local?: boolean // yours (~/.claude) and in no repository: not a link, not tracked by git; Move into… offers a source
  home?: string // yours but tracked in a checkout: its repository's link (the source it really comes from)
  tokens: number
  files: string[]
  generated?: boolean // a tool publishes it whole (skillGenerated.ts): never analysed or edited here
  findings: Finding[]
  contracts: string[] // the contract ids its files carry (for the next version to be checked against)
  score?: SkillScore // its six axes (skillScore.ts)
}
export type ProposalStatus = 'pending' | 'committed' | 'overridden' | 'rejected' | 'reverted' | 'failed' | 'dropped' // dropped: its PR closed, or its branch gone, and main never carried it (skillLanding.ts)
export type Proposal = {
  key: string // `<place>/<name>`
  name: string
  place: string
  owned: boolean
  base: Record<string, string> // file → hash of the text the hunks were made against
  hunks: Hunk[]
  origin: 'rules' | 'model' | 'copies'
  status: ProposalStatus
  tokensBefore: number
  tokensAfter: number
  summary?: string // the model's one-paragraph verdict
  costUsd?: number
  at: string
  error?: string
  commit?: { sha: string; branch: string; base: string; pr?: string; repo?: string; reverted?: string }
  from?: string // the newest copy's place (origin copies)
  skillHash?: string // the skill's hash (SkillHealth.hash) it was made against
  resultHash?: string // the skill's hash once the edits taken are in (set on approve: names the version it makes)
  landed?: string // when it was found on the source's main (skillLanding.ts): its PR merged, its commit there, or its edits in the text
  after?: SkillScore // the score once the edits taken are in (an estimate: skillScore.ts scoreAfter)
  stale?: { at: string; was: string } // the skill changed since it was made (its hash then): it can't apply
  fixed?: { rule: string; file: string; lines: [number, number]; why: string }[] // the findings its taken edits fix (set on commit)
  // the Analyse pass (skillAnalyse.ts): where the runs' cost goes, the changes ranked by saving, what the analysis cost,
  // and how the versions before it did against the ones before them
  profile?: CostProfile
  levers?: Lever[]
  analysis?: Analysis
  measured?: Effect[]
  tested?: Tested // the change tried on the skill's own past runs (skillEval.ts): the verdict, for the edits taken then
  plan?: Plan // what to change, step by step (skillPlan.ts): the levers, the open findings, the weak axes, Concierge's own cost
}
export type Override = {
  name: string
  place: string
  dir: string // the skill's folder it applies to
  file?: string // a command: its one file in that folder
  hunks: Hunk[]
  base: Record<string, string>
  at: string
  stale?: boolean // the skill changed since; some hunks no longer apply
}
/**
 * A copy of an owned source's skill in your ~/.claude (skills/<name>, commands/<name>.md), as skillCopies.ts settled it:
 * linked to Concierge's clone of the source (`linked`), linked after the old copy was put aside (`aside`) or after an old
 * link was moved (`repointed`), its own edits out as a pull request first (`pr`), or left as it is (`blocked`, why).
 */
export type CopySettle = {
  name: string
  source: string // the owned source's key
  label: string // its name, as the page says it
  at: string // the entry, ~-relative
  fate: 'linked' | 'aside' | 'repointed' | 'pr' | 'blocked'
  why?: string // blocked: why
  pr?: string // pr: its link
  hash?: string // pr: the copy's text it carries
  aside?: string // aside: where the old copy went, ~-relative
  was?: string // repointed: where the link pointed, ~-relative
  when: string
}
export type Held = { name: string; place: string; at: string; hash: string; link?: string; why: string[] }
export type Store = {
  places: Place[]
  skills: Record<string, SkillHealth> // by key, as last checked
  cache: Record<string, Record<string, SkillHealth>> // `<place>@<commit>` → its skills, checked
  proposals: Record<string, Proposal>
  // a committed change a newer proposal took the place of (Analyse again after it landed): still settled, still revertable
  superseded: Record<string, Proposal>
  overrides: Record<string, Override> // by skill name
  held: Record<string, Held> // by skill name
  allowed: Record<string, string> // `<name>@<hash>` → when you allowed it
  copies: { name: string; newest: { where: string; path: string }; stale: { where: string; path: string }[] }[]
  owned: Record<string, { owned: boolean; at: number }> // by source url
  versions: Record<string, Version[]> // by skill key, oldest first (skillVersions.ts)
  gone: Record<string, { name: string; place: string; at: string }> // skills no source has now: their history, kept 90 days
  changes: Record<string, Change> // changes across skills (skillChange.ts), by id: kept apart from the per-skill proposals
  copySettle: Record<string, CopySettle> // by `<source>/<name>` (skillCopies.ts)
  sets?: Record<string, SetReview> // by source: its skills read as one set, and the structure proposed (skillSet.ts)
  // Analyse on its own (skillAuto.ts): this month's spend, and the version of each skill it last read (once a version)
  auto?: { month: string; spentUsd: number; done: Record<string, string> }
  baselined?: string // when the first check ran: what it found then is flagged, not held
  at?: string
}

let store: Store | undefined
export function healthStore(): Store {
  if (store) return store
  try {
    store = JSON.parse(readFileSync(FILE, 'utf8')) as Store
  } catch {
    store = undefined
  }
  store ??= {
    places: [],
    skills: {},
    cache: {},
    proposals: {},
    superseded: {},
    overrides: {},
    held: {},
    allowed: {},
    copies: [],
    owned: {},
    versions: {},
    gone: {},
    changes: {},
    copySettle: {},
  }
  for (const k of [
    'changes',
    'copySettle',
    'skills',
    'cache',
    'proposals',
    'superseded',
    'overrides',
    'held',
    'allowed',
    'owned',
    'versions',
    'gone',
  ] as const)
    store[k] ??= {}
  store.places ??= []
  store.copies ??= []
  return store
}
export function saveHealth() {
  const s = healthStore()
  // the cache keeps the last three commits a place had: enough to compare a fetch with the one before
  const byPlace = new Map<string, string[]>()
  for (const k of Object.keys(s.cache)) {
    const p = k.slice(0, k.lastIndexOf('@'))
    byPlace.set(p, [...(byPlace.get(p) ?? []), k])
  }
  for (const ks of byPlace.values()) for (const k of ks.slice(0, -3)) delete s.cache[k]
  mkdirSync(HEALTH_DIR, { recursive: true })
  writeFileSync(`${FILE}.tmp`, JSON.stringify(s))
  renameSync(`${FILE}.tmp`, FILE)
}
// The text of each version a history names, once per content hash (written when first seen, never changed): what a
// version diff and its radar read. Only the files an agent reads (markdown and scripts), so a version stays small.
const BLOBS = join(HEALTH_DIR, 'versions')
const blobFile = (hash: string) => join(BLOBS, `${hash.replace(/[^\w]/g, '')}.json`)
export type Blob = { path: string; text: string }[]
export function saveBlob(hash: string, files: Blob) {
  const f = blobFile(hash)
  if (existsSync(f)) return
  mkdirSync(BLOBS, { recursive: true })
  writeFileSync(`${f}.tmp`, JSON.stringify(files))
  renameSync(`${f}.tmp`, f)
}
export function readBlob(hash: string): Blob | undefined {
  try {
    return JSON.parse(readFileSync(blobFile(hash), 'utf8')) as Blob
  } catch {
    return undefined
  }
}
/** Drop the blobs no history names any more (a history keeps MAX_VERSIONS a skill). */
export function pruneBlobs(keep: Set<string>) {
  for (const f of existsSync(BLOBS) ? readdirSync(BLOBS) : [])
    if (f.endsWith('.json') && !keep.has(f.slice(0, -5))) rmSync(join(BLOBS, f), { force: true })
}

/** Forget what was read (tests). */
export const resetHealth = (s?: Store) => {
  store = s
}
