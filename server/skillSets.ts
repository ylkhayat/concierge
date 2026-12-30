// Each kind of agent run gets, per repository, the skills it lists: the ones its runs loaded, plus every skill of the
// owner's and the ones Concierge itself names. The rest drop out of that run's skills listing. Every run used to carry
// the whole listing (167 entries, ~9k tokens: every plugin's skills, the bundled ones, claude.ai's), most of them never
// loaded by that kind of run. It mirrors the connector sets (connectorSets.ts) and reads the same scan of the logs.
//
//   always kept   the owner's: every skill and command of the skill sources added (Settings → Skills: the Yours tab)
//                 and of their own skills folder and commands; the repository's own (its .claude/skills and
//                 .claude/commands: that repo's guidance for the work run there); what Concierge names (each feature's skill, the ticket
//                 rules' skills, the review and revise commands, the skills its prompts tell a run to load); the
//                 organization's skills set to Always
//                 A source that is not yours is apart: its skills are kept in the runs that design or write code (BUILDS),
//                 and in another kind only when its runs loaded or asked for them
//   inferred      every skill the kind's runs loaded in the window (a Skill call, a /command, the plan's pick), and
//                 one asked for 3+ times this week. Advanced can set its own (config connections.skillSets)
//   dropped       the rest that some run listed: plugin skills, bundled skills, claude.ai's, organization skills By fit.
//                 A skill no run ever listed is newer than the logs and stays
//   at launch     Claude Code: skillOverrides "user-invocable-only" in the run's --settings (hidden from the model, a
//                 prompt that types /name still runs it); a marketplace plugin's skills only go with the plugin
//                 (enabledPlugins false), so a plugin goes only when its connectors are out of the run's set too.
//                 Codex: [[skills.config]] name … enabled=false for the run (-c). Copilot: a folder of links without them
//   the valve     a run that tries a dropped skill ("Unknown skill", "disabled … in skillOverrides") or says it lacks
//                 one is recorded; the run goes on; asked for 3+ times a week: in the set, and one click adds it
//
// No data yet (a kind with under 20 runs): no set, the whole listing as before.
import { readdir, readlink } from 'node:fs/promises'
import { join } from 'node:path'
import { CONCIERGE_SKILLS, USER_CLAUDE, userSkills } from './agentHome.ts'
import { inference, KIND_LABEL, MIN_KIND_RUNS, RUN_KINDS, type RunKind } from './connectorSets.ts'
import { every } from './every.ts'
import { FEATURES } from './features.ts'
import { orgSkills } from './orgSkills.ts'
import { repoPath } from './config.ts'
import { isOutside } from './skillWait.ts'
import { config, save, state } from './store.ts'

/** The skills Concierge's own prompts tell a run to load by name (exec.ts, replies.ts, crit.ts, the ground rules). */
export const PROMPT_NAMED = ['ai-ethics', 'review-exchange', 'commit-with-stack', 'work-from-concierge']

// --- the owner's skills: read in the background (their folder may sit behind slow file sharing) --------------------
let owners = new Set<string>(),
  theirs = new Set<string>(), // the skills of sources that are not yours
  projects = new Map<string, Set<string>>(), // repository → its own skills and commands
  pinned = false // set by a test: the folders aren't read over it
const names = (d: string) =>
  readdir(d).then(
    (l) => l.filter((n) => !n.startsWith('.')),
    () => [] as string[],
  )
/** Which of the skills given come from a source that is not yours (skillWait.ts), by the clone each links into. */
async function outsideNames(given: string[]): Promise<Set<string>> {
  const clones = new Map<string, Promise<boolean>>()
  const out = new Set<string>()
  for (const n of given) {
    const at = join(CONCIERGE_SKILLS, n)
    // a skill links to its folder; a command's SKILL.md, or a patched skill's files, link into the clone
    const links = [at, ...(await readdir(at).catch(() => [] as string[])).map((f) => join(at, f))]
    for (const l of links) {
      const clone = (await readlink(l).catch(() => '')).match(/^.*\/skill-sources\/[^/]+/)?.[0]
      if (!clone) continue
      if (!clones.has(clone)) clones.set(clone, isOutside(clone))
      if (await clones.get(clone)) out.add(n)
      break
    }
  }
  return out
}
/** Read the owner's skills again: the skill sources' (Concierge's folder of links), their skills folder and commands. */
export async function readOwners() {
  const mine = (await names(await userSkills('claude'))).filter((n) => n !== 'synced') // synced: claude.ai's, not theirs
  const commands = (await names(join(USER_CLAUDE, 'commands')))
    .filter((f) => f.endsWith('.md'))
    .map((f) => f.slice(0, -3))
  const given = await names(CONCIERGE_SKILLS)
  const outside = await outsideNames(given)
  const read = new Set([...given.filter((n) => !outside.has(n)), ...mine, ...commands])
  const byRepo = new Map<string, Set<string>>()
  for (const [repo, path] of Object.entries(config.repos ?? {})) {
    const root = join(repoPath(path), '.claude')
    byRepo.set(
      repo,
      new Set([
        ...(await names(join(root, 'skills'))),
        ...(await names(join(root, 'commands'))).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3)),
      ]),
    )
  }
  if (!pinned) {
    owners = read
    theirs = new Set([...outside].filter((n) => !read.has(n))) // (one of your own by that name is yours)
    projects = byRepo
  }
  return read
}
/** For tests: the owner's skills. */
export const setOwners = (s: string[], byRepo: Record<string, string[]> = {}, outside: string[] = []) => {
  owners = new Set(s)
  theirs = new Set(outside)
  projects = new Map(Object.entries(byRepo).map(([r, l]) => [r, new Set(l)]))
  pinned = true
}
/** A repository's own skills and commands (its .claude folder), as last read. */
export const projectSkills = (repo?: string) => [...((repo && projects.get(repo)) ?? [])]
void readOwners()
every('skill owners', () => readOwners().then(() => {}), 10 * 60_000)

const slash = (t?: string) => [...(t ?? '').matchAll(/(?:^|\s)\/([a-z][\w:.-]*)/gi)].map((m) => m[1])
/** What every run keeps, whatever its kind: the owner's, the repository's own, what Concierge names, the organization's Always. */
export function alwaysKept(repo?: string): Set<string> {
  const a = config.agent
  // no repository named (a set for all of them): every repository's own, so none loses its guidance
  const own = repo ? projectSkills(repo) : [...projects.values()].flatMap((x) => [...x])
  return new Set([
    ...owners,
    ...own,
    ...PROMPT_NAMED,
    ...Object.entries(FEATURES).map(([f, x]) => config.skills?.[f as keyof typeof FEATURES]?.trim() || x.skill),
    ...(config.exec?.rules ?? []).map((r) => r.skill),
    ...[a?.review?.command, a?.revise?.command, a?.stack, a?.post, a?.publish].flatMap(slash),
    ...orgSkills()
      .filter((s) => s.mode === 'always')
      .map((s) => s.name),
  ])
}

export type SkillSet = { skills: string[]; by: 'you' | 'inferred'; runs?: number }
/** A kind's skills in a repository: yours (Advanced), else what its runs loaded and asked for; none: too few runs. */
export function skillSetOf(kind: RunKind, repo?: string): SkillSet | undefined {
  const mine = config.connections?.skillSets?.[kind]
  const own = (repo && mine?.[repo]) || mine?.['*']
  if (own) return { skills: own, by: 'you' }
  const inf = inference(),
    here = repo ? inf?.sets[kind]?.[repo] : undefined
  const pick = here && here.runs >= MIN_KIND_RUNS ? here : inf?.sets[kind]?.['*']
  if (!pick || pick.runs < MIN_KIND_RUNS || !inf?.listed?.length) return undefined
  return { skills: [...new Set([...pick.skills, ...askedOften(kind, repo)])].sort(), by: 'inferred', runs: pick.runs }
}
/** The kinds of run that design or write code: what other people's guides are for. */
const BUILDS = new Set<RunKind>(['exec', 'stack', 'revise', 'reply'])
/** Every skill a run of this kind keeps; undefined: no set, its whole listing. */
export function keptFor(kind: RunKind, repo?: string): string[] | undefined {
  const s = skillSetOf(kind, repo)
  return s && [...new Set([...s.skills, ...(BUILDS.has(kind) ? theirs : []), ...alwaysKept(repo)])].sort()
}
// a name as a run calls it may lack the listing's prefix (pdf for anthropic-skills:pdf), and the other way round
export const bare = (n: string) => n.slice(n.lastIndexOf(':') + 1)
export const isKept = (n: string, keep: Set<string>) => keep.has(n) || keep.has(bare(n))
/** The listed skills a run of this kind drops; undefined: no set. Pure over what it is given. */
export function droppedFrom(listed: string[], kept: string[] | undefined): string[] | undefined {
  if (!kept) return undefined
  const keep = new Set([...kept, ...kept.map(bare)])
  return listed.filter((n) => !isKept(n, keep))
}
/** What a run of this kind drops from the listing, as the logs listed it; undefined: no set. */
export function skillsOut(kind: RunKind, repo?: string): string[] | undefined {
  const out = droppedFrom(inference()?.listed ?? [], keptFor(kind, repo))
  // someone else's skills leave a run that builds nothing, before any log has listed them
  const idle = BUILDS.has(kind) ? [] : [...theirs]
  const use = new Set([...(skillSetOf(kind, repo)?.skills ?? []), ...askedOften(kind, repo), ...alwaysKept(repo)])
  const cut = [...trimmedSkills(kind, repo), ...idle.filter((n) => !isKept(n, use))]
  return cut.length ? [...new Set([...(out ?? []), ...cut])] : out
}
/**
 * The skills Analyse took out of a kind's listing (config connections.trims, runTrim.ts): never one always kept, and
 * one the kind asked for 3+ times this week comes back without a click.
 */
export function trimmedSkills(kind: RunKind, repo?: string): string[] {
  const cut = config.connections?.trims?.[kind]?.skills ?? []
  if (!cut.length) return []
  const keep = new Set([...alwaysKept(repo), ...askedOften(kind, repo)])
  return cut.filter((n) => !isKept(n, new Set([...keep, ...[...keep].map(bare)])))
}

// --- what a dropped skill saves -------------------------------------------------------------------------------------
/** An entry of the listing whose text no log showed: the measured average (9k tokens over 167 entries). */
export const ENTRY_TOKENS = 54
/**
 * The most a listing carries: the CLI cuts descriptions past its budget (1% of the context window), so the whole
 * listing measured ~7.5k tokens for 162 entries with only 66 described (2.1.353, the stand-in API).
 */
export const LISTING_BUDGET = 7500
export const tokensOfSkill = (name: string) => {
  const c = inference()?.skillChars?.[name]
  return c ? Math.ceil(c / 4) : ENTRY_TOKENS
}

// --- the valve --------------------------------------------------------------------------------------------------------
export type SkillAsk = { at: string; kind: RunKind; repo: string; skill: string; how: 'tool' | 'said' }
export const skillAsksSince = (days: number) => {
  const since = new Date(Date.now() - days * 86400_000).toISOString()
  return (state.skillAsks ?? []).filter((a) => a.at >= since)
}
/** The skills a kind (in a repository) asked for 3+ times this week: in its set without a click. */
export function askedOften(kind: RunKind, repo?: string, n = 3): string[] {
  const c = new Map<string, number>()
  for (const a of skillAsksSince(7))
    if (a.kind === kind && (!repo || a.repo === repo)) c.set(a.skill, (c.get(a.skill) ?? 0) + 1)
  return [...c].filter(([, k]) => k >= n).map(([s]) => s)
}
export function noteSkillAsk(a: Omit<SkillAsk, 'at'>) {
  const since = new Date(Date.now() - 30 * 86400_000).toISOString()
  state.skillAsks = [
    ...(state.skillAsks ?? []).filter((x) => x.at >= since),
    { ...a, at: new Date().toISOString() },
  ].slice(-500)
  save()
}
const UNKNOWN = /Unknown skill: ([\w:.-]+)|Skill ([\w:.-]+) is disabled for model invocation/g
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/**
 * A watcher for one run's stream: each dropped skill it tried (the CLI's "Unknown skill" or skillOverrides refusal, a
 * Skill call by its name) or said it lacked, noted once. The run goes on: the CLI answers the call with the error.
 */
export function skillWatch(
  o: { kind: RunKind; repo?: string; out: string[] },
  note: (a: Omit<SkillAsk, 'at'>) => void = noteSkillAsk,
) {
  const out = new Set(o.out),
    byBare = new Map(o.out.map((n) => [bare(n), n]))
  const noted = new Set<string>()
  const add = (name: string, how: SkillAsk['how']) => {
    const n = out.has(name) ? name : (byBare.get(bare(name)) ?? name)
    if (noted.has(n)) return
    noted.add(n)
    note({ kind: o.kind, repo: o.repo ?? '', skill: n, how })
  }
  const said = o.out
    .map(bare)
    .filter((n) => n.length >= 4)
    .map(
      (n) =>
        [
          n,
          new RegExp(
            `\\b(no|without|lack|missing|don't have|do not have|can't find|cannot find)\\b[^.\\n]{0,30}\\b${esc(n)}\\b[^.\\n]{0,10}\\bskill\\b|\\b${esc(n)}\\b[^.\\n]{0,10}\\bskill\\b[^.\\n]{0,40}\\b(not available|unavailable|isn't available|is not available|not installed|isn't installed|not found)\\b`,
            'i',
          ),
        ] as const,
    )
  const watch = (m: any) => {
    const content = m?.message?.content
    if (!Array.isArray(content)) return
    for (const c of content) {
      if (c?.type === 'tool_use' && c.name === 'Skill') {
        const s = String(c.input?.skill ?? c.input?.name ?? '')
        if (s && (out.has(s) || byBare.has(bare(s)))) add(s, 'tool')
      } else if (c?.type === 'tool_result') {
        const text = typeof c.content === 'string' ? c.content : JSON.stringify(c.content ?? '')
        for (const [, a, b] of text.matchAll(UNKNOWN)) add(a ?? b, 'tool')
      } else if (c?.type === 'text' && m.type === 'assistant' && typeof c.text === 'string')
        for (const [n, re] of said) if (re.test(c.text)) add(byBare.get(n) ?? n, 'said')
    }
  }
  return Object.assign(watch, { noted })
}

// --- the page ---------------------------------------------------------------------------------------------------------
export type SkillRow = {
  by: 'you' | 'inferred'
  kept: string[] // what a run lists: the set and the always kept, as some run listed them (or will)
  loaded: string[] // the kind's own: what its runs loaded (or yours)
  dropped: number
  saves: number // tokens a run no longer carries, about
  asks: { skill: string; count: number }[] // this week, not in the set
}
/**
 * One kind's skills in a repository, for the Connections page. `pluginOff`: the plugins its runs start without (their
 * skills drop with them); `pluginNames`: every marketplace plugin's name (its skills drop only with it).
 */
export function skillRow(kind: RunKind, repo: string, plugins: { name: string; off: boolean }[]): SkillRow | undefined {
  const r = repo === '*' ? undefined : repo
  const s = skillSetOf(kind, r)
  const kept = keptFor(kind, r)
  if (!s || !kept) return undefined
  const listed = inference()?.listed ?? []
  const out = droppedFrom(listed, kept) ?? []
  const ofPlugin = (n: string) => plugins.find((p) => n.startsWith(`${p.name}:`))
  // what it saves: the dropped ones a run carries today (the union of 45 days' listings holds old and other machines')
  const now = new Set(inference()?.listedNow ?? listed)
  const gone = out.filter((n) => now.has(n) && (ofPlugin(n)?.off ?? true))
  const c = new Map<string, number>()
  for (const a of skillAsksSince(7))
    if (a.kind === kind && (repo === '*' || a.repo === repo) && !s.skills.includes(a.skill))
      c.set(a.skill, (c.get(a.skill) ?? 0) + 1)
  return {
    by: s.by,
    kept: [...now].filter((n) => !gone.includes(n)),
    loaded: s.skills,
    dropped: gone.length,
    // what the listing weighs before and after, each cut to the budget (fewer entries: the kept ones get their full text)
    saves: Math.max(
      0,
      Math.min(
        LISTING_BUDGET,
        [...now].reduce((t, n) => t + tokensOfSkill(n), 0),
      ) -
        Math.min(
          LISTING_BUDGET,
          [...now].filter((n) => !gone.includes(n)).reduce((t, n) => t + tokensOfSkill(n), 0),
        ),
    ),
    asks: [...c].sort((a, b) => b[1] - a[1]).map(([skill, count]) => ({ skill, count })),
  }
}
/** A skill added to a kind's set (from what it asked for): the set as it is now, plus that one, becomes yours. */
export function withAddedSkill(kind: RunKind, repo: string, name: string): string[] {
  return [...new Set([...(skillSetOf(kind, repo === '*' ? undefined : repo)?.skills ?? []), name])].sort()
}
export { KIND_LABEL, RUN_KINDS }
