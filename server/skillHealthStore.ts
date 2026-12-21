// What skill health keeps between runs, in one file of Concierge's state (STATE_DIR/skill-health/store.json): the
// findings per source commit, the proposals waiting on you, the local overrides, the skills held at install, and what you
// already allowed. Read once, written on every change.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { STATE_DIR } from './paths.ts'
import type { Finding, Hunk } from './skillHealth.ts'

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
export type SkillHealth = {
  key: string // `<place>/<name>`
  name: string
  place: string
  hash: string // of its files as read
  rel?: string // its folder inside the place, when not just its name (a plugin's skills/<group>/<name>)
  tokens: number
  files: string[]
  findings: Finding[]
  contracts: string[] // the contract ids its files carry (for the next version to be checked against)
}
export type ProposalStatus = 'pending' | 'committed' | 'overridden' | 'rejected' | 'reverted' | 'failed'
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
}
export type Override = {
  name: string
  place: string
  dir: string // the skill's folder it applies to
  hunks: Hunk[]
  base: Record<string, string>
  at: string
  stale?: boolean // the skill changed since; some hunks no longer apply
}
export type Held = { name: string; place: string; at: string; hash: string; link?: string; why: string[] }
export type Store = {
  places: Place[]
  skills: Record<string, SkillHealth> // by key, as last checked
  cache: Record<string, Record<string, SkillHealth>> // `<place>@<commit>` → its skills, checked
  proposals: Record<string, Proposal>
  overrides: Record<string, Override> // by skill name
  held: Record<string, Held> // by skill name
  allowed: Record<string, string> // `<name>@<hash>` → when you allowed it
  copies: { name: string; newest: { where: string; path: string }; stale: { where: string; path: string }[] }[]
  owned: Record<string, { owned: boolean; at: number }> // by source url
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
    overrides: {},
    held: {},
    allowed: {},
    copies: [],
    owned: {},
  }
  for (const k of ['skills', 'cache', 'proposals', 'overrides', 'held', 'allowed', 'owned'] as const) store[k] ??= {}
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
/** Forget what was read (tests). */
export const resetHealth = (s?: Store) => {
  store = s
}
